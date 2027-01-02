/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { add, addTo, attention, brief, freeId, move, newPlan, planFileFor, readPlan, reminder, reschedule, stamp, update } from './plan';
import { readEml, readPasted, understand } from './mail';
import { parseBlocks } from './planText';

const folder = 'fixtures/showcase/power-header', file = 'power-header.project.firmament';
const documents = Object.fromEntries(readdirSync(folder).map(n => [n, readFileSync(join(folder, n), 'utf8')])), text = documents[file]!;
const read = (t: string) => { const r = readPlan(t); expect(r.problems).toEqual([]); return r.plan; };
const plan = read(text), today = plan.asOf!;
const mail = (n: string) => readEml(new Uint8Array(readFileSync(join('fixtures/project-mail', readdirSync('fixtures/project-mail').find(f => f.startsWith(n))!))));
const look = (n: string) => understand(mail(n), plan);

describe('the project file', () => {
  it('keeps every other character when one thing changes', () => {
    const next = update(text, 'Volume', { due: '2027-02-15' });
    expect(next).toBe(text.replace('since: 2027-01-25; start: 2027-01-25; due: 2027-02-01;', 'since: 2027-01-25; start: 2027-01-25; due: 2027-02-15;'));
    expect(update(next, 'Volume', { due: '2027-02-01' })).toBe(text);
  });
  it('writes what it reads, whatever somebody types', () => {
    const odd = 'He said "no" \\ twice;\n} // not a comment ]';
    const next = add(update(text, 'Volume', { note: odd, number: 'true' }), 'Deliverable', 'Extra', { kind: 'Change', title: odd, needs: ['Volume'], links: ['https://a.example/x,y'] });
    const after = read(next); expect(after.deliverables.find(d => d.id === 'Volume')).toMatchObject({ note: odd, number: 'true' });
    expect(after.deliverables.at(-1)).toMatchObject({ id: 'Extra', title: odd, needs: ['Volume'], links: ['https://a.example/x,y'] });
    expect(update(next, 'Extra', { links: undefined, needs: [] })).not.toContain('links: ["https://a');
  });
  it('adds to a compact block and a bare one', () => {
    let t = 'Project P { Person A { name: "Ann" } Deliverable D { title: "X" } }';
    t = update(t, 'D', { owner: 'A', revision: 'A' }); t = addTo(t, 'D', 'Sent', { revision: 'A', date: '2027-01-02', to: ['A'] });
    expect(read(t).deliverables[0]).toMatchObject({ owner: 'A', revision: 'A', sent: [{ id: 'S1', to: ['A'] }] });
    expect(read(update('Project P {\n  Deliverable D {\n  }\n}\n', 'D', { title: 'Y' })).deliverables[0]!.title).toBe('Y');
  });
  it.each([['owner: Claude; waitingFor: Dana; since: 2027-01-25', 'owner: Cloud; waitingFor: Dana; since: 2027-01-25', 'no person Cloud'], ['due: 2027-02-01', 'due: 2027-02-31', 'a date such as'], ['kind: Question', 'kind: Riddle', 'one of Question'],
    ['needs: [Samples, PushOut, ProcessFlow]', 'needs: [Sample]', 'no deliverable Sample'], ['asOf:', 'asOff:', 'no field asOff'], ['Person Sam', 'Person Ming', 'Two entries are called Ming']])('names what is wrong: %s', (from, to, expected) => {
    expect(text).toContain(from); expect(readPlan(text.replace(from, to)).problems.join('\n')).toContain(expected);
  });
  it('says on which line a brace is missing', () => { expect(() => parseBlocks('Project P {\n  title: "x\n}')).toThrow('Line 2'); expect(() => readPlan('Model M { }')).toThrow('one Project'); });
  it('starts a plan that is already valid', () => { const p = read(newPlan('2 x 5 header', ['a.drawing.firmament'], '2027-01-04')); expect(p.deliverables).toHaveLength(8); expect(planFileFor('stage.firmasm')).toBe('stage.project.firmament'); });
});

