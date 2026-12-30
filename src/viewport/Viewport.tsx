import { measurementLines, pmiLines, pmiMeshes, pmiBodyMaterial, type MeasurementResult, type PmiStyle } from '@aetheris/three-telos';
import './selectionActions.css';
import { ViewportHighlights } from './viewportHighlights';
import { pickPixel } from './pickPixel';
import { OffsetHandle } from './OffsetHandle';
import type { OffsetControl } from './offsetControl';
import { PmiMarkers, type Project } from './PmiMarkers';
import { drawingLabels, PmiDrawingDrag } from './PmiDrawingDrag';
import { placeDrawingLabels, type Point3, type ViewRay } from './pmiDrawingLayout';
import type { PmiDisplayAnnotation, PmiOffsets } from '@aetheris/cad';
import { markerColor } from './pmiMarkerLayout';
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useMemo,
  type MutableRefObject,
  type ReactNode,
} from "react";
import {
  TelosHost,
  conceptWireframe,
  operationPreviewWireframe,
  fromDisplayMesh,
  clearColor,
  inspectSurfaces,
  inspectionFaceKey,
  surfaceInspectionFaces,
  type SurfaceInspectionMode,
  type TelosScene,
  type TelosMesh,
} from "@aetheris/three-telos";
import type { DisplayMesh, ModelSession, MotionPose, SelectionDescription } from "@aetheris/cad";
import { posedMesh } from "./pose";
import { mountModelViews, modelViewScene, type ModelView } from "@aetheris/three-telos";
import { applyNamedView, WORLD_UP } from "./viewCommands";
import type { DisplayMode, ThemeName, ViewMode } from "../app/types";
import { HELIOS_PRESENTATIONS } from "./presentation";
import type { FinishHighlight } from "../graph/edgeFinishAdmission";
import { bindFeaturePlacement, placementLines, type FeaturePlacementProps } from './featurePlacement';
const LegacyViewport = lazy(() =>
  import("./LegacyViewport").then((module) => ({
    default: module.LegacyViewport,
  })),
);

interface Props extends FeaturePlacementProps {
  offsetControl?: OffsetControl | null;
  pmiView?: string;
  pmiDocument?: number;
  /** Witness lines of the current selection's measurement. */
  measurement?: MeasurementResult | null;
  /** Further selected faces or edges beyond the primary one, highlighted the same way. */
  extraSelections?: readonly { readonly occurrenceId: string; readonly topologyId: string }[];
  /** Faces the command in progress can act on (`face:N`), tinted so a person sees where to click. */
  candidateFaces?: ReadonlySet<string> | null;
  showConcepts?: boolean;
  busyMessage?: string | null;
  errorMessage?: string | null;
  aaMode?: import("@aetheris/three-telos").TelosAAMode;
  aaDebug?: import("@aetheris/three-telos").TelosAADebug;
  model: ModelSession | null;
  /** Retained candidate edges over the accepted solid; no candidate faces. */
  wireframePreview?: DisplayMesh | null;
  /** A sampled motion pose; the viewport shows the built model moved to it. */
  pose?: MotionPose | null;
  enableModelViews?: boolean;
  onSequenceChange?: (active: boolean) => void;
  modelView?: ModelView | null;
  selectedEntityId: string | null;
  selectedTopologyId: string | null;
  selectedOccurrenceId?: string | null;
  theme: ThemeName;
  displayMode: DisplayMode;
  viewMode: ViewMode;
  viewCommand: string;
  /** `auto` picks an edge under the pointer and the face otherwise; Alt forces the face. */
  selectionMode: "face" | "edge" | "auto";
  /** While picking an edge for a finish: the edges that take it, drawn gold and always visible. */
  finishHighlight?: FinishHighlight | null;
  onSelect(
    entityId: string | null,
    faceId: string | null,
    selection?: SelectionDescription | null,
    options?: { readonly additive: boolean },
  ): void;
  /** Overlays drawn over the viewport (the selection card). */
  children?: ReactNode;
  selectionActions?: ReactNode;
  /** How PMI is presented; set by the viewport wrapper. */
  pmiStyle?: PmiStyle;
  /** World millimetres to viewport CSS pixels and depth, or null off screen; set by the renderer. */
  projectRef?: MutableRefObject<Project | null>;
  rayRef?: MutableRefObject<ViewRay | null>;
  /** A parent such as CAM can own bundle visibility and supply just the selected annotations. */
  pmiAnnotations?: readonly PmiDisplayAnnotation[];
  pmiOffsets?: PmiOffsets;
  onPmiOffsetsChange?: (offsets: PmiOffsets) => void;
  arrangePmi?: boolean;
  captureRef?: MutableRefObject<(() => string) | null>;
}

/** Why WebGPU cannot draw here, or null when an adapter is available. A browser can expose
 * `navigator.gpu` and still have no adapter (blocklisted or software-only GPUs, headless, remote
 * desktops), so the adapter itself is asked, once per page. */
let webGpuProbe: Promise<string | null> | null = null;
export function probeWebGpu(): Promise<string | null> {
  return webGpuProbe ??= (async () => {
    if (typeof navigator === "undefined" || !navigator.gpu) return "This browser has no WebGPU.";
    try { return (await navigator.gpu.requestAdapter()) ? null : "No WebGPU adapter is available on this device."; }
    catch (error) { return `WebGPU could not start: ${error instanceof Error ? error.message : String(error)}`; }
  })();
}

