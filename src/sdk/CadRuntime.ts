import { Aetheris, type LanguagePalette, type LanguageEdit, type LanguageEditOperation, type LanguageOutline, type ConstructProjection, type Diagnostic, type LanguageAnalysis, type LanguageCompletion, type LanguageFormat, type LanguageHover, type ModelSession, type ProjectedValue, type RuntimeInfo, type SemanticSchema, type SourceReference, type UnitValue } from '@aetheris/cad';

export interface OpenResult { model: ModelSession | null; diagnostics: readonly Diagnostic[] }

export async function prepareStepImport(file: File, signal: AbortSignal) {
  signal.throwIfAborted();
  const cad = await Aetheris.create({ worker: true });
  const abort = () => cad.terminate();
  signal.addEventListener('abort', abort, { once: true });
  try {
    signal.throwIfAborted();
    return await cad.prepareStepAssembly(file, file.name);
  } finally {
    signal.removeEventListener('abort', abort);
    cad.terminate();
  }
}

export interface CadRuntime {
  setProjectContext?(root: string | null, documents: Readonly<Record<string,string>>): void;
  readonly info: RuntimeInfo | null;
  initialize(): Promise<RuntimeInfo>;
  open(source: string, sourceName: string, sourceRevision?: number, projectDocuments?: Readonly<Record<string,string>>): Promise<OpenResult>;
  preview(source: string, sourceName: string, sourceRevision?: number, projectDocuments?: Readonly<Record<string,string>>): Promise<OpenResult>;
  setSource(source: string, sourceName: string, sourceRevision?: number, projectDocuments?: Readonly<Record<string,string>>): ReturnType<ModelSession['setSource']>;
  setProperty(id: string, value: UnitValue): ReturnType<ModelSession['setProperty']>;
  rebuild(): ReturnType<ModelSession['rebuild']>;
  exportSTEP(): Promise<Uint8Array>;
  exportArtifacts(...args: Parameters<ModelSession['exportArtifacts']>): ReturnType<ModelSession['exportArtifacts']>;
  dispose(): Promise<void>;
  restart(): Promise<RuntimeInfo>;
  session(): ModelSession | null;
  complete(source: string, offset: number, sourceName: string, revision: string): Promise<LanguageCompletion>;
  analyze(source: string, sourceName: string, revision: string): Promise<LanguageAnalysis>;
  outline(source: string, sourceName: string, revision: string): Promise<LanguageOutline>;
  sketch?(source: string, node: string | null, sourceName: string, revision: string): Promise<import('@aetheris/cad').SketchProjection>;
  patterns(source: string, sourceName: string, revision: string): Promise<import('@aetheris/cad').PatternProjection>;
  presetReplay: Aetheris['language']['presetReplay'];
  edit(source: string, operations: readonly LanguageEditOperation[], sourceName: string, revision: string): Promise<LanguageEdit>;
  palette(): Promise<LanguagePalette>;
  sampleMotion(motion: string, timeSeconds: number): ReturnType<ModelSession['sampleMotion']>;
  hover(source: string, offset: number, sourceName: string, revision: string): Promise<LanguageHover | null>;
  definition(source: string, offset: number, sourceName: string, revision: string): Promise<SourceReference | null>;
  format(source: string, sourceName: string, revision: string): Promise<LanguageFormat>;
  schema(): Promise<SemanticSchema>;
  describeConstruct(semanticId: string): Promise<ConstructProjection>;
  rewriteField(source: string, projection: ConstructProjection, fieldId: string, value: ProjectedValue): ReturnType<ModelSession['rewriteField']>;
}

export class WebSdkCadRuntime implements CadRuntime {
  private disposed = false;
  private generation = 0;
  private projectRoot: string | undefined;
  private projectDocuments: Readonly<Record<string,string>> | undefined;
  setProjectContext(root: string | null, documents: Readonly<Record<string,string>>) {
    this.projectRoot = root ?? undefined; this.projectDocuments = root ? documents : undefined;
  }
  private cad: Aetheris | null = null;
  private initializing: Promise<Aetheris> | null = null;
  private languageCad: Aetheris | null = null;
  private languageInitializing: Promise<Aetheris> | null = null;
  private model: ModelSession | null = null;
  info: RuntimeInfo | null = null;