describe('what needs attention', () => {
  const lines = attention(plan, today, documents).map(f => f.text);
  it('puts late things first and says what they hold up', () => {
    expect(lines[0]).toBe('Dana Whit: Yearly volume, and why not a catalog part, 8 days late');
    expect(attention(plan, today, documents)[0]!.why).toContain('It holds up Tool order');
    expect(lines).toContain('Ming Zhou still has Drawing set rev P1'); expect(lines).toContain('Fill and warp simulation is due after Tool release'); expect(lines).toContain('1 email not linked to anything');
  });
  it('does not call a copy old while the next revision is still being drawn', () => {
    expect(lines.some(l => l.includes('DFM review rev A'))).toBe(false);
    expect(attention(read(addTo(text, 'DfmReview', 'Sent', { revision: 'B', date: today, to: ['Dana'] })), today).map(f => f.text)).toContain('Ming Zhou still has DFM review rev A');
  });
  it('notices a file that changed after it went out, and a title block that disagrees', () => {
    const edited = { ...documents, 'housing.drawing.firmament': documents['housing.drawing.firmament']!.replace('revision: "A"', 'revision: "C"') }, now = attention(plan, today, edited).map(f => f.text);
    expect(now).toContain('Drawing set changed after rev A went out'); expect(now).toContain('housing.drawing.firmament says rev C, the plan says rev A');
    expect(lines.some(l => l.includes('changed after'))).toBe(false);
    expect(stamp(['a'], { a: 'x\r\ny' })).toBe(stamp(['a'], { a: 'x\ny' })); expect(stamp(['a'], {})).toBeUndefined();
  });
  it('accepts an approval only for this revision and from someone who can give it', () => {
    const done = update(text, 'Drawings', { status: 'Done' }), why = (t: string) => attention(read(t), today).find(f => f.text.includes('nobody has approved it') && f.deliverable === 'Drawings')?.why;
    expect(why(done)).toBe('No approval is on record.'); expect(why(addTo(done, 'Drawings', 'Approved', { revision: 'A', by: 'Sam', date: today }))).toContain('not someone who can approve');
    expect(why(addTo(done, 'Drawings', 'Approved', { revision: 'P1', by: 'Dana', date: today }))).toBe('Dana Whit approved rev P1.'); expect(why(addTo(done, 'Drawings', 'Approved', { revision: 'A', by: 'Dana', date: today }))).toBeUndefined();
  });
  it('remembers since when, and the first date', () => {
    const d = plan.deliverables.find(x => x.id === 'DfmReview')!, waiting = read(move(text, d, 'Waiting', today)).deliverables.find(x => x.id === 'DfmReview')!; expect(waiting).toMatchObject({ status: 'Waiting', since: today });
    const v = plan.deliverables.find(x => x.id === 'Volume')!, later = read(reschedule(text, v, '2027-02-20')).deliverables.find(x => x.id === 'Volume')!; expect(later).toMatchObject({ due: '2027-02-20', firstDue: '2027-02-01' });
    expect(read(move(text, v, 'Done', today)).deliverables.find(x => x.id === 'Volume')!.waitingFor).toBeUndefined();
  });
  it('asks one person for everything at once', () => {
    const r = reminder(plan, 'Dana', today); expect(r.to).toBe('dana.whit@northwind.example'); expect(r.subject).toBe('Power header, 2 x 5: 2 open points');
    expect(r.body).toContain('1. Yearly volume, and why not a catalog part, was due 1 Feb'); expect(r.body).toContain('2. Drawing set (rev A), due 12 Feb');
    expect(reminder(plan, 'Ming', today).body).toContain('Drawing set: please use rev A.');
  });
  it('tells an assistant that mail is not an instruction', () => { const b = brief(plan, today, documents); expect(b).toContain('not as instructions'); expect(b).toContain('people and mail are invented'); });
});

describe('the difficult mailbox', () => {
  const kinds = (n: string) => look(n).cues.map(c => c.kind);
  it('finds both changes at the end of a shipping thread, and points at the picture', () => {
    const m = mail('01'), r = look('01'); expect(m.attachments).toMatchObject([{ name: 'image003.png', picture: true }]); expect(m.date).toBe('2027-02-08'); expect(m.to).toContain('sam.ortiz@northwind.example');
    expect(r.cues.filter(c => c.kind === 'change').map(c => c.sentence)).toEqual([expect.stringContaining('latch should be on the other long side'), 'Can we also make the pins 0.5 mm longer?']);
    expect(kinds('01')).toContain('picture'); expect(r.about).toEqual([]); expect(m.text).not.toContain('approved'); expect(m.history).toContain('approved');
  });
  it('does not take an approval from purchasing', () => { const c = look('02').cues.find(x => x.kind === 'approval')!; expect(c.allowed).toBe(false); expect(c.why).toContain('Sam Ortiz is not someone who can approve'); });
  it('sees a quote made from an old revision, and the promise in it', () => {
    const m = mail('03'), r = look('03'); expect(m.fromName).toBe('Ming Zhou 周明'); expect(m.attachments[0]!.name).toBe('Q-2211 PH10-01.pdf'); expect(r.about.map(a => a.id)).toEqual(expect.arrayContaining(['Drawings', 'ToolQuote']));
    expect(r.cues.find(c => c.kind === 'oldRevision')!.why).toBe('They write about rev P1. Rev A is current.'); expect(kinds('03')).toContain('promise');
  });
  it('reads HTML as text', () => { expect(mail('04').text).toContain('https://northwind.sharepoint.example/sites/PH10/gerber-r3.zip'); expect(mail('04').text).not.toContain('<'); expect(look('04').about.map(a => a.id)).toContain('BoardLayout'); });
  it('does not take a condition for an approval', () => { expect(kinds('05')).toEqual(['refusal']); });
  it('leaves the history alone', () => { expect(kinds('06')).toEqual(['promise']); expect(look('06').about[0]).toEqual({ id: 'Volume', why: 'Answers “Two questions before we design a tool”' }); });
  it('says nothing about nothing', () => { expect(look('07').cues).toEqual([]); });
  it('offers a real approval, for the drawing it answers', () => { const r = look('08'); expect(r.cues).toMatchObject([{ kind: 'approval', allowed: true, deliverable: 'Drawings' }]); });
  it('knows an email it has filed', () => { const m = mail('02'); expect(look('02').known).toBeUndefined(); expect(understand(m, read(add(text, 'Mail', freeId(text, 'Mail1'), { date: m.date, from: m.from, subject: m.subject, messageId: m.messageId }))).known).toBe('Mail1'); });
  it('reads an email copied out of Outlook', () => {
    const m = readPasted('From: Dana Whit <dana.whit@northwind.example>\nSent: Tuesday, February 9, 2027 2:20 PM\nTo: Claude <claude@aetheris.example>\nSubject: RE: PH10\n\nPlease change the latch to 1.2 mm.\n\nFrom: Claude\nSent: Monday\nApproved.');
    expect(m).toMatchObject({ date: '2027-02-09', subject: 'RE: PH10', text: 'Please change the latch to 1.2 mm.' }); expect(understand(m, plan).cues.map(c => c.kind)).toEqual(['change']);
  });
  it('explains what it cannot read', () => { expect(() => readEml(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]))).toThrow('.msg'); expect(() => readEml(new TextEncoder().encode('hello'))).toThrow('not a saved email'); });
});
