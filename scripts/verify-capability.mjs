// Compare the original published worksheet against the same WASM analysis used by Quality.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { Aetheris } from '@aetheris/cad';

const out = 'artifacts/local/quality';
const source = 'https://support.minitab.com/en-us/minitab/media/generated-content/datasets/PistonRingDiameter.MWX';
const bytes = process.argv[2] === '--download' ? new Uint8Array(await (await fetch(source)).arrayBuffer())
  : await readFile(process.argv[2] ?? out+'/PistonRingDiameter.MWX');
const sha256 = createHash('sha256').update(bytes).digest('hex');
assert.equal(sha256,'be4a6b348a61980c50aaaf91d7013cd0131ba66595a2ecf16135f0d4126d8cde');
const sheet = JSON.parse(strFromU8(unzipSync(bytes)['/sheets/0/sheet.json']));
const x = sheet.Data.Columns.find(c=>c.WorksheetVarBody.Name==='Diameter').WorksheetVarBody.VarData.VarDataBody.NumericData;
assert.equal(x.length,125);
const input = {readings:x.map(value=>({value,stream:'Reference'})),size:5,lower:73.95,upper:74.05,target:74,correctBias:true,
  policy:{minimumIndex:1.33,minimumCount:100,requireLower95:false},ordered:false,independent:false,
  distributionReviewed:false,sampling:'',measurementReview:'',reviewer:'',resolution:null};
const cad = await Aetheris.create();
const result = await cad.capabilityStudy(input);
// Separate synthetic sign-off exercises, never included as evidence in the reference report.
const reviewed={...input,independent:true,ordered:true,distributionReviewed:true,sampling:'Test only',
  resolution:.001,reviewer:'Test only',measurementReview:'Simulated'};
const variants={
  reviewed, singles:{...reviewed,size:1,correctBias:false},
  conservative:{...reviewed,policy:{...input.policy,minimumIndex:1.5,requireLower95:true}},
  oneLimit:{...reviewed,upper:null,target:null},
  outside:{...reviewed,lower:null,target:null,upper:73.999},
  mixed:{...reviewed,readings:input.readings.map((v,i)=>i%2?v:{...v,stream:'Other'})},
  nonNormal:{...reviewed,readings:input.readings.map(v=>({...v,value:74+1e2*(v.value-74)**2}))},
  constant:{...reviewed,readings:input.readings.map(v=>({...v,value:74}))},
  coarse:{...reviewed,resolution:.01},
};
const cases={};
for(const [name,study] of Object.entries(variants)) cases[name]={study,result:await cad.capabilityStudy(study)};
await cad.dispose();
const checks=[];
function check(name,value,expected,digits=2){
  const match=Number.isFinite(value) && Math.abs(value-expected)<=.5*10**(-digits)+1e-12;
  checks.push({name,value,expected,digits,match});
}
// Published chart https://support.minitab.com/en-us/minitab/media/generated-content/images/ncapa_piston.png
check('N',result.count,125,0);
check('Mean',result.mean,74.0012,4);
check('Cpm',result.cpm,1.63);
for(const [label,indices,sigma,values] of [
  ['C',result.within,.0100509,[1.66,1.70,1.62,1.62,.18,.59,.77]],
  ['P',result.overall,.0101989,[1.63,1.67,1.60,1.60,.26,.85,1.11]]]){
  check(label+' SD',indices.sigma,sigma,7);
  [indices.potential,indices.lower,indices.upper,indices.critical,indices.belowPpm,indices.abovePpm,
    indices.belowPpm+indices.abovePpm].forEach((v,i)=>check(label+['p','pl','pu','pk',' below ppm',' above ppm',' total ppm'][i],v,values[i]));
}
check('Observed below ppm',1e6*result.below/result.count,0);
check('Observed above ppm',1e6*result.above/result.count,0);
check('Observed total ppm',1e6*(result.below+result.above)/result.count,0);
await mkdir(out,{recursive:true});
await writeFile(out+'/piston.tsv',['Measurement',...x.map(v=>v.toFixed(3))].join('\n'));
await writeFile(out+'/piston-comparison.json',JSON.stringify({source,sha256,checks,result},null,2));
await writeFile(out+'/capability-controls.json',JSON.stringify(cases));
console.log(Object.entries(cases).map(([k,v])=>[k,v.result.decision]));
console.log(checks.length,'published quantities',result.within,result.overall,result.holds);
assert.deepEqual(checks.filter(c=>!c.match),[]);
