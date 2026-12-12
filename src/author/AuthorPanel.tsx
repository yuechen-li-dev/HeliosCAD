import { drawingSummary } from '../sdk/drawingCoverage';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError, request } from '../cloud/api';
import { AgentWorkspace, runAgent, type AgentGateway, type AgentTurn } from './agentWorkspace';
import { cloneProject, sameProject, type EditableWorkspace, type ProjectSnapshot } from '../app/projectSnapshot';
import { projectHashes } from './engineeringEvidence';
import { runLocalAgent } from './localAgent';
import { saveFile } from '../platform/saveFile';
import { claudeEdition, sitesBuild } from '../platform/target';
import { capability, type Sample } from '../platform/claude';
import { runClaudeAuthor } from './claudeAuthor';
import { browserGateway, browserProviders, connectBrowserProvider, type BrowserModel, type BrowserProvider } from './browserGateway';
import './author.css';
const gateway: AgentGateway = { async respond(model, snapshot, requirements, input, signal) {
  const documentHashes = await projectHashes(snapshot);
  const result = await request<{ turn: AgentTurn }>('/api/helios/author/respond', { method: 'POST', signal,
    body: JSON.stringify({ model, root: snapshot.root, documents: Object.keys(snapshot.documents), documentHashes, requirements, input, referenceIds: snapshot.referenceIds ?? [] }) });
  return result.turn;
}, async invoke(name, args, snapshot, requirements, signal) {
  return request('/api/helios/author/tools/invoke', { method: 'POST', signal, body: JSON.stringify({ name, arguments: args,
    root: snapshot.root, documentHashes: await projectHashes(snapshot), requirements, referenceIds: snapshot.referenceIds ?? [] }) });
} };
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);
/** Why AI cannot be used right now: no session (sign in) or no reachable Helios host. */
type AccessProblem = 'sign-in' | 'local-session' | 'host' | null;
/** A 401 on the standalone launcher means its local session expired (it has no password sign-in); elsewhere, sign in. */
async function accessProblem(error: unknown): Promise<AccessProblem> {
  if (!(error instanceof ApiError && error.status === 401)) return 'host';
  const status = await request<{ mode: string }>('/__helios/status').catch(() => null);
  return status?.mode === 'desktop' ? 'local-session' : 'sign-in';
}
interface AuthorProvider { id: string; label: string; configured: boolean; credentialVariable: string; models: { id: string; label: string }[] }
interface LocalSettings { configPath: string; defaultProvider: string; error: string | null }
interface ConnectionProbe { connected: boolean; message: string; models: { id: string; label: string }[] }
interface DesktopPairing { token: string; expiresAt: string; configuration: object; message: string }
const desktopLabel = (mode: string) => mode === 'claude-code' ? 'Claude Code' : mode === 'claude-desktop' ? 'Claude Desktop' : 'Antigravity';
const toolActivity: Record<string, string> = {
  read_file: 'Reading source…', edit_file: 'Editing the candidate…', outline: 'Inspecting the project…',
  schema: 'Checking Firmament syntax…', describe_construct: 'Checking Firmament syntax…',
  build: 'Building the candidate…', measure: 'Measuring the candidate…',
};

