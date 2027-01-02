import { useEffect, useMemo, useState } from 'react';
import { add, addDays, addTo, freeId, shortDate, update, type Plan } from './plan';
import { readEml, readPasted, understand, type Cue, type ReadMail } from './mail';

interface Props { plan: Plan; today: string; change(edit: (text: string) => string, said?: string): void; choose(id: string): void }
const title: Record<Cue['kind'], string> = { change: 'Maybe a change request', approval: 'Says it is approved', refusal: 'Not an approval', promise: 'Maybe a promise', oldRevision: 'Old revision', picture: 'Look at the picture' };
const message = (e: unknown) => e instanceof Error ? e.message : 'That email could not be read.';

/** Reads saved emails, says what each may be about, and files what a person confirms. */
export default function MailIntake({ plan, today, change, choose }: Props) {
  const [queue, setQueue] = useState<ReadMail[]>([]), [error, fail] = useState(''), [pasting, setPasting] = useState<string>(), [over, setOver] = useState(false);
  const take = async (files: File[]) => {
    const next: ReadMail[] = [], wrong: string[] = [];
    for (const file of files) { try { next.push(readEml(new Uint8Array(await file.arrayBuffer()))); } catch (e) { wrong.push(`${file.name}: ${message(e)}`); } }
    setQueue(q => [...q, ...next].sort((a, b) => a.date.localeCompare(b.date))); fail(wrong.join(' '));
  };
  const loose = plan.mail.filter(m => !m.about.length), linked = plan.mail.filter(m => m.about.length).sort((a, b) => b.date.localeCompare(a.date));
  return <div className="p-mail">
    <div className={`p-drop${over ? ' p-over' : ''}`} onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); void take([...e.dataTransfer.files]); }}>
      <label className="p-button p-primary">Add emails…<input type="file" accept=".eml,message/rfc822" multiple aria-label="Add emails" onChange={e => { void take([...e.target.files ?? []]); e.target.value = ''; }} /></label>
      <button onClick={() => setPasting(pasting === undefined ? '' : undefined)}>Paste an email</button>
      <span>Drop saved .eml files here. They are read on this page. The project keeps who, when, the subject and the sentence you pick, not the email itself.</span></div>
    {pasting !== undefined && <form className="p-paste" onSubmit={e => { e.preventDefault(); try { const read = readPasted(pasting); setQueue(q => [...q, read]); setPasting(undefined); fail(''); } catch (x) { fail(message(x)); } }}>
      <textarea aria-label="Email text" rows={8} autoFocus value={pasting} onChange={e => setPasting(e.target.value)} placeholder={'From: Dana Whit <dana@example.com>\nSent: Monday, 8 February 2027 09:12\nSubject: …'} /><button className="p-primary" disabled={!pasting.trim()}>Read it</button></form>}
    {error && <p role="alert" className="p-error">{error}</p>}
    {queue.length > 0 && <><p className="p-count">{queue.length === 1 ? 'One email to file' : `${queue.length} emails to file, oldest first`}</p>
      <Sort key={`${queue[0]!.messageId}|${queue[0]!.subject}|${queue[0]!.date}|${queue.length}`} mail={queue[0]!} plan={plan} today={today} change={change} next={() => setQueue(q => q.slice(1))} /></>}
    {loose.length > 0 && <><h2>Not linked</h2><ul className="p-log">{loose.map(m => <li key={m.id}><time>{shortDate(m.date)}</time><div><strong>{plan.people.find(p => p.email === m.from)?.name ?? m.from}</strong> {m.subject}{m.quote && <q>{m.quote}</q>}</div>
      <select aria-label={`Link ${m.subject}`} value="" onChange={e => change(t => update(t, m.id, { about: [e.target.value] }), 'Linked')}><option value="">Link to…</option>{plan.deliverables.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}</select></li>)}</ul></>}
    <h2>Filed</h2>{linked.length ? <ul className="p-log">{linked.map(m => <li key={m.id}><time>{shortDate(m.date)}</time><div><strong>{plan.people.find(p => p.email === m.from)?.name ?? m.from}</strong> {m.subject}{m.quote && <q>{m.quote}</q>}<span className="p-about">{m.about.map(id => <button key={id} onClick={() => choose(id)}>{plan.deliverables.find(d => d.id === id)?.title}</button>)}</span></div></li>)}</ul> : <p>Nothing yet.</p>}
  </div>;
}

