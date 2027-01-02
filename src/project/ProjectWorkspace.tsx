import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { WorkspaceTitle } from '../app/Workspaces';
import { add, addTo, attention, approvalOf, brief, days, freeId, holders, kinds, localToday, move, newPlan, nextRevision, outdated, readPlan, reminder, reschedule, shortDate, stamp, statuses, statusLabel, update,
  type Deliverable, type Kind, type Plan, type Status } from './plan';
import MailIntake from './MailIntake';
import './project.css';

interface Props {
  part: string; file: string; text: string | undefined; documents: Record<string, string>;
  onWrite(text: string): void; onOpen(name: string): void; onClose(): void;
}
const views = ['Board', 'Timeline', 'Documents', 'Mail'] as const;
type View = typeof views[number];
const message = (e: unknown) => e instanceof Error ? e.message : 'That did not work.';
const safeLink = (link: string) => /^https?:\/\//i.test(link);

export default function ProjectWorkspace(props: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const root = dialog.current!; root.showModal(); return () => root.close(); }, []);
  return <dialog ref={dialog} className="project" aria-label="Project" onKeyDown={e => e.stopPropagation()} onCancel={e => { e.preventDefault(); props.onClose(); }}><Body {...props} /></dialog>;
}

function Body({ part, file, text, documents, onWrite, onOpen, onClose }: Props) {
  const [view, show] = useState<View>('Board'), [chosen, choose] = useState<string>(), [error, fail] = useState(''), [notice, notify] = useState('');
  const [undo, setUndo] = useState<string[]>([]), [draft, setDraft] = useState<{ to: string; subject: string; body: string; who: string }>();
  const read = useMemo(() => { if (text === undefined) return undefined; try { return readPlan(text); } catch (e) { return { problems: [message(e)] }; } }, [text]);
  const back = <button onClick={onClose}>← Design</button>;
  if (!read) return <section className="p-empty">{back}<h2>Project</h2>
    <p>Keep track of what has to be delivered, who owes it, which revision went out and the emails behind it. Helios writes it to <code>{file}</code>, next to your design.</p>
    <button className="p-primary" onClick={() => onWrite(newPlan(part, Object.keys(documents).filter(f => /\.drawing\.firmament$/i.test(f)), localToday()))}>Start with the usual deliverables</button></section>;
  if (!('plan' in read) || read.problems.length) return <section className="p-empty">{back}<h2>{file} needs a correction</h2>
    <ul>{read.problems.map(p => <li key={p}>{p}</li>)}</ul><p>Nothing is shown until it is right, because a plan with a hole in it looks complete.</p><button className="p-primary" onClick={() => onOpen(file)}>Open the file</button>
    {undo.length > 0 && <button onClick={() => { onWrite(undo.at(-1)!); setUndo(undo.slice(0, -1)); }}>Undo the last change</button>}</section>;

  const { plan } = read, source = text!, today = plan.asOf ?? localToday(), found = attention(plan, today, documents), selected = plan.deliverables.find(d => d.id === chosen);
  const change = (edit: (text: string) => string, said = '') => {
    fail(''); notify('');
    try { const next = edit(source); const after = readPlan(next); if (after.problems.length) throw new Error(after.problems[0]); if (next !== source) { setUndo([...undo.slice(-49), source]); onWrite(next); notify(said); } } catch (e) { fail(message(e)); }
  };
  const person = (id?: string) => plan.people.find(p => p.id === id);
  const remind = (id: string) => setDraft({ ...reminder(plan, id, today), who: person(id)!.name });
  const done = plan.deliverables.filter(d => d.status === 'Done').length, loose = plan.mail.filter(m => !m.about.length).length;
  const copy = (value: string, said: string) => void navigator.clipboard.writeText(value).then(() => notify(said), () => fail('The browser did not allow copying.'));
  const addDeliverable = () => { const id = freeId(source, 'Item'); change(t => add(t, 'Deliverable', id, { kind: 'Document', title: 'New deliverable', status: 'Todo' })); choose(id); };

  return <>
    <header>{back}<WorkspaceTitle area="Project" mode={plan.customer || 'Overview'} part={plan.title} />
      <nav aria-label="Project views">{views.map(v => <button key={v} aria-pressed={view === v} onClick={() => show(v)}>{v}{v === 'Mail' && loose > 0 ? ` (${loose})` : ''}</button>)}</nav>
      <span className="p-space" /><small role="status">{notice || `${done} of ${plan.deliverables.length} done · ${plan.asOf ? 'as of ' : ''}${shortDate(today)}`}</small>
      <button disabled={!undo.length} onClick={() => { onWrite(undo.at(-1)!); setUndo(undo.slice(0, -1)); notify('Undone'); }}>Undo</button>
      <button title="The whole state in plain words, for an assistant or a status meeting" onClick={() => copy(brief(plan, today, documents), 'Status copied')}>Copy status</button>
      <button onClick={() => onOpen(file)}>Edit as text</button></header>
    {plan.example && <p className="p-example">Example. The part is real; the customer, the people and the mail are invented.</p>}
    {error && <p role="alert" className="p-error">{error}</p>}
    <div className={`p-main${selected || draft ? ' p-open' : ''}`}>
      <div className="p-view">
        {view === 'Board' && <section className="p-attention" aria-label="Needs attention"><h2>Needs attention</h2>
          {found.length ? <ul>{found.slice(0, 6).map((f, i) => <li key={i} className={'p-' + f.level}>
            <button onClick={() => { if (f.act === 'mail') show('Mail'); else if (f.deliverable) { setDraft(undefined); choose(f.deliverable); } }}><strong>{f.text}</strong><span>{f.why}</span></button>
            {f.act === 'remind' && f.person && <button className="p-do" onClick={() => remind(f.person!)}>Draft reminder</button>}</li>)}</ul> : <p>Nothing is late, and nobody has an old revision.</p>}
          {found.length > 6 && <details><summary>{found.length - 6} more</summary><ul>{found.slice(6).map((f, i) => <li key={i} className={'p-' + f.level}><button onClick={() => { if (f.act === 'mail') show('Mail'); else if (f.deliverable) { setDraft(undefined); choose(f.deliverable); } }}><strong>{f.text}</strong><span>{f.why}</span></button></li>)}</ul></details>}
        </section>}
        {view === 'Board' && <Board plan={plan} today={today} chosen={chosen} choose={id => { setDraft(undefined); choose(id); }} onMove={(d, to) => { change(t => move(t, d, to, today)); if (to === 'Waiting') { setDraft(undefined); choose(d.id); } }} onAdd={addDeliverable} />}
        {view === 'Timeline' && <Timeline plan={plan} today={today} chosen={chosen} choose={id => { setDraft(undefined); choose(id); }} />}
        {view === 'Documents' && <Documents plan={plan} choose={id => { setDraft(undefined); choose(id); }} onOpen={onOpen} documents={documents} />}
        {view === 'Mail' && <MailIntake plan={plan} today={today} change={change} choose={id => { setDraft(undefined); choose(id); }} />}
      </div>
      {draft ? <aside className="p-detail" aria-label="Draft email"><header><h2>To {draft.who}</h2><button aria-label="Close" onClick={() => setDraft(undefined)}>×</button></header>
        <p>A draft. Read it, change it, and send it from your own mail.</p>
        <label>Subject<input value={draft.subject} onChange={e => setDraft({ ...draft, subject: e.target.value })} /></label>
        <label>Message<textarea rows={18} value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} /></label>
        <div className="p-row"><button className="p-primary" onClick={() => copy(`${draft.subject}\n\n${draft.body}`, 'Email copied')}>Copy</button>
          {draft.to && <a className="p-button" href={`mailto:${encodeURIComponent(draft.to)}?subject=${encodeURIComponent(draft.subject)}&body=${encodeURIComponent(draft.body.replace(/\n/g, '\r\n'))}`}>Open in mail app</a>}</div></aside>
        : selected && <Detail key={selected.id} d={selected} plan={plan} today={today} documents={documents} change={change} onOpen={onOpen} remind={remind} close={() => choose(undefined)} />}
    </div></>;
}

