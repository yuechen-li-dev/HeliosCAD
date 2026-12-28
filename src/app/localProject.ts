import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { ProjectSnapshot } from './projectSnapshot';
import { isFaceNames, isPartdown, partProject, partStem } from '../partdown/partdown';

export const isStep = (name: string) => /\.(step|stp)$/i.test(name);
export const isDxf = (name: string) => /\.dxf$/i.test(name);
export const localDocumentLimit = 32 * 1024 * 1024;
export const localWorkspaceLimit = 64 * 1024 * 1024;
export const localFileLimit = (name: string) => isStep(name) ? localWorkspaceLimit : localDocumentLimit;
export const sourceFiles = (documents: Record<string, string>) => Object.keys(documents).filter(name => !isStep(name) && !isDxf(name) && !isFaceNames(name));
const accepted = (name: string) => /\.(firmament|firmasm|step|stp|dxf)$/i.test(name) || isPartdown(name) || isFaceNames(name);
/** For a file input. */
export const designFiles = '.firmament,.firmasm,.step,.stp,.dxf,.part,.part.txt,.txt,.json,.zip';
const path = (name: string) => {
  if (!name || /[\\:#?"\x00-\x1f]/.test(name) || name.startsWith('/') || name.split('/').some(p => p === '..' || p === '')) throw new Error(`Invalid workspace path: ${name}`);
  return name;
};
/** An Aetheris export carries its own canonical evidence; any other STEP is bound by a pin of its exact text. */
export const isAetherisCanonicalStep = (text: string) => text.includes('Aetheris AP242 subset export') && text.includes('Aetheris.Kernel')
  && text.includes("FILE_SCHEMA(('AP242_MANAGED_MODEL_BASED_3D_ENGINEERING_MIM_LF'))");
/** The `textSha256` pin: SHA-256 of the text as UTF-8 with CRLF and CR converted to LF, nothing else changed. */
export async function stepTextSha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text.replace(/\r\n?/g, '\n')));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}
/**
 * A STEP part becomes the source asset of a one-part model. The file is kept verbatim. A STEP from another
 * system is pinned by its text hash, which is how Firmament admits a part it did not write; an Aetheris export
 * needs no pin.
 */
export function importedProject(name: string, text: string, textSha256?: string, options?: { pinCanonical: boolean }): ProjectSnapshot {
  const asset = path(name);
  const model = name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]/g, '_').replace(/^[^A-Za-z_]/, '_');
  const root = `${model || 'Imported'}.firmament`;
  // Manufacturing requires an explicit source pin even on native exports.
  const pin = isAetherisCanonicalStep(text) && !options?.pinCanonical ? '' : textSha256 ? ` textSha256: "${textSha256}"` : '';
  if (!pin && !isAetherisCanonicalStep(text)) throw new Error('A STEP part from another system needs its text hash.');
  return { root, documents: { [asset]: text, [root]: `Model ${model || 'Imported'} {\n    units: mm\n    InlineStep part { path: "${asset}"${pin} }\n}\n` } };
}
/** An outline drawn elsewhere, read by the compiler from the file kept in the project. */
export function drawnProject(name: string, text: string, thickness: number, options: { layer?: string; units?: 'mm' | 'inch' } = {}): ProjectSnapshot {
  const asset = path(name), model = name.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_]/g, '_').replace(/^[^A-Za-z_]/, '_') || 'Drawn';
  const root = `${model}.firmament`, fields = [`file: "${asset}"`, options.layer && `layer: "${options.layer}"`, options.units && `units: ${options.units}`].filter(Boolean).join('; ');
  return { root, documents: { [asset]: text, [root]: `Model ${model} {\n    units: mm\n    Profile Outline = Dxf { ${fields} }\n    Extrude Plate { profile: Outline; from: 0mm; to: ${thickness}mm }\n}\n` } };
}
/** A portable local workspace retains STEP text verbatim alongside its source layer. */
export function packProject(project: ProjectSnapshot): Uint8Array {
  // Normalize TextEncoder output into this realm (also needed in embedded hosts).
  const encode = (text: string) => Uint8Array.from(strToU8(text));
  return zipSync(Object.fromEntries([
    ['helios-workspace.json', encode(JSON.stringify({ schema: 'helios/workspace/1', root: project.root }))],
    ...Object.entries(project.documents).map(([name, text]) => [path(name), encode(text)] as const),
  ]));
}
export function unpackProject(bytes: Uint8Array): ProjectSnapshot {
  // Bound decompression before allocating any individual file, including a hostile ZIP entry.
  let total = 0;
  const entries = unzipSync(bytes, { filter: entry => {
    if (entry.originalSize > localFileLimit(entry.name) || (total += entry.originalSize) > localWorkspaceLimit) throw new Error('Workspace exceeds the local import size limit.');
    path(entry.name); return true;
  } });
  const manifest = JSON.parse(strFromU8(entries['helios-workspace.json'] ?? new Uint8Array()));
  if (manifest.schema !== 'helios/workspace/1') throw new Error('Unsupported Helios workspace.');
  const documents = Object.fromEntries(Object.entries(entries).filter(([name]) => name !== 'helios-workspace.json').map(([name, data]) => {
    if (!accepted(name)) throw new Error(`Unsupported workspace file: ${name}`);
    return [path(name), strFromU8(data)];
  }));
  if (!/\.(firmament|firmasm)$/i.test(manifest.root) || !(manifest.root in documents)) throw new Error('Workspace root is missing.');
  return { root: manifest.root, documents };
}

