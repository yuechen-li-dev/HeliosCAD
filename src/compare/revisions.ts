import { Aetheris, type RevisionChange, type RevisionComparison } from '@aetheris/cad';
import type { ProjectSnapshot } from '../app/projectSnapshot';

/** One side of a comparison: a STEP file, or a Helios project that is built first. */
export interface Revision { readonly name: string; readonly file?: Blob; readonly project?: ProjectSnapshot }
export type Side = 'before' | 'after';

/** Both parts as STEP, compared in a worker of their own. The open document is never touched. */
export async function compareRevisions(before: Revision, after: Revision, progress: (text: string) => void, signal: AbortSignal): Promise<RevisionComparison> {
  const cad = await Aetheris.create({ worker: true });
  const stop = () => cad.terminate();
  signal.addEventListener('abort', stop);
  try {
    signal.throwIfAborted();
    const sides: { name: string; step: string }[] = [];
    for (const side of [before, after]) {
      if (side.project) progress(`Building ${side.name}`);
      sides.push({ name: side.name, step: await stepOf(cad, side) });
      signal.throwIfAborted();
    }
    progress('Comparing the two parts');
    return await cad.compareParts(sides[0], sides[1]);
  } finally {
    signal.removeEventListener('abort', stop);
    cad.terminate();
  }
}

async function stepOf(cad: Aetheris, side: Revision) {
  if (side.file) return side.file.text();
  const project = side.project!;
  const { model, diagnostics } = await cad.compile(project.documents[project.root], { sourceName: project.root, projectDocuments: project.documents });
  if (!model) throw new Error(`${side.name} does not build: ${diagnostics.find(d => d.severity === 'error')?.message ?? 'no model was produced.'}`);
  try {
    const step = model.exportFormats.find(f => f.format === 'step');
    if (step && !step.available) throw new Error(`${side.name} cannot be compared. ${step.reason ?? 'It has no STEP form.'}`);
    const [file] = await model.exportArtifacts(['step']);
    return new TextDecoder().decode(file.bytes);
  } finally { await model.dispose(); }
}

/** Changes under the heading a reviewer looks for, in the order of the report. */
const headings: readonly (readonly [string, readonly RevisionChange['subject'][]])[] = [
  ['Overall size', ['Size']], ['Holes and slots', ['Hole', 'Slot']], ['Faces and rounds', ['Boss', 'Flat', 'Round', 'Surface']],
  ['Datums and tolerances', ['Datum', 'Dimension', 'Tolerance']], ['Notes', ['Note']],
];
export function grouped(changes: readonly RevisionChange[]) {
  return headings.map(([title, subjects]) => ({ title, changes: changes.filter(c => subjects.includes(c.subject)) })).filter(g => g.changes.length);
}

export interface SourceLine { readonly sign: ' ' | '-' | '+'; readonly text: string; readonly before?: number; readonly after?: number }
export interface SourceHunk { readonly document: string; readonly lines: readonly SourceLine[] }

/** The project's text as unified hunks with three lines around each edit. */
export function sourceHunks(before: ProjectSnapshot, after: ProjectSnapshot, context = 3): SourceHunk[] {
  const names = [...new Set([...Object.keys(before.documents), ...Object.keys(after.documents)])];
  return names.filter(n => before.documents[n] !== after.documents[n]).flatMap(document => {
    const lines = lineDiff(before.documents[document], after.documents[document]);
    const keep = lines.map(() => false);
    lines.forEach((line, i) => { if (line.sign !== ' ') for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++) keep[k] = true; });
    const hunks: SourceHunk[] = []; let open: SourceLine[] | undefined;
    lines.forEach((line, i) => {
      if (!keep[i]) { open = undefined; return; }
      if (!open) hunks.push({ document, lines: open = [] });
      open.push(line);
    });
    return hunks;
  });
}

function lineDiff(beforeText = '', afterText = ''): SourceLine[] {
  const split = (text: string) => text === '' ? [] : text.replace(/\r\n/g, '\n').split('\n');
  const a = split(beforeText), b = split(afterText);
  let head = 0, tail = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const n = a.length - head - tail, m = b.length - head - tail;
  const out: SourceLine[] = a.slice(0, head).map((text, i) => ({ sign: ' ', text, before: i + 1, after: i + 1 }));
  let i = 0, j = 0;
  const line = (sign: ' ' | '-' | '+') => {
    out.push({ sign, text: sign === '+' ? b[head + j] : a[head + i], ...(sign !== '+' && { before: head + i + 1 }), ...(sign !== '-' && { after: head + j + 1 }) });
    if (sign !== '+') i++;
    if (sign !== '-') j++;
  };
  // Longest common subsequence of what differs. A rewrite too large for the table is shown whole.
  if (n * m <= 4_000_000) {
    const width = m + 1, length = new Uint32Array((n + 1) * width);
    for (let x = n - 1; x >= 0; x--) for (let y = m - 1; y >= 0; y--)
      length[x * width + y] = a[head + x] === b[head + y] ? length[(x + 1) * width + y + 1] + 1 : Math.max(length[(x + 1) * width + y], length[x * width + y + 1]);
    while (i < n && j < m) {
      if (a[head + i] === b[head + j]) line(' ');
      else if (length[(i + 1) * width + j] >= length[i * width + j + 1]) line('-');
      else line('+');
    }
  }
  while (i < n) line('-');
  while (j < m) line('+');
  for (let k = 0; k < tail; k++) out.push({ sign: ' ', text: a[a.length - tail + k], before: a.length - tail + k + 1, after: b.length - tail + k + 1 });
  return out;
}