  async readDxf(...drawing: Parameters<Aetheris['readDxf']>) {
    await this.initialize();
    return this.cad!.readDxf(...drawing);
  }
  async draftFea(source: string) {
    if (!this.cad) await this.initialize();
    return this.cad!.draftFea(source);
  }

  async proposeCnc(source: string) {
    if (!this.cad) await this.initialize();
    return this.cad!.proposeCnc(source);
  }

  async capabilityStudy(study: import('@aetheris/cad').CapabilityStudy) {
    if (!this.cad) await this.initialize();
    return this.cad!.capabilityStudy(study);
  }

  async crossedGage(study: import('@aetheris/cad').CrossedStudy) {
    if (!this.cad) await this.initialize();
    return this.cad!.crossedGage(study);
  }

  async initialize() {
    const generation = this.generation;
    // Keep the experimental projection selectable while comparing it with the kernel.
    const query = new URLSearchParams(globalThis.location?.search);
    const mode = query.get('tessellation');
    const display = query.get('display');
    const cad = this.cad ?? await (this.initializing ??= Aetheris.create({
      fieldDisplay: display === 'mesh' || (display !== 'field' && !globalThis.navigator?.gpu) ? 'mesh' : 'deferred',
      worker: true, ...(mode === 'cpu' || mode === 'webgpu' || mode === 'resident' ? { tessellation: mode } : {}),
    }));
    if (this.disposed || generation !== this.generation) { cad.terminate(); throw new Error('This workspace has closed.'); }
    this.cad = cad;
    this.info = await this.cad.info();
    return this.info;
  }

  async open(source: string, sourceName: string, sourceRevision?: number, projectDocuments?: Readonly<Record<string,string>>) {
    await this.initialize();
    const result = await this.cad!.compile(source, { sourceName, sourceRevision: sourceRevision?.toString(), projectDocuments });
    if (result.model) {
      const previous = this.model;
      this.model = result.model;
      if (previous) await previous.dispose();
    }
    return result;
  }

  /** A separate model handle on the existing worker; never replaces the live session. Caller disposes it. */
  async preview(source: string, sourceName: string, sourceRevision?: number, projectDocuments?: Readonly<Record<string,string>>) {
    await this.initialize();
    return this.cad!.compile(source, { sourceName, sourceRevision: sourceRevision?.toString(), projectDocuments });
  }

  setSource(source: string, sourceName: string, sourceRevision?: number, projectDocuments?: Readonly<Record<string,string>>) { return this.requireModel().setSource(source, { sourceName, sourceRevision: sourceRevision?.toString(), projectDocuments }); }
  setProperty(id: string, value: UnitValue) { return this.requireModel().setProperty(id, value); }
  rebuild() { return this.requireModel().rebuild(); }
  exportSTEP() { return this.requireModel().exportSTEP(); }
  exportArtifacts(...args: Parameters<ModelSession['exportArtifacts']>) { return this.requireModel().exportArtifacts(...args); }
  session() { return this.model; }
  async complete(source: string, offset: number, sourceName: string, revision: string) {
    const cad = await this.initializeLanguage();
    return cad.language.complete(source, offset, { sourceName, sourceRevision: revision });
  }

  async analyze(source: string, sourceName: string, revision: string) {
    const cad = await this.initializeLanguage();
    return cad.language.analyze(source, { sourceName, sourceRevision: revision, projectRoot: this.projectRoot, projectDocuments: this.projectDocuments });
  }

