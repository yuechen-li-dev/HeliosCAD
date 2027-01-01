import type { LanguageEditOperation, LanguageOutline, OutlineField, SelectionDescription, SemanticSchema } from '@aetheris/cad';
import { stepTextSha256 } from '../app/localProject';

export interface ImportedFinishTarget {
  readonly body: string;
  readonly selector: string;
  readonly entity: string;
  readonly topology: 'Edge' | 'Face';
  readonly assetPath: string;
  readonly pick: SelectionDescription;
}

export function supportsImportedFinish(schema: SemanticSchema | null | undefined): boolean {
  return schema?.constructs.some(construct => construct.name === 'EdgeFinish' &&
    construct.fields.some(field => field.name.toLowerCase() === 'target' && field.choices?.includes('SingleEdge'))) ?? false;
}

export function importedFinishTarget(outline: LanguageOutline | null, pick: SelectionDescription | null,
  assetPath: string | undefined): ImportedFinishTarget | null {
  if (!assetPath || pick?.sourceAddressability !== 'ImportedStable' || !pick.selector ||
    (pick.topologyKind !== 'Edge' && pick.topologyKind !== 'Face')) return null;
  const match = /^([A-Za-z_]\w*)\.(edge|face)\("(#[1-9]\d*)"\)$/i.exec(pick.selector);
  if (!match || match[2]!.toLowerCase() !== pick.topologyKind.toLowerCase()) return null;
  const body = outline?.nodes.find(node => node.kind === 'InlineStep' && node.name === match[1]);
  if (!body) return null;
  return { body: body.id, topology: pick.topologyKind, selector: pick.selector, entity: match[3]!, assetPath, pick };
}

export type ImportedDeclaration = { readonly id: string; readonly fields: readonly Pick<OutlineField, 'name' | 'text'>[] };

export function geometryOnly(node: ImportedDeclaration | undefined): boolean {
  return node?.fields.some(field => field.name.toLowerCase() === 'geometryonly' && field.text.trim().toLowerCase() === 'true') ?? false;
}

/** Source requirements that this document already leaves out, as STEP entities. */
export function releasedPmi(node: ImportedDeclaration | undefined): string[] {
  return node?.fields.find(field => field.name.toLowerCase() === 'releasepmi')?.text.match(/#\d+/g) ?? [];
}

export interface SourceExclusion { readonly all: boolean; readonly release: readonly string[] }

/** These changes and the finish publish together only after an accepted preview. */
export async function importedFinishPrerequisites(node: ImportedDeclaration, target: Pick<ImportedFinishTarget, 'assetPath'>, document: string,
  documents: Readonly<Record<string, string>>, exclusion: SourceExclusion = { all: false, release: [] }): Promise<LanguageEditOperation[]> {
  const changes: LanguageEditOperation[] = [];
  if (!node.fields.some(field => ['sha256', 'textsha256'].includes(field.name.toLowerCase()))) {
    const asset = document.split('/').slice(0, -1);
    for (const segment of target.assetPath.split('/')) {
      if (segment === '..') asset.pop();
      else if (segment && segment !== '.') asset.push(segment);
    }
    const original = documents[asset.join('/')];
    if (original === undefined) throw new Error('Reopen the workspace with its original STEP file before applying a finish.');
    changes.push({ kind: 'setField', node: node.id, field: 'textSha256', value: JSON.stringify(await stepTextSha256(original)) });
  }
  // Requirements of the source go with the edit, or refuse it by name. Leaving them out is a choice.
  if (exclusion.all && !geometryOnly(node)) changes.push({ kind: 'setField', node: node.id,
    field: node.fields.find(field => field.name.toLowerCase() === 'geometryonly')?.name ?? 'geometryOnly', value: 'true' });
  if (!exclusion.all && exclusion.release.length > releasedPmi(node).length) changes.push({ kind: 'setField', node: node.id,
    field: node.fields.find(field => field.name.toLowerCase() === 'releasepmi')?.name ?? 'releasePmi', value: JSON.stringify(exclusion.release) });
  return changes;
}