const initials = (name: string) => name.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
function dueText(d: Deliverable, today: string): { text: string; late: boolean } {
  if (!d.due) return { text: 'No date', late: false };
  const left = days(today, d.due);
  if (d.status === 'Done') return { text: 'Was due ' + shortDate(d.due), late: false };
  return left < 0 ? { text: `${-left} ${left === -1 ? 'day' : 'days'} late`, late: true } : { text: left === 0 ? 'Due today' : 'Due ' + shortDate(d.due), late: false };
}

function Board({ plan, today, chosen, choose, onMove, onAdd }: { plan: Plan; today: string; chosen?: string; choose(id: string): void; onMove(d: Deliverable, to: Status): void; onAdd(): void }) {
  const [over, setOver] = useState<Status>();
  return <div className="p-board">{statuses.map(s => {
    const cards = plan.deliverables.filter(d => d.status === s).sort((a, b) => (a.due ?? '9').localeCompare(b.due ?? '9'));
    return <section key={s} aria-label={statusLabel[s]} className={over === s ? 'p-over' : ''} onDragOver={e => { e.preventDefault(); setOver(s); }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(undefined); }}
      onDrop={e => { e.preventDefault(); setOver(undefined); const d = plan.deliverables.find(x => x.id === e.dataTransfer.getData('text/plain')); if (d) onMove(d, s); }}>
      <h2>{statusLabel[s]} <small>{cards.length}</small></h2>
      {cards.map(d => {
        const due = dueText(d, today), who = plan.people.find(p => p.id === (s === 'Waiting' ? d.waitingFor : d.owner)), mail = plan.mail.filter(m => m.about.includes(d.id)).length, old = outdated(d).length;
        return <button key={d.id} className="p-card" draggable aria-pressed={chosen === d.id} onDragStart={e => e.dataTransfer.setData('text/plain', d.id)} onClick={() => choose(d.id)}>
          <small>{kinds[d.kind]}{d.number && ' · ' + d.number}{d.revision && ' · rev ' + d.revision}</small><strong>{d.title}</strong>
          <span className="p-who">{who ? <><i aria-hidden="true">{initials(who.name)}</i>{s === 'Waiting' ? 'Waiting for ' : ''}{who.name}</> : s === 'Waiting' ? 'Waiting for whom?' : 'No owner'}</span>
          <span className="p-facts"><em className={due.late ? 'p-bad' : ''}>{due.text}</em>{mail > 0 && <em>{mail} {mail === 1 ? 'email' : 'emails'}</em>}{old > 0 && <em className="p-warned">old copy out</em>}</span></button>;
      })}
      {s === 'Todo' && <button className="p-new" onClick={onAdd}>+ Deliverable</button>}</section>;
  })}</div>;
}