export function AuthorPanel({ workspace, requirements, onRequirementsChange, onCheckpoint, restoredRevision, onBusyChange, browser = sitesBuild, claude = claudeEdition }: {
  workspace: EditableWorkspace;
  requirements: string;
  onRequirementsChange(value: string): void;
  onCheckpoint(title: string, project: ProjectSnapshot): Promise<void>;
  restoredRevision: number;
  onBusyChange(busy: boolean): void;
  browser?: boolean;
  /** Helios Nightly: the viewer's own Claude answers, through the artifact's `sample` capability. */
  claude?: boolean;
}) {
  const current = useRef(workspace); current.current = workspace;
  const [providers, setProviders] = useState<AuthorProvider[]>([]);
  const [providerId, setProviderId] = useState('openai');
  const [connection, setConnection] = useState(browser ? '' : 'Checking AI connections…');
  const browserKey = useRef('');
  const browserConnect = useRef<AbortController | null>(null);
  const [browserProvider, setBrowserProvider] = useState<BrowserProvider>('openai');
  const [browserModels, setBrowserModels] = useState<BrowserModel[]>([]);
  const [keyError, setKeyError] = useState('');
  const [local, setLocal] = useState<LocalSettings | null>(null);
  const [mode, setMode] = useState('api');
  const [pairings, setPairings] = useState<Record<string, DesktopPairing>>({});
  const desktop = mode === 'claude-code' || mode === 'claude-desktop' || mode === 'antigravity';
  const pairing = pairings[mode];
  const pairingReady = !!pairing && Date.parse(pairing.expiresAt) > Date.now();
  const [probe, setProbe] = useState<ConnectionProbe | null>(null);
  const [lastSeen, setLastSeen] = useState<number | 'unavailable' | null>(null);
  const [clock, setClock] = useState(() => Date.now());
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsMessage, setSettingsMessage] = useState('');
  const [model, setModel] = useState(claude ? 'claude' : 'gpt-6.1-sol');
  /** The viewer's Claude: undefined while resolving, null where this view cannot use it. */
  const [sample, setSample] = useState<Sample | null | undefined>(claude ? undefined : null);
  const [prompt, setPrompt] = useState('');
  const [autoApply, setAutoApply] = useState(!browser);
  // Desktop agents reason between tool calls, so their tasks get a longer default budget.
  const [chosenMinutes, setMinutes] = useState<number | null>(null);
  const minutes = chosenMinutes ?? (desktop ? 20 : claude ? 15 : 5);
  /** The last auto-applied change, so it can be undone in one step while nothing else has changed. */
  const [applied, setApplied] = useState<{ base: ProjectSnapshot; project: ProjectSnapshot } | null>(null);
  const [activity, updateActivity] = useState('');
  function setActivity(value: string) { updateActivity(value); onBusyChange(!!value); }
  const [answer, setAnswer] = useState('');
  const [messages, setMessages] = useState<{ role: 'You' | 'Helios'; text: string }[]>([]);
  const chatEnd = useRef<HTMLDivElement>(null);
  const [outcome, setOutcome] = useState('');
  const [reviewPackage, setReviewPackage] = useState<AgentWorkspace['reviewPackage']>(null);
  const [error, setError] = useState('');
  const [candidate, setCandidate] = useState<{ project: ProjectSnapshot; base: ProjectSnapshot; revision: number; built: boolean } | null>(null);
  function reviewStatus(now: ReturnType<EditableWorkspace['snapshot']>) {
    if (!reviewPackage) return null;
    if (candidate) return candidate.built && candidate.revision === now.revision
      && sameProject(candidate.base, now.project) && sameProject(candidate.project, reviewPackage.project) ? 'Pending candidate' : null;
    return sameProject(now.project, reviewPackage.project) ? 'Current source' : null;
  }
  const review = reviewPackage && reviewStatus(workspace.snapshot());
  useEffect(() => {
    if (reviewPackage && !activity && !review) setReviewPackage(null);
  }, [reviewPackage, activity, review]);
  const [transcript, setTranscript] = useState<unknown[]>([]);
  const cancellation = useRef<AbortController | null>(null);
  const provider = mode === 'codex' ? { id: 'codex', label: 'Codex', configured: !!probe?.connected, credentialVariable: '', models: probe?.models ?? [] } : providers.find(p => p.id === providerId);
  const configured = claude ? !!sample : browser ? browserModels.length > 0 : desktop ? pairingReady : !!provider?.configured;
  const [access, setAccess] = useState<AccessProblem>(null);
  const [statusAttempt, setStatusAttempt] = useState(0);
  useEffect(() => {
    if (claude) {
      let live = true;
      void capability<Sample>('sample').then(async found => {
        // A view that cannot run page tools cannot drive the compiler; treat it as unavailable.
        const tools = found ? await found.limits().then(l => !!l.tools, () => false) : false;
        // `sample` is itself a function: wrap it, or React would call it as a state updater.
        if (live) setSample(() => found && tools ? found : null);
      });
      return () => { live = false; cancellation.current?.abort(); };
    }
    if (browser) return () => { browserConnect.current?.abort(); browserConnect.current = null; cancellation.current?.abort(); browserKey.current = ''; };
    const abort = new AbortController();
    void request<{ providers: AuthorProvider[]; local?: LocalSettings }>('/api/helios/author/status', { signal: abort.signal }).then(status => {
      if (!status.providers?.length) throw new Error('Provider catalog unavailable.');
      setProviders(status.providers); setConnection(''); setAccess(null);
      setLocal(status.local ?? null);
      if (['codex', 'claude-code', 'claude-desktop', 'antigravity'].includes(status.local?.defaultProvider ?? '')) setMode(status.local!.defaultProvider);
      else if (status.local?.defaultProvider) { const p = status.providers.find(p => p.id === status.local!.defaultProvider); if (p) { setProviderId(p.id); setModel(p.models[0].id); } }
    }).catch(async error => { const problem = await accessProblem(error); if (!abort.signal.aborted) { setAccess(problem); setConnection(''); } });
    return () => { abort.abort(); cancellation.current?.abort(); };
  }, [browser, claude, statusAttempt]);
  // Whether the native client has reached Helios's MCP endpoint with this pairing.
  useEffect(() => {
    setLastSeen(null);
    if (!desktop || !pairingReady) return;
    let stopped = false;
    const poll = () => void request<{ lastSeen: string | null }>('/api/helios/author/local/pairing-status', { method: 'POST', body: JSON.stringify({ token: pairing!.token }) })
      .then(status => { if (!stopped) { setLastSeen(status.lastSeen ? Date.parse(status.lastSeen) : null); setClock(Date.now()); } }).catch(() => { if (!stopped) setLastSeen('unavailable'); });
    poll(); const timer = setInterval(poll, 4000);
    return () => { stopped = true; clearInterval(timer); };
  }, [desktop, pairingReady, pairing?.token]);
  useEffect(() => { resetConversation(); }, [workspace.id, restoredRevision]);
  useEffect(() => { if (messages.length || activity || answer) chatEnd.current?.scrollIntoView?.({ block: 'nearest' }); }, [messages, activity, answer, outcome, error]);
  function resetConversation() {
    setTranscript([]); setMessages([]); setCandidate(null); setApplied(null); setAnswer(''); setOutcome(''); setError(''); setReviewPackage(null);
  }
  function changeModel(providerId: string, model: string) {
    setProviderId(providerId); setModel(model);
    setSettingsMessage('');
    resetConversation();
  }
  async function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (browserConnect.current || activity) return;
    const key = String(new FormData(event.currentTarget).get('password') ?? '').trim();
    if (!key) return;
    const keyProvider = key.startsWith('sk-ant-') ? 'anthropic' : key.startsWith('sk-') ? 'openai' : key.startsWith('AIza') ? 'gemini' : null;
    if (keyProvider && keyProvider !== browserProvider) {
      setKeyError('Choose ' + browserProviders[keyProvider].label + ' for this key.');
      return;
    }
    const abort = new AbortController();
    const deadline = window.setTimeout(() => abort.abort(new Error('The connection timed out. Try again.')), 20_000);
    browserConnect.current = abort; setSettingsBusy(true); setKeyError('');
    try {
      const models = await connectBrowserProvider(browserProvider, key, abort.signal);
      abort.signal.throwIfAborted();
      browserKey.current = key;
      setBrowserModels(models);
      changeModel(browserProvider, models[0].id);
    } catch (error) {
      if (browserConnect.current === abort) setKeyError(errorText(error));
    } finally {
      window.clearTimeout(deadline);
      if (browserConnect.current === abort) { browserConnect.current = null; setSettingsBusy(false); }
    }
  }
  function disconnect() {
    browserKey.current = '';
    setBrowserModels([]); setKeyError(''); resetConversation();
  }
  async function settingsAction(action: 'reload' | 'open' | 'test') {
    setSettingsBusy(true); setSettingsMessage('');
    try {
      if (action === 'open') {
        const result = await request<{ message: string }>('/api/helios/author/local/open-config', { method: 'POST', body: '{}' });
        setSettingsMessage(result.message);
      } else if (action === 'reload') {
        const status = await request<{ providers: AuthorProvider[]; local: LocalSettings }>('/api/helios/author/status');
        setProviders(status.providers); setLocal(status.local); setProbe(null); setTranscript([]); setCandidate(null);
        setSettingsMessage(status.local?.error ?? 'Connections reloaded. Test your selected connection before running a task.');
      } else {
        if (desktop) {
          const next = await request<DesktopPairing>('/api/helios/author/local/pair', { method: 'POST', body: JSON.stringify({ provider: mode, pairingToken: pairing?.token }) });
          setPairings(previous => ({ ...previous, [mode]: next })); setSettingsMessage(next.message); return;
        }
        const result = await request<ConnectionProbe>('/api/helios/author/local/test', { method: 'POST', body: JSON.stringify({ provider: mode === 'codex' ? 'codex' : providerId }) });
        if (mode === 'codex') {
          setProbe(result);
          const selected = result.models.some(m => m.id === model) ? model : result.models[0]?.id ?? '';
          if (selected !== model) changeModel(providerId, selected);
        }
        setSettingsMessage(result.message);
      }
    } catch (error) { if (mode === 'codex') setProbe(null); setSettingsMessage(errorText(error)); if (error instanceof ApiError && error.status === 401) setAccess(await accessProblem(error)); }
    finally { setSettingsBusy(false); }
  }
  async function apply(next: NonNullable<typeof candidate>) {
    if (!next.built) throw new Error('The candidate must build successfully before application.');
    if (!sameProject(next.base, current.current.snapshot().project)) throw new Error('The project changed. Start a new task.');
    setActivity('Applying built candidate…');
    try {
      const built = await current.current.apply(next.project, next.revision, 'AI source changes');
      setCandidate(null); setApplied({ base: cloneProject(next.base), project: cloneProject(next.project) });
      setOutcome(built ? 'Working project updated and built.' : 'Source updated; workspace build failed. Last valid geometry retained.');
      try { await onCheckpoint('AI changes applied', next.project); }
      catch { setError('Source applied, but its new checkpoint could not be stored. The pre-task recovery checkpoint is retained.'); }
      if (!built) setError('Source applied, but the workspace build failed. Last valid geometry remains visible; restore a checkpoint to recover.');
    } finally { setActivity(''); }
  }
  async function undoApplied() {
    if (!applied) return;
    const now = current.current.snapshot();
    if (!sameProject(now.project, applied.project)) {
      setError('The source changed after the AI change was applied. Restore the "Before AI task" checkpoint instead.'); setApplied(null); return;
    }
    setActivity('Undoing AI changes…');
    try { await current.current.apply(cloneProject(applied.base), now.revision, 'Undo AI changes'); setApplied(null); setReviewPackage(null); setOutcome('AI changes undone.'); }
    catch (error) { setError(errorText(error)); }
    finally { setActivity(''); }
  }
  async function run() {
    if (!configured || settingsBusy || local?.error || (!desktop && (!model || !prompt.trim()))
      || (browser && candidate?.built) || cancellation.current || current.current.busy) return;
    const task = prompt.trim(), base = current.current.snapshot();
    const abort = new AbortController(); cancellation.current = abort;
    const deadline = setTimeout(() => abort.abort(new Error('Agent time budget reached. Candidate changes were not applied.')), minutes * 60_000);
    let sandbox: AgentWorkspace | undefined;
    setError(''); setAnswer(''); setOutcome(''); setCandidate(null); setReviewPackage(null); setApplied(null); setActivity('Saving recovery checkpoint…');
    if (task) setMessages(previous => [...previous, { role: 'You', text: task }]);
    try {
      await onCheckpoint('Before AI task', base.project);
      sandbox = await AgentWorkspace.create(base.project, abort.signal);
      const activity = (text: string) => {
        if (current.current.snapshot().revision !== base.revision) abort.abort(new Error('The working source changed. Start a new task against the current revision.'));
        setActivity(toolActivity[text] ?? text);
      };
      const input = [...transcript, { role: 'user', content: task }];
      const result = claude ? await runClaudeAuthor(sample!, sandbox, requirements, input, abort.signal, activity, setAnswer)
        : mode !== 'api'
        ? await runLocalAgent(gateway, sandbox, desktop ? '' : model, requirements, input, abort.signal, activity, setAnswer,
          { agent: mode, pairingToken: pairing?.token, applyMode: autoApply ? 'auto' : 'review', budgetMinutes: minutes })
        : await runAgent(browser ? browserGateway(browserProvider, browserKey.current) : gateway, sandbox, model, requirements, input, abort.signal, activity);
      abort.signal.throwIfAborted(); setTranscript(result.transcript); setAnswer(''); setPrompt('');
      if (result.text) setMessages(previous => [...previous, { role: 'Helios', text: result.text }]);
      setReviewPackage(sandbox.reviewPackage ?? null);
      const changed = JSON.stringify(base.project) !== JSON.stringify(sandbox.project);
      if (changed) {
        if (!sandbox.built) { setActivity('Checking candidate build…'); await sandbox.execute('build', {}); }
        abort.signal.throwIfAborted();
        const next = { project: cloneProject(sandbox.project), base: base.project, revision: base.revision, built: sandbox.built };
        setCandidate(next);
        setOutcome(next.built ? 'Candidate built; awaiting application.' : 'Candidate rejected. Working project retained.');
        if (!next.built) setError('The candidate failed its final build. Working source and geometry were retained.');
        else if (autoApply) await apply(next);
      } else setOutcome('Task completed without source changes.');
    } catch (error) { setError(errorText(abort.signal.aborted ? abort.signal.reason : error)); }
    finally { clearTimeout(deadline); sandbox?.dispose(); cancellation.current = null; setActivity(''); }
  }
  return <section className="author-panel" aria-label="AI Author">
    <header className="author-header">
      <div><h2>AI Author</h2>{claude && <span>{sample ? 'Claude · your account' : sample === null ? 'Claude unavailable here' : 'Connecting to Claude…'}</span>}{browser && <span>{configured ? browserProviders[browserProvider].label + ' · ' + model : 'Connect a provider'}</span>}</div>
      <button type="button" className="author-new" disabled={!!activity || !messages.length && !candidate} onClick={resetConversation}>New conversation</button>
    </header>
    <div className="author-body">
      {browser && <div className="author-connection">
        {configured ? <details>
          <summary>Connection</summary>
          <div className="author-connection-fields">
            <label>Model<select aria-label="AI model" value={model} disabled={!!activity} onChange={e => changeModel(browserProvider, e.target.value)}>
              {browserModels.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select></label>
            <button type="button" disabled={!!activity} onClick={disconnect}>Disconnect</button>
          </div>
        </details> : <>
          <label>Provider<select aria-label="AI provider" value={browserProvider} disabled={settingsBusy} onChange={e => {
            setBrowserProvider(e.target.value as BrowserProvider); setKeyError('');
          }}>
            {Object.entries(browserProviders).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
          </select></label>
          <form method="post" autoComplete="on" key={browserProvider} onSubmit={event => void connect(event)}>
            <input id="helios-provider-user" className="author-key-account" aria-hidden="true" tabIndex={-1} name="username" autoComplete="username" value={browserProviders[browserProvider].label} readOnly />
            <label htmlFor="helios-provider-password">API key</label>
            <div className="author-key-entry">
              <input id="helios-provider-password" name="password" type="password" autoComplete="current-password" autoCapitalize="none"
                spellCheck={false} required maxLength={512} readOnly={settingsBusy} placeholder={browserProviders[browserProvider].label + ' API key'} aria-describedby="helios-provider-help" />
              <button type="submit" disabled={settingsBusy}>{settingsBusy ? 'Connecting…' : 'Connect'}</button>
            </div>
          </form>
          <p id="helios-provider-help">Your key goes directly to the selected provider. Helios keeps it in this tab until you disconnect or reload. Your password manager can save it.</p>
          {keyError && <p role="alert">{keyError}</p>}
        </>}
      </div>}
      {access && <div className="author-access" role="status">
        {access === 'local-session'
          ? <p>Your local Helios session has expired. Restart Helios from its launcher, then select Retry.</p>
          : access === 'sign-in'
            ? <p>Sign in to use AI. <a href="/projects?signin=1" target="_blank" rel="noopener">Sign in</a> opens a new tab, so this document stays open here; then select Retry.</p>
          : <p>AI needs the Helios host. Run the standalone Helios app, or start Leviathan for source-workspace development. <a href="https://github.com/yuechen-li-dev/HeliosCAD/blob/main/docs/public/ai-connections.md" target="_blank" rel="noopener">Setup</a></p>}
        <button onClick={() => setStatusAttempt(value => value + 1)}>Retry</button>
      </div>}
      {claude && sample === null && <p role="status">Claude can’t be used in this view. Open Helios Nightly on claude.ai, signed in, and allow it to use Claude when asked. The editor, examples and exports work without it.</p>}
      {claude && sample && !messages.length && <p className="author-claude-note">Claude edits a copy of your project, builds it with the Aetheris compiler and fixes what the compiler reports. Each request uses your own Claude account.</p>}
      {!browser && !claude && <p role="status">{connection || (desktop ? `${desktopLabel(mode)} · native chat and subscription. ${pairingReady ? 'Pairing ready; start a task to grant candidate access.' : 'Prepare or renew your desktop connection below.'}` : mode === 'codex' ? (probe?.connected ? 'Codex · ChatGPT subscription' : 'Test the Codex connection. Sign in with ChatGPT in Codex first.') : configured ? `${provider?.label} · ${local ? 'API usage · local credentials' : 'server credentials'}` : local ? 'Configure this provider in helios.toml, then reload connections.' : `Configure ${provider?.credentialVariable} on the host. Keys stay out of source and chat.`)}</p>}
      {local && <>
        <label>Connection<select aria-label="AI connection" value={mode} disabled={!!activity || settingsBusy} onChange={e => {
          setMode(e.target.value); changeModel(providerId, e.target.value === 'codex' ? probe?.models[0]?.id ?? '' : providers.find(p => p.id === providerId)!.models[0].id);
        }}><option value="api">Provider API key</option><option value="codex">Installed Codex · ChatGPT subscription</option>
          <option value="claude-code">Claude Code · project workspace</option><option value="claude-desktop">Claude Desktop · local MCP</option><option value="antigravity">Antigravity · native desktop chat</option></select></label>
        <details><summary>AI connection settings</summary>
          <p>Local configuration: <code>{local.configPath}</code></p>
          <p>Keys stay on this computer and out of projects, chat and checkpoints. API usage is billed separately from subscriptions.</p>
          {local.error && <p role="alert">{local.error}</p>}
          <button disabled={!!activity || settingsBusy} onClick={() => void settingsAction('open')}>Open configuration folder</button>
          <button disabled={!!activity || settingsBusy} onClick={() => void settingsAction('reload')}>Reload connections</button>
          <button disabled={!!activity || settingsBusy} onClick={() => void settingsAction('test')}>{desktop ? 'Prepare desktop connection' : 'Test connection'}</button>
          {settingsMessage && <p role="status">{settingsMessage}</p>}
        </details>
      </>}
      {desktop && <div className="desktop-agent-connection">
        <p>Chat, sign-in and model selection stay in {desktopLabel(mode)}. Helios grants tools access to the active candidate and owns build, review and checkpoints.</p>
        <p>{mode === 'claude-desktop' ? 'Use Claude Desktop local MCP settings (Developer / Extensions). A project .mcp.json is not loaded by ordinary chat. The generated bridge runs on this computer; no VM localhost access is needed.'
          : mode === 'claude-code' ? 'Open the configured project in the Code workspace and enable its .mcp.json server. Ordinary Claude chat does not load a project MCP configuration.'
          : 'Add the configuration in Antigravity MCP Servers and refresh the server. Its native chat keeps your existing account.'}</p>
        {pairingReady && <p className="desktop-agent-presence" role="status">{lastSeen === 'unavailable'
          ? 'Connection status unavailable. Check the desktop host version or try reconnecting.'
          : lastSeen
          ? `${desktopLabel(mode)} connected ✓ · last call ${Math.max(0, Math.round((clock - lastSeen) / 1000))} s ago`
          : `${desktopLabel(mode)} has not connected yet. Add the MCP configuration and enable the server there.`}</p>}
        {pairing && <>
          <button onClick={() => void navigator.clipboard.writeText(JSON.stringify(pairing.configuration, null, 2)).then(() => setSettingsMessage('MCP configuration copied. Add it to your native client.')).catch(() => setError('Clipboard unavailable. Use the configuration shown below.'))}>Copy MCP configuration</button>
          <button disabled={!!activity || settingsBusy} onClick={() => {
            setSettingsBusy(true);
            void request('/api/helios/author/local/unpair', { method: 'POST', body: JSON.stringify({ token: pairing.token }) })
              .then(() => { setPairings(previous => { const next = { ...previous }; delete next[mode]; return next; }); setSettingsMessage('Desktop connection revoked.'); })
              .catch(error => setError(errorText(error))).finally(() => setSettingsBusy(false));
          }}>Disconnect desktop</button>
          <details><summary>Desktop MCP configuration</summary><pre>{JSON.stringify(pairing.configuration, null, 2)}</pre></details>
          <button onClick={() => void navigator.clipboard.writeText('Use the Helios MCP tools for this. Call task_context first: it has the task (or says the task is this chat request), the project files and how Helios applies the result. Work only through the Helios tools, build until every requested feature is present, then call finish_task with a short summary. Do not edit host files or claim the candidate was applied.').then(() => setSettingsMessage('Task prompt copied. Start the task in Helios, then paste this in your native chat.')).catch(() => setError('Clipboard unavailable. Ask your native client to call Helios task_context, build, then finish_task.'))}>Copy desktop task prompt</button>
          <p>Pairing is limited to eight hours on this local host. Start a task here, then send the copied prompt in {desktopLabel(mode)}. Stop agent revokes the current candidate; your desktop app stays open.</p>
        </>}
      </div>}
      {!browser && !claude && mode === 'api' && <label>Provider<select aria-label="AI provider" value={providerId} disabled={!!activity || settingsBusy || !providers.length} onChange={e => {
        const next = providers.find(p => p.id === e.target.value)!; changeModel(next.id, next.models[0].id);
      }}>{providers.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>}
      {!browser && !claude && !desktop && <label>Model<select aria-label="AI model" value={model} disabled={!!activity || settingsBusy || !provider} onChange={e => changeModel(providerId, e.target.value)}>
        {provider?.models.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select></label>}
      <details className="author-task-settings" open={!(browser || claude) || undefined}>
      <summary>Task settings</summary>
      <div className="author-task-fields">
      <label>Engineering requirements<textarea aria-label="Engineering requirements" value={requirements} disabled={!!activity || workspace.busy} placeholder="Interfaces, envelope, material, tolerances…" onChange={e => { onRequirementsChange(e.target.value); setCandidate(null); setReviewPackage(null); }} /></label>
      <fieldset className="author-apply-mode" disabled={!!activity}><legend>After a successful build</legend>
        <label><input type="radio" name="author-apply-mode" checked={autoApply} onChange={() => setAutoApply(true)} />Apply right away <small>for small steps; a checkpoint is saved first and Undo is one click</small></label>
        <label><input type="radio" name="author-apply-mode" checked={!autoApply} onChange={() => setAutoApply(false)} />Review the diff first <small>for larger changes</small></label>
      </fieldset>
      <label>Task budget (minutes)<input aria-label="Agent time budget" type="number" min="1" max="60" value={minutes} disabled={!!activity} onChange={e => setMinutes(Math.max(1, Math.min(60, Number(e.target.value) || 5)))} /></label>
      </div>
      </details>
      <div className="author-thread" role="log" aria-label="Conversation" aria-relevant="additions">
        {!messages.length && !answer && !activity && <p className="author-empty">Ask about this part or describe a change to its design.</p>}
        {messages.map((message, index) => <div key={index} className={message.role === 'You' ? 'author-message author-message-user' : 'author-message'}>
          <strong>{message.role}</strong><div className="agent-answer">{message.text}</div>
        </div>)}
        {answer && <div className="author-message"><strong>Helios</strong><div className="agent-answer">{answer}</div></div>}
      </div>
      {activity && <p className="author-task-status" role="status">{activity}</p>}
      {error && <p role="alert">{error}</p>}
      {outcome && <p role="status">{outcome}</p>}
      {applied && !activity && <button onClick={() => void undoApplied()}>Undo AI changes</button>}
      {reviewPackage && review && !activity && <div className="author-review">
        <p>{reviewPackage.project.root} · {reviewPackage.revision} · {review}</p>
        {reviewPackage.drawing && <p>{drawingSummary(reviewPackage.drawing)}</p>}
        {!!reviewPackage.drawing?.missingRequirements.length && <details><summary>Drawing requirements</summary>
          <ul>{reviewPackage.drawing.missingRequirements.map(item => <li key={item}>{item}</li>)}</ul>
        </details>}
        <button onClick={() => {
          if (!reviewStatus(current.current.snapshot())) { setReviewPackage(null); return; }
          void saveFile(new Blob([reviewPackage.bytes.slice().buffer], { type: 'application/zip' }), reviewPackage.fileName).catch(error => setError(errorText(error)));
        }}>Download draft review package</button>
      </div>}
      {candidate && <div className="author-candidate"><strong>{candidate.built ? 'Built candidate' : 'Rejected candidate'} · source changes</strong>
        {Object.keys(candidate.project.documents).filter(p => candidate!.project.documents[p] !== candidate!.base.documents[p]).map(path => <details key={path}><summary>{path}</summary><p>Before</p><pre>{candidate!.base.documents[path] ?? '(new file)'}</pre><p>After</p><pre>{candidate!.project.documents[path]}</pre></details>)}
        <button disabled={!candidate.built || !!activity || workspace.busy} onClick={() => void apply(candidate).catch(error => setError(errorText(error)))}>Apply candidate</button>
        <button disabled={!!activity} onClick={() => { setCandidate(null); setReviewPackage(null); }}>Discard candidate</button>
      </div>}
      <div ref={chatEnd} />
    </div>
    <form className="author-composer" onSubmit={event => { event.preventDefault(); void run(); }}><textarea aria-label="Engineering intent" value={prompt} disabled={!!activity} placeholder={desktop ? `Optional: describe the change here, or just ask ${desktopLabel(mode)} in its chat.` : 'Describe the part or change…'} onChange={e => setPrompt(e.target.value)}
      onKeyDown={event => { if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} />
      <div className="author-composer-actions">
      <span>{(browser || claude) && configured ? (candidate?.built ? 'Apply or discard the candidate' : autoApply ? 'Apply after build' : 'Review before applying') : ''}</span>
      {activity ? <button type="button" disabled={activity === 'Applying built candidate…' || !cancellation.current} onClick={() => cancellation.current?.abort(new Error('Cancelled. Candidate changes were not applied.'))}>{activity === 'Applying built candidate…' || !cancellation.current ? 'Finishing transaction…' : 'Stop agent'}</button>
        : <button type="submit" disabled={!configured || (!desktop && !model) || settingsBusy || !!local?.error || (!desktop && !prompt.trim()) || (browser && !!candidate?.built) || workspace.busy}>{desktop ? 'Start desktop task' : browser || claude ? 'Send' : 'Run agent'}</button>}
      </div>
    </form>
  </section>;
}
