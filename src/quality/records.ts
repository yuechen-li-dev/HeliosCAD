import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import type { CharacteristicPlan } from '@aetheris/cad';
import { current, lane, requirement, status, summary, validateReading, type Article, type RecordSet, type Row } from './inspection';

const storeName = 'inspections';
export function records(baseline: string, update?: (data: RecordSet) => RecordSet): Promise<RecordSet> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('helios-quality', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(storeName, update ? 'readwrite' : 'readonly');
      const store = tx.objectStore(storeName);
      const get = store.get(baseline);
      let result: RecordSet;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error ?? new Error('Local inspection storage unavailable.'));
      get.onsuccess = () => {
        result = get.result ?? { baseline, version: 0, articles: [] };
        if (update) {
          try {
            result = { ...update(result), version: result.version + 1 };
            store.put(result, baseline);
          } catch (error) { reject(error); tx.abort(); }
        }
      };
      db.close();
    };
  });
}

export function save(data: RecordSet, article: Article, create: boolean) {
  return records(data.baseline, stored => {
    if (stored.version !== data.version) throw new Error('Another tab changed this inspection. Reopen Quality to load the latest readings.');
    const existing = stored.articles.find(a => a.serial === article.serial);
    if (existing && create) throw new Error('Serial already exists. Choose the existing article or restore into an empty workspace.');
    if (!existing && !create) throw new Error('Article unavailable. Reopen Quality.');
    return { ...stored, articles: [article, ...stored.articles.filter(a => a !== existing)] };
  });
}

