import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { checkImportSize, importedProject, isStep, readDesign, stepTextSha256 } from '../app/localProject';
import { Checkpoints, type Checkpoint } from '../version-control/checkpoints';
import { ExampleGallery } from './ExampleGallery';
import { loadShowcase, type WorkspaceProject } from './catalog';
import { useTheme } from '../themes/useTheme';
import { assemblySource, emptyModelSource } from '../sdk/samples';
import { HeroStatements } from './HeroStatements';
import { LocalHostControl } from '../desktop/LocalHostControl';
import { KnotLogo } from '../branding/KnotLogo';
import { navigate, routeHref, routeParams } from '../navigation';
import { artifactBuild } from '../platform/target';

const storage = new Checkpoints();
const Quotes = lazy(() => import('../quote/QuoteWorkspace'));
const ContourWorkspace = lazy(() => import('../cam/ContourWorkspace'));
const Editor = lazy(() => import('../app/HeliosApp').then(module => ({ default: module.HeliosApp })));
export function ShowcaseApp() {
  const [theme, setTheme] = useTheme();
  const [quoting, setQuoting] = useState(false);
  const [fixtures,setFixtures]=useState(false);
  const [workspace, setWorkspace] = useState<WorkspaceProject | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [chooseBase, setChooseBase] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [drafts, setDrafts] = useState<Checkpoint[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (workspace) { setDrafts([]); return; }
    let active = true;
    void storage.list('local-drafts').then(items => { if (active) setDrafts(items); },
      () => { if (active) setError('Local drafts unavailable. Use Save source to keep a copy of your design.'); });
    return () => { active = false; };
  }, [workspace]);
  const openDesign = async (files: File[]) => {
    if (!files.length || opening) return;
    setOpening('local'); setError('');
    try {
      checkImportSize(files);
      let design;
      if (files.length===1 && isStep(files[0].name)) {
        const {prepareStepImport}=await import('../sdk/CadRuntime');
        const file=files[0];
        const assembly=await prepareStepImport(file,new AbortController().signal);
        if (assembly) design=assembly;
        else {
          const text=await file.text();
          design=importedProject(file.name,text,await stepTextSha256(text));
        }
      } else design=await readDesign(files);
      setChooseBase(false);
      setWorkspace({ ...design, title: design.root.replace(/\.[^.]+$/, '') });
    } catch (error) { setError(error instanceof Error ? error.message : 'Could not open that design.'); }
    finally { setOpening(null); }
  };
  const rename = async (id: string, title: string) => {
    if (!title.trim()) return;
    try {
      const renamed = await storage.renameDraft(id, title);
      setDrafts(items => items.map(item => item.id === id ? renamed : item));
      setRenaming(null);
    } catch { setError('Could not rename this local draft.'); }
  };
  const forget = async (item: Checkpoint) => {
    if (!confirm('Delete the local draft of ' + item.title + '? Downloaded files are unaffected.')) return;
    try {
      await storage.removeDraft(item.id);
      setDrafts(items => items.filter(d => d.id !== item.id));
    } catch { setError('Could not delete this local draft.'); }
  };
  const create = (kind: 'part' | 'assembly') => {
    const root = `untitled-${kind}.firmament`;
    setError('');
    setRenaming(null); setChooseBase(kind === 'part');
    setWorkspace({ title: `Untitled ${kind}`, root, documents: { [root]: kind === 'part' ? emptyModelSource : assemblySource } });
  };
  const open = async (id: string) => {
    if (opening) return;
    setOpening(id); setError('');
    try { setChooseBase(false); setWorkspace(await loadShowcase(id)); }
    catch (error) { setError(error instanceof Error ? error.message : 'The example could not be opened.'); }
    finally { setOpening(null); }
  };
  useEffect(() => { const example = routeParams().get('example'); if (example) void open(example); }, []);
  useEffect(() => {
    if (workspace) return;
    const help = (event: KeyboardEvent) => { if (event.key === 'F1') { event.preventDefault(); navigate('/learn'); } };
    addEventListener('keydown', help); return () => removeEventListener('keydown', help);
  }, [workspace]);
  if (workspace) return <Suspense fallback={<div className="app-loading"><span className="spinner" />Opening your engineering workspace…</div>}><Editor initialWorkspace={workspace} chooseBase={chooseBase} onShowcase={() => setWorkspace(null)} /></Suspense>;
  if (quoting) return <Suspense fallback={<div className="app-loading">Opening quotes…</div>}><Quotes close={() => setQuoting(false)} /></Suspense>;
  if (fixtures) return <Suspense fallback={<div className="app-loading">Opening CAM…</div>}><ContourWorkspace close={()=>setFixtures(false)}/></Suspense>;
  return <div className="welcome-shell">
    <header className="welcome-header"><a className="welcome-brand" href={routeHref('/')} aria-label="Aetheris Helios home"><KnotLogo /><span>Aetheris Helios</span></a><nav><a href={routeHref('/learn')}>Learn</a>{!artifactBuild && <><a href={routeHref('/discover')}>Explore</a><a href={routeHref('/projects')}>My projects</a></>}<button className="theme-toggle" aria-label={theme === 'bronze-age' ? 'Use light theme' : 'Use dark theme'} onClick={() => setTheme(theme === 'bronze-age' ? 'apollonia' : 'bronze-age')}>{theme === 'bronze-age' ? 'Light' : 'Dark'}</button>{!artifactBuild && <LocalHostControl />}</nav></header>
    <main className="welcome-main"><section className="welcome-hero" aria-label="Create a model"><div className="welcome-lockup"><KnotLogo hero /><h1 className="welcome-wordmark"><span className="welcome-family">Aetheris</span> Helios</h1></div><HeroStatements /><div className="hero-actions"><button className="primary-button" disabled={!!opening} onClick={() => create('part')}>New part <span aria-hidden="true">↗</span></button><button className="primary-button secondary-button" disabled={!!opening} onClick={() => create('assembly')}>New assembly <span aria-hidden="true">↗</span></button>
        <button className="primary-button secondary-button" disabled={!!opening} onClick={() => {
          const file=input.current!; file.accept='.firmament,.firmasm,.zip,.step,.stp'; file.multiple=true; file.click();
        }} title="Choose .firmament, .firmasm, .step or .helios.zip">Open design…</button>
        <button className="primary-button secondary-button" disabled={!!opening} onClick={() => {
          const file=input.current!; file.accept='.step,.stp'; file.multiple=false; file.click();
        }}>Import STEP…</button>
        <button className="primary-button secondary-button" disabled={!!opening} onClick={() => setQuoting(true)}>Quote parts <span aria-hidden="true">↗</span></button>
        <button className="primary-button secondary-button" disabled={!!opening} onClick={()=>setFixtures(true)}>Contour jaws <span aria-hidden="true">↗</span></button>
        <input ref={input} hidden type="file" multiple accept=".firmament,.firmasm,.zip,.step,.stp" onChange={event => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = '';
          void openDesign(files);
        }} />
      </div></section>
      {!!drafts.length && <section className="local-drafts" aria-label="Local drafts">
        <header><strong>Continue editing</strong><span>Saved in this browser</span>
          {drafts.length > 3 && <button onClick={() => setExpanded(!expanded)}>{expanded ? 'Show latest' : 'All drafts (' + drafts.length + ')'}</button>}
        </header>
        {(expanded ? drafts : drafts.slice(0, 3)).map(item => <div key={item.id}>
          {renaming === item.id ? <form onSubmit={event => {
            event.preventDefault();
            void rename(item.id, String(new FormData(event.currentTarget).get('title') ?? ''));
          }}>
            <input name="title" autoFocus required pattern=".*\S.*" aria-label="Design name" maxLength={80} defaultValue={item.title}
              onFocus={event => event.target.select()} onKeyDown={event => { if (event.key === 'Escape') setRenaming(null); }} />
            <button type="submit">Save name</button>
            <button type="button" onClick={() => setRenaming(null)}>Cancel</button>
          </form> : <>
          <button disabled={!!opening} onClick={() => {
            setChooseBase(false); setError('');
            setWorkspace({ ...item.project, title: item.title, draftId: item.id.slice('draft:'.length) });
          }}><strong>{item.title}</strong><span>{item.project.root}</span><time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time></button>
          <button disabled={!!opening} aria-label={'Rename local draft of ' + item.title} onClick={() => setRenaming(item.id)}>Rename</button>
          <button disabled={!!opening} aria-label={'Delete local draft of ' + item.title} onClick={() => void forget(item)}>Delete</button></>}
        </div>)}
      </section>}
      {error && <p className="showcase-error" role="alert">{error}</p>}<ExampleGallery onOpen={id => void open(id)} opening={opening} />
    </main><footer className="welcome-footer"><span>Aetheris Helios</span><span>Preview</span></footer>
  </div>;
}
