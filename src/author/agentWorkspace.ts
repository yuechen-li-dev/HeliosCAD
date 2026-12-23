import { Aetheris, type ModelSession, type MeasurementRequest, type ExportFormat } from '@aetheris/cad';
import { drawingCoverage } from '../sdk/drawingCoverage';
import { reviewZip, sha256, type ReviewManifest } from './engineeringEvidence';
import { buildSummary, describeConstruct, outlineSummary, schemaIndex, measureHole } from './agentResults';

import { editorSource } from '../source/editorSource';
import { analyze as analyzePartdown, isFaceNames, isPartdown } from '../partdown/partdown';
import { cloneProject, type ProjectSnapshot } from '../app/projectSnapshot';
export interface AgentTurn { output: unknown[]; text: string; calls: { callId: string; name: string; arguments: string }[]; inputTokens: number; outputTokens: number }
export interface AgentGateway {
  respond(model: string, snapshot: ProjectSnapshot, requirements: string, input: unknown[], signal: AbortSignal): Promise<AgentTurn>;
  invoke?(name: string, args: Record<string, unknown>, snapshot: ProjectSnapshot, requirements: string, signal: AbortSignal): Promise<unknown>;
}

/** Compiler sandbox. No tool has filesystem, shell, provider credential or live-model authority. */
export class AgentWorkspace {
  readonly project: ProjectSnapshot;
  private version = 0;
  private builtVersion = -1;
  private model: ModelSession | null = null;
  private disposed = false;
  reviewManifest: ReviewManifest | null = null;
  reviewPackage: { fileName: string; bytes: Uint8Array; project: ProjectSnapshot; revision: string; drawing?: ReturnType<typeof drawingCoverage> } | null = null;
  private readonly abort = () => this.dispose();
  constructor(project: ProjectSnapshot, private cad: Aetheris, private signal?: AbortSignal) {
    this.project = cloneProject(project);
    signal?.addEventListener('abort', this.abort, { once: true });
    if (signal?.aborted) this.dispose();
  }
  static async create(project: ProjectSnapshot, signal?: AbortSignal) {
    signal?.throwIfAborted();
    return new AgentWorkspace(project, await Aetheris.create({ worker: true }), signal);
  }
  get built() { return !!this.model && this.version === this.builtVersion; }
  dispose() {
    if (this.disposed) return;
    this.disposed = true; this.signal?.removeEventListener('abort', this.abort);
    this.cad.terminate(); this.model = null;
  }
  async execute(name: string, args: Record<string, unknown>) {
    if (this.disposed) throw new Error('The candidate workspace is closed.');
    const path = () => {
      const value = args.path;
      if (typeof value !== 'string' || !value || value.startsWith('/') || value.includes('\\') || value.includes(':') || value.split('/').some(p => p === '..' || p === '.' || !p))
        throw new Error('Use a project-relative document name.');
      return value;
    };
    if (name === 'schema') return { ...schemaIndex(await this.cad.language.schema()), measurement: {
      modes: ['hole', 'points', 'planes', 'axes'],
      hole: 'Pass request as JSON text {"mode":"hole","feature":"mounts_NE"} using a unique name or id from build. Center is support-local. Entry and exit are world coordinates in mm.',
      request: '{ mode, first: { occurrenceId: string|null, faceId: number|null, rayOrigin: number[3], rayDirection: number[3] }, second?: same pick, allowApproximate: boolean }',
      note: 'Picks are world-space rays against the actual built model. Use build bounds, occurrence ids and face ids; do not invent measurement results.'
    } };
    if (name === 'describe_construct') {
      if (typeof args.name !== 'string' || !args.name.trim()) throw new Error('name must be a construct name from schema.');
      return describeConstruct(await this.cad.language.schema(), args.name);
    }
    if (name === 'read_file') { const key = path(); if (!Object.hasOwn(this.project.documents, key)) throw new Error('Document not found.'); return { path: key, source: this.project.documents[key] }; }
    if (name === 'edit_file') {
      const key = path(), before = args.before, after = args.after;
      if (typeof before !== 'string' || typeof after !== 'string') throw new Error('before and after must be source strings.');
      if (isFaceNames(key) || /\.ste?p$/i.test(key)) throw new Error(`${key} is an exported file. Only the tool that wrote it can change it.`);
      const current = this.project.documents[key];
      if (before === '') { if (current !== undefined) throw new Error('Empty before is only for a new document.'); }
      else if (current === undefined || !current.includes(before) || current.indexOf(before) !== current.lastIndexOf(before)) throw new Error('before must match exactly one source occurrence. Read the file again.');
      // Apply the editor's EOL convention before compilation, hashing and undo snapshots.
      const next = before === '' ? editorSource(after) : current.replace(before, () => editorSource(after, current));
      if (Object.values({ ...this.project.documents, [key]: next }).reduce((n, s) => n + s.length, 0) > 2_000_000) throw new Error('Candidate project exceeds the source budget.');
      this.project.documents[key] = next; ++this.version;
      this.reviewPackage = null; this.reviewManifest = null;
      if (isPartdown(key)) return { path: key, status: 'candidate-edited', appliedToWorkingProject: false,
        problems: analyzePartdown(next, key).slice(0, 10).map(d => ({ code: d.code, message: d.message, line: d.source?.line, column: d.source?.column })),
        note: 'Only ShapeKit can export this part, and it is not available here. Until the person exports it again, a build refuses its old STEP file.' };
      // Catch a typo or an unsupported combination now rather than one build later. Geometry still needs build.
      const problems = key.endsWith('.firmament') ? await this.cad.language.analyze(next, { sourceName: key, sourceRevision: String(this.version) })
        .then(a => a.diagnostics.filter(d => d.severity === 'error').slice(0, 10).map(d => ({ code: d.code.split(': ')[0], message: d.message.replace(/^[\w-]+: /, ''),
          ...(d.source ? { line: d.source.line, column: d.source.column } : {}) })))
        .catch(() => null) : null;
      return { path: key, status: 'candidate-edited', appliedToWorkingProject: false, buildRequired: true, ...(problems ? { problems } : {}) };
    }
    if (name === 'outline') {
      const key = path(); if (!Object.hasOwn(this.project.documents, key)) throw new Error('Document not found.');
      if (isPartdown(key)) throw new Error('A Partdown part has no Firmament outline. Use read_file.');
      const outline = await this.cad.language.outline(this.project.documents[key], { sourceName: key, sourceRevision: String(this.version), projectRoot: this.project.root, projectDocuments: this.project.documents });
      return outlineSummary(outline, this.project.documents[key]);
    }
    if (name === 'build') {
      this.builtVersion = -1;
      const version = this.version;
      const { root, documents } = cloneProject(this.project);
      const options = { sourceName: root, sourceRevision: String(version), projectDocuments: documents };
      const result = await this.cad.compile(documents[root], options);
      if (this.disposed) throw new Error('The candidate build was cancelled.');
      if (!result.model) this.reviewPackage = null;
      const previous = this.model;
      this.model = result.model;
      if (previous) await previous.dispose();
      const outline = result.model ? await this.cad.language.outline(documents[root], { ...options, projectRoot: root }) : undefined;
      if (this.disposed || this.model !== result.model || version !== this.version)
        throw new Error('The candidate changed during compilation. Build the current source again.');
      if (result.model) this.builtVersion = version;
      return buildSummary(result, outline, documents[root]);
    }
    if (name === 'measure') {
      if (!this.built) throw new Error('Build the current candidate successfully before measuring it.');
      if (typeof args.request !== 'string') throw new Error('request must contain MeasurementRequest JSON.');
      const request = JSON.parse(args.request);
      if (request?.mode === 'hole') return measureHole(this.model!, request.feature);
      return this.model!.measure(request as MeasurementRequest);
    }
    if (name === 'export_review') {
      if (!this.built || !this.reviewManifest) throw new Error('Build the current candidate and prepare its review manifest first.');
      this.reviewPackage = null;
      if (typeof args.formats !== 'string') throw new Error('formats must contain a JSON array of admitted export format names.');
      const formats = JSON.parse(args.formats) as ExportFormat[];
      if (!Array.isArray(formats) || formats.length === 0 || formats.length > 8 || new Set(formats).size !== formats.length) throw new Error('Select 1–8 distinct export formats.');
      const version = this.version, manifest = this.reviewManifest, project = cloneProject(this.project);
      const artifacts = await this.model!.exportArtifacts(formats);
      if (!artifacts.length) throw new Error('The compiler produced no review exports.');
      const drawing = drawingCoverage(formats, artifacts);
      const bytes = await reviewZip(project, { ...manifest, drawing, compilerBuild: {
        status: 'candidate-built-not-applied', minimumMm: this.model!.mesh.minimumMm, maximumMm: this.model!.mesh.maximumMm,
      } }, artifacts);
      const revision = (await sha256(new TextEncoder().encode(JSON.stringify([
        project.root, Object.entries(manifest.documentHashes).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0), project.referenceIds ?? [],
      ])))).slice(0, 12);
      if (this.disposed || version !== this.version || manifest !== this.reviewManifest || !this.built)
        throw new Error('The candidate changed during export. Rebuild and prepare a new review.');
      const stem = project.root.split('/').pop()!.replace(/\.firmament$/i, '').replace(/[^a-z0-9._-]/gi, '_').slice(0, 80);
      const fileName = stem + '-' + revision + '-review.zip';
      this.reviewPackage = { fileName, bytes, project, revision, drawing };
      return { status: 'draft-review-package-ready-to-download', root: project.root, revision, fileName, drawing, files: artifacts.map(a => a.fileName), approved: false };
    }
    throw new Error(`Unknown engineering tool '${name}'.`);
  }
}