/** WebGPU (Telos) when the device has an adapter; otherwise, or when Telos fails to start, the WebGL
 * renderer. Both share the camera convention in viewCommands.ts, so the model looks the same. */
const PMI_STYLE_KEY = 'helios.viewport.pmi-style';
function readPmiStyle(): PmiStyle { try { return localStorage.getItem(PMI_STYLE_KEY) === 'drawing' ? 'drawing' : 'markers'; } catch { return 'markers'; } }
const defaultPmiOffsets: PmiOffsets = {};

export function Viewport(props: Props) {
  const controls = useRef<HTMLDivElement>(null);
  const [inspectionView, setView] = useState<ModelView | null>(null);
  const enabled = !!props.enableModelViews && !!props.model;
  const assembly = (props.model?.mesh.occurrences.filter(o => o.definitionId).length ?? 0) > 1;
  useEffect(() => {
    setView(null);
    if (enabled && controls.current) return mountModelViews(controls.current, assembly, setView,
      props.pose ? null : props.model?.mesh.removalPlan);
  }, [enabled, assembly, props.model, props.model?.revision, !!props.pose]);
  const modelView = enabled ? inspectionView : null;
  const sequence = modelView?.mode === "sequence" || modelView?.mode === "tool";
  useEffect(() => {
    if (!sequence) return;
    props.onSequenceChange?.(true);
    return () => props.onSequenceChange?.(false);
  }, [sequence, props.onSequenceChange]);
  const [preferredStyle, setPmiStyle] = useState<PmiStyle>(readPmiStyle);
  const pmiStyle = props.pmiStyle ?? preferredStyle;
  const [legendOpen, setLegendOpen] = useState(true);
  const projectRef = useRef<Project | null>(null);
  const rayRef = useRef<ViewRay | null>(null);
  const composeRef = useRef<((context: CanvasRenderingContext2D, scale: number) => void) | null>(null);
  const rendererCapture = useRef<(() => string) | null>(null);
  const shell = useRef<HTMLDivElement>(null);
  const legendRef = useRef<HTMLElement>(null);
  const allAnnotations = modelView ? undefined : props.pmiAnnotations ?? props.model?.mesh.annotations;
  const view = props.pmiView ?? 'ISO';
  const groups = useMemo(() => {
    const result = new Map<string, { count: number; view?: string | null }>();
    for (const item of allAnnotations ?? []) {
      const name = item.bundle ?? '';
      result.set(name, { count: (result.get(name)?.count ?? 0) + 1, view: item.bundleView });
    }
    return result;
  }, [allAnnotations]);
  // A visibility override is local to this named camera. Fit and free orbit keep the active filter.
  const [filters, setFilters] = useState<Map<string, Set<string>>>(new Map());
  useEffect(() => { setFilters(new Map()); }, [props.pmiDocument]);
  const defaults = useMemo(() => {
    const eligible = [...groups].filter(([, group]) =>
      !['TOP', 'FRONT', 'RIGHT'].includes(view) || !group.view || group.view === view);
    const visible = new Set(eligible.map(([key]) => key));
    // On busy views, start with one authored bundle. Prefer an explicit size
    // tolerance over reference dimensions. Never split a bundle or trim CAM input.
    if (!props.pmiAnnotations && eligible.reduce((sum, [, g]) => sum + g.count, 0) > 8) {
      const focused = allAnnotations?.find(a => a.bundle && visible.has(a.bundle) &&
        (a.tolerancePlus != null || a.toleranceMinus != null))?.bundle ?? eligible.find(([name]) => name)?.[0];
      if (focused) return new Set([...groups.keys()].filter(name => name !== focused));
    }
    return new Set([...groups.keys()].filter(name => !visible.has(name)));
  }, [allAnnotations, props.pmiAnnotations, groups, view]);
  const hidden = filters.get(view) ?? defaults;
  const show = (next: Set<string> | null) => setFilters(previous => {
    const updated = new Map(previous);
    if (next) updated.set(view, next); else updated.delete(view);
    return updated;
  });
  const baseAnnotations = useMemo(() => allAnnotations?.filter(item => !hidden.has(item.bundle ?? '')), [allAnnotations, hidden]);
  const annotations = baseAnnotations ?? [];
  const labels = useMemo(() => drawingLabels(baseAnnotations ?? []), [baseAnnotations]);
  const [draft, setDraft] = useState<{ key: string; offset: Point3 } | null>(null);
  const offsets = props.pmiOffsets ?? defaultPmiOffsets;
  const activeOffsets = useMemo(() => draft ? { ...offsets, [draft.key]: draft.offset } : offsets, [draft, offsets]);
  const drawing = useMemo(() => pmiStyle === 'drawing' ? placeDrawingLabels(baseAnnotations, activeOffsets) : baseAnnotations,
    [pmiStyle, baseAnnotations, activeOffsets]);
  const canArrange = pmiStyle === 'drawing' && props.arrangePmi && !!labels.length && !!props.onPmiOffsetsChange;
  useEffect(() => { setDraft(null); }, [canArrange, props.model?.id, props.model?.revision]);
  const markers = pmiStyle === 'markers' && annotations.length > 0;
  const { captureRef } = props;
  useEffect(() => {
    if (!captureRef) return;
    // A screenshot carries what the viewport shows: in Markers, the tags are drawn over the rendered image.
    captureRef.current = () => {
      const image = rendererCapture.current?.() ?? '';
      const canvas = shell.current?.querySelector('canvas');
      if (!markers || !canvas || !composeRef.current || !image) return image;
      const out = document.createElement('canvas'); out.width = canvas.width; out.height = canvas.height;
      const context = out.getContext('2d'); if (!context) return image;
      context.drawImage(canvas, 0, 0);
      composeRef.current(context, canvas.width / Math.max(1, canvas.clientWidth));
      return out.toDataURL('image/png');
    };
    return () => { captureRef.current = null; };
  }, [captureRef, markers]);
  const choose = (style: PmiStyle) => { setPmiStyle(style); try { localStorage.setItem(PMI_STYLE_KEY, style); } catch { /* per-viewer preference */ } };
  const docked = !props.pmiAnnotations && [...groups.keys()].some(Boolean);
  return <div tabIndex={0} style={{position:'relative',width:'100%',height:'100%'}} className={docked ? (legendOpen ? 'pmi-docked' : 'pmi-docked pmi-collapsed') : ''} aria-label="Model workspace">
    <div ref={shell} className="viewport-surface">
      <ViewportRenderer {...props} modelView={modelView} showConcepts={!modelView && props.showConcepts}
        measurement={modelView ? null : props.measurement} selectionActions={modelView ? null : props.selectionActions}
        pmiStyle={pmiStyle} pmiAnnotations={drawing} projectRef={projectRef} rayRef={rayRef} captureRef={rendererCapture} />
      {enabled && <div ref={controls} className="model-view-controls" data-view={modelView?.mode} />}
      {props.offsetControl && <OffsetHandle control={props.offsetControl} projectRef={projectRef} />}
      {markers && !props.offsetControl && <PmiMarkers annotations={annotations} projectRef={projectRef} composeRef={composeRef} legendRef={legendRef} />}
      {canArrange && <PmiDrawingDrag key={`${props.model?.id}:${props.model?.revision}`} labels={labels} offsets={activeOffsets} projectRef={projectRef} rayRef={rayRef}
        preview={(key, offset) => setDraft({ key, offset })} commit={(key, offset) => {
          setDraft(null);
          if (offset) {
            const next = { ...offsets };
            if (offset.some(value => Math.abs(value) > 1e-7)) next[key] = offset;
            else delete next[key];
            props.onPmiOffsetsChange?.(next);
          }
        }} />}
      {!modelView && props.children}
    </div>
    {!props.pmiAnnotations && !!allAnnotations?.length && <aside ref={legendRef} className="pmi-legend" aria-label="PMI annotations">
      <div className="pmi-legend-head"><strong>PMI · mm</strong>
        <span role="radiogroup" aria-label="PMI style">{(['markers', 'drawing'] as const).map(style =>
          <button key={style} type="button" role="radio" aria-checked={pmiStyle === style} className={pmiStyle === style ? 'active' : ''}
            title={style === 'markers' ? 'Numbered tags on coloured targets: for checking and screenshots' : 'ASME drawing presentation, as exported to annotated GLB'}
            onClick={() => choose(style)}>{style === 'markers' ? 'Markers' : 'Drawing'}</button>)}</span>
        <button type="button" className="pmi-legend-toggle" aria-expanded={legendOpen}
          onClick={() => setLegendOpen(open => !open)}>{legendOpen ? 'Hide list' : 'Show list'}</button></div>
      {legendOpen && <div className="pmi-filters" role="group" aria-label="Visible PMI bundles">
        <div><strong>{view} · {annotations.length}/{allAnnotations.length}</strong>
          <button type="button" onClick={() => show(new Set())}>All</button>
          <button type="button" onClick={() => show(new Set(groups.keys()))}>None</button>
          <button type="button" onClick={() => show(null)} title="Reset this view to its initial PMI selection">Default</button>
        </div>
        {[...groups].map(([name, group]) => <div key={name}>
          <label>
            <input type="checkbox" checked={!hidden.has(name)} onChange={event => {
              const next = new Set(hidden);
              if (event.target.checked) next.delete(name); else next.add(name);
              show(next);
            }} />
            {name || (groups.size === 1 ? 'All PMI' : 'Other PMI')} <small>{group.view && group.view + ' · '}{group.count}</small>
          </label>
          {groups.size > 1 && <button type="button" aria-label={'Show only ' + (name || 'Other PMI')}
            onClick={() => show(new Set([...groups.keys()].filter(key => key !== name)))}>Only</button>}
        </div>)}
        <small>Exports include all PMI. Edit bundles in Label.</small>
      </div>}
      <div className="pmi-visible-list">
        {canArrange && <div className="pmi-layout-controls">
          <small>Drag callouts to rearrange them. GLB uses this layout.</small>
          {labels.some(label => offsets[label.key]) && <button type="button" onClick={() => {
            const next = { ...offsets };
            for (const label of labels) delete next[label.key];
            props.onPmiOffsetsChange?.(next);
          }}>Reset layout</button>}
        </div>}
        {legendOpen && annotations.map((item, i) => <div key={item.id} className="pmi-legend-row">
          {pmiStyle === 'markers' && <b style={{ background: markerColor(i) }}>{i + 1}</b>}<span>{item.name}</span> {item.text}</div>)}
        {legendOpen && pmiStyle === 'markers' && <small>Numbers follow the visible list. Each colour marks its referenced surface.</small>}
      </div>
    </aside>}
  </div>;
}
/** An explicit "Use WebGL" choice is remembered per browser; the automatic probe result is not. */
const RENDERER_CHOICE_KEY = "helios.viewport.renderer";
const CHOSEN_WEBGL = "You chose WebGL for this browser.";
function readRendererChoice(): string | undefined {
  try { return localStorage.getItem(RENDERER_CHOICE_KEY) === "webgl" ? CHOSEN_WEBGL : undefined; } catch { return undefined; }
}
function writeRendererChoice(webgl: boolean) {
  try { if (webgl) localStorage.setItem(RENDERER_CHOICE_KEY, "webgl"); else localStorage.removeItem(RENDERER_CHOICE_KEY); } catch { /* storage unavailable */ }
}

