import type { Aetheris, DisplayMeshDefinition } from '@aetheris/cad';
import { strToU8, zipSync } from 'fflate';
import { importedProject, stepTextSha256 } from '../app/localProject';
import { readFixture } from '../quote/fixture';
import { sampleRates,emptyLine,type Batch } from '../quote/estimate';
import { library, settings } from './plateReview';

type Files=Record<string,string>;
export type Part={file:string;text:string;source?:string};
export type ContourSettings={profile:string;mount:string;stock:'billet'|'preform';stop:string;shop:string};
export const defaults:ContourSettings={profile:'Production',mount:'ReviewMount',stock:'billet',stop:'',shop:library(settings)};
type XY={x:number;y:number};
export type Pose={xy:XY;z:number};
export type Motion={from:Pose;to:Pose;center:XY|null;sweep:number;tool:string;stage:string;mode:string;length:number};
type Placement=XY&{z:number;rotationDegrees:number};
type Hardware={name:string;phase:string;placement:Placement};
export type Setup={name:string;origin:number[];program:{events:Motion[]};process:{timing:{feedMinutes:number}};
  tools:{name:string;stickout:number;holderDiameter:number;cutter:{diameter:number;fluteLength:number}}[]};
type Jaw={contactArea:number;seat:number;wall:number;contactFaces:number[]};
type Fit={stepTextSha256:string;shopTextSha256:string;location:string;outstanding:string[];
  pair:{fixed:Jaw;moving:Jaw;grip:number;opening:number;cirChecks:number;stop?:{diameter:number};constrainedXYTheta:boolean}};
type Mounted={setups:[Setup];fixture:{items:Hardware[];mount:{preloadNewtons:number};clearance:number;
  screwEngagement:number;loadedGap:number;freeGap:number;workOrigin:Placement};stock:{status:string;removed:number}[]};
type Turn={setups:[Setup,Setup];supply:string;bottom:number;top:number;envelope:{width:number;depth:number;top:number;bottom:number};
  backOriginInJaws:Pose;verification:{verified:boolean;pitch:number;transfer:{remainingVolume:number;fixedSupportColumns:number;
    movingSupportColumns:number;registration:{datumHole:string;datumXY:XY;rotation:string}}}};
type Change={jaw:string;cutMm:number;missingMm:number;recutVolumeMm3:number|null};
type Inspection=Awaited<ReturnType<Aetheris['inspectionFixture']>>;
export type Installed={part:Part;files:Files;settings:ContourSettings};
export type Surface=Pick<DisplayMeshDefinition,'positions'|'indices'|'normals'>;
export type ContourResult=Awaited<ReturnType<typeof runContour>>;
const hash=async(text:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',strToU8(text))),
  b=>b.toString(16).padStart(2,'0')).join('');

export async function runContour(worker:Aetheris,part:Part,options:ContourSettings,prior:Installed|undefined,
  progress:(message:string)=>void,nestSource?:string) {
  const {file,text}=part;
  const {profile,stock,shop,mount,stop}=options;
  if(!file||/[\\/:"\x00-\x1f]/.test(file)||!text.trim())throw Error('Choose one local STEP file with a simple file name.');
  if(stop && (!/^\d+(\.\d+)?$/.test(stop)||!(+stop>0)))throw Error('Enter a positive locator diameter in mm or leave it blank.');
  if(prior&&JSON.stringify(prior.settings)!==JSON.stringify(options))
    throw Error('Use the original shop, stock and hardware for a comparison or start a new setup.');
  const digest=await stepTextSha256(text);
  const project=importedProject(file,text,digest);
  const source=importedProject(file,text,digest,{pinCanonical:true}).documents[project.root];
  if(part.source!==undefined&&part.source.trim()!==project.documents[project.root].trim()&&part.source.trim()!==source.trim())
    throw Error('Contour machining needs the original STEP. Export your edited body and reimport it to include changes.');
  progress(prior?'Checking both shoulders against the installed pair…':'Checking mounted blanks, OP10 stock, OP20 and controller replay…');
  const files=await worker.contourReview(text,shop,profile,{mount,stock,stopDiameter:stop?+stop:undefined,
    original:prior?.part.text,previous:prior?.files});
  const fit:Fit=JSON.parse(files['jaws.json']);
  const mounted:Mounted=JSON.parse(files['mounted/job.json']);
  const turn:Turn=JSON.parse(files['turn/job.json']);
  const setups=[...mounted.setups,...turn.setups];
  const receipt=files['reuse.json'];
  const reuse=receipt?readFixture(receipt):undefined;
  const changes:Change[]=receipt?JSON.parse(receipt).review.jaws:[];
  if(fit.stepTextSha256!==await hash(text)||fit.shopTextSha256!==await hash(shop)||
     !fit.pair.constrainedXYTheta||!turn.verification.verified||mounted.stock.length!==2||
     mounted.stock.some(s=>s.status!=='Verified')||!turn.verification.transfer||
     !!prior!==!!reuse||reuse&&(reuse.stepSha256!==digest||reuse.originalStepSha256!==await stepTextSha256(prior!.part.text)))
    throw Error('Incomplete or mismatched stock, mounting or revision evidence. Regenerate the review.');
  if(!prior) {
    for(const folder of ['mounted','turn']) {
      const replay=JSON.parse(files[folder+'/replay.json']);
      if(replay.jobSha256!==await hash(files[folder+'/job.json'])) throw Error('Replay and job differ. Rebuild the setup.');
      const programs=folder==='turn'?['op10','op20']:['program'];
      const hashes=await Promise.all(programs.map(name=>crypto.subtle.digest('SHA-256',strToU8(files[folder+'/'+name+'.ngc']))));
      const bytes=hashes.length===1?hashes[0]:await crypto.subtle.digest('SHA-256',Uint8Array.from(hashes.flatMap(b=>[...new Uint8Array(b)])));
      if(replay.controller.sha256!==Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,'0')).join(''))
        throw Error('Program differs from controller replay. Rebuild the setup.');
    }
  }
  progress('Checking the inspection nest and probe approaches…');
  let nest:Inspection|undefined,inspectionError='';
  try {nest=await worker.inspectionFixture(source,{[file]:text},{allowAccessTrial:true,fixtureSource:nestSource});}
  catch(e){
    const problem=e instanceof Error?e.message:String(e);
    inspectionError='Inspection blocked. '+problem;
  }
  const pending=[...fit.outstanding];
  if(!nest?.step||!nest.report.located||!nest.report.allReachable||nest.report.needsReview)
    pending.push(inspectionError||nest?.report.problems.join(' ')||'Review inspection constraints and access.');
  // Use the generated Firmament solids and the placement from the same mounted job.
  const meshes:Record<string,Surface>={};
  const components=mounted.fixture.items.filter(x=>x.phase!=='free').map(x=>'mounted/'+x.name);
  components.push('turn/AfterFront');
  if(stock==='preform')components.push('turn/Incoming');
  let displayError='';
  for(const [n,name] of components.entries()) {
    progress('Preparing '+name.split('/')[1]+' · '+(n+1)+' / '+components.length);
    try{
      const {model,diagnostics}=await worker.compile(files[name+'.firmament']);
      if(!model)throw Error(diagnostics[0]?.message||'Missing model');
      try {
        const {positions,normals,indices}=model.mesh.definitions[0];
        meshes[name]={positions,normals,indices};
      }finally{await model.dispose()}
    } catch(e){displayError=name+' · '+String(e);break}
  }
  const revision=await hash(JSON.stringify([file,digest,options,prior?.files['mounted/job.json'],nest?.fixtureSource]));
  return {part,files,settings:options,digest,revision,fit,mounted,turn,setups,prior,reuse,changes,nest,inspectionError,pending,meshes,displayError};
}

