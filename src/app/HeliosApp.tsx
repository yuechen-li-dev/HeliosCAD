import { BomButton } from '../bom/Bom';
import { useStepReview } from './useStepReview';
import type { Revision } from '../compare/revisions';
import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { DesignReference } from './DesignReference';
import type { ConstructProjection, Diagnostic, EdgeFinishKind, EdgeFinishRange, EditableProperty, FieldProjection, LanguageOutline, ModelSession, LanguageEditOperation, LanguageField, MotionPose, OutlineField, OutlineNode, PaletteItem, SelectionDescription, SemanticSchema, UnitValue } from '@aetheris/cad';
import { prepareStepImport, WebSdkCadRuntime } from '../sdk/CadRuntime';
import { AetherisWorkerClient, type BuildResult } from '../sdk/AetherisWorkerClient';
import { assemblySource, bracketSource, emptyModelSource } from '../sdk/samples';
import { LocalHostControl } from '../desktop/LocalHostControl';
import { useExchange } from '../desktop/useExchange';
import { KnotLogo } from '../branding/KnotLogo';
import { appendFaceDatum, appendHoleWallDiameter, insertBox } from '../commands/sourceAuthoring';
import { CommandButton, offered, shortcutFor, unavailable as commandUnavailable, type HeliosCommand } from '../commands/commands';
import { blocked, type Need, type WorkspaceGate } from '../commands/gates';
import { usePickMode, type PickFilter } from '../viewport/pickMode';
import { ActionBar } from './ActionBar';
import { freshSelectionName, isHolePick, keyedHole as findKeyedHole, namedSelection } from '../graph/keyedSelection';
import { CommandPalette, type PaletteCommand } from '../commands/CommandPalette';
import { ProjectExplorer } from '../explorer/ProjectExplorer';
import { Inspector } from '../inspector/Inspector';
import { BottomDock } from './BottomDock';
import { useShellLayout } from './shellLayout';
import { matchKind } from 'machinalayout/match';
import { editorSource } from '../source/editorSource';
import { SourcePanel, type SourcePanelHandle } from '../source/SourcePanel';
import { Viewport } from '../viewport/Viewport';
import { edgeOperationPreview } from '../viewport/edgeOperationPreview';
import { finishHighlight, finishNotes, finishSummary, finishVerdict, selectionFinishVerdict, useEdgeFinishAdmission, useSelectionFinishAdmission } from '../graph/edgeFinishAdmission';
import type { BusyState, DisplayMode, ThemeName, ViewMode } from './types';
import type { Project } from '../cloud/api';
import { ModelTree } from '../model-tree/ModelTree';
import { ExampleGallery } from '../showcase/ExampleGallery';
import { ExampleDialog } from '../showcase/ExampleDialog';
import { loadShowcase, type WorkspaceProject } from '../showcase/catalog';
import { WorkspacePanels } from './WorkspacePanels';
import { ResizeHandle } from './ResizeHandle';
import { formatAetherisRuntime, WorkspaceStatus } from './WorkspaceStatus';
import { useTheme } from '../themes/useTheme';
import { GraphPanel, type GraphSelection } from '../graph/GraphPanel';
import type { GraphLayouts } from '../graph/useGraphNodes';
import { IntelliDraftPanel } from '../graph/IntelliDraftPanel';
import { NodeInspector, type GraphEditState } from '../graph/NodeInspector';
import { outlineNode, spliceField } from '../graph/fieldEdit';
import { bodyParent, featureTarget, paletteOperation, paletteUnavailable, uniqueName } from '../graph/graphAuthoring';
import { editorFor, formatQuantity, parameterSource, vectorText, type Quantity } from '../graph/fieldEdit';
import { startingValue } from '../graph/NodeInspector';
import { TemplateDimensions } from '../graph/TemplateDimensions';
import { templateGroups } from '../graph/templateInputs';
import { parameterNodes, ParametersSheet } from '../graph/ParametersSheet';
import { buildPartGraph, nodeAtSpan, unitAtSpan, type GraphRow, type PartGraph } from '../graph/outlineGraph';
import { assembliesOf, buildAssemblyGraph, type AssemblyEnd } from '../graph/assemblyGraph';
import type { AssemblyView } from '../graph/GraphPanel';
import { MotionStrip } from '../viewport/MotionStrip';
import { poseCoverage } from '../viewport/pose';
import type { ExportFormat, PmiOffsets } from '@aetheris/cad';
import { drawingCoverage, drawingSummary } from '../sdk/drawingCoverage';
import { ExportPicker } from './ExportPicker';
import { useLocalDraft } from './useLocalDraft';
import { checkImportSize, designFiles, importedProject, isDxf, isStep, readDesign, readFiles, packProject, sourceFiles, stepTextSha256 } from './localProject';
import { registerRecoverableSource } from './crashRecovery';
import { LabelPanel, type LabelOffer } from '../label/LabelPanel';
import { actionOperations, labelActions } from '../label/actions';
import { labelRefusal } from '../label/feedback';
import { SelectionCard, useSelectionMeasurement } from '../label/SelectionCard';
import { allFaces, findFace } from '../label/geometry';
import { holeFaceSelectors, recognizedHoles } from '../label/holes';
import { previewRim, type OffsetControl } from '../viewport/offsetControl';
import { AuthoringPanel, type AuthoringAction, type PendingAuthoring } from '../graph/AuthoringPanel';
import { edgeSelectionHelp } from '../graph/edgePreviewAdvice';
import { importedFinishTarget, supportsImportedFinish } from '../graph/importedEdgeFinish';
import { isHoleTool } from '../graph/holeAuthoring';
import { TutorialPanel } from '../learn/TutorialPanel';
import type { PlacementActions, PlacementGuide } from '../viewport/featurePlacement';
import { navigate } from '../navigation';
import { AreaIcon, WorkspaceTitle, type DesignArea } from './Workspaces';
import { isPlanFile, planFileFor } from '../project/plan';
import { generatedSetup, presetFor, type Preset } from '../cam/presets';
import { saveFile } from '../platform/saveFile';
import { DxfImport } from './DxfImport';
import { artifactBuild, buildStamp, claudeEdition, partdownTools } from '../platform/target';
import { addFiles, isPartdown } from '../partdown/partdown';
import { PartdownPanel } from '../partdown/PartdownPanel';

const LearnCenter = lazy(() => import('../learn/LearnCenter').then(m => ({ default: m.LearnCenter })));
const FeaWorkspace = lazy(() => import('../fea/FeaWorkspace'));
const CompareView = lazy(() => import('../compare/CompareView'));
const QualityWorkspace = lazy(() => import('../quality/QualityWorkspace'));
const ProjectWorkspace = lazy(() => import('../project/ProjectWorkspace'));
const CamWorkspace = lazy(() => import('../cam/CamWorkspace'));
const PlateCam = lazy(() => import('../cam/PlateCam'));
type PlateSession = { revision:number; open:boolean; previous?:import('../cam/plateReview').Baseline;
  initial?:import('../cam/plateReview').Settings };

type UtilityTab = { kind: 'files' } | { kind: 'inspector' } | { kind: 'examples' } | { kind: 'llm' } | { kind: 'version-control' } | { kind: 'tutorial' };

// Imported files may put every PMI record in one bundle. Leave the user's
// filter intact while picking a face or dragging a dimension.
const noEditAnnotations: [] = [];
const IMPORTED_PART_NOTE = 'Pick a pocket, boss, chamfer or fillet to edit or remove it. Pick a bore wall or seat to edit a hole. Pick a circular edge to finish a hole entry or a whole rim. Pick a straight edge to finish it individually. Use the Label tab for datums, sizes, tolerances and notes.';
const IMPORTED_FINISH_RUNTIME_NOTE = 'This Aetheris runtime needs an update to finish imported edges or rims. Use the Label tab for datums, sizes, tolerances and notes.';

