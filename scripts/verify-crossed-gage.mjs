// Run against the original worksheet, kept out of source control. See README for the source.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { Aetheris } from '@aetheris/cad';

const out = 'artifacts/local/quality';
const path = process.argv[2] ?? out + '/GageData.MWX';
const source = 'https://support.minitab.com/en-us/minitab/media/generated-content/datasets/GageData.MWX';
const bytes = process.argv[2] === '--download' ? new Uint8Array(await (await fetch(source)).arrayBuffer()) : await readFile(path);
const sha256 = createHash('sha256').update(bytes).digest('hex');
assert.equal(sha256, 'c58fcc9720646be0b10cba0aa6988c18c6e4d6063dd829b1d64a33858cd08be0', 'Check the worksheet version before changing the reference.');
const sheet = JSON.parse(strFromU8(unzipSync(bytes)['/sheets/0/sheet.json']));
const columns = Object.fromEntries(sheet.Data.Columns.map(({WorksheetVarBody: body}) => {
  const column = body.VarData.VarDataBody;
  return [body.Name, column.NumericData ?? column.TextData];
}));
const counts = new Map();
const readings = columns.Measurement.map((value,i) => {
  const part = String(columns.Part[i]), operator = columns.Operator[i];
  const pair = JSON.stringify([part,operator]);
  const trial = (counts.get(pair) ?? 0)+1;
  counts.set(pair,trial);
  return {part,operator,trial,value};
});
assert.equal(readings.length,90);
assert.equal(counts.size,30);
const input = { parts:[...new Set(readings.map(x=>x.part))], operators:[...new Set(columns.Operator)],
  trials:3, tolerance:8, keepInteraction:false, readings };
const cad = await Aetheris.create();
const result = await cad.crossedGage(input);
await cad.dispose();
const checks = [];
function check(name, value, published, digits) {
  assert(Number.isFinite(value), name);
  const match = Math.abs(value-published) <= .5*10**(-digits)+1e-12;
  checks.push({name,value,published,digits,match});
}
// Minitab Support, Crossed Gage R&R Study, Example. Compare at published precision.
function table(rows, expected, title) {
  assert.equal(rows.length,expected.length);
  rows.forEach((r,i)=>expected[i].forEach((value,j)=>{
    const field=['df','ss','ms','f','p'][j];
    check(title+' / '+r.source+' / '+field,r[field],value,[0,4,5,3,3][j]);
  }));
}
table(result.full,[[9,88.3619,9.81799,492.291,0],[2,3.1673,1.58363,79.406,0],
  [18,.3590,.01994,.434,.974],[60,2.7589,.04598],[89,94.6471]],'full');
table(result.reduced,[[9,88.3619,9.81799,245.614,0],[2,3.1673,1.58363,39.617,0],
  [78,3.1179,.03997],[89,94.6471]],'pooled');
const components = [
  [.09143,7.76,.30237,1.81423,27.86,22.68],
  [.03997,3.39,.19993,1.19960,18.42,14.99],
  [.05146,4.37,.22684,1.36103,20.90,17.01],
  [.05146,4.37,.22684,1.36103,20.90,17.01],
  [1.08645,92.24,1.04233,6.25396,96.04,78.17],
  [1.17788,100,1.08530,6.51180,100,81.40]
];
assert.equal(result.components.length,components.length);
result.components.forEach((row,i)=>components[i].forEach((v,j)=>{
  const field=['variance','contribution','sd','studyVariation','percentStudy','percentTolerance'][j];
  check(row.source+' / '+field,row[field],v,[5,2,5,5,2,2][j]);
}));
check('ndc',result.ndc,4,0);
await mkdir(out,{recursive:true});
await writeFile(out+'/minitab-comparison.json',JSON.stringify({source,sha256,checks,result},null,2));
await writeFile(out+'/minitab.tsv',['Part\tOperator\tTrial\tMeasurement',...readings.map(r=>[r.part,r.operator,r.trial,r.value].join('\t'))].join('\n'));
console.log(checks.length+' published quantities compared',result.full[2],result.components[0],result.warnings);
assert.deepEqual(checks.filter(c=>!c.match),[]);