function Timeline({ plan, today, chosen, choose }: { plan: Plan; today: string; chosen?: string; choose(id: string): void }) {
  const rows = [...plan.deliverables].filter(d => d.due).sort((a, b) => (a.start ?? a.due!).localeCompare(b.start ?? b.due!) || a.due!.localeCompare(b.due!)), undated = plan.deliverables.filter(d => !d.due);
  const all = [today, ...rows.flatMap(d => [d.start, d.due, d.firstDue]), ...plan.milestones.map(m => m.due)].filter((x): x is string => !!x).sort();
  const first = all[0]!, span = Math.max(14, days(first, all.at(-1)!) + 4), x = (date: string) => `${(days(first, date) + 2) / (span + 2) * 100}%`;
  const ticks: string[] = []; for (let t = new Date(first.slice(0, 7) + '-01T00:00:00Z'); ticks.length < 60; t = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1))) { const iso = t.toISOString().slice(0, 10); if (iso > all.at(-1)!) break; if (iso >= first) ticks.push(iso); }
  return <div className="p-timeline" role="table" aria-label="Timeline">
    <div className="p-axis" role="row"><span role="columnheader">Deliverable</span><div role="columnheader" aria-label="Dates">{ticks.map(t => <small key={t} style={{ left: x(t) }}>{new Date(t).toLocaleDateString('en-GB', { month: 'short', timeZone: 'UTC' })}</small>)}</div></div>
    <div className="p-goals" role="row"><span role="rowheader">Milestones</span><div role="cell">{plan.milestones.map(m => <small key={m.id} style={{ left: x(m.due) }} title={`${m.title}, ${m.due}`}>{m.title} · {shortDate(m.due)}</small>)}</div></div>
    {rows.map(d => { const late = d.status !== 'Done' && d.due! < today, from = d.start && d.start <= d.due! ? d.start : d.due!;
      return <button key={d.id} role="row" aria-pressed={chosen === d.id} onClick={() => choose(d.id)}><span role="rowheader">{d.title}<small>{statusLabel[d.status]}{d.firstDue && d.firstDue !== d.due ? ` · moved from ${shortDate(d.firstDue)}` : ''}</small></span>
        <div role="cell">{plan.milestones.map(m => <i key={m.id} className="p-goal" style={{ left: x(m.due) }} />)}<i className="p-today" style={{ left: x(today) }} />
          {d.firstDue && d.firstDue !== d.due && <i className="p-first" style={{ left: x(d.firstDue) }} title={`First due ${d.firstDue}`} />}
          <b className={`p-bar p-${d.status}${late ? ' p-late' : ''}`} style={{ left: x(from), width: `max(9px, calc(${x(d.due!)} - ${x(from)}))` }} />
          {late && <b className="p-overrun" style={{ left: x(d.due!), width: `calc(${x(today)} - ${x(d.due!)})` }} />}<em style={{ left: x(late ? today : d.due!) }}>{late ? dueText(d, today).text : shortDate(d.due!)}</em></div></button>; })}
    {undated.length > 0 && <p>No date: {undated.map(d => <button key={d.id} onClick={() => choose(d.id)}>{d.title}</button>)}</p>}
    <p className="p-key"><i className="p-today" /> today <i className="p-goal" /> milestone <i className="p-first" /> first date</p></div>;
}