export function HeliosApp({ project, initialWorkspace, initialArea = 'Design', chooseBase = false, onShowcase, onSave, onPublish, onBack, onSignOut }: { project?: Project; initialWorkspace?: WorkspaceProject; initialArea?: DesignArea; chooseBase?: boolean; onShowcase?: () => void; onSave?: (source: string) => Promise<void>; onPublish?: (payload: { expectedRevisionId: string; title: string; description: string; category: string; tags: string[]; previewPngBase64: string }) => Promise<void>; onBack?: () => void; onSignOut?: () => void } = {}) {
  const [learnPage, setLearnPage] = useState<string | null>(null);
  const [runtime] = useState(() => new WebSdkCadRuntime());
  const [buildClient] = useState(() => new AetherisWorkerClient(runtime));
  const [editorMode, setEditorMode] = useState<'graph' | 'source' | 'label'>(() =>
    chooseBase ? 'graph' : initialWorkspace?.lessonId ? 'source' : readEditorMode(initialWorkspace?.exampleId ? 'graph' : 'source'));
  const [intelliDraft, setIntelliDraft] = useState<{ revision: number; source?: string; node?: string | null } | null>(null);
  const openIntelliDraftRef = useRef<(node?: string | null) => void>(() => {});
  const [model, setModel] = useState<ModelSession | null>(null);
  const [pmiOffsets, setPmiOffsets] = useState<PmiOffsets>({});
  const [showConcepts, setShowConcepts] = useState(false);
  const [drawingNotice, setDrawingNotice] = useState<{ revision: number; message: string; reasons: readonly string[] } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [semanticSchema, setSemanticSchema] = useState<SemanticSchema | null>(null);
  const [fieldProjection, setFieldProjection] = useState<ConstructProjection | null>(null);
  const initialName = initialWorkspace?.root ?? (project ? `${project.name}.firmament` : 'editable-bracket.firmament');
  const initialSource = editorSource(initialWorkspace?.documents[initialName] ?? project?.source ?? bracketSource);
  const [source, setSource] = useState(initialSource);
  const [sourceName, setSourceName] = useState(initialName);
  const [workspaceTitle, setWorkspaceTitle] = useState(initialWorkspace?.title ?? project?.name ?? 'Mounting plate');
  // One name for the part everywhere: the Model (or Assembly) it declares; the file keeps its own name.
  const partName = /\b(?:Model|Assembly)\s+([A-Za-z_]\w*)\s*\{/.exec(source)?.[1] ?? workspaceTitle;
  const [openingExample, setOpeningExample] = useState<string | null>(null);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const [welcomeHint, setWelcomeHint] = useState(() => !localStorage.getItem('helios-workflow-understood'));
  const [saveState, setSaveState] = useState('Saved');
  const [dirtyFiles, setDirtyFiles] = useState<ReadonlySet<string>>(new Set());
  const [diagnostics, setDiagnostics] = useState<readonly Diagnostic[]>([]);
  const [liveDiagnostics, setLiveDiagnostics] = useState<readonly Diagnostic[]>([]);
  const [outputEvents, setOutputEvents] = useState<string[]>([]);
  const [selectedEntityId, setSelectedEntityId] = useState<string | null>(null);
  const [selectedFaceId, setSelectedFaceId] = useState<string | null>(null);
  const [selectedSelection, setSelectedSelection] = useState<SelectionDescription | null>(null);
  /** The ordered selection: the first entry is also `selectedSelection`. */
  const [picks, setPicks] = useState<SelectionDescription[]>([]);
  const [measureInches, setMeasureInches] = useState(false);
  const editorModeRef = useRef(editorMode); editorModeRef.current = editorMode;
  const [busy, setBusy] = useState<BusyState>('Initializing Aetheris Worker');
  const [workerFailed, setWorkerFailed] = useState(false);
  const [sourceRevision, setSourceRevision] = useState(0);
  const sourceRevisionRef = useRef(0);
  const [displayRevision, setDisplayRevision] = useState<number | null>(null);
  const [camPreset, setCamPreset] = useState(() => presetFor(initialWorkspace?.exampleId));
  const pendingArea = useRef(initialArea);
  const [fea, setFea] = useState(false);
  const [feaRevision, setFeaRevision] = useState<number>();
  const [standaloneStudy,setStandaloneStudy] = useState(false);
  const outlineStudy = useCallback((text:string, revision:string) => runtime.outline(text, 'study.firmament', revision), [runtime]);
  const [drawing, setDrawing] = useState<{ name: string; text: string } | null>(null);
  const readDxf = useCallback((...args: Parameters<typeof runtime.readDxf>) => runtime.readDxf(...args), [runtime]);
  const draftFea = useCallback((text: string) => runtime.draftFea(text), [runtime]);
  const [quality, setQuality] = useState<ReturnType<typeof snapshot> | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const camHelp = useRef<HTMLDialogElement>(null);
  const [showSetup,setShowSetup]=useState(false);
  const [generating, setGenerating] = useState(false);
  const [camError, setCamError] = useState('');
  const [plateSession,setPlateSession] = useState<PlateSession>();
  const [cam, setCam] = useState<{
    preset: Preset; revision: number; sourceName: string; open: boolean; settings?: import('../cam/camProject').Settings;
  } | null>(null);
  const [buildStarted, setBuildStarted] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const latestSubmission = useRef(0);
  const [theme, setTheme] = useTheme();
  // Shaded with edges: the default pick takes an edge under the pointer, so edges are drawn.
  const [displayMode, setDisplayMode] = useState<DisplayMode>('edges');
  /** What a viewport click picks, and the finish whose edges are being picked (admitted edges are lit, a click on one
   * starts authoring). */
  const pickMode = usePickMode();
  const selectionMode = pickMode.filter;
  const finishPick = pickMode.finishing;
  const measuring = pickMode.measuring;
  const [edgeRange, setEdgeRange] = useState<{ readonly edge: string; readonly range: EdgeFinishRange | null; readonly error?: string } | null>(null);
  const finishes = useEdgeFinishAdmission(model);
  const selectionFinishes = useSelectionFinishAdmission(model);
  const [viewMode, setViewMode] = useState<ViewMode>('perspective');
  const [pmiView, setPmiView] = useState('ISO');
  const [pmiDocument, setPmiDocument] = useState(0);
  const [viewCommand, setViewCommand] = useState('iso-0'); // Parts open in an isometric view; fit follows each new model.
  const [runtimeName, setRuntimeName] = useState('Aetheris');
  const [lastTiming, setLastTiming] = useState<{ label: string; milliseconds: number } | null>(null);
  const [phaseTiming, setPhaseTiming] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const exchange = useExchange();
  const addInput = useRef<HTMLInputElement>(null);
  const stepReview = useStepReview();
  const [comparing, setComparing] = useState<{ before?: Revision; after?: Revision } | null>(null);
  const stepImport = useRef<AbortController | null>(null);
  const [importingStep, setImportingStep] = useState(false);
  useEffect(() => () => stepImport.current?.abort(), []);
  const projectDocuments = useRef<Record<string,string>>(Object.fromEntries(Object.entries(initialWorkspace?.documents ?? {}).map(([name, text]) => [name, isStep(name) || isDxf(name) ? text : editorSource(text)])));
  const projectRoot = useRef<string | null>(initialWorkspace?.root ?? null);
  const savedSources = useRef<Record<string,string>>({ ...projectDocuments.current, [initialName]: initialSource });
  const [projectFileNames, setProjectFileNames] = useState<string[]>(sourceFiles(initialWorkspace?.documents ?? {}));
  runtime.setProjectContext?.(projectRoot.current, projectDocuments.current);
  // The crash screen reads the latest source through this registry, after the editor has unmounted.
  const recoveryState = useRef({ source, sourceName }); recoveryState.current = { source, sourceName };
  const snapshot = useCallback(() => ({
    root: projectRoot.current ?? recoveryState.current.sourceName,
    documents: { ...projectDocuments.current, [recoveryState.current.sourceName]: recoveryState.current.source },
  }), []);
  useEffect(() => registerRecoverableSource(snapshot), [snapshot]);
  const sourcePanel = useRef<SourcePanelHandle>(null);
  const [historyState, setHistoryState] = useState({ undo: false, redo: false });
  const [labelOffer, setLabelOffer] = useState<readonly LabelOffer[]>([]);
  const [labelChoice, setLabelChoice] = useState<{ id: string; nonce: number } | null>(null);
  const [pendingAuthoring, setPendingAuthoring] = useState<PendingAuthoring | null>(chooseBase ? { action: { kind: 'base' }, node: null, revision: 0 } : null);
  // Outside the graph, an operation being authored docks its panel beside the viewport instead of switching views.
  const shellLayout = useShellLayout(editorMode === 'graph' ? 'graph' : 'source', editorMode, !!pendingAuthoring && editorMode !== 'graph');
  const [pendingGraphFields, setPendingGraphFields] = useState(false);
  const [planEdit, setPlanEdit] = useState(0);
  const draft = useLocalDraft(!!onShowcase && !project, initialWorkspace?.draftId, workspaceTitle,
    sourceRevision + planEdit, dirtyFiles.size > 0, snapshot, pendingGraphFields || !!pendingAuthoring);
  const graphFieldsPending = useRef(false);
  const onPendingGraphFields = useCallback((pending: boolean) => {
    graphFieldsPending.current = pending; setPendingGraphFields(pending);
  }, []);
  const canLeaveGraphFields = () => {
    if (!graphFieldsPending.current) return true;
    pushOutput('Apply or cancel your edits before changing selection, view or operation.');
    return false;
  };
  const [previewModel, setPreviewModel] = useState<ModelSession | null>(null);
  const [offsetControl, setOffsetControl] = useState<OffsetControl | null>(null);
  const [placementGuide, setPlacementGuide] = useState<PlacementGuide | null>(null);
  const placementActions = useRef<PlacementActions | null>(null);
  const stepEdit = pendingAuthoring?.action.kind === 'feature' ? pendingAuthoring.action.stepHole : undefined;
  const editingImportedShape = !!stepEdit || pendingAuthoring?.action.kind === 'holePattern' || pendingAuthoring?.action.kind === 'finishEdit' || pendingAuthoring?.action.kind === 'prism';
  const placingHole = !stepEdit?.remove && pendingAuthoring?.action.kind === 'feature' && isHoleTool(pendingAuthoring.action.item.id);
  const wireframePreview = useMemo(() => {
    const action = pendingAuthoring?.action;
    if (!previewModel || action?.kind !== 'feature' || action.stepHole || !placingHole && !['fillet', 'chamfer'].includes(action.item.id)) return null;
    const pick = action.edge ?? action.importedFinish?.pick;
    return pick && model ? edgeOperationPreview(previewModel.mesh, model.mesh, pick) : previewModel.mesh;
  }, [model, pendingAuthoring?.action, placingHole, previewModel]);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishState, setPublishState] = useState('');
  const [utilityTab, setUtilityTab] = useState<UtilityTab>({ kind: initialWorkspace?.lessonId ? 'tutorial' : 'inspector' });
  useEffect(() => { if (initialWorkspace?.lessonId) shellLayout.setUtilityOpen(true); }, []);
  const [outline, setOutline] = useState<LanguageOutline | null>(null);
  const [preferDimensions, setPreferDimensions] = useState(true);
  const templates = useMemo(() => templateGroups(outline?.document === sourceName ? outline : null), [outline, sourceName]);
  const dimensionsOpen = preferDimensions && templates.length > 0 && editorMode === 'graph' && !pendingAuthoring;
  const [outlineError, setOutlineError] = useState<string | null>(null);
  const [graphSelection, setGraphSelection] = useState<GraphSelection | null>(null);
  const graphLayouts = useRef<GraphLayouts>(new Map());
  // A graph edit is a transaction: it is committed when its build succeeds, and while it
  // fails it stays a draft over the last good model that can be reverted in one step.
  const [graphEdit, setGraphEdit] = useState<(GraphEditState & { revision: number; base: string }) | null>(null);
  const partGraph = useMemo(() => outline ? buildPartGraph(outline) : null, [outline]);
  const capturePreview = useRef<(() => string) | null>(null);
  // An export that failed is not a failed build: the model on screen is still current.
  const exportFailures = useRef(new WeakSet<Diagnostic>());
  const shownDiagnostics = [...liveDiagnostics, ...diagnostics.filter(item => !liveDiagnostics.some(live =>
    live.code === item.code && live.source?.start === item.source?.start))];
  // The displayed model is older than a source that failed to build: show it as a ghost.
  const ghosted = !!model && displayRevision !== sourceRevision && buildStarted === null && diagnostics.some(item => item.severity === 'error');
  const pushOutput = (message: string) => {
    setOutputEvents(events => [...events.slice(-79), message]);
    // A refusal is something the person must read: show the Output dock rather than log it unseen.
    if (/\brefused\b/i.test(message)) shellLayout.setBottomOpen(true);
  };
  const namedView = (view: 'front' | 'top' | 'bottom' | 'right' | 'iso') => {
    setPmiView(view.toUpperCase());
    setViewMode(view === 'iso' ? 'perspective' : 'orthographic');
    setViewCommand(`${view}-${Date.now()}`);
  };

  const editSource = (value: string, name = sourceName) => {
    value = editorSource(value);
    sourceRevisionRef.current++;
    setSourceRevision(sourceRevisionRef.current);
    setSource(value);
    setSourceName(name);
    if (projectRoot.current) projectDocuments.current = { ...projectDocuments.current, [name]: value };
    setSaveState('Unsaved');
    setDirtyFiles(files => { const next = new Set(files); if (value === savedSources.current[name]) next.delete(name); else next.add(name); return next; });
    setDiagnostics([]);
    setLiveDiagnostics([]);
    return sourceRevisionRef.current;
  };
  useEffect(() => { if (pendingAuthoring && pendingAuthoring.revision !== sourceRevision) setPendingAuthoring(null); }, [sourceRevision, pendingAuthoring]);
  useEffect(() => { if (!pendingAuthoring) setEdgeRange(null); }, [pendingAuthoring]);
  // A source-owned edge's buttons need to know whether each finish builds there.
  useEffect(() => {
    if (selectedSelection?.topologyKind === 'Edge' && selectedSelection.edgeFinish) { finishes.load('fillet'); finishes.load('chamfer'); }
  }, [selectedSelection, finishes.load]);
  function beginAuthoring(action: AuthoringAction, mate?: PendingAuthoring['mate']) {
    if (pendingAuthoring || !canLeaveGraphFields()) return;
    if (busy || buildStarted !== null) { pushOutput('Wait for the current operation to finish.'); return; }
    if (outline?.document !== sourceName || outline.revision !== String(sourceRevisionRef.current)) { pushOutput('Updating graph controls; try again when they are ready.'); return; }
    setSideTab('selection');
    setPendingAuthoring({ action, node: inspectedId, revision: sourceRevisionRef.current, mate });
  }
  const runHistory = async (direction: 'undo' | 'redo') => {
    if (!canLeaveGraphFields()) return;
    if (busy || buildStarted !== null || pendingAuthoring) return;
    try { await sourcePanel.current?.history(direction); }
    catch (error) { pushOutput(`History refused · ${error instanceof Error ? error.message : String(error)}`); }
  };

  const acceptBuild = (result: BuildResult) => {
    if (result.status === 'superseded' || result.request.sourceRevision !== sourceRevisionRef.current) return;
    setDiagnostics(result.diagnostics);
    setWorkerFailed(result.diagnostics.some(item => item.code === 'HELIOS-WORKER'));
    pushOutput(result.status === 'completed' ? `Build finished in ${result.milliseconds.toFixed(0)} ms · ${result.diagnostics.length} diagnostics` :
      `Build failed · ${result.diagnostics.length} diagnostics`);
    if (result.status === 'completed' && result.model) {
      const snapshot = snapshotSession(result.model);
      setModel(snapshot);
      setDisplayRevision(result.request.sourceRevision);
      // Imported faces keep their selectors across builds: labeling continues on the same selection.
      const kept = editorModeRef.current === 'label' ? keptPicks.current.filter(p => p.selector && snapshot?.mesh.definitions.some(d => d.ranges.some(r => r.selector === p.selector))) : [];
      if (kept.length && kept.length === keptPicks.current.length) {
        setSelectedEntityId(kept[0]!.semanticEntityId); setSelectedFaceId(kept[0]!.faceId); setSelectedSelection(kept[0]!);
      } else {
        setSelectedEntityId(null);
        setSelectedFaceId(null); setSelectedSelection(null); setPicks([]);
      }
      setViewCommand(`${snapshot?.mesh.cameras?.length ? 'authored' : 'fit'}-${Date.now()}`);
      setLastTiming({ label: 'Built in', milliseconds: result.milliseconds });
      if (snapshot?.timings) setPhaseTiming(`COMPILE ${snapshot.timings.compileMilliseconds.toFixed(0)}MS · MESH ${(snapshot.timings.meshMilliseconds ?? 0).toFixed(0)}MS · TRANSFER ${(snapshot.workerTiming?.transportMilliseconds ?? 0).toFixed(0)}MS · ${(snapshot.workerTiming?.payloadBytes ?? 0)}B`);
      setBusy(null);
    } else {
      setBusy(null);
    }
    setBuildStarted(null);
  };

  const submitBuild = async (value: string, name: string, revision = sourceRevisionRef.current) => {
    value = editorSource(value);
    const submission = ++latestSubmission.current;
    setBusy(runtime.info ? 'Building' : 'Initializing Aetheris Worker');
    setElapsedSeconds(0);
    setBuildStarted(performance.now());
    pushOutput(`Build started · ${name} · revision ${revision}`);
    const root = projectRoot.current ?? name;
    const rootSource = root === name ? value : projectDocuments.current[root];
    try {
      await runtime.initialize();
      if (runtime.info) setRuntimeName(formatAetherisRuntime(runtime.info));
      if (submission === latestSubmission.current) setBusy('Building');
    } catch (error) {
      setDiagnostics([toDiagnostic(error, 'HELIOS-WORKER')]);
      setWorkerFailed(true); setBusy(null); setBuildStarted(null);
      pushOutput(`Runtime initialization failed · ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
    const result = await buildClient.submit(rootSource, root, revision, projectDocuments.current);
    if (submission === latestSubmission.current) acceptBuild(result);
    if (submission === latestSubmission.current && result.request.sourceRevision !== sourceRevisionRef.current) {
      setBusy(null);
      setBuildStarted(null);
    }
    return result.status === 'completed' && result.request.sourceRevision === sourceRevisionRef.current;
  };

  const open = useCallback(async (nextSource: string, nextName: string, exampleId?: string) => {
    setQuality(null);
    setCam(null);
    setPlateSession(undefined);
    setCamPreset(presetFor(exampleId));
    nextSource = editorSource(nextSource);
    if (nextSource !== source || nextName !== sourceName) editSource(nextSource, nextName);
    setSaveState(project ? 'Unsaved' : 'Saved');
    setDirtyFiles(project ? new Set([nextName]) : new Set());
    if (!project) savedSources.current = { ...projectDocuments.current, [nextName]: nextSource };
    if (await submitBuild(nextSource, nextName, sourceRevisionRef.current)) {
      setPmiOffsets({});
      setPmiDocument(value => value + 1);
      setPmiView('ISO');
    }
  }, [source, sourceName]);

  useEffect(() => {
    let current = true;
    void runtime.restart().then(async () => {
      if (!current) return;
      // A declared analysis belongs to the FEA compiler. Only plain parts need a CAD build.
      if (pendingArea.current==='FEA' && onShowcase) {
        const study = await runtime.draftFea(source).catch(()=>null);
        if (!current) return;
        if (study && !study.generated) {
          setStandaloneStudy(true);
          setBusy(null);
          return;
        }
      }
      await submitBuild(source, sourceName, sourceRevisionRef.current);
      const schema = await runtime.schema(); if (current) setSemanticSchema(schema);
    }).catch(error => { if (current) { setDiagnostics([toDiagnostic(error, 'HELIOS-WORKER')]); setBusy(null); } });
    return () => { current = false; void runtime.dispose(); };
  }, []);
  useEffect(() => { if (buildStarted === null) return; const timer = setInterval(() => setElapsedSeconds((performance.now() - buildStarted) / 1000), 250); return () => clearInterval(timer); }, [buildStarted]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (fea || quality || (cam?.open && cam.revision === sourceRevisionRef.current)) return;
      if (learnPage !== null) { if (event.key === 'F1') event.preventDefault(); return; }
      if (event.key === 'F1') { event.preventDefault(); setLearnPage('helios/learning.md'); return; }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); if (!canLeaveGraphFields()) return; if (onSave) void save(); else downloadSource(); }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'p') { event.preventDefault(); if (!pendingAuthoring && canLeaveGraphFields()) setPaletteOpen(true); }
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'b') { event.preventDefault(); shellLayout.setActionBarOpen(open => !open); }
      if (event.key.toLowerCase() === 'f' && !isTyping(event.target)) setViewCommand(`fit-${Date.now()}`);
      // A command's letter runs it, as its button would, outside text fields and dialogs.
      else if (/^[a-z]$/i.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey && !isTyping(event.target) && !paletteOpen && !intelliDraft
          && !(event.target instanceof Element && event.target.closest('dialog'))) {
        const command = shortcutFor(commandsRef.current, event.key, editorMode, gateRef.current);
        if (command) { event.preventDefault(); command.run(); }
      }
      // Esc backs out one step: the finish being picked, then the operation being authored, then the selection.
      // A dialog (IntelliDraft, the palette) owns its own Esc.
      if (event.key === 'Escape' && !isTyping(event.target) && !paletteOpen && !intelliDraft && !event.defaultPrevented
          && !(event.target instanceof Element && event.target.closest('dialog'))) {
        if (finishPick) pickMode.endFinish();
        else if (measuring) { pickMode.endMeasure(); if (keptPicks.current.length) clearPicks(); }
        else if (pendingAuthoring) { setPendingAuthoring(null); setPreviewModel(null); }
        else if (keptPicks.current.length) clearPicks();
      }
      if ((event.ctrlKey || event.metaKey) && !isTyping(event.target) && ['z', 'y'].includes(event.key.toLowerCase())) {
        event.preventDefault(); void runHistory(event.key.toLowerCase() === 'y' || event.shiftKey ? 'redo' : 'undo');
      }
    };
    addEventListener('keydown', onKey); return () => removeEventListener('keydown', onKey);
  }, [source, sourceName, onSave, busy, buildStarted, pendingAuthoring, learnPage, paletteOpen, picks, finishPick, measuring, intelliDraft, editorMode, cam, quality, fea]);

  const save = async () => {
    if (!canLeaveGraphFields()) return;
    if (!onSave) return;
    if (Object.keys(projectDocuments.current).length > 1 || projectRoot.current && projectRoot.current !== sourceName) {
      setSaveState('Cloud save requires a single root document. Use local project checkpoints for this workspace.');
      pushOutput('Cloud save refused: the current server save contract cannot persist all module files. Local checkpoints preserve the project.');
      return;
    }
    const revision = sourceRevisionRef.current;
    setSaveState('Saving…');
    try {
      await onSave(source); savedSources.current[sourceName] = source;
      if (revision === sourceRevisionRef.current) { setSaveState('Saved'); setDirtyFiles(new Set()); }
      else setSaveState('Unsaved');
    }
    catch (error) { setSaveState(error instanceof Error ? error.message : 'Save failed'); }
  };

  const downloadSource = () => {
    if (!canLeaveGraphFields()) return;
    if (Object.keys(projectDocuments.current).length > 1) {
      const documents = { ...projectDocuments.current, [sourceName]: source };
      downloadBlob(new Blob([Uint8Array.from(packProject({ root: projectRoot.current ?? sourceName, documents })).buffer], { type: 'application/zip' }), `${stripExtension(projectRoot.current ?? sourceName)}.helios.zip`);
      savedSources.current = { ...documents }; setDirtyFiles(new Set()); setSaveState('Saved');
      pushOutput('Workspace download started · includes immutable STEP assets and annotation source'); return;
    }
    const filename = initialWorkspace?.draftId && sourceName === initialWorkspace.root && /^untitled-(part|assembly)\.firmament$/i.test(sourceName)
      && workspaceTitle !== 'Untitled part' && workspaceTitle !== 'Untitled assembly'
      ? workspaceTitle.replace(/[/\\:*?"<>|]/g, '_') + '.firmament' : sourceName;
    downloadText(source, filename);
    savedSources.current[sourceName] = source;
    setDirtyFiles(files => { const next = new Set(files); next.delete(sourceName); return next; });
    pushOutput(`Source download started · ${filename} · Reopen with Open design on Home`);
  };

  const select = (entityId: string | null, faceId: string | null = null, selection: SelectionDescription | null = null, options?: { readonly additive: boolean }) => {
    if (!canLeaveGraphFields()) return;
    // Measuring, a click adds the second face or edge; a third starts a new measurement from it.
    if (measuring && selection && !options?.additive) {
      const current = keptPicks.current;
      const same = (p: SelectionDescription) => p.occurrenceId === selection.occurrenceId && p.faceId === selection.faceId;
      if (current.length === 1) { if (current.some(same)) return; options = { additive: true }; }
    }
    if (options?.additive) {
      // Ctrl/Shift-click adds a face or edge, or removes it when already selected; on empty space it keeps the selection.
      if (!selection) return;
      const same = (p: SelectionDescription) => p.occurrenceId === selection.occurrenceId && p.faceId === selection.faceId;
      const current = keptPicks.current;
      const next = current.some(same) ? current.filter(p => !same(p)) : [...current, selection];
      setPicks(next); const first = next[0] ?? null;
      setSelectedEntityId(first?.semanticEntityId ?? null); setSelectedFaceId(first?.faceId ?? null); setSelectedSelection(first);
      return;
    }
    setPicks(selection ? [selection] : []);
    setSelectedEntityId(entityId); setSelectedFaceId(faceId); setSelectedSelection(selection);
    // While picking for a finish, a click on an admitted edge starts it; a refused edge stays selected and says why.
    if (finishPick && selection?.topologyKind === 'Edge' && finishVerdict(finishes.state(finishPick), selection.faceId, finishPick).enabled)
      beginEdgeFinish(finishPick, selection);
  };
  /** Start authoring a finish on one admitted edge, and fetch the sizes it builds at. */
  const beginEdgeFinish = (kind: EdgeFinishKind, edge: SelectionDescription) => {
    const item = palette.find(p => p.id === kind); if (!item) return;
    pickMode.endFinish();
    const id = edge.faceId;
    setEdgeRange({ edge: id, range: null });
    void finishes.range(kind, id).then(
      range => setEdgeRange(r => r?.edge === id ? { edge: id, range } : r),
      (error: unknown) => setEdgeRange(r => r?.edge === id ? { edge: id, range: null, error: error instanceof Error ? error.message : String(error) } : r));
    beginAuthoring({ kind: 'feature', item: { ...item, nameStem: kind === 'fillet' ? 'EdgeFillet' : 'EdgeChamfer' }, edge });
  };
  /** Light the edges that take this finish; picking one starts it. */
  const startFinishPick = (kind: EdgeFinishKind) => {
    if (pendingAuthoring || previewModel || !canLeaveGraphFields()) return;
    // A pick starts clean: an edge left selected would hide the lit edges behind its own buttons.
    clearPicks();
    if (displayMode === 'shaded') setDisplayMode('edges');
    pickMode.startFinish(kind);
    finishes.load(kind);
  };
  const keptPicks = useRef<SelectionDescription[]>([]); keptPicks.current = picks;
  const removePick = (index: number) => { const next = picks.filter((_, i) => i !== index), first = next[0] ?? null;
    setPicks(next); setSelectedEntityId(first?.semanticEntityId ?? null); setSelectedFaceId(first?.faceId ?? null); setSelectedSelection(first); };
  const clearPicks = () => select(null);
  const chooseSelectionMode = (mode: PickFilter) => {
    if (pendingAuthoring || previewModel || selectionMode === mode && !finishPick && !measuring || !canLeaveGraphFields()) return;
    clearPicks();
    pickMode.choose(mode);
    if (mode !== 'face' && displayMode === 'shaded') setDisplayMode('edges');
  };
  // Label commands also resolve faces by selector without a preceding viewport pick.
  useEffect(() => {
    if (editorMode !== 'label' || !model?.displayMeshDeferred) return;
    let live = true;
    void model.ensureDisplayMesh().then(() => {
      if (live) setModel(snapshotSession(model));
    }).catch(error => { if (live) setDiagnostics([toDiagnostic(error, 'HELIOS-WORKER')]); });
    return () => { live = false; };
  }, [editorMode, model]);
  /** Selects the faces a PMI record targets, in order. */
  const selectBySelectors = (selectors: readonly string[]) => {
    if (!model || !canLeaveGraphFields()) return;
    const next: SelectionDescription[] = [];
    for (const selector of selectors)
      for (const occurrence of model.mesh.occurrences) {
        const definition = model.mesh.definitions.find(d => d.id === (occurrence.definitionId ?? occurrence.id));
        const range = definition?.ranges.find(r => r.selector === selector);
        const edge = range ? undefined : definition?.edges?.find(e => e.selector === selector);
        if (definition && edge) {
          const described = model.describeEdgeSelection(definition.id, edge.edgeId, occurrence.id);
          if (described) { next.push(described); break; }
        }
        if (!definition || !range) continue;
        const described = model.describeSelection(definition.id, range.startTriangle, occurrence.id);
        if (described) { next.push(described); break; }
      }
    const first = next[0] ?? null;
    setPicks(next); setSelectedEntityId(first?.semanticEntityId ?? null); setSelectedFaceId(first?.faceId ?? null); setSelectedSelection(first);
  };
  const selectionMeasurement = useSelectionMeasurement(previewModel ? null : model, picks);
  // Every face of a picked hole lights up: the hole is what is selected, even when its STEP split it into halves.
  const extraSelections = useMemo(() => {
    const extra = picks.slice(1).map(p => ({ occurrenceId: p.occurrenceId, topologyId: p.faceId }));
    const cylinders = picks.some(p => p.surfaceKind === 'Cylinder') && model ? allFaces(model.mesh).filter(f => f.surfaceKind === 'Cylinder') : [];
    const holes = recognizedHoles(outline);
    for (const pick of picks) {
      const face = pick.surfaceKind === 'Cylinder' && pick.selector && model ? findFace(model.mesh, pick.selector, pick.occurrenceId) : null;
      if (!face) continue;
      for (const selector of holeFaceSelectors(face, holes, cylinders.filter(c => c.occurrenceId === pick.occurrenceId))) {
        const sibling = cylinders.find(c => c.selector === selector && c.occurrenceId === pick.occurrenceId);
        if (sibling && sibling.faceId !== pick.faceId && !extra.some(e => e.topologyId === sibling.faceId)) extra.push({ occurrenceId: pick.occurrenceId, topologyId: sibling.faceId });
      }
    }
    return extra;
  }, [picks, model, outline]);
  useEffect(() => {
    let current = true;
    setFieldProjection(null);
    if (model && selectedEntityId) void runtime.describeConstruct(selectedEntityId)
      .then(result => { if (current) setFieldProjection(result); })
      .catch(() => { if (current) setFieldProjection(null); });
    return () => { current = false; };
  }, [model, selectedEntityId]);
  // A locally opened design may start in Source with the action bar hidden.
  // Discover template controls there too, without switching views on the author.
  useEffect(() => {
    // ShapeKit owns a Partdown part; the Firmament compiler has nothing to say about its source.
    if (isPartdown(sourceName)) { setOutline(null); setOutlineError(null); return; }
    let current = true;
    const timer = setTimeout(() => {
      void runtime.outline(source, sourceName, String(sourceRevision))
        .then(result => { if (current) { setOutline(result); setOutlineError(null); } })
        .catch(error => { if (current) setOutlineError(error instanceof Error ? error.message : String(error)); });
    }, 200);
    return () => { current = false; clearTimeout(timer); };
  }, [source, sourceName, sourceRevision]);
  // Reopen the draft over an existing Profile. Ask fresh if the debounced outline is still pending.
  // Opens over the document's Profiles (any part, not only drafts made here), or a new draft without one.
  const openIntelliDraft = async (node: string | null = null) => {
    if (!canLeaveGraphFields()) return;
    if (busy || buildStarted !== null) return;
    setPendingAuthoring(null);
    const revision = sourceRevision, text = source;
    const nodes = await runtime.outline(text, sourceName, String(revision)).then(o => o.nodes).catch(() => outline?.nodes ?? []);
    setIntelliDraft({ revision, source: nodes.some(n => n.kind === 'Profile') ? text : undefined, node });
  };
  openIntelliDraftRef.current = node => void openIntelliDraft(node ?? null);
  const newIntelliDraft = () => { if (canLeaveGraphFields() && !busy && buildStarted === null) { setPendingAuthoring(null); setIntelliDraft({ revision: sourceRevision }); } };
  // A part made or reshaped in IntelliDraft is framed once its new geometry arrives.
  const fitOnNextModel = useRef(false);
  useEffect(() => { if (fitOnNextModel.current && model) { fitOnNextModel.current = false; setViewCommand(`fit-${Date.now()}`); } }, [model?.revision]); // eslint-disable-line react-hooks/exhaustive-deps
  // The bottom dock stays a status strip until a build reports an error; then it opens on its own once.
  const errorCount = shownDiagnostics.filter(item => item.severity === 'error').length;
  const openedForErrors = useRef(0);
  useEffect(() => {
    if (errorCount > openedForErrors.current && !shellLayout.bottomOpen) shellLayout.setBottomOpen(true);
    openedForErrors.current = errorCount;
  }, [errorCount]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { try { localStorage.setItem('helios-editor-mode', editorMode); } catch { /* per-viewer convenience only */ } }, [editorMode]);
  // Geometry or tree selection highlights the unit, and row, that declares it. A selection the
  // graph itself made is not echoed back: the entity found for a container is often a child.
  const graphPickedEntity = useRef<string | null>(null);
  useEffect(() => {
    if (selectedEntityId && graphPickedEntity.current === selectedEntityId) return;
    graphPickedEntity.current = null;
    const graph = partGraph;
    const entity = selectedEntityId ? model?.entity(selectedEntityId) : undefined;
    if (!graph || !entity?.source || entity.source.source !== sourceName) return;
    const unitId = unitAtSpan(graph, entity.source.start, entity.source.length);
    if (!unitId) return;
    const node = nodeAtSpan(graph, entity.source.start, entity.source.length);
    const rowId = node && node.id !== unitId && node.parentId === unitId ? node.id : null;
    setGraphSelection(value => value?.unitId === unitId && value.rowId === rowId ? value : { unitId, rowId });
  }, [selectedEntityId, model, partGraph, sourceName]);
  const entityForSpan = (start: number, length: number) => {
    const end = start + length;
    const inside = (model?.tree.nodes ?? []).filter(node => node.source?.source === sourceName && node.source.start >= start && node.source.start + node.source.length <= end);
    if (inside.length) return inside.sort((a, b) => (b.source?.length ?? 0) - (a.source?.length ?? 0))[0];
    return (model?.tree.nodes ?? []).filter(node => node.source?.source === sourceName && node.source.start <= start && end <= node.source.start + node.source.length)
      .sort((a, b) => (a.source?.length ?? Infinity) - (b.source?.length ?? Infinity))[0];
  };
  const selectFromGraph = useCallback((unitId: string, row: GraphRow | null, graph: PartGraph) => {
    if (!canLeaveGraphFields()) return;
    setGraphSelection({ unitId, rowId: row?.id ?? null });
    const unit = graph.units.find(item => item.id === unitId);
    if (unit?.category === 'external') return;
    const span = row?.span ?? unit?.span;
    const entity = span ? entityForSpan(span.start, span.length) : undefined;
    graphPickedEntity.current = entity?.id ?? null;
    if (entity) select(entity.id);
  }, [model, sourceName]);
  const openFromGraph = useCallback((unitId: string, row: GraphRow | null, graph: PartGraph) => {
    if (!canLeaveGraphFields()) return;
    const unit = graph.units.find(item => item.id === unitId);
    if (unit?.category === 'external') { if (unit.document in projectDocuments.current) switchFile(unit.document); return; }
    const node = graph.nodes.get(row?.id ?? unitId);
    if (node && ['Profile', 'Rect2', 'Circle2', 'Slot2', 'RoundedRect2'].includes(node.kind)) {
      openIntelliDraftRef.current(node.id); return;
    }
    const span = row?.span ?? unit?.span;
    if (!span) return;
    setEditorMode('source');
    navigateSource({ source: sourceName, start: span.start, length: span.length, line: 1, column: 1 });
  }, [sourceName]);
  const selectGraphNode = (id: string) => {
    if (!canLeaveGraphFields()) return;
    const unitId = partGraph?.unitOf.get(id);
    if (!unitId || !partGraph) return;
    setGraphSelection({ unitId, rowId: id === unitId ? null : id });
    const node = partGraph.nodes.get(id);
    const part = assemblyGraph?.parts.find(p => p.id === id);
    const occurrence = part && model?.mesh.occurrences.find(o => o.path === (part.kind === 'ground' ? assemblyGraph!.root.name : `${assemblyGraph!.root.name}.${part.name}`));
    const entity = occurrence ? model?.entity(occurrence.semanticEntityId) : node ? entityForSpan(node.span.start, node.span.length) : undefined;
    graphPickedEntity.current = entity?.id ?? null;
    if (entity) select(entity.id);
  };
  // Every graph edit, value or structural, is one transaction: apply the replacement (Monaco keeps
  // it in undo history), build at once, commit when it builds, otherwise keep a revertible draft.
  const applyGraphChange = (change: { start: number; length: number; before: string; replacement: string; next: string },
    meta: { nodeId: string; field: string | null; label: string; warnings?: readonly string[] }) => {
    const chained = graphEdit && graphEdit.status === 'failed' && graphEdit.revision === sourceRevisionRef.current;
    const base = chained ? graphEdit.base : source;
    const before = sourceRevisionRef.current;
    // A read-only editor (mid-build) refuses the replacement; then the source is set directly.
    if (!sourcePanel.current?.replace({ source: sourceName, start: change.start, length: change.length, line: 1, column: 1 }, change.before, change.replacement)
        || sourceRevisionRef.current === before) editSource(change.next);
    const revision = sourceRevisionRef.current;
    setGraphEdit({ ...meta, warnings: meta.warnings ?? [], status: 'building', revision, base });
    pushOutput(meta.label);
    for (const warning of meta.warnings ?? []) pushOutput(`Warning · ${warning}`);
    void submitBuild(change.next, sourceName, revision).then(ok => {
      if (sourceRevisionRef.current !== revision) return;
      setGraphEdit(value => value && value.revision === revision ? { ...value, status: ok ? 'built' : 'failed' } : value);
      pushOutput(ok ? 'Committed · the model is updated' : 'Draft · the build failed, the last good model stays');
    });
  };
  const commitGraphField = (node: OutlineNode, field: OutlineField, text: string): string | null => {
    if (busy === 'Exporting' || busy === 'Worker failed') return 'Wait for the current operation to finish.';
    const splice = spliceField(source, field, text);
    if ('error' in splice) return splice.error;
    applyGraphChange({ start: splice.start, length: splice.length, before: splice.before, replacement: splice.after, next: splice.source },
      { nodeId: node.id, field: field.name, label: `${node.name ? `${node.name}.` : ''}${field.name}: ${splice.before} → ${splice.after}` });
    return null;
  };
  // Selection that waits for the outline of the edited source (a renamed or new declaration).
  const pendingGraphSelection = useRef<string | null>(null);
  useEffect(() => {
    const id = pendingGraphSelection.current;
    if (!id || !partGraph || outline?.revision !== String(sourceRevision)) return;
    const unitId = partGraph.unitOf.get(id);
    if (!unitId) return;
    pendingGraphSelection.current = null;
    setGraphSelection({ unitId, rowId: id === unitId ? null : id });
  }, [partGraph, sourceRevision, outline]);
  const structuralEdit = async (operations: readonly LanguageEditOperation[],
    meta: { nodeId: string; label: string; select?: string | null; checkLabel?: boolean }): Promise<string | null> => {
    if (busy === 'Exporting' || busy === 'Worker failed' || busy === 'Checking label') return 'Wait for the current operation to finish.';
    const original = source, revision = sourceRevisionRef.current;
    if (meta.checkLabel) {
      if (busy || buildStarted !== null || displayRevision !== revision) return 'Build the current source before labeling.';
      if (outline?.document !== sourceName || outline.revision !== String(revision)) return 'Wait for the labels to finish updating and try again.';
      setBusy('Checking label');
    }
    let result;
    try {
      result = await runtime.edit(original, operations, sourceName, String(revision));
      if (meta.checkLabel && result.changed && sourceRevisionRef.current === revision) {
        const root = projectRoot.current ?? sourceName;
        const documents = { ...projectDocuments.current, [sourceName]: result.text };
        const candidate = await runtime.preview(documents[root]!, root, revision, documents);
        try {
          if (!candidate.model || candidate.diagnostics.some(item => item.severity === 'error'))
            return labelRefusal(candidate.diagnostics);
        } finally {
          await candidate.model?.dispose();
        }
      }
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    } finally {
      if (meta.checkLabel) setBusy(value => value === 'Checking label' ? null : value);
    }
    if (sourceRevisionRef.current !== revision) return 'The source changed while the edit was prepared. Try again.';
    if (!result.changed) return null;
    const { start, length, replacement } = result.edit;
    const target = meta.select === undefined ? result.nodes.at(-1) ?? meta.nodeId : meta.select;
    if (target) pendingGraphSelection.current = target;
    applyGraphChange({ start, length, before: original.slice(start, start + length), replacement, next: result.text },
      { nodeId: result.nodes.at(-1) ?? meta.nodeId, field: null, label: meta.label, warnings: result.warnings });
    return null;
  };
  const siblingsOf = (node: OutlineNode) => (outline?.nodes ?? []).filter(item => item.parentId === node.parentId).sort((a, b) => a.order - b.order);
  const graphActions = {
    onApplyFields: (node: OutlineNode, values: readonly { field: string; value: string }[]) =>
      structuralEdit(values.map(value => ({ kind: 'setField' as const, node: node.id, ...value })),
        { nodeId: node.id, label: `Updated ${node.name ?? node.kind}: ${values.map(v => v.field).join(', ')}`, select: node.id }),
    onAddField: (node: OutlineNode, field: string, value: string) =>
      structuralEdit([{ kind: 'setField', node: node.id, field, value }], { nodeId: node.id, label: `Added ${field}: ${value} to ${node.name ?? node.kind}` }),
    onRemoveField: (node: OutlineNode, field: OutlineField) =>
      structuralEdit([{ kind: 'removeField', node: node.id, field: field.name }], { nodeId: node.id, label: `Removed ${field.name} from ${node.name ?? node.kind}` }),
    onRename: (node: OutlineNode, name: string) =>
      structuralEdit([{ kind: 'renameDeclaration', node: node.id, name }], { nodeId: node.id, label: `Renamed ${node.name} to ${name}` }),
    onDelete: (node: OutlineNode) =>
      structuralEdit([{ kind: 'removeDeclaration', node: node.id }], { nodeId: node.parentId ?? node.id, label: `Deleted ${node.name ?? node.kind}`, select: node.parentId }),
    onMove: (node: OutlineNode, direction: -1 | 1) => {
      const siblings = siblingsOf(node);
      const index = siblings.findIndex(item => item.id === node.id);
      const operation: LanguageEditOperation = direction < 0
        ? (index <= 1 ? { kind: 'moveDeclaration', node: node.id, first: true } : { kind: 'moveDeclaration', node: node.id, after: siblings[index - 2].id })
        : { kind: 'moveDeclaration', node: node.id, after: siblings[index + 1].id };
      return structuralEdit([operation], { nodeId: node.id, label: `Moved ${node.name ?? node.kind} ${direction < 0 ? 'up' : 'down'}` });
    },
    // A dimension becomes a named parameter declared at the top of its part; the field then uses the name.
    onPromote: async (node: OutlineNode, field: OutlineField, axis: number | null, name: string) => {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return `${name || 'That'} is not a name: use letters, digits and _, starting with a letter.`;
      if (outline?.nodes.some(item => item.name === name)) return `${name} is already used in this file.`;
      const editor = editorFor(field);
      const value = axis === null ? field.text : editor.kind === 'vector' && editor.parts[axis]?.kind === 'quantity' ? formatQuantity((editor.parts[axis] as { value: Quantity }).value) : null;
      const declaration = value ? parameterSource(name, value) : null;
      if (!value || !declaration) return 'Only a number with a unit can become a parameter.';
      const next = axis === null || editor.kind !== 'vector' ? name : vectorText(editor.parts.map((part, i) => i === axis ? { kind: 'name' as const, name } : part), editor.pointType);
      const parent = bodyParent(outline, node.id);
      if (!parent) return 'There is no Model to hold the parameter.';
      return structuralEdit([{ kind: 'insertDeclaration', parent, first: true, source: declaration }, { kind: 'setField', node: node.id, field: field.name, value: next }],
        { nodeId: node.id, label: `${node.name ?? node.kind}.${field.name}${axis === null ? '' : ` ${'XYZW'[axis]}`} is now the parameter ${name} = ${value}`, select: node.id });
    },
    onExtract: (node: OutlineNode, name: string, parameters: readonly string[]) =>
      structuralEdit([{ kind: 'extractFeature', node: node.id, name, parameters }], { nodeId: node.id, label: `${node.name ?? node.kind} is now the reusable Feature ${name}` }),
  };
  const parameterActions = {
    onAdd: (name: string, value: string) => {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return Promise.resolve(`${name} is not a name: use letters, digits and _, starting with a letter.`);
      if (outline?.nodes.some(item => item.name === name)) return Promise.resolve(`${name} is already used in this file.`);
      const parent = bodyParent(outline, inspectedId);
      if (!parent) return Promise.resolve('There is no Model to hold the parameter.');
      // A plain number with a unit gets its type; an expression (`Thickness * 2`) is declared untyped.
      const declaration = parameterSource(name, value) ?? `Static ${name} = ${value}`;
      return structuralEdit([{ kind: 'insertDeclaration', parent, first: true, source: declaration }], { nodeId: parent, label: `Added the parameter ${name} = ${value}`, select: null });
    },
  };
  // The document's own Features, placed like any palette feature with their defaults written out.
  const documentFeatures = (): PaletteItem[] => (outline?.nodes ?? []).filter(node => node.kind === 'Feature' && node.name && node.parentId === null).map(node => ({
    id: `feature:${node.id}`, label: node.name!, category: 'Your features', placement: 'feature' as const, nameStem: node.name!,
    description: (node.signature ?? []).map(p => `${p.name}: ${p.type}${p.default ? ` = ${p.default}` : ''}`).join(', ') || 'No parameters',
    source: `${node.name}(${(node.signature ?? []).map(p => `${p.name}: ${p.default ?? startingValue(p.type)}`).join(', ')})`,
  }));
  const [sideTab, setSideTab] = useState<'selection' | 'parameters'>('selection');
  useEffect(() => { if (graphSelection) setSideTab('selection'); }, [graphSelection]);
  // Field names the language service knows for the inspected declaration (completion inside its body).
  const [completion, setCompletion] = useState<{ nodeId: string; fields: readonly LanguageField[] } | null>(null);
  const inspectedId = graphSelection ? (graphSelection.rowId && partGraph?.nodes.has(graphSelection.rowId) ? graphSelection.rowId : graphSelection.unitId) : null;
  useEffect(() => {
    const node = outlineNode(outline, inspectedId);
    if (!node || editorMode !== 'graph') return;
    const from = node.nameSpan ? node.nameSpan.start + node.nameSpan.length : node.span.start;
    const open = source.indexOf('{', from);
    if (open < 0 || open >= node.span.start + node.span.length) { setCompletion({ nodeId: node.id, fields: [] }); return; }
    let current = true;
    void runtime.complete(source, open + 1, sourceName, String(sourceRevision))
      .then(result => { if (current) setCompletion({ nodeId: node.id, fields: result.fields }); })
      .catch(() => { if (current) setCompletion({ nodeId: node.id, fields: [] }); });
    return () => { current = false; };
  }, [inspectedId, outline, editorMode]);
  // The kernel's catalog of things to add; every item is proven to build.
  const [palette, setPalette] = useState<readonly PaletteItem[]>([]);
  useEffect(() => {
    if ((editorMode !== 'graph' && !model?.mesh.importedAsset && !shellLayout.actionBarOpen) || palette.length) return;
    void runtime.palette().then(result => setPalette(result.items)).catch(() => { /* the canvas works without a palette */ });
  }, [editorMode, model?.mesh.importedAsset, shellLayout.actionBarOpen]);
  // The Assembly view of the canvas: the chosen assembly's parts and joints.
  const [pickedAssembly, setPickedAssembly] = useState<string | null>(null);
  // A sampled Motion pose shown in the viewport; null shows the model as built.
  const [pose, setPose] = useState<MotionPose | null>(null);
  const [sequenceOpen, setSequenceOpen] = useState(false);
  const assemblies = useMemo(() => assembliesOf(outline), [outline]);
  const assemblyGraph = useMemo(() => outline && assemblies.length ? buildAssemblyGraph(outline, pickedAssembly) : null, [outline, assemblies, pickedAssembly]);
  const jointKinds = useMemo(() => {
    // Mechanical joints only: the schema's Interface kinds whose context is an Assembly (Stitch belongs to Garments).
    const kinds = (semanticSchema?.constructs ?? []).filter(c => c.context?.includes('Assembly')).map(c => /^Interface<(\w+)>$/.exec(c.name)?.[1]).filter((k): k is string => !!k);
    return kinds.length ? [...new Set(kinds)] : ['Fixed', 'Revolute', 'Prismatic'];
  }, [semanticSchema]);
  const assemblyView = (): AssemblyView | null => !assemblyGraph ? null : {
    assemblies, graph: assemblyGraph, selectedAssembly: assemblyGraph.assembly.id, selectedId: inspectedId,
    authoring: busy || buildStarted !== null || pendingAuthoring || pendingGraphFields ? null : {
      kinds: jointKinds,
      onCreateMate: () => beginAuthoring({ kind: 'mate' }),
      onJoin: (kind: string, a: AssemblyEnd, b: AssemblyEnd) => {
        beginAuthoring({ kind: 'mate' }, { kind, a, b });
      },
    },
    onPickAssembly: id => { if (canLeaveGraphFields()) setPickedAssembly(id); },
    onSelect: id => selectGraphNode(id),
    onOpenSource: id => { if (!canLeaveGraphFields()) return; const node = outline?.nodes.find(n => n.id === id); if (node) { setEditorMode('source'); navigateSource({ source: sourceName, start: node.span.start, length: node.span.length, line: 1, column: 1 }); } },
  };
  // One gate for every command surface: the action bar, the graph inspector, the canvas popover, the palette and the
  // selection actions all ask it why something cannot run, and say so in the same words.
  const outlineCurrent = outline?.document === sourceName && outline.revision === String(sourceRevision);
  const gate: WorkspaceGate = {
    busy, building: buildStarted !== null, authoring: !!pendingAuthoring || !!previewModel, fieldsPending: pendingGraphFields,
    modelCurrent: !!model && displayRevision === sourceRevision, outlineCurrent,
  };
  const modeling: readonly Need[] = ['calm', 'fields', 'idle', 'outline'];
  const target = featureTarget(outline, inspectedId);
  const targetBody = 'body' in target ? target.body : null;
  const step = outline?.nodes.find(n => n.kind === 'InlineStep');
  const asset = model?.mesh.importedAsset;
  const stepHoles = step && asset?.holes;
  const pickingStepGeometry = (selectionMode === 'face' || selectionMode === 'edge') &&
    !!(asset?.sections?.length || asset?.finishes?.length || asset?.circularRims?.length);
  function editStepPattern(pattern: import('@aetheris/cad').StepHolePattern) {
    if (step && asset) beginAuthoring({ kind: 'holePattern', target: {
      pattern, entity: pattern.entity, node: step, assetPath: asset.path,
      tolerance: asset.importTolerance ?? .001,
    } });
  }
  function editStepFinish(finish: import('@aetheris/cad').StepFinish | import('@aetheris/cad').StepCircularRim,
    initial?: 'Fillet' | 'Chamfer') {
    if (step && asset) beginAuthoring({ kind: 'finishEdit', target: {
      finish, initial, entity: finish.entity, node: step, assetPath: asset.path,
      tolerance: asset.importTolerance ?? .001,
    } });
  }
  function beginSection(section: import('@aetheris/cad').StepPrism, pattern?: import('@aetheris/cad').StepSectionPattern) {
    if (step && asset) beginAuthoring({ kind: 'prism', target: {
      section, pattern, entity: section.entity, node: step, assetPath: asset.path,
      tolerance: asset.importTolerance ?? .001,
    } });
  }
  function beginStepHole(hole?: import('@aetheris/cad').StepHole, remove = false, tool = 'hole') {
    const item = palette.find(p => p.id === tool);
    if (!item || !step || !asset || !model) return;
    let entry = selectedSelection?.support ? selectedSelection : null;
    if (hole) {
      // Recognition orders the caps by coordinate. A drill may have been
      // authored from the low cap, so recover its actual support for re-edits.
      const authored = hole.feature && outline?.nodes.find(n => n.kind === 'Hole' && n.name === hole?.feature);
      const on = authored && authored.fields.find(f => f.name.toLowerCase() === 'on')?.text;
      const cap = on && /\.face\("(#\d+)"\)$/i.exec(on)?.[1] || '#' + hole.entry;
      entry = null;
      for (const def of model.mesh.definitions) {
        const range = def.ranges.find(r => r.selector?.endsWith('("' + cap + '")'));
        if (range) { entry = model.describeSelection(def.id, range.startTriangle); break; }
      }
      if (entry?.support && authored) {
        const { origin } = entry.support;
        const axis = hole.axis;
        hole = { ...hole, entry: Number(cap.slice(1)), center: hole.center.map((v, i) => i === axis ? origin[i] : v) };
      }
    }
    beginAuthoring({ kind: 'feature', item, stepHole: { node: step, asset, hole, entry, remove } });
  }
  const authoredBodyProblem = 'reason' in target ? target.reason
    : targetBody?.kind === 'InlineStep' ? 'This feature requires an authored body. Pick a STEP edge or face to finish it.' : null;
  const canPickFinish = !!targetBody && !!model?.mesh.definitions.some(definition =>
    definition.edges?.some(edge => edge.edgeFinish?.body === targetBody.name));
  const selectedJoint = assemblyGraph?.joints.find(j => j.id === inspectedId);
  // The Label workbench's bar is the records the current selection can take, as the Label panel offers them.
  const labelGroup = (record: string): HeliosCommand['group'] => record === 'Datum' ? 'datum' : record === 'Note' ? 'note'
    : ['HoleDiameter', 'HoleCallout', 'Distance', 'Dimension', 'Location', 'Recognize', 'Reference'].includes(record) ? 'size' : 'tolerance';
  const commands: HeliosCommand[] = [
    ...palette.filter(item => HOLE_TOOLS.includes(item.id)).map((item): HeliosCommand => ({
      id: item.id, label: item.id === 'hole' ? 'Add hole…' : `${item.label}…`, short: BAR_SHORT[item.id], detail: item.description, group: 'feature',
      surfaces: BAR_HOLES.includes(item.id) ? ['bar', 'node', 'palette'] : ['node', 'palette'], needs: modeling, reason: stepHoles ? null : authoredBodyProblem,
      shortcut: item.id === 'hole' ? 'h' : undefined,
      run: () => stepHoles ? beginStepHole(undefined, false, item.id) : beginAuthoring({ kind: 'feature', item }),
    })),
    { id: 'pocket', label: 'Pocket…', short: 'Pocket', detail: 'Cut a finite recess from a circle, rectangle or authored Profile.', group: 'feature',
      surfaces: ['bar', 'node', 'graph', 'palette'], needs: modeling, run: () => beginAuthoring({ kind: 'pocket' }) },
    { id: 'extrude', label: 'Extrude…', short: 'Extrude', detail: 'Turn a Profile into a body, or edit its extrusion.', group: 'feature',
      surfaces: ['bar', 'node', 'graph', 'palette'], needs: modeling, shortcut: 'e',
      reason: outline?.nodes.some(n => n.kind === 'Profile') ? null : 'Start a sketch-based part first.', run: () => beginAuthoring({ kind: 'extrude' }) },
    { id: 'pattern-editor', label: 'Patterns…', short: 'Patterns', detail: 'Edit keyed layouts, equation laws and mapped recipes.', group: 'feature',
      surfaces: ['bar', 'node', 'graph', 'palette'], needs: modeling, run: () => beginAuthoring({ kind: 'patternEditor' }) },
    { id: 'pattern', label: 'Grid seed hole…', detail: 'Repeat a seed hole in a keyed rectangular grid.', group: 'feature',
      surfaces: ['node', 'graph', 'palette'], needs: modeling,
      reason: outline?.nodes.some(n => n.kind === 'Hole') ? null : 'Add a hole first.', run: () => beginAuthoring({ kind: 'pattern' }) },
    { id: 'base', label: 'Replace base…', detail: 'Choose a different base and preview existing features.', group: 'feature',
      surfaces: ['node', 'graph', 'palette'], needs: modeling, run: () => beginAuthoring({ kind: 'base' }) },
    ...(['fillet', 'chamfer'] as const).map((kind): HeliosCommand => ({
      id: `pick-${kind}`, label: kind === 'fillet' ? 'Fillet an edge…' : 'Chamfer an edge…', short: kind === 'fillet' ? 'Fillet edge' : 'Chamfer edge', group: 'finish',
      detail: `Light the edges that take a ${kind}, then click one to size it.`, surfaces: ['bar', 'node', 'palette'],
      needs: [...modeling, 'built'], pressed: finishPick === kind, shortcut: kind === 'fillet' ? 'r' : 'c',
      reason: canPickFinish ? null : authoredBodyProblem ?? (targetBody ? `No edge of ${targetBody.name ?? 'this body'} takes a single-edge ${kind} yet.` : 'Select an authored body with edges to finish.'),
      run: () => startFinishPick(kind),
    })),
    ...palette.filter(item => item.id === 'fillet' || item.id === 'chamfer').sort((a, b) => a.id === 'fillet' ? -1 : b.id === 'fillet' ? 1 : 0).map((item): HeliosCommand => ({
      id: `rim-${item.id}`, label: item.id === 'chamfer' ? 'Chamfer face rim…' : 'Fillet face rim…', short: item.id === 'chamfer' ? 'Chamfer rim' : 'Fillet rim', detail: item.description, group: 'finish',
      surfaces: ['bar', 'node', 'palette'], needs: modeling, reason: authoredBodyProblem, run: () => beginAuthoring({ kind: 'feature', item }),
    })),
    { id: 'label', label: 'Label…', short: 'Label', detail: 'Datums, sizes, tolerances and notes on the selected faces.', group: 'label',
      surfaces: ['bar', 'palette'], needs: ['calm', 'fields'], reason: editorMode === 'label' ? 'Labeling is open in the editor.' : null, shortcut: 'l',
      run: () => setEditorMode('label') },
    { id: 'new-mate', label: 'New mate…', short: 'Mate', detail: 'Join two parts of the assembly.', group: 'assembly', surfaces: assemblyGraph ? ['bar', 'palette'] : ['palette'],
      needs: modeling, reason: assemblyGraph ? null : 'Open an assembly first.', run: () => beginAuthoring({ kind: 'mate' }) },
    { id: 'placement', label: 'Place component…', short: 'Place', detail: 'Edit translation and rotation relative to the parent.', group: 'assembly',
      surfaces: assemblyGraph ? ['bar', 'node', 'graph', 'palette'] : ['node', 'graph', 'palette'], needs: modeling, reason: assemblyGraph ? null : 'Open an assembly first.',
      run: () => beginAuthoring({ kind: 'placement' }) },
    { id: 'mate', label: 'Edit mate…', detail: 'Edit frame endpoints while retaining the mate name, contract and options.', group: 'assembly',
      surfaces: ['node', 'graph', 'palette'], needs: modeling, reason: selectedJoint?.a && selectedJoint.b ? null : 'Select a mate first.',
      run: () => { if (selectedJoint?.a && selectedJoint.b) beginAuthoring({ kind: 'mate' }, { kind: selectedJoint.kind, a: selectedJoint.a, b: selectedJoint.b, existing: selectedJoint.id }); } },
    // Only what this selection can take: the panel lists the rest with their reasons.
    ...labelOffer.filter(offer => !offer.disabled).map((offer): HeliosCommand => ({
      id: `label:${offer.id}`, label: offer.title, group: labelGroup(offer.record), surfaces: ['bar'], workbenches: ['label'],
      needs: ['idle'], reason: offer.disabled, pressed: offer.chosen, icon: labelGroup(offer.record), run: () => setLabelChoice({ id: offer.id, nonce: Date.now() }),
    })),
    { id: 'sketch', label: 'New IntelliDraft part…', short: 'Sketch', detail: 'Draw a 2D profile, trace it and extrude it.', group: 'draft',
      surfaces: ['bar', 'graph', 'palette'], needs: ['fields', 'idle'], shortcut: 'k', run: newIntelliDraft },
    { id: 'measure', label: 'Measure', short: 'Measure', detail: 'Click two faces or edges: distance, angle or diameter between them.', group: 'inspect',
      surfaces: ['bar', 'palette'], workbenches: ['graph', 'source', 'label'], needs: ['built'], pressed: measuring, shortcut: 'm',
      reason: pendingAuthoring ? 'Finish or cancel the operation in progress first.' : null,
      run: () => {
        if (measuring) { pickMode.endMeasure(); return; }
        if (!canLeaveGraphFields()) return;
        clearPicks(); pickMode.startMeasure();
      } },
  ];
  const commandsRef = useRef(commands); commandsRef.current = commands;
  const gateRef = useRef(gate); gateRef.current = gate;
  const graphAuthoring = () => {
    if (blocked(gate, modeling) || !outline) return null;
    return {
      actions: offered(commands, 'graph').map(command => ({ id: command.id, label: command.label, description: command.detail ?? '',
        reason: commandUnavailable(command, gate) ?? undefined, run: command.run })),
      palette: [...documentFeatures(), ...palette],
      featureTarget: targetBody ? { body: targetBody.name ?? targetBody.id } : 'reason' in target ? target : { reason: '' },
      unavailable: (item: PaletteItem) => HOLE_TOOLS.includes(item.id) && stepHoles ? null : targetBody?.kind === 'InlineStep' && item.placement === 'feature'
        ? (item.id === 'fillet' || item.id === 'chamfer' ? 'Pick a STEP edge or face in the viewport to start a finish.'
          : 'This feature requires an authored body.')
        : item.requiresEmptyModel ? null : paletteUnavailable(item, outline, inspectedId),
      onInsert: (item: PaletteItem) => {
        if (HOLE_TOOLS.includes(item.id) && stepHoles) { beginStepHole(undefined, false, item.id); return; }
        if (item.placement === 'feature') { beginAuthoring({ kind: 'feature', item }); return; }
        if (item.requiresEmptyModel) { beginAuthoring({ kind: 'base', baseId: item.id }); return; }
        const operation = paletteOperation(item, outline, inspectedId);
        if ('reason' in operation) { pushOutput(operation.reason); return; }
        const where = operation.kind === 'insertFeature' && targetBody ? ` on ${targetBody.name}` : '';
        void structuralEdit([operation], { nodeId: inspectedId ?? '', label: `Added ${item.label} ${'name' in operation ? operation.name ?? '' : ''}${where}` })
          .then(refused => { if (refused) pushOutput(`Add refused · ${refused}`); });
      },
      onReorder: (operation: LanguageEditOperation, label: string) => {
        void structuralEdit([operation], { nodeId: 'node' in operation ? operation.node ?? '' : '', label })
          .then(refused => { if (refused) pushOutput(`Move refused · ${refused}`); });
      },
    };
  };
  const importedOnly = !!outline?.nodes.some(n => n.kind === 'InlineStep')
    && !outline.nodes.some(n => ['Box', 'Cylinder', 'Extrude', 'Compose', 'Revolve', 'Loft', 'Sweep'].includes(n.kind));
  const importedFinishSupported = supportsImportedFinish(semanticSchema);
  const importedTarget = importedFinishSupported && importedOnly
    ? importedFinishTarget(outline, selectedSelection, model?.mesh.importedAsset?.path) : null;
  const beginImportedFinish = (kind: EdgeFinishKind) => {
    const item = palette.find(candidate => candidate.id === kind);
    if (!item || !importedTarget) return;
    pickMode.endFinish();
    const kindName = kind === 'fillet' ? 'Fillet' : 'Chamfer';
    const target = importedTarget.topology === 'Edge' ? 'SingleEdge' : 'Boundary';
    const size = kind === 'fillet' ? 'Radius' : 'Distance';
    beginAuthoring({ kind: 'feature', importedFinish: importedTarget, item: {
      ...item, nameStem: kindName,
      source: 'EdgeFinish<' + kindName + '> ' + kindName + ' { On: ' + importedTarget.selector
        + ' Target: ' + target + ' ' + size + ': 0.1mm Clearance: 0.1mm }',
    } });
  };
  /** The selected graph node's commands, drawn in its inspector: its body's features and finishes, then what applies to its kind. */
  const contextActions = () => {
    const node = outlineNode(outline, inspectedId);
    const ids = node?.occurrence && ['Part', 'Assembly', 'Subassembly'].includes(node.kind) ? ['placement']
      : node?.kind === 'Mate' || node?.kind === 'Interface' && node.parentId ? ['mate']
      : node && ['Pattern', 'Points', 'Series', 'Linear', 'Stations', 'Function'].includes(node.kind) ? ['pattern-editor']
      : node?.kind === 'Profile' ? ['extrude', 'pocket'] : node?.kind === 'Hole' ? ['pattern']
      : node && ['Box', 'Cylinder', 'Extrude', 'Compose'].includes(node.kind) ? ['base', 'pocket'] : [];
    if (targetBody?.kind === 'InlineStep') {
      const reason = blocked(gate, ['idle', 'outline']);
      return <div className="node-construction-actions">
        <p className="imported-part-note" role="note">{importedFinishSupported ? IMPORTED_PART_NOTE : IMPORTED_FINISH_RUNTIME_NOTE}
          {pickingStepGeometry && !!model?.mesh.annotations?.length && ' Switch to Auto to show annotations again.'}
        </p>
        {stepHoles && <div className="node-feature-actions">
          <button disabled={!!reason} onClick={() => beginStepHole()}>Add through hole…</button>
          {palette.filter(p => HOLE_TOOLS.includes(p.id) && p.id !== 'hole').map(tool =>
            <button key={tool.id} disabled={!!reason} onClick={() => beginStepHole(undefined, false, tool.id)}>{tool.label}…</button>)}
          {asset?.holePatterns?.map(p => <button key={'pattern' + p.entity} disabled={!!reason} onClick={() => editStepPattern(p)}>
            Edit hole pattern · {p.layout === 'Circle' ? p.count + ' on circle' : p.columns + ' × ' + p.rows}
            {' · ' + (p.profile.family === 'Shaft' ? 'Hole' : p.profile.family) + ' Ø' + Number(p.diameter.toFixed(4))}…
          </button>)}
          {asset?.finishes?.map(f => <button key={'finish' + f.entity} disabled={!!reason} onClick={() => editStepFinish(f)}>
            Edit {f.kind.toLowerCase()} · {f.rim ? 'rim' : 'edge'} {Number(f.size.toFixed(6))} mm · #{f.entity}…
          </button>)}
          {asset?.sectionPatterns?.map(p => <button key={'section-pattern' + p.entity} disabled={!!reason}
            onClick={() => beginSection(asset.sections!.find(s => s.entity === p.entity)!, p)}>
            Edit {p.boss ? 'boss' : 'pocket'} pattern · {p.columns} × {p.rows}…
          </button>)}
          {asset?.sections?.map(s => <button key={s.entity} disabled={!!reason} onClick={() => beginSection(s)}>
            Edit {s.boss ? 'boss' : s.profile.kind === 'Slot' ? 'slot' : 'pocket'} · X {Number(s.profile.x.toFixed(4))} · Y {Number(s.profile.y.toFixed(4))}…
          </button>)}
          {stepHoles.map(h => h.recessed && !h.profile
            ? <small key={h.id}>Recessed bore · read-only</small>
            : <button key={h.id} disabled={!!reason} onClick={() => beginStepHole(h)}>
            Edit {h.profile && (h.profile.family === 'Shaft' ? 'blind hole ' : h.profile.family.toLowerCase() + ' ')}Ø{Number(h.diameter.toFixed(4))} · {h.center.map((v, i) => i === h.axis ? '' : 'XYZ'[i] + ' ' + Number(v.toFixed(4))).filter(Boolean).join(' · ')}…
          </button>)}
        </div>}
        {!!asset?.circularRims?.length && <details>
          <summary>Circular rims and hole entries ({asset.circularRims.length})</summary>
          <div className="node-feature-actions">
            {asset.circularRims.map(r => <button key={r.entity} disabled={!!reason} onClick={() => editStepFinish(r)}>
              {r.kind ? 'Edit ' + r.kind.toLowerCase() : 'Finish'} · {r.hole ? 'hole entry' : 'outer circle'} Ø{Number(r.diameter.toFixed(4))}
              {' · ' + [r.x, r.y, r.z].map((v, i) => 'XYZ'[i] + ' ' + Number(v.toFixed(4))).join(' · ')}…
            </button>)}
          </div>
        </details>}
        {importedFinishSupported && <div className="node-feature-actions">
          <button disabled={!!reason} title={reason ?? undefined} onClick={() => chooseSelectionMode('edge')}>Pick edge…</button>
          <button disabled={!!reason} title={reason ?? undefined} onClick={() => chooseSelectionMode('face')}>Pick face rim…</button>
        </div>}
      </div>;
    }
    const nodeCommands = offered(commands, 'node');
    const onBody = nodeCommands.filter(command => command.group === 'feature' && HOLE_TOOLS.includes(command.id) || command.group === 'finish')
      .filter(command => !command.id.startsWith('pick-') || canPickFinish);
    return <div className="node-construction-actions">{!outlineCurrent && <small role="status">Updating graph controls…</small>}
      {targetBody && <div className="node-feature-actions" aria-label={`Features on ${targetBody.name}`}>
        <small>On {targetBody.name}</small>
        {onBody.map(command => <CommandButton key={command.id} command={command} gate={gate} />)}
      </div>}
      {nodeCommands.filter(command => ids.includes(command.id)).map(command => <CommandButton key={command.id} command={command} gate={gate} />)}</div>;
  };
  // A picked hole wall made by a keyed Pattern: the reference a Firmament Selection can name (`mounts.left`), and the
  // Selection already naming it. Asked of the language service once per pick and revision.
  const [keyedHole, setKeyedHole] = useState<{ entity: string; reference: string; patternNode: string; revision: number } | null>(null);
  const [selectionNameDraft, setSelectionNameDraft] = useState('');
  const pickedHole = picks.length === 1 && isHolePick(picks[0]) ? picks[0] : null;
  useEffect(() => {
    if (!pickedHole || !outlineCurrent) { setKeyedHole(null); return; }
    let current = true;
    const revision = sourceRevision, entity = pickedHole.semanticEntityId;
    void runtime.patterns(source, sourceName, String(revision)).then(projection => {
      if (!current) return;
      const found = findKeyedHole(projection, entity);
      setKeyedHole(found ? { entity, ...found, revision } : null);
      if (found) setSelectionNameDraft(freshSelectionName(source, found.reference));
    }).catch(() => { if (current) setKeyedHole(null); });
    return () => { current = false; };
  }, [pickedHole?.semanticEntityId, pickedHole?.faceId, outlineCurrent, sourceRevision]); // eslint-disable-line react-hooks/exhaustive-deps
  const keyedSelection = keyedHole && keyedHole.revision === sourceRevision && pickedHole?.semanticEntityId === keyedHole.entity
    ? { reference: keyedHole.reference, patternNode: keyedHole.patternNode, name: namedSelection(source, keyedHole.reference) } : null;
  // A hole a Pattern made has no declaration of its own: its source is the Pattern that made it.
  const patternSource = (() => {
    const span = keyedSelection && !selectedSelection?.source ? outline?.nodes.find(node => node.id === keyedSelection.patternNode)?.span : undefined;
    if (!span) return null;
    const before = source.slice(0, span.start).split('\n');
    return { source: sourceName, line: before.length, column: before.at(-1)!.length + 1, start: span.start, length: span.length };
  })();
  const nameKeyedSelection = () => {
    if (!keyedSelection) return;
    const name = selectionNameDraft.trim();
    if (!/^[A-Za-z_]\w*$/.test(name)) { pushOutput(`Name refused · ${name || 'An empty name'} is not a name: use letters, digits and _.`); return; }
    if (new RegExp(`\\b${name}\\b`).test(source)) { pushOutput(`Name refused · ${name} is already used in this file.`); return; }
    // Declared in the Model right after the body that makes the hole, before anything that uses it.
    const host = outline?.nodes.find(node => node.id === keyedSelection.patternNode)?.parentId ?? null;
    const parent = bodyParent(outline, host);
    if (!parent) { pushOutput('Name refused · there is no Model to hold the Selection.'); return; }
    const after = host && outline?.nodes.some(node => node.id === host && node.parentId === parent) ? host : undefined;
    void structuralEdit([{ kind: 'insertDeclaration', parent, ...(after ? { after } : {}), source: `Selection ${name} = ${keyedSelection.reference}` }],
      { nodeId: parent, label: `Named the hole ${keyedSelection.reference} as the Selection ${name}`, select: null })
      .then(refused => { if (refused) pushOutput(`Name refused · ${refused}`); });
  };
  // A named keyed hole's entry round is offered only when a trial build of it succeeds, as a picked edge's finish is.
  const keyedHost = keyedSelection ? outline?.nodes.find(node => node.id === outline.nodes.find(n => n.id === keyedSelection.patternNode)?.parentId)?.name ?? null : null;
  const entryTarget = keyedSelection?.name ? `${keyedSelection.name}.Entry` : null;
  useEffect(() => {
    if (keyedHost && entryTarget && outlineCurrent && !previewModel) selectionFinishes.load('fillet', keyedHost, entryTarget);
  }, [keyedHost, entryTarget, outlineCurrent, !!previewModel, selectionFinishes.load]); // eslint-disable-line react-hooks/exhaustive-deps
  const entryVerdict = keyedHost && entryTarget && keyedSelection?.name
    ? selectionFinishVerdict(selectionFinishes.state('fillet', keyedHost, entryTarget), 'fillet', `the entry of ${keyedSelection.name}`) : null;
  const roundKeyedEntry = () => {
    const item = palette.find(candidate => candidate.id === 'fillet');
    if (!item || !keyedSelection?.name || !keyedHost || !entryTarget || !entryVerdict?.enabled) return;
    setEdgeRange({ edge: entryTarget, range: null });
    void selectionFinishes.range('fillet', keyedHost, entryTarget).then(
      range => setEdgeRange(r => r?.edge === entryTarget ? { edge: entryTarget, range } : r),
      (error: unknown) => setEdgeRange(r => r?.edge === entryTarget ? { edge: entryTarget, range: null, error: error instanceof Error ? error.message : String(error) } : r));
    beginAuthoring({ kind: 'feature', selection: { name: keyedSelection.name, reference: keyedSelection.reference }, item: { ...item, nameStem: 'EntryRound',
      source: `EdgeFinish<Fillet> EntryRound { target: ${keyedSelection.name}.Entry; radius: 0.5mm }` } });
  };
  // While a hole waits for its face, the faces that take one are tinted.
  const stocks = outline?.nodes.filter(n => ['Box', 'Cylinder', 'Extrude', 'Compose', 'InlineStep', 'Sphere', 'Polyhedron', 'Ellipsoid'].includes(n.kind));
  const roundStock = stocks?.length === 1 && stocks[0].kind === 'Cylinder';
  const action = pendingAuthoring?.action;
  const patternFaces = useMemo(() => {
    const view = (previewModel ?? model)?.mesh.importedAsset;
    if (action?.kind === 'holePattern') {
      const group = view?.holePatterns?.find(p => p.entity === action.target.entity);
      return new Set(group?.faces.map(id => 'face:' + id));
    }
    if (action?.kind === 'prism' && action.target.pattern) {
      const members = action.target.pattern.members;
      return new Set(view?.sections?.filter(s => members.includes(s.entity)).flatMap(s =>
        [s.cap,...s.walls].map(id => 'face:' + id)));
    }
    return null;
  }, [action, previewModel, model]);
  const holeCandidates = useMemo(() => !placingHole || placementGuide || previewModel || !model ? null
    : new Set(model.mesh.definitions.flatMap(definition => (definition.ranges ?? []).filter(range => range.support).map(range => String(range.faceId)))),
  [placingHole, !!placementGuide, !!previewModel, model]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The step the operation in progress waits for, in the viewport where it is done. */
  const stepPrompt = () => {
    if (measuring && !pendingAuthoring) return picks.length === 0 ? 'Click a face or edge to measure from · Esc ends measuring'
      : picks.length === 1 ? 'Click a second face or edge to measure to · Esc ends measuring'
      : 'Click another face or edge to start a new measurement · Esc ends measuring';
    if (!pendingAuthoring || previewModel && !placingHole) return null;
    if (stepEdit) return stepEdit.remove ? null : stepEdit.hole ? 'Click or drag on the entry plane, or enter the new center and diameter.' : 'Click a flat face to locate the hole. Its opening starts on the selected side.';
    if (placingHole && roundStock) return 'Bore from the top · Adjust the diameter and center in the panel · Esc cancels';
    if (placingHole) return placementGuide
      ? 'Drag the gold ring to move the hole, or type its center in the panel. Apply when the preview is ready · Esc cancels'
      : holeCandidates?.size ? 'Click a tinted face to place the hole · Esc cancels'
      : 'Choose the face and center in the panel; no face of this body takes a hole by clicking · Esc cancels';
    if (pendingAuthoring.action.kind === 'feature' && (pendingAuthoring.action.edge || pendingAuthoring.action.importedFinish || pendingAuthoring.action.selection))
      return 'Set the size in the panel; the gold preview follows · Esc cancels';
    return null;
  };
  /** What applies to the viewport selection: a hole on a picked face, a finish on a picked edge or imported rim, or the
   * finish being picked. Drawn in one place, at the action bar's edge of the viewport. */
  const selectionActions = () => {
    if (measuring && !pendingAuthoring) return <div className="edge-feature-actions" role="group" aria-label="Measuring">
      <button onClick={() => pickMode.endMeasure()}>Done</button>
    </div>;
    if (editorMode === 'label' || pendingAuthoring) return null;
    if (importedOnly && selectedSelection) {
      const label = selectedSelection.topologyKind === 'Edge' ? 'edge' : 'face rim';
      const pattern = label !== 'edge' && asset?.holePatterns?.find(p => p.faces.some(id => selectedSelection.faceId === 'face:' + id));
      const bore = label !== 'edge' && stepHoles?.find(h => h.faces.some(id => selectedSelection.faceId === 'face:' + id));
      const ring = asset?.circularRims?.find(r => label === 'edge'
        ? r.edges.some(id => selectedSelection.faceId === 'edge:' + id)
        : r.faces.some(id => selectedSelection.faceId === 'face:' + id));
      const finish = label !== 'edge' && asset?.finishes?.find(f => f.faces.some(id => selectedSelection.faceId === 'face:' + id));
      const section = label !== 'edge' && asset?.sections?.find(s =>
        [s.cap, ...s.walls].some(id => selectedSelection.faceId === 'face:' + id));
      const group = section && asset?.sectionPatterns?.find(p => p.members.includes(section.entity));
      const offset = label !== 'edge' && asset?.offsets?.find(o => selectedSelection.faceId === 'face:' + o.face);
      const guide = offset ? offset.guide : undefined;
      const holeBlocked = picks.length !== 1 || !!blocked(gate, ['fields', 'idle', 'built', 'outline']);
      if (finish) return <div className="edge-feature-actions" role="group" aria-label="Selected finish">
        <button disabled={holeBlocked} onClick={() => editStepFinish(finish)}>Edit {finish.kind.toLowerCase()}…</button>
        <small>{finish.rim ? 'Complete rim · ' + finish.faces.length + ' faces' : 'One straight edge'} · {Number(finish.size.toFixed(6))} mm</small>
      </div>;
      const reason = !importedFinishSupported ? IMPORTED_FINISH_RUNTIME_NOTE
        : picks.length !== 1 ? 'Click one edge or face without Ctrl or Shift.'
        : blocked(gate, ['fields', 'idle', 'built', 'outline'])
          ?? (!importedTarget ? 'Pick an original STEP edge or face. To resize an existing finish, select it in Graph.' : null);
      return <div className="edge-feature-actions" role="group" aria-label={label === 'edge' ? 'Selected edge actions' : 'Selected face rim actions'}>
        {pattern && <button disabled={holeBlocked} onClick={() => editStepPattern(pattern)}>Edit pattern · {pattern.count} holes…</button>}
        {bore && (bore.recessed && !bore.profile ? <small>Recessed bore · read-only. Choose a plain through hole.</small> : <>
          <button disabled={holeBlocked} onClick={() => beginStepHole(bore)}>Edit hole…</button>
          <button disabled={holeBlocked} onClick={() => beginStepHole(bore, true)}>Remove hole…</button>
        </>)}
        {section && group && <button disabled={holeBlocked} onClick={() => beginSection(section,group)}>
          Edit pattern · {group.members.length} {section.boss ? 'bosses' : 'pockets'}…
        </button>}
        {section && <button disabled={holeBlocked} onClick={() => beginSection(section)}>
          Edit {section.boss ? 'boss' : section.profile.kind === 'Slot' ? 'slot' : 'pocket'}…
        </button>}
        {step && asset && !section && !bore && (guide && offset
          ? <button disabled={holeBlocked} onClick={() => beginAuthoring({ kind: 'offset', target: {
              guide, entity: offset.entity, node: step, assetPath: asset.path,
              rim: previewRim(model?.mesh.definitions.find(d => d.id === selectedSelection.definitionId), selectedSelection.faceId),
            } })}>Move face…</button>
          : selectedSelection.support && importedTarget && <button disabled={holeBlocked} onClick={() => beginAuthoring({ kind: 'faceOffset', target: {
              entity: Number(importedTarget.entity.slice(1)), node: step, assetPath: asset.path } })}>Move face…</button>)}
        {stepHoles && !bore && selectedSelection.support && <button disabled={!!reason} onClick={() => beginStepHole()}>Drill here…</button>}
        {ring ? <>
          <small>{ring.hole ? 'Hole entry' : 'Outer circle'} · Ø{Number(ring.diameter.toFixed(4))} mm</small>
          {ring.kind ? <button disabled={holeBlocked} onClick={() => editStepFinish(ring)}>Edit {ring.kind.toLowerCase()}…</button> :
            (['Fillet','Chamfer'] as const).map(type => <button key={type} disabled={holeBlocked} onClick={() => editStepFinish(ring, type)}>
              {type} {ring.hole ? 'hole entry' : 'circular rim'}</button>)}
        </> : <>
        {importedTarget && <small className="selected-edge-kind">STEP {label} {importedTarget.entity}</small>}
        {(['fillet', 'chamfer'] as const).map(kind => <button key={kind} disabled={!!reason || !palette.some(item => item.id === kind)}
          onClick={() => beginImportedFinish(kind)}>
          {kind === 'fillet' ? 'Fillet selected ' : 'Chamfer selected '}{label}</button>)}
        {reason && <small className="edge-finish-notes">{reason}</small>}
        </>}
      </div>;
    }
    if (keyedSelection) {
      const reason = blocked(gate, [...modeling, 'built']);
      const entryNote = !reason && keyedSelection.name ? entryVerdict?.note ?? null : null;
      return <div className="edge-feature-actions" role="group" aria-label="Selected hole actions">
        <small className="selected-edge-kind">Hole {keyedSelection.reference}{keyedSelection.name ? ` · Selection ${keyedSelection.name}` : ''}</small>
        {keyedSelection.name
          ? <button disabled={!!reason || !entryVerdict?.enabled || !palette.some(item => item.id === 'fillet')} title={reason ?? entryNote ?? `Round the entry of ${keyedSelection.name}`} onClick={roundKeyedEntry}>Round hole entry…</button>
          : <form className="selection-name" onSubmit={event => { event.preventDefault(); nameKeyedSelection(); }}>
              <input aria-label="Selection name" value={selectionNameDraft} spellCheck={false} onChange={event => setSelectionNameDraft(event.target.value)} />
              <button type="submit" disabled={!!reason} title={reason ?? `Declare Selection ${selectionNameDraft} = ${keyedSelection.reference}; finishes and labels can then follow it`}>Name selection</button>
            </form>}
        <button disabled={!!blocked(gate, ['calm', 'fields'])} title="Open Label with this hole selected and its diameter chosen"
          onClick={() => { if (!canLeaveGraphFields()) return; setEditorMode('label'); setLabelChoice({ id: 'diameter', nonce: Date.now() }); }}>Label diameter…</button>
        {(reason ?? entryNote) && <small className="edge-finish-notes">{reason ?? entryNote}</small>}
      </div>;
    }
    if (finishPick && selectedSelection?.topologyKind !== 'Edge')
      return <div className="edge-feature-actions" role="group" aria-label="Edge finish picking">
        <small role="status">{finishSummary(finishPick, finishes.state(finishPick))}</small>
        <button onClick={() => pickMode.endFinish()}>Done</button>
      </div>;
    if (picks.length === 1 && selectedSelection?.topologyKind === 'Face' && (selectedSelection.support || roundStock)) {
      const reason = blocked(gate, [...modeling, 'built']) ?? (palette.some(p => p.id === 'hole') ? null : 'Holes are not available in this runtime.');
      return <button className="face-feature-action" disabled={!!reason} title={reason ?? (roundStock ? 'Drill from the top of the cylinder' : 'Place a hole on this face')} onClick={() => {
        const item = palette.find(p => p.id === 'hole'); if (item) beginAuthoring({ kind: 'feature', item });
      }}>{roundStock ? 'Add bore from top' : 'Add hole on selected face'}</button>;
    }
    if (selectedSelection?.topologyKind !== 'Edge') return null;
    const edge = selectedSelection.edgeFinish;
    const quickReference = labelActions(picks, [], [], outline).actions.find(a => a.record === 'Reference' && !a.disabled);
    const unavailable = picks.length !== 1 ? 'Click one edge without Ctrl or Shift to replace the selection.'
      : blocked(gate, ['fields', 'idle', 'built', 'outline']) ?? '';
    // Each button follows the runtime's trial build of that finish on this edge, so a lit button builds.
    const verdicts = (['fillet', 'chamfer'] as const).map(kind => ({ kind, ...finishVerdict(finishes.state(kind), selectedSelection.faceId, kind) }));
    const notes = unavailable ? [unavailable] : edge
      ? finishNotes({ fillet: finishes.state('fillet'), chamfer: finishes.state('chamfer') }, selectedSelection.faceId, finishPick)
      : [edgeSelectionHelp(selectedSelection)].filter(Boolean);
    return <div className="edge-feature-actions" role="group" aria-label="Selected edge actions">
      {edge && picks.length === 1 && <small className="selected-edge-kind">{edge.label}</small>}
      {verdicts.map(({ kind, enabled }) => {
        const item = palette.find(p => p.id === kind);
        return <button key={kind} disabled={!!unavailable || !edge || !item || !enabled}
          onClick={() => beginEdgeFinish(kind, selectedSelection)}>
          {kind === 'fillet' ? 'Fillet selected edge' : 'Chamfer selected edge'}</button>;
      })}
      {!finishPick && quickReference && <button disabled={!!unavailable} title="Show this size in parentheses. It is measured from the model and is not a requirement."
        onClick={() => { const values = { name: uniqueName(quickReference.nameStem, outline) };
          void structuralEdit(actionOperations(outline, quickReference, values), { nodeId: '', label: `Labeled ${quickReference.title}`, select: null, checkLabel: true })
            .then(failure => { if (failure) pushOutput(failure); }); }}>
        {quickReference.title}</button>}
      {finishPick && <button onClick={() => pickMode.endFinish()}>Done</button>}
      {notes.length > 0 && <small className="edge-finish-notes">{notes.map(note => <span key={note}>{note}</span>)}</small>}
    </div>;
  };
  const revertGraphEdit = () => {
    if (!graphEdit) return;
    const base = graphEdit.base;
    setGraphEdit(null);
    const before = sourceRevisionRef.current;
    if (!sourcePanel.current?.replace({ source: sourceName, start: 0, length: source.length, line: 1, column: 1 }, source, base)
        || before === sourceRevisionRef.current) editSource(base);
    pushOutput('Reverted the draft');
    // A failed setSource also changed the live SDK session. Restore that authority,
    // not just the displayed snapshot, before permitting exports or the next edit.
    void submitBuild(base, sourceName, sourceRevisionRef.current);
  };
  const inspectorProps = () => {
    const unit = graphSelection && partGraph?.units.find(item => item.id === graphSelection.unitId);
    const rowId = graphSelection?.rowId ?? null;
    const nodeId = rowId && partGraph?.nodes.has(rowId) ? rowId : graphSelection?.unitId;
    const node = unit && unit.category !== 'external' ? outlineNode(outline, nodeId) : null;
    const focusField = rowId && unit && !partGraph?.nodes.has(rowId) && rowId.startsWith(`${unit.id}#`) ? rowId.slice(unit.id.length + 1) : null;
    const problems = node ? shownDiagnostics.filter(item => item.source?.source === sourceName
      && item.source.start >= node.span.start && item.source.start <= node.span.start + node.span.length) : [];
    const edit = graphEdit && graphEdit.revision === sourceRevision ? graphEdit : null;
    return {
      node, revision: sourceRevision, nodes: partGraph?.nodes ?? new Map<string, OutlineNode>(), focusField, problems, buildProblems: shownDiagnostics, edit,
      completion: completion && node && completion.nodeId === node.id ? completion.fields : [],
      external: unit?.category === 'external' ? { title: unit.title, document: unit.document } : null,
      schema: semanticSchema?.constructs.find(item => item.id === node?.schemaId) ?? null,
      readOnly: busy === 'Worker failed' ? 'The build worker stopped. Restart it from the status bar to edit.'
        : busy || buildStarted !== null ? 'Building…'
        : outline?.document !== sourceName || outline.revision !== String(sourceRevision) ? 'Updating graph controls…' : null,
    };
  };
  const rebuildSource = async () => {
    if (!canLeaveGraphFields()) return;
    if (buildStarted !== null || busy === 'Exporting' || busy === 'Rewriting source' || busy === 'Checking label') return;
    await submitBuild(source, sourceName);
  };
  const applyProperty = async (property: EditableProperty, value: UnitValue) => {
    if (busy || source !== model?.source) { setDiagnostics([toDiagnostic(new Error('Rebuild the current source before applying an override.'), 'stale_revision')]); return false; }
    const started = performance.now();
    setBusy('Building');
    try {
      const result = await runtime.setProperty(property.id, value);
      setDiagnostics(result.diagnostics); setModel(snapshotSession(runtime.session()));
      if (result.success) select(runtime.session()?.tree.rootId ?? null);
      return result.success;
    } catch (error) { setDiagnostics([toDiagnostic(error, 'HELIOS-PROPERTY')]); if (isWorkerFailure(error)) setBusy('Worker failed'); return false; }
    finally { setLastTiming({ label: 'Rebuilt in', milliseconds: performance.now() - started }); setBusy(value => value === 'Building' ? null : value); }
  };
  const rewriteField = async (field: FieldProjection, number: number) => {
    if (!model || !fieldProjection || source !== model.source || fieldProjection.semanticId !== selectedEntityId) {
      setDiagnostics([toDiagnostic(new Error('Rebuild the current source before editing a projected field.'), 'stale_revision')]);
      return false;
    }
    const started = performance.now();
    setBusy('Rewriting source');
    try {
      const rewrite = await runtime.rewriteField(source, fieldProjection, field.fieldId,
        { valueKind: field.kind, text: '', number, unit: 'mm' });
      if (!sourcePanel.current?.replace(rewrite.replaced, field.authoredValue ?? '', rewrite.replacement))
        throw new Error('The Monaco document no longer matches the projected source. Rebuild before editing.');
      editSource(rewrite.source);
      const success = await submitBuild(rewrite.source, sourceName, sourceRevisionRef.current);
      if (success) select(selectedEntityId);
      setLastTiming({ label: 'Rebuilt in', milliseconds: performance.now() - started });
      return success;
    } catch (error) { setDiagnostics([toDiagnostic(error, 'HELIOS-FIELD-REWRITE')]); if (isWorkerFailure(error)) setBusy('Worker failed'); return false; }
    finally { setBusy(value => value === 'Rewriting source' ? null : value); }
  };
  const exportSelected = async (formats: readonly ExportFormat[]) => {
    if (busy || buildStarted !== null || !canLeaveGraphFields()) return;
    const started = performance.now();
    const revision = sourceRevisionRef.current;
    if (displayRevision !== revision || buildStarted !== null) {
      if (!await submitBuild(source, sourceName, revision)) return;
    }
    if (revision !== sourceRevisionRef.current) return;
    setBusy('Exporting');
    pushOutput(`Export started · ${formats.join(', ')} · ${projectRoot.current ?? sourceName}`);
    try {
      const files = formats.includes('glb') && Object.keys(pmiOffsets).length
        ? await runtime.exportArtifacts(formats, { pmiOffsets })
        : await runtime.exportArtifacts(formats);
      if (revision !== sourceRevisionRef.current) { pushOutput('Export discarded · source changed while preparing files.'); return; }
      const drawing = drawingCoverage(formats, files);
      if (drawing) {
        const message = drawingSummary(drawing);
        pushOutput([message, ...drawing.missingRequirements].join(' · '));
        setDrawingNotice({ revision, message, reasons: drawing.missingRequirements });
      } else setDrawingNotice(null);
      for (const file of files) {
        downloadBlob(new Blob([Uint8Array.from(file.bytes).buffer], { type: file.mediaType }), file.fileName);
        pushOutput(`Download started · ${file.fileName} · ${file.bytes.length} bytes`);
      }
      setExportOpen(false);
      setLastTiming({ label: 'Export prepared in', milliseconds: performance.now() - started });
    }
    catch (error) { const failure = toDiagnostic(error, 'HELIOS-EXPORT'); exportFailures.current.add(failure); setDiagnostics([failure]); pushOutput(`Export failed · ${error instanceof Error ? error.message : String(error)}`); if (isWorkerFailure(error)) setBusy('Worker failed'); }
    finally { setBusy(value => value === 'Exporting' ? null : value); }
  };
  const newDocument = async (value: string, name: string) => {
    if (!canLeaveGraphFields() || !await draft.leave(true)) return;
    projectRoot.current = null; projectDocuments.current = {}; setProjectFileNames([]);
    setWorkspaceTitle(stripExtension(name));
    void open(value, name);
  };
  const loadSample = (kind: 'part' | 'assembly' | 'new') => {
    const value = kind === 'assembly' ? assemblySource : kind === 'new' ? emptyModelSource : bracketSource;
    const name = kind === 'assembly' ? 'shared-block-assembly.firmament' : kind === 'new' ? 'untitled.firmament' : 'editable-bracket.firmament';
    newDocument(value, name);
  };
  const openDrawing = async (next: { root: string; documents: Record<string, string> }, findings: readonly string[]) => {
    setDrawing(null);
    try {
      if (project && Object.keys(next.documents).length > 1) throw new Error('Cloud projects store one source document. Open the outline from the local workspace, or use it as a dimensioned part.');
      if (!await draft.leave(true)) return;
      projectDocuments.current = next.documents; projectRoot.current = next.root;
      setProjectFileNames(sourceFiles(next.documents)); setWorkspaceTitle(stripExtension(next.root)); setUtilityTab({ kind: 'inspector' });
      await open(next.documents[next.root], next.root);
      if (!findings.length) return;
      for (const finding of findings) pushOutput(finding);
      setDiagnostics(items => [...items, ...findings.map(message => ({ severity: 'warning' as const, code: 'DRAWING', message }))]);
      shellLayout.setBottomOpen(true);
    } catch (error) { setDiagnostics([toDiagnostic(error, 'HELIOS-OPEN')]); }
  };
  const switchFile = (name: string) => {
    if (!canLeaveGraphFields()) return;
    if (busy === 'Checking label') return;
    if (name === sourceName) { sourcePanel.current?.focusAt(); return; }
    setSource(projectDocuments.current[name]); setSourceName(name);
    if (isPartdown(name)) setEditorMode('source');
    setLiveDiagnostics([]);
  };
  const addToProject = async (files: File[]) => {
    if (!files.length || !canLeaveGraphFields() || busy || buildStarted !== null || pendingAuthoring) return;
    try {
      if (project) throw new Error('Cloud projects store one source document. Open this design from the local workspace to add files to it.');
      const root = projectRoot.current ?? sourceName;
      const chosen = Object.fromEntries(Object.entries(await readFiles(files)).map(([name, text]) => [name, isStep(name) ? text : editorSource(text)]));
      const next = addFiles(root, { ...projectDocuments.current, [sourceName]: source }, chosen);
      projectRoot.current = root; projectDocuments.current = next.documents;
      setProjectFileNames(sourceFiles(next.documents));
      const shown = next.declared.length ? root : sourceName;
      if (next.declared.length) setEditorMode('source');
      editSource(next.documents[shown], shown);
      setDirtyFiles(dirty => new Set([...dirty, ...sourceFiles(next.documents).filter(name => next.added.includes(name) || next.replaced.includes(name))]));
      for (const [verb, names] of [['Added', next.added], ['Replaced', next.replaced]] as const) if (names.length) pushOutput(`${verb} ${names.join(', ')}.`);
      if (next.declared.length) pushOutput(`Declared ${next.declared.join(', ')} in ${root}. Name the faces you need there, then place it with <Part Name = ${next.declared[0]}>.`);
      else if (next.added.some(isDxf)) pushOutput(`Use the drawing in a part with Profile Outline = Dxf { file: "${next.added.find(isDxf)!.split('/').pop()}" }.`);
      else if (next.added.some(isStep)) pushOutput(`${root} is a part. Use the STEP file from a .firmasm assembly with Declare, or from here with InlineStep.`);
      await submitBuild(next.documents[root], root);
    } catch (error) { setDiagnostics([toDiagnostic(error, 'HELIOS-ADD')]); }
  };
  const navigateSource = (reference: import('@aetheris/cad').SourceReference) => {
    if (!canLeaveGraphFields()) return;
    setEditorMode('source');
    if (reference.source !== sourceName && reference.source in projectDocuments.current) switchFile(reference.source);
    requestAnimationFrame(() => sourcePanel.current?.focusAt(reference));
  };
  const openExample = async (id: string) => {
    if (!canLeaveGraphFields()) return;
    if (project) { navigate(`/?example=${encodeURIComponent(id)}`); return; }
    if (openingExample || buildStarted !== null) return;
    setOpeningExample(id);
    try {
      const next = await loadShowcase(id);
      if (!await draft.leave(true)) return;
      projectDocuments.current = next.documents; projectRoot.current = next.root;
      setProjectFileNames(Object.keys(next.documents)); setWorkspaceTitle(next.title);
      setExamplesOpen(false);
      setUtilityTab({ kind: 'files' });
      await open(next.documents[next.root], next.root, next.exampleId);
    } catch (error) { setDiagnostics([toDiagnostic(error, 'HELIOS-EXAMPLE')]); }
    finally { setOpeningExample(null); }
  };
  const addBox = () => {
    try { const cursor = sourcePanel.current?.cursor() ?? -1; const result = insertBox(source, cursor < 0 ? source.lastIndexOf('}') : cursor); editSource(result.source); requestAnimationFrame(() => sourcePanel.current?.focusAt({ source: sourceName, start: result.selection, length: 4, line: 1, column: 1 })); }
    catch (error) { setDiagnostics([toDiagnostic(error, 'HELIOS-AUTHOR')]); }
  };
  const referenceFace = () => {
    try {
      if (!selectedSelection?.selector) return;
      const result = appendFaceDatum(source, selectedSelection.selector);
      editSource(result.source);
      requestAnimationFrame(() => sourcePanel.current?.focusAt({ source: sourceName, start: result.selection, length: selectedSelection.selector!.length, line: 1, column: 1 }));
    } catch (error) { setDiagnostics([toDiagnostic(error, 'HELIOS-AUTHOR')]); }
  };
  const referenceHoleWall = () => {
    try {
      if (selectedSelection?.outputRole !== 'HoleWallFace' || !selectedSelection.selector) return;
      const diameterMm = selectedEntityId ? model?.entity(selectedEntityId)?.holeDiameterMm : null;
      if (diameterMm == null) throw new Error('The selected Hole has no compiled shaft diameter.');
      const result = appendHoleWallDiameter(source, selectedSelection.selector, diameterMm);
      editSource(result.source);
      requestAnimationFrame(() => sourcePanel.current?.focusAt({ source: sourceName, start: result.selection, length: selectedSelection.selector!.length, line: 1, column: 1 }));
    } catch (error) { setDiagnostics([toDiagnostic(error, 'HELIOS-AUTHOR')]); }
  };
  const goToSource = () => { const entity = selectedEntityId ? model?.entity(selectedEntityId) : undefined; if (entity?.source) navigateSource(entity.source); };
  const onSourceCursor = (offset: number) => {
    const candidates = model?.tree.nodes.filter(node => node.source && node.source.source === sourceName && offset >= node.source.start && offset <= node.source.start + node.source.length) ?? [];
    const closest = candidates.sort((a, b) => (a.source?.length ?? Infinity) - (b.source?.length ?? Infinity))[0];
    if (closest && (closest.id !== selectedEntityId || selectedFaceId)) select(closest.id);
  };
  const documentControlsBlocked = pendingGraphFields || !!pendingAuthoring || importingStep;
  const documentControlsHint = pendingAuthoring ? 'Apply or cancel the current preview first.'
    : pendingGraphFields ? (dimensionsOpen ? 'Apply or cancel your dimension changes first.' : 'Apply or discard the graph field edits first.') : undefined;

  // Only the gallery job links the shop library to this root and exported model.
  const linkedJob = camPreset && !model?.mesh.importedAsset && partName === camPreset.model && sourceName === camPreset.target.split('/').at(-1) + '.firmament';
  async function generateSetup() {
    if (generating) return;
    setGenerating(true);
    setCamError('');
    try {
      const proposal = await runtime.proposeCnc(source);
      if (!camHelp.current?.open || sourceRevisionRef.current !== sourceRevision) return;
      camHelp.current.close();
      setCam({ preset: generatedSetup(proposal), revision: sourceRevision, sourceName, open: true });
    } catch (error) {
      setCamError(error instanceof Error ? error.message : 'Could not derive a setup. Check the part and try again.');
    } finally { setGenerating(false); }
  }
  function openSetupDialog() {
    setCamError('');
    setShowSetup(true);
    camHelp.current?.showModal();
  }
  async function replacePlate(file:File, previous:PlateSession['previous'], initial:PlateSession['initial']) {
    checkImportSize([file]);
    if (!isStep(file.name) || project) throw Error('Choose one local .step or .stp plate.');
    const text=await file.text();
    const next=importedProject(file.name,text,await stepTextSha256(text));
    const stepPath=Object.keys(projectDocuments.current).find(isStep);
    if(stepPath){
      const step=projectDocuments.current[stepPath];
      const original=importedProject(stepPath,step,await stepTextSha256(step));
      if (original.documents[original.root].trim()!==source.trim() &&
          !window.confirm('Start a new design from this STEP? Save any edits first. Existing PMI and edits will not transfer.')) return;
    }
    if (sourceRevisionRef.current!==sourceRevision || !await draft.leave(true)) return;
    projectDocuments.current=next.documents;
    projectRoot.current=next.root;
    setProjectFileNames(sourceFiles(next.documents));
    setWorkspaceTitle(stripExtension(next.root));
    setUtilityTab({kind:'inspector'});
    await open(next.documents[next.root],next.root);
    setPlateSession({revision:sourceRevisionRef.current,open:true,previous,initial});
  }
  const camAction: PaletteCommand = {
    id: 'cam', label: 'CAM',
    detail: linkedJob ? 'Prepare and verify the ' + camPreset.title.toLowerCase() + ' CNC job' : model?.mesh.importedAsset ? 'Generate vise jaws and an inspection nest for a drilled STEP plate' : 'Generate a +Z milling setup from this part',
    unavailable: documentControlsHint ?? (!gate.modelCurrent || busy || buildStarted !== null || importingStep ? 'Finish building the current part first.' : null),
    run: () => {
      setExportOpen(false);
      if (model?.mesh.importedAsset && Object.keys(projectDocuments.current).filter(isStep).length===1) {
        setPlateSession(plateSession?.revision===sourceRevision ? {...plateSession,open:true} : {revision:sourceRevision,open:true});
      } else if (cam?.revision === sourceRevision && cam.sourceName === sourceName) {
        setCam({ ...cam, open: true });
      } else if (linkedJob) {
        setCam({ preset: camPreset, revision: sourceRevision, sourceName, open: true,
          settings: cam?.sourceName === sourceName && cam.preset.id === camPreset.id ? cam.settings : undefined });
      } else openSetupDialog();
    },
  };
  const feaAction: PaletteCommand = {
    id: 'fea', label: 'FEA', detail: 'Solve linear elastic stress and displacement',
    unavailable: documentControlsHint ?? (busy || buildStarted !== null || importingStep ? 'Wait for the current build.' : null),
    run: () => { setExportOpen(false); setFeaRevision(sourceRevision); setFea(true); },
  };
  const qualityAction: PaletteCommand = {
    id: 'quality', label: 'Quality', detail: 'First article inspection, readings, evidence, crossed Gage R&R and process capability',
    unavailable: camAction.unavailable,
    run: () => { setExportOpen(false); setQuality(snapshot()); },
  };
  // The project file is text beside the design. Changing it never rebuilds the model.
  const planDocuments = () => ({ ...projectDocuments.current, [sourceName]: source });
  const planFile = Object.keys(planDocuments()).find(isPlanFile) ?? planFileFor(projectRoot.current ?? sourceName);
  const writePlan = (text: string) => {
    if (planFile === sourceName) { editSource(text); return; }
    projectRoot.current ??= sourceName;
    projectDocuments.current = { ...planDocuments(), [planFile]: text };
    setProjectFileNames(sourceFiles(projectDocuments.current)); setSaveState('Unsaved');
    setDirtyFiles(files => { const next = new Set(files); if (text === savedSources.current[planFile]) next.delete(planFile); else next.add(planFile); return next; });
    setPlanEdit(edit => edit + 1);
  };
  const projectAction: PaletteCommand = {
    id: 'project', label: 'Project', detail: 'Deliverables, who owes them, revisions sent and the emails behind them',
    unavailable: documentControlsHint ?? (project ? 'A project plan needs the local workspace. Cloud projects hold one source file.' : null),
    run: () => { setExportOpen(false); setPlanOpen(true); },
  };
  // Consume a home-page request only once, after the initial build has settled.
  const launchArea = useEffectEvent((area:DesignArea) => {
    const command = area === 'Project' ? projectAction : area === 'CAM' ? camAction : area === 'FEA' ? feaAction : qualityAction;
    if (!command.unavailable) command.run();
  });
  useEffect(() => {
    // The plan is readable long before the model is built.
    if (pendingArea.current === 'Design' || pendingArea.current !== 'Project' && (busy || buildStarted !== null)) return;
    const area = pendingArea.current;
    pendingArea.current = 'Design';
    launchArea(area);
  }, [busy, buildStarted]);
  const paletteCommands: PaletteCommand[] = [
    projectAction, camAction, feaAction, qualityAction,
    { id: 'learn', label: 'Learn Firmament', detail: 'Tutorials and full language reference · F1', run: () => setLearnPage('helios/learning.md') },
    { id: 'new-sketch', label: 'New IntelliDraft part', detail: 'Draw a profile, trace it and extrude it', run: newIntelliDraft },
    { id: 'edit-sketch', label: 'Edit profile in IntelliDraft', detail: "Edit this part's Profile dimensions and construction", run: () => void openIntelliDraft() },
    { id: 'insert-box', label: 'Insert Box', detail: 'Insert a 30 × 20 × 10 mm Box inside Model', run: addBox },
    ...(['Helix', 'Loft'] as const).flatMap(kind => {
      const entry = semanticSchema?.constructs.find(item => item.id === kind)?.entry;
      return entry ? [{ id: `new-${kind.toLowerCase()}`, label: `New ${kind} model`, detail: `Open the Aetheris ${kind} entry template`, run: () => newDocument(entry, `${kind.toLowerCase()}.firmament`) }] : [];
    }),
    { id: 'rebuild', label: 'Rebuild model', detail: 'Ctrl+Enter', run: () => void rebuildSource() },
    { id: 'format', label: 'Format document', detail: 'Shift+Alt+F · Aetheris formatter', run: () => { setEditorMode('source'); void sourcePanel.current?.formatDocument(); } },
    ...(model ? [{ id: 'export', label: 'Export model…', run: () => setExportOpen(true) }] : []),
    { id: 'save', label: 'Save', detail: onSave ? 'Save project source' : 'Download Firmament source', run: () => onSave ? void save() : downloadSource() },
    { id: 'open', label: 'Open file', run: () => fileInput.current?.click() },
    { id: 'new', label: 'New Firmament file', detail: 'Start a new single-file model', run: () => loadSample('new') },
    { id: 'assembly', label: 'Open assembly example', run: () => loadSample('assembly') },
    { id: 'source', label: 'Go to source', run: goToSource },
    ...(['front', 'top', 'bottom', 'right', 'iso', 'fit', 'fitselection'] as const).map(view => ({ id: view, label: `${view === 'iso' ? 'Isometric' : view === 'fitselection' ? 'Fit selection' : view[0].toUpperCase() + view.slice(1)} view`, run: () => view === 'fit' || view === 'fitselection' ? setViewCommand(`${view}-${Date.now()}`) : namedView(view) })),
    { id: 'compare', label: 'Compare revisions…', detail: 'What changed between two STEP files, or between a STEP file and this part', run: () => setComparing({ after: model ? { name: partName, project: { root: projectRoot.current ?? sourceName, documents: { ...projectDocuments.current, [sourceName]: source } } } : undefined }) },
    { id: 'action-bar', label: shellLayout.actionBarOpen ? 'Hide modeling commands' : 'Show modeling commands', detail: 'The action bar under the viewport · Ctrl+Shift+B', run: () => shellLayout.setActionBarOpen(open => !open) },
    ...offered(commands, 'palette').map(command => ({ id: command.id, label: command.label, detail: command.detail, unavailable: commandUnavailable(command, gate), run: command.run })),
  ];

  const authoringPanel = pendingAuthoring && outline ? <AuthoringPanel pending={pendingAuthoring} source={source} sourceName={sourceName} outline={outline} palette={palette} schema={semanticSchema}
              runtime={runtime} assembly={assemblyGraph} jointKinds={jointKinds} selection={selectedSelection} placementRef={placementActions} onPlacementGuide={setPlacementGuide} onOffset={setOffsetControl}
              edgeRange={edgeRange}
              documents={projectDocuments.current} root={projectRoot.current ?? sourceName} onCancel={() => setPendingAuthoring(null)}
              onPreview={setPreviewModel} onSketch={newIntelliDraft}
              onInspect={id => { setPendingAuthoring(null); selectGraphNode(id); }}
              onApply={(result, label) => {
                if (pendingAuthoring.revision !== sourceRevisionRef.current) { pushOutput('Source changed; prepare the edit again.'); setPendingAuthoring(null); return; }
                setPendingAuthoring(null); setPreviewModel(null);
                if (!result.changed) { const target = featureTarget(outline, pendingAuthoring.node); if ('body' in target) selectGraphNode(target.body.id); return; }
                pendingGraphSelection.current = result.nodes.at(-1) ?? pendingAuthoring.node;
                applyGraphChange({ ...result.edit, before: source.slice(result.edit.start, result.edit.start + result.edit.length), next: result.text },
                  { nodeId: result.nodes.at(-1) ?? pendingAuthoring.node ?? '', field: null, label, warnings: result.warnings });
              }} /> : null;

  return <div className={`helios-app${project ? ' cloud-mode' : ''}`}>
    <header className="topbar">
      <button className="brand" disabled={documentControlsBlocked} title={documentControlsHint} onClick={async () => {
        if (project) navigate('/');
        else if (!onShowcase) setExamplesOpen(true);
        else if (await draft.leave()) onShowcase();
      }} aria-label="Aetheris Helios home"><KnotLogo /><div><small title={buildStamp || undefined}>{claudeEdition ? 'AETHERIS NIGHTLY' : 'AETHERIS'}</small><strong>HELIOS</strong></div></button>
      <div className="workspace-identity"><strong title={partName}>{partName}</strong><small title={project ? sourceName : sourceName + ' · ' + draft.status}>
        {project ? sourceName + ' · Saved project' : draft.status === 'Local workspace' ? sourceName + ' · Local workspace' : draft.status + ' · ' + sourceName}
      </small></div>
      {draft.failed && dirtyFiles.size > 0 && <div role="alert" className="draft-failure">Local storage unavailable. Download your design before leaving.
        <button onClick={downloadSource}>Download a copy</button>
      </div>}
      <nav className="workspace-tabs" aria-label="Workspace">
        <button aria-label="Undo" title="Undo · Ctrl+Z" disabled={!historyState.undo || !!busy || documentControlsBlocked} onClick={() => void runHistory('undo')}>↶</button>
        <button aria-label="Redo" title="Redo · Ctrl+Shift+Z" disabled={!historyState.redo || !!busy || documentControlsBlocked} onClick={() => void runHistory('redo')}>↷</button>
        <button disabled={documentControlsBlocked} title={documentControlsHint} onClick={() => setExamplesOpen(true)}>Examples</button>
        <button disabled={documentControlsBlocked} title={documentControlsHint} onClick={() => fileInput.current?.click()}>Open file</button>
        {importingStep
          ? <button onClick={() => stepImport.current?.abort()} aria-label="Cancel STEP import">Cancel STEP import</button>
          : <button disabled={documentControlsBlocked || !!busy} title={documentControlsHint ?? (exchange.formats?'STEP, '+exchange.formats:'Open a STEP part or assembly')} onClick={() => fileInput.current?.click()}>{exchange.formats?'Import CAD':'Import STEP'}</button>}
        <button disabled={pendingGraphFields} title="Download source, or a portable workspace with all imported assets · Ctrl+S" onClick={() => onSave ? void save() : downloadSource()}>{!onSave && Object.keys(projectDocuments.current).length > 1 ? 'Save workspace' : 'Save source'}</button>
        <button className="build-action" disabled={buildStarted !== null || !!busy || documentControlsBlocked} title={documentControlsHint ?? 'Build project · Ctrl+Enter'} onClick={() => void rebuildSource()}>{buildStarted !== null ? `Building · ${elapsedSeconds.toFixed(1)} s` : 'Build'}</button>
        <div className="area-tools" role="group" aria-label="Part workspaces">
          {model?.mesh.bom && <BomButton bill={model.mesh.bom} disabled={!!busy || sourceRevision !== displayRevision}
            locate={id => select(model.mesh.occurrences.find(o => o.id === id)?.semanticEntityId ?? id)} />}
          {([['Project',projectAction],['CAM',camAction],['FEA',feaAction],['Quality',qualityAction]] as const).map(([area,command])=>
            <button key={area} disabled={!!command.unavailable} title={command.unavailable ?? command.detail}
              onClick={command.run}><AreaIcon area={area}/>{area}</button>)}
        </div>
        <ExportPicker formats={model?.exportFormats ?? []} disabled={!model || !!busy || buildStarted !== null || documentControlsBlocked} open={exportOpen} onOpen={setExportOpen} onExport={exportSelected}
          notice={drawingNotice?.revision === sourceRevision ? drawingNotice : null} onDismiss={() => setDrawingNotice(null)} />
      </nav>
      <div className="toolbar">
        <LocalHostControl />
        <button className="palette-trigger" disabled={documentControlsBlocked} title={documentControlsHint} onClick={() => setPaletteOpen(true)}>⌕ <span>Command palette</span><kbd>Ctrl+Shift+P</kbd></button>
      </div>
      <div className="top-actions"><button title="Tutorials and Firmament reference · F1" onClick={() => setLearnPage('helios/learning.md')}>Learn</button><button title="Show or hide the modeling commands under the viewport · Ctrl+Shift+B" aria-label="Toggle modeling commands" aria-pressed={shellLayout.actionBarOpen} onClick={() => shellLayout.setActionBarOpen(open => !open)}>▤</button><button title="Toggle utility dock" aria-label="Toggle utility dock" aria-pressed={shellLayout.utilityOpen} onClick={() => shellLayout.setUtilityOpen(value => !value)}>▥</button><select aria-label="Theme" value={theme} onChange={event => setTheme(event.target.value as ThemeName)}><option value="bronze-age">Bronze Age</option><option value="apollonia">Apollonia</option></select></div>
      {exchange.dialog}
      <input ref={fileInput} hidden type="file" multiple accept={designFiles+exchange.accept} onChange={async event => {
        let files = Array.from(event.target.files ?? []); if (!files.length) return;
        event.target.value = '';
        if (stepImport.current) return;
        let importController: AbortController | undefined;
        try {
          files = await exchange.design(files);
          checkImportSize(files);
          if (files.length === 1 && isDxf(files[0].name)) { setDrawing({ name: files[0].name, text: await files[0].text() }); return; }
          let next;
          let importWarnings: readonly string[] = [];
          if (files.length === 1 && isStep(files[0].name)) {
            const file = files[0];
            importController = new AbortController();
            stepImport.current = importController;
            setImportingStep(true);
            const action = await stepReview.review(file);
            importController.signal.throwIfAborted();
            if (action === 'close') return;
            const assembly = action === 'single' ? null : await prepareStepImport(file, importController.signal);
            if (assembly) next = assembly;
            else {
              const text = await file.text();
              next = importedProject(file.name, text, await stepTextSha256(text));
            }
            importController.signal.throwIfAborted();
            importWarnings = assembly?.warnings ?? [];
            if (assembly) pushOutput(`Imported ${assembly.solidCount} solid definitions from ${file.name}.`);
            setImportingStep(false);
          }
          else next = await readDesign(files);
          if (project && Object.keys(next.documents).length > 1) throw new Error('Imported workspaces currently save locally. Open this from the local workspace; cloud projects store one source document.');
          if (!await draft.leave(true)) return;
          projectDocuments.current = next.documents; projectRoot.current = next.root;
          setProjectFileNames(sourceFiles(next.documents)); setWorkspaceTitle(stripExtension(next.root)); setUtilityTab({ kind: 'inspector' });
          await open(next.documents[next.root], next.root);
          if (importWarnings.length) {
            for (const warning of importWarnings) pushOutput(warning);
            setDiagnostics(items => [...items, ...importWarnings.map(message => ({ severity: 'warning' as const, code: 'STEP-ASSEMBLY-IMPORT', message }))]);
            shellLayout.setBottomOpen(true);
          }
        } catch (error) {
          if (!importController?.signal.aborted) setDiagnostics([toDiagnostic(error, 'HELIOS-OPEN')]);
        } finally {
          if (importController) { stepImport.current = null; setImportingStep(false); }
        }
      }} />
    </header>
      <input ref={addInput} hidden type="file" multiple aria-label="Add files to the project" accept={designFiles} onChange={event => {
        const files = Array.from(event.target.files ?? []); event.target.value = ''; void addToProject(files);
      }} />
    {project && <div className="cloud-project-bar"><button onClick={() => { if (saveState === 'Saved' || confirm('Leave this project with unsaved source?')) onBack?.(); }}>← Discover</button><strong>{project.name}</strong><span className="cloud-save-state" role="status">{saveState}</span><div className="cloud-editor-actions"><button className="cloud-save" onClick={() => void save()}>Save</button>{onPublish && <button onClick={() => { setPublishState(''); setPublishOpen(true); }}>Publish</button>}<button onClick={() => downloadText(source, sourceName)}>Download source</button>{onSignOut && <button onClick={() => { if (saveState === 'Saved' || confirm('Sign out with unsaved source?')) onSignOut(); }}>Sign out</button>}</div></div>}
    <main className={`workspace ${shellLayout.utilityOpen ? '' : 'utility-collapsed'} ${shellLayout.bottomOpen ? '' : 'bottom-collapsed'}`} ref={shellLayout.ref}>
        <div className="editor-pane" style={shellLayout.place('editor')}>
        <div className="editor-mode"><div className="segmented" role="tablist" aria-label="Editing view">
          {templates.length > 0 && <button role="tab" aria-selected={dimensionsOpen} className={dimensionsOpen ? 'active' : ''}
            disabled={!!pendingAuthoring || pendingGraphFields && !dimensionsOpen}
            onClick={() => { setPreferDimensions(true); setEditorMode('graph'); }}>Dimensions</button>}
          <button role="tab" disabled={isPartdown(sourceName) || !!pendingAuthoring && editorMode !== 'graph' || dimensionsOpen && pendingGraphFields} title={isPartdown(sourceName) ? 'A Partdown part has no Firmament graph. Open the project root.' : pendingAuthoring && editorMode !== 'graph' ? 'Apply or cancel the current preview first' : undefined} aria-selected={editorMode === 'graph' && !dimensionsOpen} className={editorMode === 'graph' && !dimensionsOpen ? 'active' : ''} onClick={() => { setPreferDimensions(false); setEditorMode('graph'); }}>Graph</button>
          <button role="tab" disabled={!!pendingAuthoring || pendingGraphFields} title={pendingGraphFields ? 'Apply or discard graph field edits first' : undefined} aria-selected={editorMode === 'source'} className={editorMode === 'source' ? 'active' : ''} onClick={() => setEditorMode('source')}>Source</button>
          <button role="tab" disabled={isPartdown(sourceName) || !!pendingAuthoring || pendingGraphFields} title={isPartdown(sourceName) ? 'Annotate this part from the project root.' : pendingGraphFields ? 'Apply or discard graph field edits first' : 'Annotate the part: datums, sizes, tolerances'} aria-selected={editorMode === 'label'} className={editorMode === 'label' ? 'active' : ''} onClick={() => setEditorMode('label')}>Label</button>
        </div></div>
        {dimensionsOpen && <TemplateDimensions key={sourceName + ':' + sourceRevision} groups={templates}
          runtime={runtime} source={source} name={sourceName} root={projectRoot.current ?? sourceName}
          documents={projectDocuments.current} revision={sourceRevision} disabled={!outlineCurrent || !!busy || buildStarted !== null}
          onPending={onPendingGraphFields} onPreview={setPreviewModel}
          onApply={(change, nodeId) => {
            if (!outlineCurrent || sourceRevisionRef.current !== sourceRevision) return;
            applyGraphChange(change, { nodeId, field: null, label: 'Updated template dimensions' });
          }} />}
        {editorMode === 'graph' && !dimensionsOpen && <GraphPanel layouts={graphLayouts.current} pendingFields={pendingGraphFields} pending={!!pendingAuthoring} outline={outline} error={outlineError} diagnostics={shownDiagnostics} selection={graphSelection} theme={theme}
          onSelect={(unitId, row, graph) => selectFromGraph(unitId, row, graph)} onOpenSource={(unitId, row, graph) => openFromGraph(unitId, row, graph)}
          authoring={graphAuthoring()} assembly={assemblyView()}
          inspector={<div className="graph-side">
            {authoringPanel && editorMode === 'graph' ? authoringPanel : <>
            <div className="graph-side-tabs" role="tablist" aria-label="Side panel">
              <button role="tab" aria-selected={sideTab === 'selection'} className={sideTab === 'selection' ? 'active' : ''} onClick={() => setSideTab('selection')}>Selection</button>
              <button role="tab" disabled={pendingGraphFields} title={pendingGraphFields ? 'Apply or discard graph field edits first' : undefined} aria-selected={sideTab === 'parameters'} className={sideTab === 'parameters' ? 'active' : ''} onClick={() => setSideTab('parameters')}>
                Parameters{parameterNodes(outline).length > 0 && <small>{parameterNodes(outline).length}</small>}</button>
            </div>
            {sideTab === 'selection'
              ? <NodeInspector {...inspectorProps()} {...graphActions} onPendingFields={onPendingGraphFields} fieldsPending={pendingGraphFields} actions={contextActions()} onCommit={commitGraphField} onRevert={revertGraphEdit} onSelectNode={selectGraphNode}
                  onOpenSource={span => { if (!canLeaveGraphFields()) return; setEditorMode('source'); navigateSource({ source: sourceName, start: span.start, length: span.length, line: 1, column: 1 }); }} />
              : <ParametersSheet outline={outline} edit={graphEdit && graphEdit.revision === sourceRevision ? graphEdit : null}
                  readOnly={inspectorProps().readOnly} onCommit={commitGraphField} onRename={graphActions.onRename} onDelete={graphActions.onDelete}
                  onAdd={parameterActions.onAdd} onSelect={selectGraphNode} />}</>}
          </div>} />}
        {editorMode === 'label' && <LabelPanel choice={labelChoice} onOffer={setLabelOffer} picks={picks} model={model} outline={outline?.document === sourceName && outline.revision === String(sourceRevision) ? outline : null}
          runtime={runtime} source={source} sourceName={sourceName} sourceRevision={sourceRevision} documents={projectDocuments.current} root={projectRoot.current ?? sourceName}
          disabled={busy === 'Checking label' ? 'Checking the label against the part…' : busy || buildStarted !== null ? 'Wait for the build to finish.' : sourceRevision !== displayRevision ? 'Build the current source before labeling.' : !model ? 'Open or build a part to label.' : null}
          onPreview={setPreviewModel}
          onApply={(operations, label) => structuralEdit(operations, { nodeId: '', label, select: null, checkLabel: true })}
          onSelectTargets={selectors => selectBySelectors(selectors)} />}
        <div className="source-host" hidden={editorMode !== 'source'}>
        <SourcePanel ref={sourcePanel} sourceRevision={sourceRevision} onNavigateSource={navigateSource} onHistoryState={setHistoryState} onHistoryApplied={value => { setGraphEdit(null); void submitBuild(value, sourceName, sourceRevisionRef.current); }} disabled={!!busy} fileName={sourceName} dirty={dirtyFiles.has(sourceName)} source={source} diagnostics={shownDiagnostics.filter(item => !item.source || item.source.source === sourceName)} runtime={runtime} model={model} selectedSelector={selectedSelection?.selector} theme={theme} onSourceChange={value => editSource(value)} onCursorChange={onSourceCursor} onRebuild={() => void rebuildSource()} onLiveDiagnostics={setLiveDiagnostics} onLanguageError={error => { setDiagnostics([toDiagnostic(error, 'FIRMAMENT-FORMAT')]); pushOutput(`Format refused · ${error instanceof Error ? error.message : String(error)}`); }} onDiagnosticClick={diagnostic => { if (diagnostic.source) setSelectedEntityId(null); }} />
        {partdownTools && isPartdown(sourceName) && <PartdownPanel file={sourceName} source={source} documents={projectDocuments.current} disabled={!!busy || buildStarted !== null} onChange={value => editSource(value)} onAdd={() => addInput.current?.click()} />}
        </div>
        </div>
        <ResizeHandle axis="horizontal" label="Resize source and viewport" value={shellLayout.editorPercent} onResize={shellLayout.resizeEditor} style={shellLayout.splitter} />
        <div className={`viewport-pane${ghosted ? ' ghosted' : ''}`} style={shellLayout.place('viewport')}>
        <div className={`viewport-toolbar${shellLayout.toolbarStacked ? ' stacked' : ''}`} inert={!!intelliDraft} style={shellLayout.place('toolbar')}>
          <div className="toolbar-tools"><button title="Draw, dimension and trace Profiles" disabled={!!busy || buildStarted !== null || pendingGraphFields} onClick={() => void openIntelliDraft()}>IntelliDraft</button>
          <button title="Show construction geometry (Concept Struct layouts, guides and points) as gold wireframes; disabled when the model has none" aria-pressed={showConcepts}
            disabled={!model?.mesh.definitions.some(d => d.concepts?.length) && !model?.mesh.occurrences.some(o => o.concepts?.length)} onClick={() => setShowConcepts(value => !value)}>Concepts</button>
</div>
          <div className="toolbar-views"><button title="Front view" onClick={() => namedView('front')}>Front</button><button title="Top view" onClick={() => namedView('top')}>Top</button><button title="Right view" onClick={() => namedView('right')}>Right</button><button title="Isometric view" onClick={() => namedView('iso')}>Iso</button><button title="Fit model · F" onClick={() => setViewCommand(`fit-${Date.now()}`)}>Fit</button><button title="Fit selection" disabled={!selectedEntityId} onClick={() => setViewCommand(`fitselection-${Date.now()}`)}>Fit selection</button></div>
          <div className="toolbar-display">
            <select aria-label="Display mode" value={displayMode} onChange={event => setDisplayMode(event.target.value as DisplayMode)}><option value="shaded">Shaded</option><option value="edges">Shaded + edges</option><option value="wireframe">Wireframe</option></select>
            {<div className="viewport-pick-mode" role="group" aria-label="Pick geometry">
                <button aria-pressed={selectionMode === 'auto'} disabled={!!pendingAuthoring} title="The edge under the pointer, otherwise the face · Alt picks the face" onClick={() => chooseSelectionMode('auto')}>Auto</button>
                <button aria-pressed={selectionMode === 'face'} disabled={!!pendingAuthoring} onClick={() => chooseSelectionMode('face')}>Faces</button>
                <button aria-pressed={selectionMode === 'edge'} disabled={!!pendingAuthoring} onClick={() => chooseSelectionMode('edge')}>Edges</button>
              </div>}
            <button title="Toggle camera projection" onClick={() => setViewMode(value => value === 'perspective' ? 'orthographic' : 'perspective')}>{viewMode === 'perspective' ? 'Perspective' : 'Orthographic'}</button>
          </div>
        </div>
        <div className="viewport-stage" style={shellLayout.place('stage')}>
        <Viewport onSequenceChange={setSequenceOpen} enableModelViews={!previewModel && !pendingAuthoring && !finishPick && !measuring && !intelliDraft && editorMode !== 'label'} selectionActions={<>
          {stepPrompt() && <p className="step-prompt" role="status">{stepPrompt()}</p>}
          {selectionActions()}
          {previewModel && <div className="authoring-preview-banner" role="status">Preview · {wireframePreview ? 'gold boundaries · ' : ''}source unchanged · Apply or Cancel</div>}
        </>}
          pmiAnnotations={editorMode === 'graph' && (pickingStepGeometry || !!offsetControl) ? noEditAnnotations : undefined}
          pmiView={pmiView} pmiDocument={pmiDocument} offsetControl={offsetControl} placingFeature={placingHole} placementGuide={placementGuide} placementActions={placementActions} measurement={previewModel ? null : selectionMeasurement.result}
          pmiOffsets={pmiOffsets} onPmiOffsetsChange={setPmiOffsets} arrangePmi={!previewModel && !pendingAuthoring && !busy && buildStarted === null}
          extraSelections={previewModel ? undefined : extraSelections} candidateFaces={patternFaces ?? holeCandidates} showConcepts={showConcepts} pose={previewModel ? null : pose} busyMessage={busy === 'Worker failed' ? null : busy} errorMessage={shownDiagnostics.some(item => item.severity === 'error') ? shownDiagnostics.every(item => item.severity !== 'error' || exportFailures.current.has(item)) ? 'Export failed. The model is unchanged; see Problems for the reason.' : (model ? 'Build failed. The last valid model remains visible; see Problems for details.' : 'Build needs attention. See Problems for the compiler diagnostic.') : null} model={wireframePreview ? model : previewModel ?? model} wireframePreview={wireframePreview} selectedEntityId={previewModel ? null : selectedEntityId} selectedTopologyId={previewModel ? null : selectedFaceId} selectedOccurrenceId={previewModel ? null : selectedSelection?.occurrenceId} theme={theme} displayMode={displayMode} viewMode={viewMode} viewCommand={previewModel && !offsetControl && !editingImportedShape && !dimensionsOpen && !wireframePreview ? `fit-preview-${previewModel.id}` : viewCommand} selectionMode={selectionMode} finishHighlight={finishPick && !pendingAuthoring && !previewModel ? finishHighlight(finishPick, finishes.state(finishPick)) : null} onSelect={previewModel || busy === 'Checking label' ? () => {} : select} captureRef={capturePreview}>
          {!previewModel && !pendingAuthoring && <SelectionCard picks={picks} measurement={selectionMeasurement} inches={measureInches} onToggleUnits={() => setMeasureInches(v => !v)}
            onRemove={removePick} onClear={clearPicks} onLabel={editorMode === 'label' ? undefined : () => { if (canLeaveGraphFields()) setEditorMode('label'); }} />}
        </Viewport>
        {intelliDraft && <IntelliDraftPanel key={intelliDraft.source === undefined ? 'new' : `existing:${intelliDraft.node ?? ''}`} runtime={runtime} initialSource={intelliDraft.source}
          document={intelliDraft.source === undefined ? undefined : sourceName} initialNode={intelliDraft.node ?? null}
          onSource={intelliDraft.source === undefined ? undefined : span => { setIntelliDraft(null); setEditorMode('source'); navigateSource({ source: sourceName, ...span, line: 1, column: 1 }); }}
          onNew={() => setIntelliDraft({ revision: sourceRevision })} onClose={() => setIntelliDraft(null)} onCommit={async candidate => {
          if (busy || buildStarted !== null) throw new Error('Wait for the current build to finish.');
          if (sourceRevisionRef.current !== intelliDraft.revision) throw new Error('The working document changed. Cancel this draft and start again to avoid replacing newer work.');
          const result = await runtime.preview(candidate, intelliDraft.source === undefined ? 'intellidraft.firmament' : sourceName, sourceRevision, projectDocuments.current);
          try {
            if (!result.model || result.diagnostics.some(d => d.severity === 'error'))
              throw new Error(result.diagnostics.map(d => `${d.code}: ${d.message}`).join('\n') || 'The compiler did not admit this part.');
          } finally { await result.model?.dispose(); }
          if (sourceRevisionRef.current !== intelliDraft.revision) throw new Error('The working document changed during compilation. Your draft is retained.');
          fitOnNextModel.current = true;
          if (intelliDraft.source !== undefined) {
            applyGraphChange({ start: 0, length: source.length, before: source, replacement: candidate, next: candidate }, { nodeId: '', field: null, label: 'Updated IntelliDraft construction', warnings: [] });
            setIntelliDraft(null); return;
          }
          if (!project && !await draft.leave(true)) return;
          if (project && dirtyFiles.size && !confirm('Use this built IntelliDraft part and replace the working document? Save or checkpoint unsaved edits first if you need them.')) return;
          projectRoot.current = null; projectDocuments.current = {}; setProjectFileNames([]); setWorkspaceTitle('IntelliDraft part');
          await open(candidate, 'intellidraft.firmament'); setIntelliDraft(null);
        }} />}
        {!sequenceOpen && model?.motions?.length ? <MotionStrip clips={model.motions} revision={model.revision} onPose={setPose}
          sample={(motion, t) => runtime.sampleMotion(motion, t)} coverage={next => poseCoverage(model.mesh, next)} /> : null}
        {editorMode === 'graph' && selectionMode === 'edge' && !finishPick && !pendingAuthoring && !selectedSelection && model &&
          <div className="pick-edge-hint" role="status">Click an edge in the viewport to see its finish options.</div>}
        {welcomeHint && !dimensionsOpen && !pendingAuthoring && !selectedSelection && editorMode !== 'label' && (editorMode !== 'graph' || selectionMode !== 'edge') &&
          <div className="workflow-hint"><span>{model?.motions?.length
            ? 'Press Play below or drag the timeline to inspect the assembly motion. Reset returns to the built position.'
            : importedOnly ? importedFinishSupported ? IMPORTED_PART_NOTE : IMPORTED_FINISH_RUNTIME_NOTE : editorMode === 'graph'
            ? 'Click a face to add a hole, or an edge to fillet or chamfer it. Use Label for notes and dimensions.'
            : 'Use Graph to add holes and finish edges. Use Label for notes and dimensions.'}</span><button aria-label="Dismiss workflow hint" onClick={() => { setWelcomeHint(false); localStorage.setItem('helios-workflow-understood', '1'); }}>×</button></div>}
        </div>
        {authoringPanel && editorMode !== 'graph' && <div className="authoring-dock" style={shellLayout.place('dock')}>{authoringPanel}</div>}
        {shellLayout.actionBarOpen && <div className="action-bar-region" style={shellLayout.place('actionbar')} inert={!!intelliDraft}>
          <ActionBar commands={commands} gate={gate} workbench={editorMode} width={Number(shellLayout.place('actionbar').width) || 0} onHide={() => shellLayout.setActionBarOpen(false)} /></div>}
        <div className="viewport-caption" style={shellLayout.place('caption')}><span>{partName}</span><span>{previewModel ? 'Preview · source unchanged' : ghosted ? 'Last good model · the current draft does not build' : displayRevision !== sourceRevision && model ? 'Last valid model · source changed' : model ? 'Compiled geometry' : 'Waiting for geometry'}</span></div>
        </div>
      <aside className="utility-dock" aria-label="Utility panel" style={shellLayout.place('utility')} hidden={!shellLayout.utilityOpen}>
        <div className="dock-tabs" role="tablist" aria-label="Utilities">{utilityTabs.map(([id, label]) => <button key={id} role="tab" aria-selected={utilityTab.kind === id} className={utilityTab.kind === id ? 'active' : ''} onClick={() => setUtilityTab({ kind: id })}>{label}</button>)}</div>
        <div className="utility-content">
          {matchKind(utilityTab, {
            tutorial: () => <TutorialPanel lessonId={projectRoot.current === initialWorkspace?.root ? initialWorkspace?.lessonId : undefined} buildCurrent={!!model && sourceRevision === displayRevision && buildStarted === null && !busy && !shownDiagnostics.some(d => d.severity === 'error')} onRead={setLearnPage} />,
            files: () => <><ProjectExplorer projectName={workspaceTitle} fileName={sourceName} dirty={dirtyFiles.has(sourceName)} dirtyFiles={dirtyFiles} documents={projectFileNames.length ? projectFileNames : [sourceName]} cloud={!!project} onSelectFile={projectFileNames.length ? switchFile : undefined} onOpen={() => fileInput.current?.click()} onAdd={project ? undefined : () => addInput.current?.click()} onNew={() => loadSample('new')} onReveal={() => sourcePanel.current?.focusAt()} /><ModelTree tree={model?.tree ?? null} selectedId={selectedEntityId} onSelect={id => select(id)} /></>,
            inspector: () => <><ModelTree tree={model?.tree ?? null} selectedId={selectedEntityId} onSelect={id => select(id)} /><Inspector model={model} schema={semanticSchema} projection={fieldProjection} projectionCurrent={source === model?.source} entityId={selectedEntityId} faceId={selectedFaceId} selection={patternSource && selectedSelection ? { ...selectedSelection, source: patternSource } : selectedSelection} diagnostics={diagnostics} onApply={applyProperty} onRewriteField={rewriteField} onGoToSource={navigateSource} onReferenceFace={referenceFace} onReferenceHoleWall={referenceHoleWall}
              annotationEditor={selectedSelection?.sourceAddressability === 'ImportedStable' && selectedSelection.selector ?
                <p className="inspector-note">Annotate imported faces in the <button type="button" className="source-link" onClick={() => { if (canLeaveGraphFields()) setEditorMode('label'); }}>Label</button> tab.</p> : undefined} /></>,
            examples: () => <div className="dock-gallery"><ExampleGallery onOpen={id => void openExample(id)} opening={openingExample} unavailableReason={busy ? "A project operation is running. Open another example when it finishes." : undefined} /></div>,
            llm: () => null,
            'version-control': () => null,
          })}
          <WorkspacePanels key={project?.id ?? 'local-workspace'} active={utilityTab.kind} onCompare={pair => setComparing(pair ?? {})} workspace={{
              id: project?.id ?? 'local-workspace',
              busy: !!busy || buildStarted !== null,
              snapshot: () => ({ revision: sourceRevisionRef.current, project: {
                root: projectRoot.current ?? sourceName,
                documents: { ...projectDocuments.current, [sourceName]: source },
              } }),
              apply: async (next, expectedRevision, label) => {
                if (sourceRevisionRef.current !== expectedRevision) throw new Error('The working source changed. Reconcile the candidate against the current revision.');
                if (busy || buildStarted !== null) throw new Error('Wait for the current operation before applying project changes.');
                if (!Object.hasOwn(next.documents, next.root)) throw new Error('The checkpoint is missing its root document.');
                const active = Object.hasOwn(next.documents, sourceName) ? sourceName : next.root;
                projectRoot.current = next.root; projectDocuments.current = { ...next.documents };
                setProjectFileNames(sourceFiles(next.documents));
                const before = sourceRevisionRef.current;
                if (active !== sourceName || !sourcePanel.current?.replace({ source: sourceName, start: 0, length: source.length, line: 1, column: 1 }, source, next.documents[active])
                    || sourceRevisionRef.current === before) editSource(next.documents[active], active);
                setDirtyFiles(new Set(Object.keys(next.documents).filter(name => savedSources.current[name] !== next.documents[name])));
                pushOutput(label);
                return submitBuild(next.documents[active], active, sourceRevisionRef.current);
              },
            }} />
        </div>
      </aside>
      <div className="bottom-region" style={shellLayout.place('bottom')}><ResizeHandle axis="vertical" label="Resize bottom panel" value={shellLayout.bottomPixels} onResize={shellLayout.resizeBottom} /><BottomDock collapsed={!shellLayout.bottomOpen} onToggle={() => shellLayout.setBottomOpen(value => !value)} diagnostics={shownDiagnostics} busy={busy} sourceName={sourceName} sourceRevision={sourceRevision} displayRevision={displayRevision} lastTiming={lastTiming} events={phaseTiming ? [...outputEvents, phaseTiming] : outputEvents} onDiagnosticClick={diagnostic => { if (diagnostic.source) navigateSource(diagnostic.source); }} /></div>
    </main>
    <WorkspaceStatus busy={importingStep ? 'Reading STEP solids' : busy ?? (workerFailed ? 'Worker failed' : null)} elapsed={elapsedSeconds} runtimeName={runtimeName} model={model} sourceRevision={sourceRevision} displayRevision={displayRevision} diagnostics={shownDiagnostics} timing={lastTiming} theme={theme} viewMode={viewMode} onRestart={() => { void buildClient.restart().then(() => submitBuild(source, sourceName)).catch(error => setDiagnostics([toDiagnostic(error, 'HELIOS-WORKER-RESTART')])); }} />
    {paletteOpen && <CommandPalette commands={paletteCommands} onClose={() => setPaletteOpen(false)} />}
    {stepReview.dialog}
    {comparing && <Suspense fallback={null}><CompareView {...comparing} onClose={() => setComparing(null)} /></Suspense>}
    {drawing && <DxfImport file={drawing} read={readDxf} onClose={() => setDrawing(null)} onOpen={(next, findings) => void openDrawing(next, findings)} />}
    <dialog className={linkedJob?'cam-help':'cam-help cam-plan'} ref={camHelp} aria-labelledby="cam-help-title"
      onClose={()=>setShowSetup(false)} onKeyDown={e=>e.stopPropagation()}>
      <header>{!linkedJob&&<button onClick={()=>camHelp.current?.close()}>← Design</button>}
        <WorkspaceTitle area="CAM" mode="Milling setup" part={partName}/></header>
      <section>
        <h2 id="cam-help-title">{linkedJob?'Generate a new setup':'Plan machining for this part'}</h2>
        {linkedJob&&<p>Generating a new setup replaces the active machining plan and its results.</p>}
        {model?.mesh.importedAsset?<p>Open a single STEP plate as its own design to prepare workholding. Assemblies require separate setups.</p>:<>
          <p>Generate a +Z milling setup for a self-contained Compose part with a rectangular base.</p>
          {!linkedJob&&<ol>
            <li>Derive stock and tools from the geometry.</li>
            <li>Review support, feeds and machine limits.</li>
            <li>Verify toolpaths and stock before exporting.</li>
          </ol>}
          <button type="button" disabled={generating} onClick={generateSetup}>
            {generating?'Reading part geometry…':'Generate setup'}</button>
          {camError&&<p role="alert">{camError}</p>}
        </>}
        <form method="dialog">{linkedJob?<button>Cancel</button>:<>
          <button onClick={()=>setEditorMode('label')}>Inspect PMI</button>
          <button onClick={()=>{if(!measuring)commands.find(c=>c.id==='measure')?.run()}}>Measure</button>
        </>}</form>
      </section>
      {!linkedJob&&showSetup&&model&&<DesignReference model={model} theme={theme}/>}
    </dialog>
    {feaRevision===sourceRevision && <Suspense fallback={<div className="app-loading" role="status">Opening FEA…</div>}>
      <FeaWorkspace key={sourceRevision} open={fea} source={source} name={partName || sourceName} draft={draftFea}
        outline={outlineStudy} standalone={standaloneStudy}
        reference={gate.modelCurrent&&model?<DesignReference model={model} theme={theme}/>:null}
        onClose={()=>standaloneStudy&&onShowcase?onShowcase():setFea(false)}/>
    </Suspense>}
    {planOpen && <Suspense fallback={<div role="status" className="app-loading">Opening Project…</div>}>
      <ProjectWorkspace key={planFile} part={partName} file={planFile} text={planDocuments()[planFile]} documents={planDocuments()} onWrite={writePlan} onClose={() => setPlanOpen(false)}
        onOpen={name => { setPlanOpen(false); if (name !== sourceName) switchFile(name); setEditorMode('source'); }} />
    </Suspense>}
    {quality && model && <Suspense fallback={<div role="status" className="app-loading">Opening Quality…</div>}>
      <QualityWorkspace capability={study => runtime.capabilityStudy(study)} analyze={study => runtime.crossedGage(study)} model={model} theme={theme} part={partName} project={quality}
        onClose={() => setQuality(null)} onLabel={() => { setQuality(null); setEditorMode('label'); }} />
    </Suspense>}
    {plateSession && plateSession.revision===sourceRevision && gate.modelCurrent && model && <Suspense fallback={<div role="status" className="app-loading">Opening CAM…</div>}>
      <PlateCam key={sourceRevision} model={model} theme={theme} snapshot={snapshot} open={plateSession.open}
        previous={plateSession.previous} initial={plateSession.initial} replace={replacePlate}
        close={()=>setPlateSession({...plateSession,open:false})}/>
    </Suspense>}
    {cam && model && cam.revision === sourceRevision && cam.sourceName === sourceName && <Suspense fallback={<div role="status" className="app-loading">Opening CAM…</div>}>
      <CamWorkspace preset={cam.preset} snapshot={snapshot} analyze={study=>runtime.capabilityStudy(study)}
        onGenerate={openSetupDialog} key={sourceRevision + ':' + cam.preset.id} open={cam.open} model={model} theme={theme} source={source}
        initialSettings={cam.settings} onClose={settings => setCam({ ...cam, settings, open: false })} />
    </Suspense>}
    {learnPage !== null && <Suspense fallback={<div className="app-loading" role="status">Opening Firmament manual…</div>}><LearnCenter initialPage={learnPage} onClose={() => setLearnPage(null)} /></Suspense>}
    {examplesOpen && <ExampleDialog onClose={() => setExamplesOpen(false)}><ExampleGallery onOpen={id => void openExample(id)} opening={openingExample} unavailableReason={busy ? "A project operation is running. Open another example when it finishes." : undefined} /></ExampleDialog>}
    {publishOpen && onPublish && project && <div className="publish-backdrop"><form className="publish-dialog" aria-label="Publish model" onSubmit={event => { event.preventDefault(); const fields = new FormData(event.currentTarget); if (saveState !== 'Saved' || !model || model.source !== source || displayRevision !== sourceRevision) { setPublishState('Save and rebuild the current source before publishing.'); return; } const png = capturePreview.current?.(); if (!png?.startsWith('data:image/png;base64,')) { setPublishState('A preview could not be captured.'); return; } setPublishState('Publishing…'); void onPublish({ expectedRevisionId: project.revisionId, title: String(fields.get('title')).trim(), description: String(fields.get('description')).trim(), category: String(fields.get('category')), tags: String(fields.get('tags')).split(',').map(x => x.trim()).filter(Boolean), previewPngBase64: png.slice('data:image/png;base64,'.length) }).then(() => { setPublishOpen(false); setPublishState(''); }).catch(error => setPublishState(error instanceof Error ? error.message : 'Publish failed')); }}><h2>Publish model</h2><p>Publish the saved revision and this viewport view. Later edits stay private until you publish again.</p><label>Title<input name="title" defaultValue={project.name} maxLength={160} required /></label><label>Description<textarea name="description" maxLength={2000} /></label><label>Category<select name="category"><option>Mechanical</option><option>Assemblies</option><option>Sheet Metal</option><option>Surface</option><option>Furniture</option><option>Architecture</option><option>Game Assets</option></select></label><label>Tags, separated by commas<input name="tags" /></label>{publishState && <p role="status">{publishState}</p>}<div><button type="button" onClick={() => setPublishOpen(false)}>Cancel</button><button type="submit">Publish</button></div></form></div>}
  </div>;
}

function readEditorMode(fallback: 'graph' | 'source'): 'graph' | 'source' | 'label' {
  try {
    const mode = localStorage.getItem('helios-editor-mode');
    return mode === 'graph' || mode === 'source' || mode === 'label' ? mode : fallback;
  } catch { return fallback; }
}
function stripExtension(name: string) { return name.replace(/\.[^.]+$/, ''); }
function snapshotSession(session: ModelSession | null) { return session ? Object.assign(Object.create(Object.getPrototypeOf(session)), session) as ModelSession : null; }
function isTyping(target: EventTarget | null) { return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || target instanceof Node && !!(target as Element).parentElement?.closest('.monaco-editor'); }
function toDiagnostic(error: unknown, code: string): Diagnostic { return { severity: 'error', code: error && typeof error === 'object' && 'code' in error && typeof error.code === 'string' ? error.code : code, message: error instanceof Error ? error.message : String(error), details: error instanceof Error && 'details' in error && typeof error.details === 'string' ? error.details : undefined }; }
function isWorkerFailure(error: unknown) { return !!error && typeof error === 'object' && 'code' in error && ['worker-error', 'worker-message-error', 'worker-terminated', 'worker-protocol', 'worker-revision'].includes(String(error.code)); }
function downloadText(value: string, name: string) { downloadBlob(new Blob([value], { type: 'text/plain' }), name); }
/** The AI Author needs the Helios server, which the artifact build does not have, except the Claude edition's. */
const utilityTabs = ([['files', 'Files'], ['inspector', 'Inspector'], ['tutorial', 'Tutorial'], ['examples', 'Examples'], ['llm', 'AI Author'], ['version-control', 'Version Control']] as const)
  .filter(([id]) => !artifactBuild || claudeEdition || id !== 'llm');
function downloadBlob(blob: Blob, name: string) { void saveFile(blob, name).catch(error => console.error(error)); }
/** Hole tools in the order the kernel's palette lists them; the bar offers the common ones, the inspector all of them. */
const HOLE_TOOLS: readonly string[] = ['hole', 'hole-blind', 'counterbore', 'countersink'];
const BAR_HOLES: readonly string[] = ['hole', 'counterbore', 'countersink'];
const BAR_SHORT: Readonly<Record<string, string>> = { hole: 'Hole', counterbore: "C'bore", countersink: "C'sink", 'hole-blind': 'Blind hole' };