export function contourQuote(job:ContourResult):Batch {
  const {part,digest,settings,revision,turn,reuse,setups}=job;
  const b=turn.envelope;
  return {reference:'Contour · '+revision.slice(0,10),rates:sampleRates,items:[{
    source:'OP10 + OP20 · '+settings.profile+' · '+revision.slice(0,10),fixture:reuse,
    input:{...emptyLine,part:part.file,quantity:'1',material:'6061-T6',notes:job.pending.join(' ')},
    evidence:{file:part.file,sha256:digest,plan:{revision,holding:'Mounted contour jaws',
      stockMm:[b.width,b.depth,b.top-b.bottom],setups:2,tools:[...new Set(turn.setups.flatMap(s=>s.tools.map(t=>t.name)))],
      feedMinutes:turn.setups.reduce((sum,s)=>sum+s.process.timing.feedMinutes,0),
      contour:{jawMinutes:setups[0].process.timing.feedMinutes,preform:settings.stock==='preform',pending:job.pending}}}
  }]};
}

export async function contourZip(job:ContourResult) {
  const files:Files={...job.files,'inputs/part.step':job.part.text};
  const {nest,prior,revision,pending}=job;
  if(prior) {
    files['original/part.step']=prior.part.text;
    for(const [key,text] of Object.entries(prior.files))
      if(key==='jaws.json'||key.startsWith('mounted/')&&!key.endsWith('.ngc'))files['original/'+key]=text;
  }
  if(job.inspectionError)files['inspection/blocked.txt']=job.inspectionError+'\nProvide a separate inspection setup for the actual part.';
  if(nest){
    files['inspection/nest.firmament']=nest.fixtureSource;
    files['inspection/review.html']=nest.reviewHtml;
    files['inspection/report.json']=JSON.stringify(nest.report,null,2);
    if(nest.step)files['inspection/nest.step']=nest.step;
  }
  if(prior||pending.length)for(const key of Object.keys(files))if(key.endsWith('.ngc'))delete files[key];
  files['README.txt']=['Software review only. Check workholding, loads, actual stock, offsets and tooling independently.',
    prior?'Revision comparison only. No programs issued. See reuse.json.':'Read mounted/SETUP.md and turn/SETUP.md separately.',
    nest?.report.geometryOnly?'Probe access trial only. Supply PMI and tolerances.':'Review inspection scope.',
    ...pending].join('\n');
  const sha256=Object.fromEntries(await Promise.all(Object.entries(files).map(async ([k,v])=>[k,await hash(v)])));
  files['manifest.json']=JSON.stringify({schema:'helios/contour-review/1',revision,part:job.part.file,
    profile:job.settings.profile,stock:job.settings.stock,mount:job.settings.mount,prior:prior?.part.file,pending,sha256},null,2);
  return new Blob([Uint8Array.from(zipSync(Object.fromEntries(Object.entries(files).map(([k,v])=>[k,strToU8(v)])),{level:1})).buffer],{type:'application/zip'});
}