export function checkImportSize(files: File[]) {
  if (files.some(file => file.size > localFileLimit(file.name)) || files.reduce((sum, file) => sum + file.size, 0) > localWorkspaceLimit)
    throw new Error('Local import supports STEP files and workspaces up to 64 MiB, with a 32 MiB limit for other individual files.');
}

/** Files chosen together, by name. */
export async function readFiles(files: File[]): Promise<Record<string, string>> {
  checkImportSize(files);
  if (files.some(file => !accepted(file.name))) throw new Error('Open Firmament source, STEP, or a .helios.zip workspace.');
  const entries = await Promise.all(files.map(async file => [path(file.name), await file.text()] as const));
  if (new Set(entries.map(([name]) => name)).size !== entries.length) throw new Error('Choose unique project-relative names.');
  return Object.fromEntries(entries);
}
/** The gallery and editor accept the same portable design files. */
export async function readDesign(files: File[]): Promise<ProjectSnapshot> {
  checkImportSize(files);
  if (files.length === 1 && /\.zip$/i.test(files[0].name)) return unpackProject(new Uint8Array(await files[0].arrayBuffer()));
  const documents = await readFiles(files), entries = Object.entries(documents);
  const root = entries.find(([name]) => /\.firmasm$/i.test(name)) ?? entries.find(([name]) => /\.firmament$/i.test(name));
  if (!root) {
    // A part another tool built, with the names of its faces, opens as an assembly that declares and shows it.
    const steps = entries.filter(([name]) => isStep(name)).map(([name]) => name), part = entries.find(([name]) => isPartdown(name))?.[0];
    if (steps.length === 1 && entries.every(([name]) => partStem(name) === partStem(steps[0]))) return partProject(steps[0], documents);
    if (part && !steps.length) throw new Error(`${part} is source for ShapeKit, which Helios does not contain. Export it with aetheris-partdown, then open it together with ${partStem(part)}.step and ${partStem(part)}.faces.json.`);
  }
  if (!root && entries.every(([name]) => isDxf(name))) throw new Error('Open one DXF at a time, in the editor.');
  if (!root) throw new Error('Choose one STEP part, or a Firmament root with its STEP assets.');
  return { root: root[0], documents };
}