  async outline(source: string, sourceName: string, revision: string) {
    const cad = await this.initializeLanguage();
    return cad.language.outline(source, { sourceName, sourceRevision: revision, projectRoot: this.projectRoot, projectDocuments: this.projectDocuments });
  }
  /** Samples on the live session: its revision is the one a pose must match. */
  sampleMotion(motion: string, timeSeconds: number) {
    // The player wraps during playback. Scrubbing to the right stop should show total travel.
    return this.requireModel().sampleMotion(motion, timeSeconds, { preserveEndpoint: true });
  }
  async palette() {
    const cad = await this.initializeLanguage();
    return cad.language.palette();
  }
  async patterns(source: string, sourceName: string, revision: string) {
    const cad = await this.initializeLanguage();
    return cad.language.patterns(source, { sourceName, sourceRevision: revision, projectRoot: this.projectRoot, projectDocuments: this.projectDocuments });
  }
  async sketch(source: string, node: string | null, sourceName: string, revision: string) {
    const cad = await this.initializeLanguage();
    return cad.language.sketch(source, node, { sourceName, sourceRevision: revision });
  }
  async sketchEdit(source: string, edit: import('@aetheris/cad').SketchEditRequest, sourceName: string, revision: string) {
    const cad = await this.initializeLanguage();
    return cad.language.sketchEdit(source, edit, { sourceName, sourceRevision: revision });
  }
  async presetReplay(...args: Parameters<Aetheris['language']['presetReplay']>) {
    const cad = await this.initializeLanguage();
    return cad.language.presetReplay(...args);
  }

  async edit(source: string, operations: readonly LanguageEditOperation[], sourceName: string, revision: string) {
    const cad = await this.initializeLanguage();
    return cad.language.edit(source, operations, { sourceName, sourceRevision: revision });
  }

  async hover(source: string, offset: number, sourceName: string, revision: string) {
    const cad = await this.initializeLanguage();
    return cad.language.hover(source, offset, { sourceName, sourceRevision: revision });
  }

  async definition(source: string, offset: number, sourceName: string, revision: string) {
    const cad = await this.initializeLanguage();
    return cad.language.definition(source, offset, { sourceName, sourceRevision: revision, projectRoot: this.projectRoot, projectDocuments: this.projectDocuments });
  }

  async format(source: string, sourceName: string, revision: string) {
    const cad = await this.initializeLanguage();
    return cad.language.format(source, { sourceName, sourceRevision: revision });
  }

  async schema() {
    const cad = await this.initializeLanguage();
    return cad.language.schema();
  }
  async describeConstruct(semanticId: string) { return this.requireModel().describeConstruct(semanticId); }
  rewriteField(source: string, projection: ConstructProjection, fieldId: string, value: ProjectedValue) {
    return this.requireModel().rewriteField(source, projection, fieldId, value);
  }

  async dispose() {
    this.generation++;
    this.disposed = true;
    void this.initializing?.then(cad => cad.terminate()).catch(() => undefined);
    void this.languageInitializing?.then(cad => cad.terminate()).catch(() => undefined);
    this.cad?.terminate(); this.languageCad?.terminate();
    this.cad = null; this.languageCad = null; this.model = null;
    this.initializing = null; this.languageInitializing = null; this.info = null;
  }

  async restart() {
    const generation = this.generation + 1;
    await this.dispose();
    if (this.generation !== generation) throw new Error('This workspace has closed.');
    this.disposed = false;
    return this.initialize();
  }

  private async initializeLanguage() {
    if (this.languageCad) return this.languageCad;
    const generation = this.generation;
    const initializing = this.languageInitializing ??= Aetheris.create({ worker: true });
    let cad: Aetheris;
    try { cad = await initializing; }
    catch (error) {
      if (this.languageInitializing === initializing) this.languageInitializing = null;
      throw error;
    }
    if (this.disposed || generation !== this.generation) { cad.terminate(); throw new Error('This workspace has closed.'); }
    this.languageCad = cad;
    return this.languageCad;
  }

  private requireModel() {
    if (!this.model) throw new Error('No Firmament model is open.');
    return this.model;
  }
}
