import { type Deliverable, type Plan } from './plan';

/** One email as it was saved. Nothing here leaves the page. */
export interface ReadMail {
  messageId: string; answers: string[]; from: string; fromName: string; to: string[]; date: string; subject: string;
  /** What this person wrote, without the history below it. */ text: string; history: string; attachments: Attachment[];
}
export interface Attachment { name: string; type: string; bytes: Uint8Array; picture: boolean }
export const mailLimit = 40 * 1024 * 1024;

const decode = (bytes: Uint8Array, charset: string) => { try { return new TextDecoder(charset || 'utf-8').decode(bytes); } catch { return new TextDecoder('utf-8').decode(bytes); } };
const latin = (bytes: Uint8Array) => { let out = ''; for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192)); return out; };
const raw = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0) & 255);
const base64 = (text: string) => { const clean = text.replace(/[^A-Za-z0-9+/]/g, ''); return raw(atob(clean.slice(0, clean.length - (clean.length % 4 === 1 ? 1 : 0)))); };
const printable = (text: string) => raw(text.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(parseInt(hex, 16))));
const words = (text: string) => text.replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, '$1').replace(/=\?([^?*]+)[^?]*\?([bq])\?([^?]*)\?=/gi, (_, charset: string, how: string, body: string) =>
  decode(how.toLowerCase() === 'b' ? base64(body) : printable(body.replace(/_/g, ' ')), charset));