function Sort({ mail, plan, today, change, next }: { mail: ReadMail; plan: Plan; today: string; change: Props['change']; next(): void }) {
  const read = useMemo(() => understand(mail, plan), [mail, plan]), sender = plan.people.find(p => p.id === read.person);
  const [about, setAbout] = useState(() => read.about.map(a => a.id)), [takes, setTakes] = useState<number[]>([]), [addSender, setAddSender] = useState(false);
  const telling = read.cues.find(c => c.kind === 'change') ?? read.cues.find(c => c.kind !== 'picture'), [quote, setQuote] = useState(telling?.sentence ?? '');
  const pictures = mail.attachments.filter(a => a.picture), [urls, setUrls] = useState<string[]>([]);
  useEffect(() => { const made = mail.attachments.filter(a => a.picture).map(a => URL.createObjectURL(new Blob([Uint8Array.from(a.bytes)], { type: a.type }))); setUrls(made); return () => made.forEach(u => URL.revokeObjectURL(u)); }, [mail]);
  const target = (cue: Cue) => cue.deliverable ?? (about.length === 1 ? about[0] : undefined);
  const file = () => {
    change(text => {
      if (addSender && !sender) text = add(text, 'Person', freeId(text, mail.fromName || mail.from.split('@')[0]!), { name: mail.fromName || mail.from, company: mail.from.split('@')[1]?.split('.')[0], email: mail.from });
      const id = freeId(text, `Mail${mail.date.replace(/-/g, '').slice(2) || 'Undated'}`), all = [...about];
      for (const index of takes) {
        const cue = read.cues[index]!;
        if (cue.kind === 'change') {
          const change = freeId(text, 'Change'); all.push(change);
          text = add(text, 'Deliverable', change, { kind: 'Change', title: cue.sentence.length > 70 ? cue.sentence.slice(0, 67).trimEnd() + '…' : cue.sentence, status: 'Working', owner: plan.people.find(p => p.company === plan.us)?.id, due: addDays(today, 5), note: `${sender?.name ?? (mail.fromName || mail.from)} wrote on ${mail.date || 'an unknown date'}: ${cue.sentence}` });
        }
      }
      text = add(text, 'Mail', id, { date: mail.date || undefined, from: mail.from, to: mail.to, subject: mail.subject, messageId: mail.messageId, answers: mail.answers, attachments: mail.attachments.map(a => a.name), quote, about: all.filter((x, i) => all.indexOf(x) === i) });
      for (const index of takes) { const cue = read.cues[index]!, on = target(cue); if (cue.kind === 'approval' && cue.allowed && on && sender) text = addTo(text, on, 'Approved', { revision: plan.deliverables.find(d => d.id === on)?.revision, by: sender.id, date: mail.date || today, mail: id }); }
      return text;
    }, 'Filed');
    next();
  };
  return <article className="p-sort" aria-label={mail.subject}>
    <div className="p-letter"><h3>{mail.subject || '(no subject)'}</h3><p><strong>{sender?.name ?? (mail.fromName || mail.from)}</strong>{sender ? `, ${[sender.role, sender.company].filter(Boolean).join(', ')}` : ` (${mail.from})`} · {mail.date ? shortDate(mail.date) : 'no date'}</p>
      {read.known && <p className="p-warned">This email is already filed.</p>}
      <pre>{mail.text || '(no text)'}</pre>
      {pictures.map((p, i) => urls[i] && <figure key={i}><img src={urls[i]} alt={`Attached picture ${p.name}`} /><figcaption>{p.name}</figcaption></figure>)}
      {mail.attachments.some(a => !a.picture) && <p>Attached: {mail.attachments.filter(a => !a.picture).map(a => a.name).join(', ')}</p>}
      {mail.history && <details><summary>Earlier messages. Helios does not search these for decisions</summary><pre>{mail.history}</pre></details>}</div>
    <div className="p-suggest"><h3>What Helios noticed</h3>
      {!read.cues.length && <p>Nothing that looks like a change, an approval or a promise. That is a guess from the wording.</p>}
      <ul>{read.cues.map((cue, i) => { const on = target(cue), offer = cue.kind === 'change' ? 'Add a change request' : cue.kind === 'approval' && cue.allowed && on ? `Record approval of ${plan.deliverables.find(d => d.id === on)?.title} rev ${plan.deliverables.find(d => d.id === on)?.revision || '-'}` : '';
        return <li key={i} className={cue.kind === 'promise' || cue.kind === 'picture' ? '' : cue.kind === 'approval' && cue.allowed ? 'p-good' : 'p-warn'}><strong>{title[cue.kind]}</strong><q>{cue.sentence}</q><span>{cue.why}</span>
          {offer && <label><input type="checkbox" checked={takes.includes(i)} onChange={e => setTakes(e.target.checked ? [...takes, i] : takes.filter(x => x !== i))} />{offer}</label>}</li>; })}</ul>
      <h3>It is about</h3><div className="p-links">{plan.deliverables.map(d => { const why = read.about.find(a => a.id === d.id)?.why; return <label key={d.id} title={why}><input type="checkbox" checked={about.includes(d.id)} onChange={e => setAbout(e.target.checked ? [...about, d.id] : about.filter(x => x !== d.id))} />{d.title}{why && <small>{why}</small>}</label>; })}</div>
      <label className="p-quote">Keep this sentence<textarea rows={2} value={quote} onChange={e => setQuote(e.target.value)} /></label>
      {!sender && mail.from && <label><input type="checkbox" checked={addSender} onChange={e => setAddSender(e.target.checked)} />Add {mail.fromName || mail.from} to the project</label>}
      <div className="p-row"><button className="p-primary" disabled={!!read.known} onClick={file}>{about.length || takes.some(i => read.cues[i]?.kind === 'change') ? 'File it' : 'File it without a link'}</button><button onClick={next}>Skip</button></div></div></article>;
}