function Documents({ plan, choose, onOpen, documents }: { plan: Plan; choose(id: string): void; onOpen(name: string): void; documents: Record<string, string> }) {
  const rows = plan.deliverables.filter(d => d.revision || d.files.length || d.links.length || d.sent.length);
  return <table className="p-table"><thead><tr><th>Document</th><th>Current</th><th>Who has it</th><th>Approved</th><th>Where it is</th></tr></thead><tbody>{rows.map(d => {
    const ok = approvalOf(plan, d), by = ok && plan.people.find(p => p.id === ok.by);
    return <tr key={d.id}><td><button onClick={() => choose(d.id)}>{d.title}</button><small>{kinds[d.kind]}{d.number && ' · ' + d.number}</small></td><td>{d.revision || '-'}{d.revision && !d.sent.some(s => s.revision === d.revision) && <small>Not sent yet</small>}</td>
      <td>{holders(d).map(h => { const p = plan.people.find(x => x.id === h.person), old = outdated(d).some(o => o.person === h.person); return <span key={h.person} className={old ? 'p-chip p-warned' : 'p-chip'} title={`Sent ${h.date}`}>{p?.name}: {h.revision || 'sent'}{old && ', old'}</span>; })}{!d.sent.length && <small>Not sent</small>}</td>
      <td>{ok ? <>{by?.name}<small>{shortDate(ok.date)}</small></> : <small>{d.approvals.length ? `Only rev ${d.approvals.at(-1)!.revision}` : 'No'}</small>}</td>
      <td>{d.files.map(f => <div key={f}>{Object.hasOwn(documents, f) ? <button onClick={() => onOpen(f)}>{f}</button> : <small>{f} (not in this workspace)</small>}</div>)}{d.links.map(l => <div key={l}>{safeLink(l) ? <a href={l} target="_blank" rel="noreferrer noopener">{decodeURIComponentSafe(l.split('/').filter(Boolean).pop()!)}</a> : <small>{l}</small>}</div>)}</td></tr>;
  })}</tbody></table>;
}
const decodeURIComponentSafe = (text: string) => { try { return decodeURIComponent(text); } catch { return text; } };