function ViewportRenderer(props: Props) {
  const [generation, setGeneration] = useState(0);
  const [fallback, setFallback] = useState<string | null | undefined>(readRendererChoice);
  useEffect(() => { let live = true; void probeWebGpu().then(reason => { if (live) setFallback(current => current ?? reason); }); return () => { live = false; }; }, []);
  const [proxyError, setProxyError] = useState<string | null>(null);
  useEffect(() => {
    const model = props.model;
    if (!fallback || !model?.displayMeshDeferred) return;
    let live = true;
    setProxyError(null);
    void model.ensureDisplayMesh().then(() => { if (live) setGeneration(value => value + 1); },
      error => { if (live) setProxyError(String(error)); });
    return () => { live = false; };
  }, [fallback, props.model, props.model?.revision]);
  if (fallback && props.model?.displayMeshDeferred)
    return <section className="viewport-shell"><div className="viewport-status" role="status">{proxyError ?? 'Preparing surface mesh for WebGL...'}</div></section>;
  if (fallback === undefined) return <section className="viewport-shell" aria-label="3D viewport" aria-busy="true"><div className="viewport-status" role="status">Preparing viewport…</div></section>;
  if (fallback !== null)
    return (
      <div className="viewport-fallback" data-display-host="transitional-webgl">
        <Suspense fallback={<div className="viewport-status" role="status">Preparing the WebGL viewport…</div>}>
          <LegacyViewport {...props} />
        </Suspense>
        <div className="selection-actions">{props.selectionActions}</div>
        {fallback.startsWith(CHOSEN_WEBGL)
          ? <button type="button" className="viewport-renderer-note" title="Drawing with WebGL by your choice. Click to try WebGPU again."
              onClick={() => { writeRendererChoice(false); setFallback(undefined); void probeWebGpu().then(reason => setFallback(current => current ?? reason)); }}>WebGL</button>
          : <small className="viewport-renderer-note" title={`Drawing with WebGL. ${fallback}`} aria-label={`Drawing with WebGL. ${fallback}`}>WebGL</small>}
      </div>
    );
  return (
    <TelosViewport
      key={generation}
      {...props}
      onRetry={() => setGeneration((value) => value + 1)}
      onUnavailable={reason => { if (reason.startsWith(CHOSEN_WEBGL)) writeRendererChoice(true); setFallback(reason); }}
    />
  );
}