/** Explicit conversation loop. The model chooses tools; this host owns effects and evidence. */
export async function runAgent(gateway: AgentGateway, workspace: AgentWorkspace, model: string,
  requirements: string, input: unknown[], signal: AbortSignal, activity: (text: string) => void) {
  const transcript = [...input]; let tokens = 0;
  while (true) {
    signal.throwIfAborted(); activity('Waiting for the model…');
    const turn = await gateway.respond(model, workspace.project, requirements, transcript, signal);
    signal.throwIfAborted(); tokens += turn.inputTokens + turn.outputTokens;
    transcript.push(...turn.output);
    if (turn.calls.length === 0) return { text: turn.text, transcript, tokens };
    for (const call of turn.calls) {
      signal.throwIfAborted(); activity(call.name);
      let output: unknown;
      try {
        output = await executeAgentTool(gateway, workspace, requirements, call.name, JSON.parse(call.arguments), signal);
      }
      catch (error) { output = { ok: false, error: error instanceof Error ? error.message : String(error) }; }
      signal.throwIfAborted();
      transcript.push({ type: 'function_call_output', call_id: call.callId, output: JSON.stringify(output) });
    }
  }
}

/** Both provider conversations and installed agents use exactly these candidate effects. */
export async function executeAgentTool(gateway: AgentGateway, workspace: AgentWorkspace, requirements: string,
  name: string, args: Record<string, unknown>, signal: AbortSignal) {
  signal.throwIfAborted();
  try {
    const result = name.startsWith('engineering__') && gateway.invoke
      ? await gateway.invoke(name, args, workspace.project, requirements, signal) : await workspace.execute(name, args);
    if (name === 'engineering__prepare_review') {
      workspace.reviewPackage = null;
      workspace.reviewManifest = result as ReviewManifest;
    }
    signal.throwIfAborted(); return { ok: true, result };
  } catch (error) {
    signal.throwIfAborted(); return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