function Detail({ d, plan, today, documents, change, onOpen, remind, close }: { d: Deliverable; plan: Plan; today: string; documents: Record<string, string>; change(edit: (text: string) => string, said?: string): void; onOpen(name: string): void; remind(id: string): void; close(): void }) {
  const [sending, setSending] = useState<string[]>(), [link, setLink] = useState('');
  const set = (fields: Record<string, string | string[] | undefined>) => change(t => update(t, d.id, fields)), mail = plan.mail.filter(m => m.about.includes(d.id)).sort((a, b) => b.date.localeCompare(a.date));
  const text = (label: string, field: 'title' | 'number' | 'note', area = false): ReactNode => { const common = { key: d[field], defaultValue: d[field], onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => { const v = e.target.value.trim(); if (v !== d[field]) set({ [field]: v || undefined }); } }; const { key, ...rest } = common; return <label>{label}{area ? <textarea rows={3} key={key} {...rest} /> : <input key={key} {...rest} />}</label>; };
  const people = (label: string, field: 'owner' | 'waitingFor') => <label>{label}<select value={d[field] ?? ''} onChange={e => set({ [field]: e.target.value || undefined, ...(field === 'waitingFor' && !d.since ? { since: today } : {}) })}><option value="">Nobody</option>{plan.people.map(p => <option key={p.id} value={p.id}>{p.name}{p.company && `, ${p.company}`}</option>)}</select></label>;
  const others = Object.keys(documents).filter(f => !d.files.includes(f) && !/\.project\.firmament$/i.test(f));
  return <aside className="p-detail" aria-label={d.title}><header><h2>{d.title}</h2><button aria-label="Close" onClick={close}>×</button></header>
    <div className="p-grid"><label>Status<select value={d.status} onChange={e => change(t => move(t, d, e.target.value as Status, today))}>{statuses.map(s => <option key={s} value={s}>{statusLabel[s]}</option>)}</select></label>
      <label>Due<input type="date" value={d.due ?? ''} onChange={e => change(t => reschedule(t, d, e.target.value || undefined))} /></label>
      {people('Owner', 'owner')}{d.status === 'Waiting' ? people('Waiting for', 'waitingFor') : <label>Kind<select value={d.kind} onChange={e => set({ kind: e.target.value as Kind })}>{Object.entries(kinds).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}</div>
    {d.status === 'Waiting' && d.waitingFor && <div className="p-row"><small>{d.since ? `Waiting ${days(d.since, today)} days, since ${shortDate(d.since)}` : ''}</small><button onClick={() => remind(d.waitingFor!)}>Draft reminder</button></div>}
    {d.firstDue && d.firstDue !== d.due && <small>First due {shortDate(d.firstDue)}.</small>}
    {text('Title', 'title')}{text('Number', 'number')}{text('Note', 'note', true)}
    <h3>Revision {d.revision || '(none)'}</h3>
    <div className="p-row"><button onClick={() => change(t => update(t, d.id, { revision: nextRevision(d.revision), ...(d.status === 'Done' ? { status: 'Working' } : {}) }), `Now rev ${nextRevision(d.revision)}`)}>{d.revision ? `Start rev ${nextRevision(d.revision)}` : 'Start with rev A'}</button>
      <button onClick={() => setSending(sending ? undefined : [])}>Record as sent…</button></div>
    {sending && <form className="p-send" onSubmit={e => { e.preventDefault(); change(t => addTo(t, d.id, 'Sent', { revision: d.revision, date: today, to: sending, stamp: stamp(d.files, documents) }), `Recorded for ${sending.length}`); setSending(undefined); }}>
      <p>Who got {d.revision ? `rev ${d.revision}` : 'it'} today?</p>{plan.people.filter(p => p.company !== plan.us).map(p => <label key={p.id}><input type="checkbox" checked={sending.includes(p.id)} onChange={e => setSending(e.target.checked ? [...sending, p.id] : sending.filter(x => x !== p.id))} />{p.name}, {p.company}</label>)}
      <button className="p-primary" disabled={!sending.length}>Record</button></form>}
    {(d.sent.length > 0 || d.approvals.length > 0) && <ul className="p-log">{[...d.sent.map(s => ({ date: s.date, text: `Rev ${s.revision || '-'} sent to ${s.to.map(id => plan.people.find(p => p.id === id)?.name).join(', ')}` })), ...d.approvals.map(a => ({ date: a.date, text: `Rev ${a.revision || '-'} approved by ${plan.people.find(p => p.id === a.by)?.name}${plan.people.find(p => p.id === a.by)?.approves ? '' : ', who cannot approve'}` }))].sort((a, b) => b.date.localeCompare(a.date)).map((l, i) => <li key={i}><time>{shortDate(l.date)}</time>{l.text}</li>)}</ul>}
    <h3>Files and links</h3>
    <ul className="p-files">{d.files.map(f => <li key={f}>{Object.hasOwn(documents, f) ? <button onClick={() => onOpen(f)}>{f}</button> : <span>{f}</span>}<button aria-label={`Remove ${f}`} onClick={() => set({ files: d.files.filter(x => x !== f) })}>×</button></li>)}
      {d.links.map(l => <li key={l}>{safeLink(l) ? <a href={l} target="_blank" rel="noreferrer noopener">{l}</a> : <span>{l}</span>}<button aria-label={`Remove ${l}`} onClick={() => set({ links: d.links.filter(x => x !== l) })}>×</button></li>)}</ul>
    <div className="p-row">{others.length > 0 && <select aria-label="Add a file" value="" onChange={e => set({ files: [...d.files, e.target.value] })}><option value="">Add a file…</option>{others.map(f => <option key={f}>{f}</option>)}</select>}
      <form className="p-row" onSubmit={e => { e.preventDefault(); if (safeLink(link.trim())) { set({ links: [...d.links, link.trim()] }); setLink(''); } }}><input aria-label="Link" placeholder="SharePoint link" value={link} onChange={e => setLink(e.target.value)} /><button disabled={!safeLink(link.trim())}>Add</button></form></div>
    <h3>Mail</h3>{mail.length ? <ul className="p-log">{mail.map(m => <li key={m.id}><time>{shortDate(m.date)}</time><div><strong>{plan.people.find(p => p.email === m.from)?.name ?? m.from}</strong> {m.subject}{m.quote && <q>{m.quote}</q>}</div></li>)}</ul> : <small>No email is linked yet.</small>}
    {d.needs.length > 0 && <><h3>Needs first</h3><p>{d.needs.map(n => plan.deliverables.find(x => x.id === n)?.title).join(', ')}</p></>}
  </aside>;
}