/** An edge within a few pixels in `auto` mode (unless Alt is held), else the face under the pointer. */
/** Whether an edge is lit for the finish being picked. */
function finishLit(highlight: FinishHighlight | null | undefined, edgeId: string | number | undefined) {
  return !!highlight && edgeId !== undefined && highlight.admitted.has(String(edgeId));
}
/** Lit edges are gold; while picking, the rest fade back so the lit ones stand out. */
function edgeColor(theme: ThemeName, finishable: boolean, picking = false): [number, number, number, number] {
  if (finishable) return [0.95, 0.62, 0.05, 1];
  const alpha = picking ? 0.3 : 0.85;
  return theme === "bronze-age" ? [0.18, 0.22, 0.2, alpha] : [0.3, 0.35, 0.32, alpha];
}

function pickAt(host: TelosHost, pixel: [number, number], mode: Props['selectionMode'], faceOnly: boolean) {
  return host.picker.pick(pixel, mode === 'auto' && faceOnly ? 'face' : mode);
}

function TelosViewport(props: Props & { onRetry(): void; onUnavailable(reason: string): void }) {
  const container = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null),
    host = useRef<TelosHost | null>(null);
  const latest = useRef(props);
  latest.current = props;
  const modelKey = useRef<string | null>(null),
    viewKey = useRef<string | null>(null);
  const [diagnostic, setDiagnostic] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [authoredCamera, setAuthoredCamera] = useState('');
  const [inspectionMode, setInspectionMode] = useState<SurfaceInspectionMode>("normal");
  const [inspectionOpen, setInspectionOpen] = useState(false);
  const [isolatedFaceKey, setIsolatedFaceKey] = useState("");
  // A closed inspector shouldn't create a second display scene or tens of thousands
  // of option elements. A picked face can still be isolated with the panel closed.
  const inspectionMesh = props.model?.mesh;
  const inspectable = inspectionMesh?.definitions.some(definition => definition.ranges?.length);
  const needFaces = inspectionOpen || !!isolatedFaceKey;
  const inspectionFaces = useMemo(() => inspectionMesh && needFaces
    ? surfaceInspectionFaces(fromDisplayMesh(inspectionMesh)) : [], [inspectionMesh, needFaces]);
  const isolatedFace = inspectionFaces.find(face => face.key === isolatedFaceKey);
  const inspection = useRef({ mode: inspectionMode, face: isolatedFace });
  inspection.current = { mode: inspectionMode, face: isolatedFace };
  // Reuse the worker's exact revision for selection and fallback. Ignore late
  // deliveries after a rebuild, a preview swap or viewport disposal.
  const pending = useRef<{ model: ModelSession; promise: Promise<boolean> } | null>(null);
  const requestProxy = useEffectEvent((model: ModelSession): Promise<boolean> => {
    if (pending.current?.model === model) return pending.current.promise;
    const revision = model.revision;
    const active = () => !!host.current && latest.current.model === model && model.revision === revision;
    const promise = model.ensureDisplayMesh().then(() => {
      if (!active()) return false;
      apply();
      return true;
    }).catch(error => {
      if (active()) setDiagnostic(String(error));
      return false;
    }).finally(() => { if (pending.current?.model === model) pending.current = null; });
    pending.current = { model, promise };
    return promise;
  });
  const retained = useRef<{ inputs: unknown[]; highlights: ViewportHighlights | null; bodies: number } | null>(null);
  const apply = useEffectEvent(() => {
    const current = host.current;
    if (!current) return;
    const value = latest.current;
    current.setAA(value.aaMode ?? "SpatialOnly", value.aaDebug ?? "color");
    current.setPresentation(HELIOS_PRESENTATIONS[value.theme]);
    const selected =
      value.model && value.selectedEntityId
        ? value.model.selectionForEntity(value.selectedEntityId)
        : { occurrenceIds: [], ranges: [] };
    const selectedIds = new Set(selected.occurrenceIds);
    const topology = !!value.selectedTopologyId;
    // The primary selection and any further picks, each a face or an edge of one occurrence.
    const targets = [
      ...(value.selectedTopologyId ? [{ occurrenceId: value.selectedOccurrenceId ?? null, topologyId: value.selectedTopologyId }] : []),
      ...(value.extraSelections ?? []),
    ];
    // Only body selection changes the model material. Topology and measurement
    // witnesses use a separate draw batch, preserving proxies and camera state.
    const inputs = [current, value.model, value.model?.revision, value.model?.mesh, value.model?.displayMeshDeferred,
      value.pose, value.theme, value.displayMode, value.modelView, value.showConcepts, value.wireframePreview,
      value.placementGuide, value.placingFeature, value.finishHighlight, value.candidateFaces,
      value.pmiAnnotations?.length ? value.pmiAnnotations : null, value.pmiStyle, inspection.current.mode,
      inspection.current.face, topology ? null : value.selectedEntityId ?? null];
    const previous = retained.current;
    if (!previous || value.candidateFaces?.size || (value.model?.displayMeshDeferred && topology)
      || inputs.some((input, i) => input !== previous.inputs[i])) {
      const scene: TelosScene = value.model
        ? fromDisplayMesh(posedMesh(value.model.mesh, value.pose))
        : { meshes: [], lines: [], fields: [] };
      if (value.model?.displayMeshDeferred && (!scene.fields.length || scene.fields.some(field => current.needsFieldFallback(field))
        || value.modelView || value.placingFeature || value.candidateFaces?.size || value.selectedTopologyId
        || inspection.current.mode === "patches" || inspection.current.face)) {
        void requestProxy(value.model);
        return;
      }
      const authoredMaterials = new Set(value.model?.mesh.occurrences.filter(o => o.material).map(o => o.id));
      const meshes: TelosMesh[] = scene.meshes.map((mesh) => ({
        ...mesh,
        material: pmiBodyMaterial(mesh.material, !!value.pmiAnnotations?.length,
          authoredMaterials.has(mesh.identity.occurrenceId)),
        selected: !topology && selectedIds.has(mesh.identity.occurrenceId),
        visible: value.displayMode !== "wireframe",
      }));
      const targeted = (topologyId: string | number | undefined, occurrenceId: string) => topologyId !== undefined && targets.some(t => t.topologyId === String(topologyId)
        && (t.occurrenceId ? t.occurrenceId === occurrenceId : selectedIds.has(occurrenceId)));
      if (value.model && value.candidateFaces?.size) {
        const selectable = [...scene.meshes, ...scene.fields.filter(f => f.proxy).map(f => ({
          definition: f.proxy!, identity: f.identity, transform: f.transform!, material: f.material,
        }))];
        // Where the command in progress can act: tinted like a hover, under any selection.
        for (const mesh of selectable)
          for (const range of mesh.definition.ranges ?? [])
            if (value.candidateFaces.has(String(range.faceId)) && !targeted(range.faceId, mesh.identity.occurrenceId))
              meshes.push({ ...mesh, triangleRange: range, pickable: false,
                identity: { ...mesh.identity, overlayId: "candidate:" + range.faceId },
                hovered: true, overlay: true });
      }
      const lines = scene.lines.map((line) => {
        const finishable = finishLit(value.finishHighlight, line.identity.edgeId);
        return {
          ...line,
          selected: !topology && selectedIds.has(line.identity.occurrenceId),
          widthPixels: finishable ? 3 : 1,
          visible: value.displayMode !== "shaded" || finishable,
          color: edgeColor(value.theme, finishable, !!value.finishHighlight),
        };
      });
      const concepts = value.showConcepts && value.model ? conceptWireframe(posedMesh(value.model.mesh, value.pose)) : [];
      const preview = value.wireframePreview ? operationPreviewWireframe(value.wireframePreview) : [];
      canvas.current?.setAttribute("data-operation-preview-wires", String(preview.length / 2));
      canvas.current?.setAttribute("data-concept-wires", String(concepts.length / 2));
      canvas.current?.setAttribute("data-finish-highlight", JSON.stringify(value.finishHighlight
        ? { kind: value.finishHighlight.kind, admitted: value.finishHighlight.admitted.size, refused: value.finishHighlight.refused.size } : null));
      const displayScene = { ...scene, meshes, lines, fields: scene.fields.map(f=>({...f, selected:!topology && selectedIds.has(f.identity.occurrenceId), visible:value.displayMode !== "wireframe"})) };
      const inspected = inspectSurfaces(inspection.current.mode === "normal" && !inspection.current.face ? displayScene : scene,
        inspection.current.mode, inspection.current.face);
      const presentation = value.modelView ? modelViewScene(scene, value.modelView) : null;
      if (presentation) canvas.current?.setAttribute('data-model-view', JSON.stringify({ mode: value.modelView?.mode,
        parts: new Set(presentation.meshes.map(m => m.identity.occurrenceId)).size, caps: presentation.meshes.filter(m => m.unlit).length }));
      else canvas.current?.removeAttribute('data-model-view');
      current.setScene(presentation ?? { ...inspected, meshes: [...inspected.meshes, ...pmiMeshes(value.pmiAnnotations, value.pmiStyle)],
        lines: [...inspected.lines, ...concepts, ...preview, ...placementLines(value.placementGuide), ...pmiLines(value.pmiAnnotations, value.pmiStyle)] });
      canvas.current?.setAttribute('data-feature-placement', JSON.stringify(value.placementGuide ? { center: value.placementGuide.center, diameter: value.placementGuide.diameter, selector: value.placementGuide.selection.selector } : null));
      canvas.current?.setAttribute("data-surface-inspection", JSON.stringify({ mode: inspection.current.mode,
        isolatedFace: inspection.current.face ?? null,
        deferredMesh: !!value.model?.displayMeshDeferred,
        bodyTriangles: value.model?.mesh.definitions.reduce((sum, d) => sum + d.indices.length / 3, 0),
        usesFieldProxy: scene.fields.some(field => field.proxy) && (!!inspection.current.face || inspection.current.mode === "patches"),
        visibleMeshes: current.scene.meshes.filter(mesh => mesh.visible !== false && !mesh.overlay).length,
        visibleFields: current.scene.fields.filter(field => field.visible !== false).length,
        visibleEdges: current.scene.lines.filter(line => line.visible !== false && line.identity.edgeId !== undefined).length }));
      retained.current = {
        inputs,
        highlights: presentation || inspection.current.mode !== "normal" || inspection.current.face
          ? null : new ViewportHighlights(current, displayScene),
        bodies: meshes.filter(mesh => mesh.selected && !mesh.overlay).length,
      };
    }
    const { highlights, bodies } = retained.current!;
    const witnesses = measurementLines(value.measurement ?? null);
    if (!highlights && !value.modelView) current.setHighlights([], witnesses);
    const counts = highlights?.select(targets, selectedIds, witnesses) ?? { edges: 0, faces: 0 };
    canvas.current?.setAttribute('data-topology-highlight', JSON.stringify({ edge: value.selectedTopologyId, targets: targets.length,
      ...counts, bodies, occurrence: value.selectedOccurrenceId ?? null }));
    current.grid = true;
    current.gridPlane = "xy";
    current.background = clearColor(
      value.theme === "bronze-age" ? "#111814" : "#e9ece8",
    );
    const key = value.model
      ? value.model.id + ":" + value.model.revision + (value.modelView?.mode === 'explode' ? ':' + value.modelView.axis :
        value.modelView?.mode === 'sequence' ? ':sequence' :
          value.modelView?.mode === 'tool' ? ':tool:' + value.modelView.check.part : '')
      : null;
    if (modelKey.current !== key) {
      modelKey.current = key;
      current.fit();
      // The first frame may still be sizing the canvas or uploading the scene; frame the model
      // again once both have settled, so a newly opened part is never shown from inside a face.
      requestAnimationFrame(() => requestAnimationFrame(() => { if (modelKey.current === key) { current.fit(); current.invalidate(); } }));
    }
    const view = value.viewMode + ":" + value.viewCommand;
    if (viewKey.current !== view) {
      viewKey.current = view;
      current.camera.mode = value.viewMode;
      const command = value.viewCommand.split("-")[0];
      if (command !== 'authored') setAuthoredCamera('');
      if (command === 'authored' && value.model?.mesh.cameras?.[0]) {
        const camera = value.model.mesh.cameras[0];
        current.camera.applyDisplayCamera(camera); setAuthoredCamera(camera.name);
      }
      applyNamedView(current.camera, command);
      if (command === "fit") current.fit();
      if (command === "fitselection" && selectedIds.size)
        current.fit(selectedIds);
      current.camera.update();
    }
    current.invalidate();
    if (canvas.current) {
      const state = JSON.parse(canvas.current.getAttribute("data-surface-inspection") ?? "{}");
      canvas.current.setAttribute("data-surface-inspection", JSON.stringify({ ...state,
        camera: { position: current.camera.position.toArray(), target: current.camera.target.toArray(),
          up: current.camera.up.toArray(), span: current.camera.span, mode: current.camera.mode } }));
    }
  });
  useEffect(() => {
    let disposed = false;
    const initialization = new AbortController();
    const element = canvas.current;
    if (!element) return;
    let release: PointerEvent | null = null;
    const rememberRelease = (event: PointerEvent) => { release = event; };
    const click = (event: MouseEvent) => {
      const point = pickPixel(event, release, element.getBoundingClientRect(), host.current?.camera);
      release = null;
      selectAt(event, point);
    };
    const selectAt = (event: MouseEvent, point: [number, number]) => {
      const current = host.current;
      if (!current || latest.current.modelView) return;
      if (latest.current.model?.displayMeshDeferred) {
        void requestProxy(latest.current.model).then(ok => { if (ok) selectAt(event, point); });
        return;
      }
      const value = latest.current,
        hit = pickAt(current, point, value.selectionMode, event.altKey);
      element.setAttribute("data-surface-inspection-pick", JSON.stringify(hit ?? null));
      if (inspection.current.mode !== "normal" && hit?.faceId !== undefined)
        setIsolatedFaceKey(inspectionFaceKey(hit.occurrenceId, hit.faceId));
      const selection =
        hit && hit.definitionId
          ? hit.edgeId
            ? value.model?.describeEdgeSelection(
                hit.definitionId,
                String(hit.edgeId),
                hit.occurrenceId,
              )
            : value.model?.describeSelection(
                hit.definitionId,
                hit.triangleIndex ?? 0,
                hit.occurrenceId,
              )
          : null;
      value.onSelect(
        selection?.semanticEntityId ?? null,
        selection?.faceId ?? null,
        selection,
        { additive: event.ctrlKey || event.metaKey || event.shiftKey },
      );
    };
    const cameraRay = (p: [number, number]) => {
      const ray = host.current!.camera.worldRay(p); return { origin: ray.origin.toArray(), direction: ray.direction.toArray() };
    };
    const unbindPlacement = bindFeaturePlacement(element, () => latest.current, cameraRay, p => {
      const hit = host.current?.picker.pick(p, 'face');
      return hit?.definitionId ? latest.current.model?.describeSelection(hit.definitionId, hit.triangleIndex ?? 0, hit.occurrenceId) ?? null : null;
    });
    const move = (event: PointerEvent) => {
      const current = host.current;
      if (!current || event.buttons) return;
      if (latest.current.model?.displayMeshDeferred) {
        if (event.type !== "pointerleave") void requestProxy(latest.current.model);
        return;
      }
      const hit =
        event.type === "pointerleave"
          ? null
          : pickAt(current, pickPixel(event, null, element.getBoundingClientRect(), current.camera), latest.current.selectionMode, event.altKey);
      retained.current?.highlights?.pointAt(hit?.occurrenceId, hit?.edgeId);
    };
    element.addEventListener("pointerup", rememberRelease, true);
    element.addEventListener("click", click);
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerleave", move);
    void TelosHost.create(element, setDiagnostic, initialization.signal, {
      residentPrisms: new URLSearchParams(globalThis.location.search).get("tessellation") === "resident",
    })
      .then((current) => {
        if (disposed) {
          current.dispose();
          return;
        }
        host.current = current;
        current.onFieldValidated = () => { if (!disposed) { retained.current = null; apply(); } };
        current.camera.up.set(...WORLD_UP);
        current.attach(container.current!);
        apply();
        setReady(true);
        if (latest.current.captureRef)
          latest.current.captureRef.current = () => {
            current.render();
            return element.toDataURL("image/png");
          };
        if (latest.current.projectRef)
          latest.current.projectRef.current = (point) => {
            const [x, y, z] = current.camera.project(point);
            return z < 0 || z > 1 ? null : [x, y, z];
          };
        if (latest.current.rayRef) latest.current.rayRef.current = cameraRay;
      })
      .catch((error) => {
        // Telos never started: the WebGL renderer can still show the model.
        if (!disposed) latest.current.onUnavailable(`WebGPU could not start (${error instanceof Error ? error.message : String(error)}).`);
      });
    return () => {
      unbindPlacement();
      disposed = true;
      initialization.abort();
      element.removeEventListener("pointerup", rememberRelease, true);
      element.removeEventListener("click", click);
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerleave", move);
      if (latest.current.captureRef) latest.current.captureRef.current = null;
      if (latest.current.projectRef) latest.current.projectRef.current = null;
      if (latest.current.rayRef) latest.current.rayRef.current = null;
      host.current?.dispose();
      host.current = null;
    };
  }, []);
  useEffect(() => {
    apply();
  }, [props.finishHighlight, props.candidateFaces, props.measurement, props.extraSelections, props.pmiStyle, props.pmiAnnotations, props.showConcepts, props.model, props.model?.revision, props.wireframePreview, props.pose, props.selectedEntityId, props.selectedTopologyId, props.selectedOccurrenceId,
    props.theme, props.displayMode, props.viewMode, props.viewCommand, props.aaMode, props.aaDebug,
    inspectionMode, isolatedFaceKey, props.placementGuide, props.placingFeature, props.modelView]);
  useEffect(() => { setIsolatedFaceKey(""); }, [props.model?.id, props.model?.revision]);
  return (
    <section
      className="viewport-shell"
      aria-label="3D viewport"
      data-display-host="three-telos"
      aria-busy={!ready || !!props.busyMessage}
    >
      <div className="viewport-canvas" ref={container} data-testid="viewport">
        <div className="selection-actions">
          {props.selectionActions}
          {!props.modelView && inspectable && <details open={inspectionOpen} onToggle={event => setInspectionOpen(event.currentTarget.open)}
            style={{ padding: 8, maxWidth: "min(390px, 100%)", color: props.theme === "bronze-age" ? "#eef4f1" : "#17221f",
            background: props.theme === "bronze-age" ? "#17221f" : "#f4f5f2" }}>
            <summary>Surface / trim inspection</summary>
            <label>View <select aria-label="Surface inspection view" value={inspectionMode}
              onChange={event => setInspectionMode(event.target.value as SurfaceInspectionMode)}>
              <option value="normal">Normal</option><option value="surfaces">Surfaces only</option>
              <option value="wire">BRep wire only</option><option value="overlay">Translucent + wire</option>
              <option value="patches">Face colours + wire</option>
            </select></label>
            <div><label>Face <select aria-label="Isolated display face" value={isolatedFaceKey}
              style={{ maxWidth: 300 }} onChange={event => setIsolatedFaceKey(event.target.value)}>
              <option value="">All faces</option>{inspectionOpen && inspectionFaces.map(face => <option key={face.key} value={face.key}>
                {face.occurrenceId} · {face.faceId}</option>)}
            </select></label></div>
            <small>Red lines are source BRep edges. Views preserve the camera. Click a surface to isolate it.
              {props.model?.mesh.definitions.some(definition => definition.cir?.qualification === "cir-qualified") &&
                " Face colours and isolated faces use the retained BRep mesh proxy; whole-model views show the field."}
              {isolatedFace && " Wire shows occurrence edges; this packet has no face-edge adjacency."}
            </small>
          </details>}
        </div>
        {!!props.model?.mesh.cameras?.length && <select aria-label="Scene camera" style={{position:"absolute",left:12,top:48,zIndex:2}}
          value={authoredCamera} onChange={event=>{ setAuthoredCamera(event.target.value); const camera=props.model?.mesh.cameras?.find(c=>c.name===event.target.value); if(camera && host.current) { host.current.camera.applyDisplayCamera(camera); host.current.invalidate(); } else if (!event.target.value && host.current) { host.current.fit(); host.current.invalidate(); } }}>
          <option value="">Fit view</option>{props.model.mesh.cameras.map(c=><option key={c.name}>{c.name}</option>)}
        </select>}
        <canvas
          ref={canvas}
          aria-label="Engineering WebGPU viewport"
          style={{ width: "100%", height: "100%", display: "block" }}
        />
      </div>
      <div className="axis-labels" aria-hidden="true">
        <span className="axis-x">X</span>
        <span className="axis-y">Y</span>
        <span className="axis-z">Z</span>
      </div>
      {!props.model && ready && !props.busyMessage && (
        <div className="viewport-empty">
          <strong>Build your first model</strong>
          <span>Open a Firmament file, edit its source, then Build.</span>
          <small>Drag to orbit · Shift-drag to pan · Scroll to zoom</small>
        </div>
      )}
      {!diagnostic && (!ready || props.busyMessage) && (
        <div className="viewport-status" role="status">
          {props.busyMessage ?? "Preparing viewport…"}
        </div>
      )}
      {(diagnostic || props.errorMessage) && (
        <div className="viewport-status viewport-error" role="alert">
          {diagnostic
            ? "The viewport could not render. Your model is retained."
            : props.errorMessage}
          {diagnostic && (
            <>
              <details>
                <summary>Details</summary>
                {diagnostic}
              </details>
              <div className="viewport-error-actions">
                <button onClick={props.onRetry}>Restart viewport</button>
                <button onClick={() => props.onUnavailable(`${CHOSEN_WEBGL} WebGPU stopped (${diagnostic}).`)}>Use WebGL</button>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
}
