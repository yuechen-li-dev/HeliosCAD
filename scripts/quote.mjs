// Local provider-neutral RFQ tool. Load the same TS and raw shop library as the browser.
import { runnerImport } from 'vite';
import { readFile, stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Aetheris } from '@aetheris/cad';

const args=process.argv.slice(2);
if(!args.length || args.includes('--help')) {
  console.log('node scripts/quote.mjs [--flip | --bonded] [--reply] request.json parts.step ...\n'+
    'Accepts STEP, CSV, TSV, XLSX, PDF and one JSON request. Example rates unless overridden.\n'+
    'Exit 0 for a complete estimate, 2 for missing costs, 1 for invalid invocation. See docs/public/quoting.md.');
  process.exit(0);
}
const paths=args.filter(a=>!a.startsWith('--'));
if(!paths.length || args.some(a=>a.startsWith('--')&&!['--flip','--bonded','--reply'].includes(a)) ||
   (args.includes('--flip')&&args.includes('--bonded'))) throw Error('Check options with --help.');
const root=fileURLToPath(new URL('../',import.meta.url));
const load=async file=>(await runnerImport(resolve(root,'src/quote',file),{root,configFile:false})).module;
const {estimate,comparing,judge,reply,sampleRates}=await load('estimate.ts');
const {ingest,modes}=await load('intake.ts');
if(paths.some(p=>/\.xlsx$/i.test(p))) {
  const {JSDOM}=await import('jsdom');
  globalThis.DOMParser=new JSDOM('').window.DOMParser;
}
const files=await Promise.all(paths.map(async path=>({
  name:basename(path),size:(await stat(path)).size,text:()=>readFile(path,'utf8'),
  arrayBuffer:async()=>Uint8Array.from(await readFile(path)).buffer,
})));
let runtime;
const worker=()=>runtime??=Aetheris.create({wasmUrl:new URL('../node_modules/@aetheris/cad/dist/runtime/',import.meta.url).href});
const mode=modes[args.includes('--flip')?1:args.includes('--bonded')?2:0];
const {items,config}=await ingest(files,worker,mode,s=>console.error(s),[],()=>import('unpdf'));
const batch={items,rates:config?.rates??sampleRates,reference:config?.reference||'RFQ',policy:config?.policy};
const report=estimate(batch,items.some(comparing)?await judge(batch,await worker()):undefined);
if(report.totalCents===null) process.exitCode=2;
if(!args.includes('--reply')) console.log(JSON.stringify(report,null,2));
else if(report.totalCents!==null) console.log(reply(report));
else console.error('No reply generated. Run without --reply to inspect incomplete lines.');