interface Part { headers: Map<string, string>; body: string }
function part(text: string): Part {
  const cut = /\r?\n\r?\n/.exec(text), head = cut ? text.slice(0, cut.index) : text, headers = new Map<string, string>();
  for (const line of head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) { const at = line.indexOf(':'); if (at > 0) { const key = line.slice(0, at).trim().toLowerCase(); if (!headers.has(key)) headers.set(key, line.slice(at + 1).trim()); } }
  return { headers, body: cut ? text.slice(cut.index + cut[0].length) : '' };
}
function parameter(header: string, name: string): string {
  const coded = new RegExp(`;\\s*${name}\\*(?:0\\*)?=(?:([\\w-]*)'[^']*')?([^;\\s]+)`, 'i').exec(header);
  if (coded) { try { return decodeURIComponent(coded[2]!.replace(/"/g, '')); } catch { return coded[2]!; } }
  const plain = new RegExp(`;\\s*${name}=(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]+))`, 'i').exec(header); return words((plain?.[1] ?? plain?.[2] ?? '').replace(/\\(.)/g, '$1'));
}
const addresses = (text: string) => [...words(text).matchAll(/[^\s<>,;:"]+@[^\s<>,;:"]+/g)].map(m => m[0].toLowerCase());

/** HTML as somebody reads it. The markup is parsed and dropped, never shown. */
function fromHtml(html: string): string {
  const page = new DOMParser().parseFromString(html, 'text/html'); page.querySelectorAll('script,style,head,title').forEach(e => e.remove());
  page.querySelectorAll('blockquote,.gmail_quote').forEach(e => { e.textContent = '\n' + (e.textContent ?? '').split('\n').map(l => '> ' + l).join('\n') + '\n'; });
  page.querySelectorAll('br').forEach(e => e.replaceWith('\n')); page.querySelectorAll('p,div,tr,li,h1,h2,h3').forEach(e => e.append('\n'));
  return (page.body.textContent ?? '').replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
/** Cuts the history off. An "approved" from three weeks ago is not an approval today. */
export function latest(text: string): [string, string] {
  const marks = [/^-{2,}\s*Original Message\s*-{2,}/im, /^On .{6,120}\bwrote:\s*$/im, /^\s*_{10,}\s*$/m, /^\*?From:\*? .+\r?\n\*?(?:Sent|Date|To):\*? /im, /^>/m];
  const at = Math.min(...marks.map(m => m.exec(text)?.index ?? Infinity));
  return Number.isFinite(at) ? [text.slice(0, at).trim(), text.slice(at).trim()] : [text.trim(), ''];
}
const day = (header: string) => {
  // The sender's own calendar day, not ours.
  const date = new Date(header); if (Number.isNaN(date.getTime())) return '';
  const zone = /([+-])(\d\d)(\d\d)\b/.exec(header), shift = zone ? (zone[1] === '-' ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3])) : 0;
  return new Date(date.getTime() + shift * 60_000).toISOString().slice(0, 10);
};

export function readEml(bytes: Uint8Array): ReadMail {
  if (bytes.length > mailLimit) throw new Error('This email is larger than 40 MB.');
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new Error('This is an Outlook .msg file, which Helios cannot read yet. Save it as .eml, or paste the email.');
  const top = part(latin(bytes)); if (!top.headers.has('from')) throw new Error('This is not a saved email. Choose an .eml file, or paste the email.');
  let plain = '', html = ''; const attachments: Attachment[] = [];
  const walk = (p: Part, depth: number) => {
    const type = p.headers.get('content-type') ?? 'text/plain', kind = type.split(';')[0]!.trim().toLowerCase(), disposition = p.headers.get('content-disposition') ?? '', boundary = parameter(type, 'boundary');
    if (kind.startsWith('multipart/') && boundary && depth < 12) {
      for (const piece of ('\n' + p.body).split(new RegExp(`\\r?\\n--${boundary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)).slice(1)) { if (piece.startsWith('--')) break; walk(part(piece.replace(/^[ \t]*\r?\n/, '')), depth + 1); }
      return;
    }
    const coding = (p.headers.get('content-transfer-encoding') ?? '').trim().toLowerCase(), content = coding === 'base64' ? base64(p.body) : coding === 'quoted-printable' ? printable(p.body) : raw(p.body);
    const name = parameter(disposition, 'filename') || parameter(type, 'name');
    if (!/^attachment/i.test(disposition) && !name && kind === 'text/plain') plain += (plain ? '\n' : '') + decode(content, parameter(type, 'charset'));
    else if (!/^attachment/i.test(disposition) && !name && kind === 'text/html') html += decode(content, parameter(type, 'charset'));
    else if (kind === 'message/rfc822') attachments.push({ name: (words(part(p.body).headers.get('subject') ?? '') || 'email') + '.eml', type: kind, bytes: content, picture: false });
    else attachments.push({ name: name || 'unnamed', type: kind, bytes: content, picture: /^image\/(png|jpe?g|gif|webp)$/.test(kind) });
  };
  walk(top, 0);
  const [text, history] = latest((plain.trim() || fromHtml(html)).replace(/\r\n?/g, '\n')), from = top.headers.get('from')!;
  return { messageId: /<([^>]+)>/.exec(top.headers.get('message-id') ?? '')?.[1] ?? '', answers: [...`${top.headers.get('references') ?? ''} ${top.headers.get('in-reply-to') ?? ''}`.matchAll(/<([^>]+)>/g)].map(m => m[1]!).filter((id, i, all) => all.indexOf(id) === i),
    from: addresses(from)[0] ?? '', fromName: words(from).replace(/<[^>]*>/, '').replace(/"/g, '').trim(), to: [...addresses(top.headers.get('to') ?? ''), ...addresses(top.headers.get('cc') ?? '')], date: day(top.headers.get('date') ?? ''), subject: words(top.headers.get('subject') ?? ''), text, history, attachments };
}

/** An email copied out of Outlook or Gmail, with the From and Sent lines it shows. */
export function readPasted(text: string): ReadMail {
  const clean = text.replace(/\r\n?/g, '\n').trim(), head = (name: string) => new RegExp(`^\\*?(?:${name}):\\*?[ \\t]*(.+)$`, 'im').exec(clean);
  const from = head('From'), subject = head('Subject'), sent = head('Sent|Date'), to = head('To'), cc = head('Cc');
  if (!from || !subject) throw new Error('Paste the email with its From and Subject lines.');
  const last = Math.max(...[from, subject, sent, to, cc].filter(m => !!m).map(m => m.index + m[0].length)), [body, history] = latest(clean.slice(last).trim());
  const attached = head('Attachments?'), when = sent ? new Date(sent[1]!.replace(/\bat\b/, '')) : undefined;
  return { messageId: '', answers: [], from: addresses(from[1]!)[0] ?? '', fromName: from[1]!.replace(/<[^>]*>|\[mailto:[^\]]*\]/g, '').replace(/"/g, '').trim(), to: [...addresses(to?.[1] ?? ''), ...addresses(cc?.[1] ?? '')],
    date: when && !Number.isNaN(when.getTime()) ? `${when.getFullYear()}-${String(when.getMonth() + 1).padStart(2, '0')}-${String(when.getDate()).padStart(2, '0')}` : '', subject: subject[1]!.trim(), text: body, history,
    attachments: attached ? attached[1]!.split(/;\s*/).filter(Boolean).map(name => ({ name: name.trim(), type: '', bytes: new Uint8Array(), picture: false })) : [] };
}

// ---- what it may be about --------------------------------------------------------------------------------------------

export interface Cue { kind: 'change' | 'approval' | 'refusal' | 'promise' | 'oldRevision' | 'picture'; sentence: string; why: string; deliverable?: string; allowed?: boolean }
export interface Reading { about: { id: string; why: string }[]; cues: Cue[]; person?: string; known?: string }

const sentences = (text: string) => text.split(/\n{2,}|(?<=[.!?])\s+|\n(?=\s*(?:[-*•]|\d+[.)])\s)/).map(s => s.replace(/\s+/g, ' ').trim()).filter(s => s.length > 1);
const asks = /\b(?:can|could|would) (?:we|you|it)\b(?!.*\b(?:call|meet|send|share|resend|confirm)\b)|\bplease (?:change|move|make|increase|reduce|add|remove|update|use|widen|shift)\b|\bneeds? to (?:be|go|move|change)\b|\bshould (?:now )?be\b|\binstead of\b|\b(?:we|team|they)(?:'ve| have)? (?:decided|changed|moved)\b|\bwe(?:'d| would) like (?:to (?:change|move|add|remove)|it|the)\b/i;
const thing = /\d\s*(?:mm|µm|um|°|deg|n\b|v\b|a\b)|\b(?:pitch|hole|pin|wall|latch|radius|chamfer|color|colour|resin|material|height|width|length|depth|thickness|tolerance|peg|gate|plating|drawing|dim(?:ension)?)\b/i;
const agrees = /\b(?:approved?|(?:good|ok|okay) to (?:go|proceed|cut|release)|please proceed|go ahead|signed off|we accept|accepted)\b/i;
const refuses = /\b(?:not|n't|cannot|can't|never|before we|until|unless|once|if|subject to|pending)\b/i;
const promises = /\b(?:will|'ll|going to)\b.{0,60}\b(?:send|share|get (?:it|you|back)|confirm|provide|have (?:it|this)|reply|update you)\b/i;

/** Words that point at a deliverable, strongest first. Every link says why, so a person can judge it. */
function points(mail: ReadMail, d: Deliverable, plan: Plan): string | null {
  const thread = plan.mail.find(m => m.about.includes(d.id) && m.messageId && mail.answers.includes(m.messageId)); if (thread) return `Answers “${thread.subject}”`;
  const all = `${mail.subject}\n${mail.text}\n${mail.attachments.map(a => a.name).join('\n')}`.toLowerCase(), has = (w: string) => w.length > 2 && new RegExp(`(?<![a-z0-9])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`).test(all);
  if (d.number && has(d.number)) return `Names ${d.number}`;
  const file = d.files.map(f => f.split('/').pop()!.replace(/\.[^.]+(\.firmament)?$/, '')).find(f => mail.attachments.some(a => a.name.toLowerCase().includes(f.toLowerCase()))); if (file) return `Attaches ${file}`;
  const link = d.links.find(l => mail.text.includes(l)); if (link) return 'Has its link';
  if (has(d.title)) return `Says “${d.title}”`;
  return null;
}

export function understand(mail: ReadMail, plan: Plan): Reading {
  const person = plan.people.find(p => p.email && p.email === mail.from), about = plan.deliverables.flatMap(d => { const why = points(mail, d, plan); return why ? [{ id: d.id, why }] : []; });
  const cues: Cue[] = [], ours = !!person && !!plan.us && person.company === plan.us;
  const only = about.length === 1 ? about[0]!.id : undefined;
  for (const sentence of sentences(mail.text)) {
    const named = plan.deliverables.find(d => d.number && sentence.toLowerCase().includes(d.number.toLowerCase()))?.id ?? only;
    for (const d of plan.deliverables.filter(x => x.revision && (x.id === named || about.some(a => a.id === x.id)))) {
      const rev = /\brev(?:ision|\.)?\s*([A-Z]\d?|\d{1,2})\b/i.exec(sentence)?.[1]?.toUpperCase();
      if (rev && rev !== d.revision.toUpperCase() && (named === d.id || !named)) { cues.push({ kind: 'oldRevision', sentence, deliverable: d.id, why: `They write about rev ${rev}. Rev ${d.revision} is current.` }); break; }
    }
    if (ours) continue;
    const question = /\?$/.test(sentence);
    if (agrees.test(sentence) && !question) {
      if (refuses.test(sentence)) cues.push({ kind: 'refusal', sentence, deliverable: named, why: 'It says approved or go ahead, with a condition or a “not”. That is no approval.' });
      else cues.push({ kind: 'approval', sentence, deliverable: named, allowed: !!person?.approves, why: !person ? 'The sender is not in this project, so this approves nothing.' : person.approves ? `${person.name} can approve.` : `${person.name} is not someone who can approve. Ask who is.` });
    } else if (asks.test(sentence) && thing.test(sentence)) cues.push({ kind: 'change', sentence, deliverable: named, why: 'It may ask for a change to the design.' });
    else if (promises.test(sentence)) cues.push({ kind: 'promise', sentence, deliverable: named, why: 'It may be a promise to follow up on.' });
  }
  const pictures = mail.attachments.filter(a => a.picture && a.bytes.length > 4000);
  if (pictures.length && !ours) cues.push({ kind: 'picture', sentence: pictures.map(p => p.name).join(', '), why: `${pictures.length === 1 ? 'A picture is' : 'Pictures are'} part of the message. Helios cannot read ${pictures.length === 1 ? 'it' : 'them'}, so look before you file this.` });
  return { about, cues, person: person?.id, known: plan.mail.find(m => m.messageId && m.messageId === mail.messageId || !mail.messageId && m.subject === mail.subject && m.from === mail.from && m.date === mail.date)?.id };
}