const escape = (s: string) => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const csv = (s: string) => '"' + (/^\s*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"','""') + '"';

export function report(rows: Row[], article: Article, part: string, baseline: string) {
  const latest = current(article.readings);
  const states = rows.map(row => summary(row, latest.get(row.key)));
  const headers = ['#','Characteristic / site','Requirement','Source','Status','Operator','Method / gage','Result (mm)','Time (UTC)','Evidence / remark'];
  const lines = rows.flatMap((row,i) => {
    const readings = Array.from(latest.get(row.key)?.values() ?? []);
    return (readings.length ? readings : [null]).map(r => [String(i + 1), [row.item.name, row.target].filter(Boolean).join(' · '),
      [row.item.kind, requirement(row), row.review].filter(Boolean).join(' · '),
      [row.source, row.item.requirement?.provenance ?? row.item.requirement?.source].filter(Boolean).join(' · '),
      status(row,r ?? undefined), r?.operator ?? '', r ? [r.method,r.instrument].filter(Boolean).join(' / ') : '',
      r?.raw ?? '', r?.time ?? '', [r?.comment, r?.file?.name, r?.file?.hash, r?.sourceFile?.name, r?.sourceFile?.sha256].filter(Boolean).join(' · ')]);
  });
  const table = (columns: string[], body: string[][]) => '<table><thead><tr>' + columns.map(c => '<th>'+escape(c)+'</th>').join('') +
    '</tr></thead><tbody>' + body.map(line => '<tr>'+line.map(s => '<td>'+escape(s)+'</td>').join('')+'</tr>').join('') + '</tbody></table>';
  const history = article.readings.map(r => [String(rows.findIndex(row => row.key === r.key)+1), r.time, r.operator, r.method, r.instrument, r.raw, r.comment, r.file?.name ?? '', r.file?.hash ?? '']);
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>First article · ${escape(part)}</title>
<style>body{font:14px/1.4 system-ui;color:#142d2d;margin:2%}table{border-collapse:collapse;width:100%;font-size:12px;table-layout:fixed}td,th{padding:6px;overflow-wrap:anywhere;border:1px solid #c7cfcd;text-align:left;vertical-align:top}th{background:#eef3f1}tr{break-inside:avoid}th:first-child{width:3%}@page{size:landscape;margin:9mm}@media print{table{font-size:8pt}}</style>
<h1>First article · ${escape(part)}</h1><p>Serial ${escape(article.serial)} · ${escape(article.reference)} · Baseline ${baseline}</p>
<p>${rows.length} sites · ${states.filter(s => s==='Missing').length} missing · ${states.filter(s=>s==='Outside').length} outside · ${states.filter(s=>s==='Review').length} for review</p>
<p>Shop review only. Inclusive dimensional limits in mm. Verify drawing coverage, measurement method and all evidence before disposition.</p>
${table(headers,lines)}<h2>Reading history in entry order</h2>${table(['#','Time (UTC)','Operator','Method','Gage','mm','Remark','File','SHA-256'], history)}</html>`;
  return { html, csv: [headers, ...lines].map(line => line.map(csv).join(',')).join('\r\n') };
}

export async function digest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes));
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2,'0')).join('');
}

export const fileLimit = 16 * 1024 * 1024;

export async function archive(plan: CharacteristicPlan, rows: Row[], article: Article, part: string, baseline: string) {
  const { html, csv } = report(rows, article, part, baseline);
  const { files, ...run } = article;
  const record = JSON.stringify({ schema: 'helios/first-article/1', baseline, plan, part, run });
  const contents: Record<string, Uint8Array> = { 'inspection.json': strToU8(record), 'results.csv': strToU8(csv), 'report.html': strToU8(html) };
  for (const [hash, bytes] of Object.entries(files)) contents['evidence/'+hash] = bytes;
  const checks = await Promise.all(Object.entries(contents).map(async ([key,bytes]) => [key, await digest(bytes)]));
  contents['checksums.json'] = strToU8(JSON.stringify(Object.fromEntries(checks)));
  return new Blob([Uint8Array.from(zipSync(contents))], { type: 'application/zip' });
}

export async function restore(bytes: Uint8Array, baseline: string, plan: CharacteristicPlan, rows: Row[]): Promise<Article> {
  let size = 0;
  const names = new Set<string>();
  const data = unzipSync(bytes,{ filter(entry) {
    size += entry.originalSize;
    if (size > 32*1024*1024 || names.has(entry.name) || !/^(inspection\.json|checksums\.json|report\.html|results\.csv|evidence\/[a-f0-9]{64})$/.test(entry.name))
      throw new Error('Unexpected or oversized quality package.');
    names.add(entry.name);
    return true;
  }});
  const checks = JSON.parse(strFromU8(data['checksums.json']));
  for (const name of ['inspection.json','report.html','results.csv', ...Object.keys(checks)]) {
    if (!names.has(name) || await digest(data[name]) !== checks[name]) throw new Error('Package checksum mismatch for '+name);
  }
  const saved = JSON.parse(strFromU8(data['inspection.json']));
  if (saved?.schema !== 'helios/first-article/1') throw new Error('Unsupported inspection package.');
  if (saved.baseline !== baseline || JSON.stringify(saved.plan) !== JSON.stringify(plan)) {
    const changes = plan.items.filter(p => !saved.plan?.items?.some((other: unknown) => JSON.stringify(other) === JSON.stringify(p)));
    throw new Error('Different design revision. Open the matching design first. '+(changes.length
      ? 'New or changed requirements include '+ changes.slice(0,5).map(p => p.item.name).join(', ') : 'The source or previous scope differs.')+'. No readings transferred.');
  }
  const run: Article = saved.run;
  if (typeof run.serial !== 'string' || !run.serial.trim() || typeof run.reference !== 'string' || !Array.isArray(run.readings)) throw new Error('Invalid article details.');
  const files: Article['files'] = {};
  const previous = new Map<string, Article['readings'][number]>();
  for (const r of run.readings) {
    const row = rows.find(row => row.key === r.key);
    if (!row || ![r.time,r.operator,r.method,r.instrument,r.raw,r.comment].every(x=>typeof x==='string') || !Number.isFinite(Date.parse(r.time))) throw new Error('Invalid reading.');
    const id = JSON.stringify([r.key,lane(r.operator,r.method)]);
    validateReading(row,r,previous.get(id));
    previous.set(id,r);
    if (r.file) {
      const { hash,name } = r.file;
      if (typeof name !== 'string' || !/^[a-f0-9]{64}$/.test(hash) || checks['evidence/'+hash] !== hash) throw new Error('Invalid evidence reference.');
      files[hash] = data['evidence/'+hash];
    }
  }
  return { serial: run.serial, reference: run.reference, readings: run.readings, files };
}
