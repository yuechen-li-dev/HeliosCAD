import { Aetheris } from '@aetheris/cad';
import { strToU8, zipSync } from 'fflate';
import { importedProject, isStep, stepTextSha256 } from '../app/localProject';
import type { ProjectSnapshot } from '../app/projectSnapshot';
import shop from '../../../Aetheris/fixtures/Canonical/CNC/shop.firmament?raw';

export const settings = { flip: true, bonded: false, shopProfile: '', shopSource: undefined as string|undefined, grip: '4', seat: '6', ball: '2', stem: '0.8', reach: '40', topOnly: false };
export type Settings = typeof settings;
type Inspection = Awaited<ReturnType<Aetheris['inspectionFixture']>>;
type Build = Awaited<ReturnType<Aetheris['buildCnc']>>;
type Cut = {name:string;kind:string;x:number;y:number;diameter:number;seatDiameter?:number;seatDepth?:number;sinkAngle?:number};
type Jaw = {name:string;blank:{x0:number;x1:number};source:string;seat:number;contactArea:number;limitingHole:string|null};
type Vise = {fixed:Jaw;moving:Jaw;opening:number;grip:number;clearance:number};
type Setup = {name:string;machine:{name:string;maxSlot:number};process:{timing:{feedMinutes:number}};origin:number[];flipped:boolean;holes:{name:string}[];plateCycle:{vise?:Vise;profile?:{support:{center:{x:number;y:number};width:number;depth:number}}};transfer?:{datumHole:string;datumXY:{x:number;y:number}}};
interface Job {
  canPost:boolean;
  setups:Setup[];
  removal:{bands:{regions:{kind:string;path:string;boundaries:{operation:string}[]}[]}[];features:Cut[];blank:{width:number;depth:number;top:number;bottom:number}};
  verification?:{verified:boolean;removed:number};
  controller?:{events:number;sha256:string;programHashes?:Record<string,string>};
}
export interface Baseline {
  file:string; part:string; shop:string; setup:string; revision:string;
  sections:NonNullable<Awaited<ReturnType<Aetheris['proposeCnc']>>['recoveredPlate']>['sections'];
  tools:string[]; cuts:Cut[]; setups:Setup[]; blank:Job['removal']['blank']; options:Settings;
}
export interface Review {
  baseline:Baseline; job:Job; build:Build; nest?:Inspection; inspectionError?:string;
  changes:string[]; reuse?:boolean; programs:Record<string,string>;
}
const hash = async (text:string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),
  x=>x.toString(16).padStart(2,'0')).join('');
const number = (s:string) => {
  if (!/^\d+(\.\d+)?$/.test(s) || !Number.isFinite(+s) || +s<=0) throw Error('Enter positive millimetres for the jaws and probe.');
  return +s;
};

export function library(values:Settings) {
  if(values.shopSource!==undefined){
    if(!values.shopProfile.trim())throw Error('Enter the name of a ShopFloor instance from your shop source.');
    if(!values.shopSource.trim())throw Error('Paste a complete Firmament shop library or reset to the examples.');
    return values.shopSource;
  }
  let result = shop.replaceAll('\r\n','\n');
  for (const field of ['grip','seat'] as const) {
    const token = '    '+field+': '+settings[field]+'mm';
    if (result.split(token).length!==2) throw Error('The shop vise has changed. Update the setup before verifying.');
    result = result.replace(token,'    '+field+': '+number(values[field])+'mm');
  }
  return result;
}

const cutLabel = (h:Cut) => h.kind+' Ø'+Number(h.diameter.toFixed(4))+' at ('+h.x+', '+h.y+')'+
  (h.seatDiameter?' · Ø'+Number(h.seatDiameter.toFixed(4))+(h.sinkAngle?' / '+h.sinkAngle+'°':' × '+h.seatDepth):'');
export function compare(old:Baseline,next:Baseline) {
  // Match exact geometry first. STEP entity numbers and recovered names can change between exports.
  const key = (h:Cut) => JSON.stringify([h.kind,h.x,h.y,h.diameter,h.seatDiameter,h.seatDepth,h.sinkAngle]);
  const gone = old.cuts.filter(c=>!next.cuts.some(h=>key(c)===key(h)));
  const added = next.cuts.filter(c=>!old.cuts.some(h=>key(c)===key(h)));
  const changes:string[] = [];
  if (JSON.stringify(old.blank)!==JSON.stringify(next.blank)) changes.push('Stock dimensions or Z limits changed.');
  if (old.options.bonded!==next.options.bonded) changes.push('Workholding changed.');
  if (old.part!==next.part && [...old.sections,...next.sections].some(s=>s.kind!=='Profile'||s.radius))
    changes.push('STEP revised. Check the recovered outline and machined sections again.');
  if (old.shop!==next.shop || old.options.shopProfile!==next.options.shopProfile) changes.push('Shop or vise settings changed.');
  if (old.setups.length!==next.setups.length) changes.push('Setup count changed.');
  if (gone.length===1 && added.length===1) changes.push(cutLabel(gone[0])+' → '+cutLabel(added[0]));
  else changes.push(...gone.map(h=>'Removed '+cutLabel(h)),...added.map(h=>'Added '+cutLabel(h)));
  if (!changes.length) changes.push(old.part===next.part?'Same STEP text.':'STEP text changed. Same recovered holes and stock.');
  // Both jobs have passed collision and seating checks. Reuse only geometrically identical jaws
  // with identical installation geometry, independent of which hole limited the relief.
  const shape = (s:Setup) => {
    const v=s.plateCycle.vise;
    if(!v)return null;
    return JSON.stringify([s.name,v.opening,v.grip,v.fixed.source,v.moving.source]);
  };
  return {changes,reuse:old.options.bonded||next.options.bonded?undefined:old.setups.length===next.setups.length && old.setups.every((s,i)=>shape(s)===shape(next.setups[i]))};
}

export async function runPlate(worker:Aetheris, project:ProjectSnapshot, opts:Settings, fixtureSource:string|undefined,
  previous:Baseline|undefined, progress:(message:string)=>void):Promise<Review> {
  const names=Object.keys(project.documents).filter(isStep);
  if(names.length!==1 || names[0].includes('/')) throw Error('Import one STEP plate at a time, without subfolders.');
  const file=names[0], step=project.documents[file], assets={[file]:step};
  const part=await stepTextSha256(step);
  let source=project.documents[project.root];
  const original=importedProject(file,step,part);
  // Canonical exports open in Design without a text pin. Add one only to the generated import wrapper.
  if(source.trim()===original.documents[original.root].trim() && !source.includes('textSha256:'))
    source=source.replace('InlineStep part {', 'InlineStep part { textSha256: "'+part+'"');
  const shopText=library(opts);
  const probe={ballDiameter:number(opts.ball),stemDiameter:number(opts.stem),reach:number(opts.reach),topOnly:opts.topOnly};
  const proposal=await worker.proposeCnc(source,assets,{useVise:!opts.bonded,flip:opts.flip,shopSource:shopText,shopProfile:opts.shopProfile||undefined});
  if (!proposal.recoveredPlate) throw Error('Choose a STEP plate with a flat XY base.');
  progress('Checking fixture clearance, stock and controller replay…');
  const cuts=[...proposal.recoveredPlate.cuts,...proposal.recoveredPlate.sections];
  function explain(message:string) {
    const cut=cuts.find(c=>message.split(/\W+/).includes(c.feature));
    return Error(cut?.stepEntities.length ? message+' '+cut.feature+' · STEP '+cut.stepEntities.map(id=>'#'+id).join(', ') : message);
  }
  const build=await worker.buildCnc('review.firmament',{...assets,'part.firmament':source,'shop.firmament':shopText,'review.firmament':proposal.source},{post:'linuxcnc'})
    .catch((error:unknown)=>{throw explain(error instanceof Error?error.message:String(error))});
  const job:Job=JSON.parse(build.jobJson);
  const programs=build.programs ?? (build.program?{'program.ngc':build.program}:{});
  const expected=opts.flip?['op10.ngc','op20.ngc']:['program.ngc'];
  if(!job.canPost || !job.verification?.verified || !job.controller || !build.receipt ||
     job.setups.length!==expected.length || expected.some(n=>!programs[n]) ||
     job.setups.some((s,i)=>(opts.bonded?(!s.plateCycle?.profile?.support||s.plateCycle.vise):!s.plateCycle?.vise) || s.flipped!==(i===1) || (s.flipped&&!s.transfer)) || Object.keys(build.jaws??{}).length!==(opts.bonded?0:expected.length*4))
    throw explain(build.issues.join('\n') || 'The setup did not pass stock, workholding and controller checks. Review the plate and tool limits.');
  if(build.inputs[file]!==step || build.inputs['part.firmament']!==source || build.inputs['shop.firmament']!==shopText ||
    build.inputs['review.firmament']!==proposal.source) throw Error('Locked inputs differ from the current revision. Rebuild before export.');
  for(const n of expected) if(await hash(programs[n])!==(opts.flip?job.controller.programHashes?.[n]:job.controller.sha256))
    throw Error('Program differs from controller replay. Regenerate the setup.');
  progress('Checking locator contacts and probe paths…');
  let nest:Inspection|undefined, inspectionError:string|undefined;
  try { nest=await worker.inspectionFixture(source,assets,{allowAccessTrial:true,fixtureSource,probe}); }
  catch(error) { inspectionError=error instanceof Error?error.message:'Check the datum frame and fixture geometry.'; }
  const setup=await hash(proposal.source), shopId=await hash(shopText);
  const revision=await hash(JSON.stringify([file,step,source,shopId,setup,opts,nest?.fixtureSource]));
  const baseline:Baseline={file,part,shop:shopId,setup,revision,options:opts,blank:job.removal.blank,
    sections:proposal.recoveredPlate.sections,tools:proposal.tools,setups:job.setups,cuts:job.removal.features.filter(h=>h.diameter!=null)};
  return {job,build,programs,baseline,nest,inspectionError,...(previous?compare(previous,baseline):{changes:[]})};
}

export function ready(result:Review) {
  return !!(result.job.canPost && result.build.receipt && result.nest?.step && result.nest.report.located &&
    result.nest.report.allReachable && !result.nest.report.needsReview);
}
export async function reviewZip(result:Review,previous?:Baseline) {
  const {build,nest,baseline,changes,reuse}=result;
  if(!ready(result)||!nest?.step||!build.receipt) throw Error('Recheck both fixtures before export.');
  const files:Record<string,string>={...result.programs,'replay.json':build.receipt,'job.json':build.jobJson,
    'review.html':build.reviewHtml,'inspection/fixture.firmament':nest.fixtureSource,'inspection/fixture.step':nest.step,
    'inspection/inspection.json':JSON.stringify(nest.report,null,2),'inspection/review.html':nest.reviewHtml};
  for(const [dir,entries] of [['inputs',build.inputs],['jaws',build.jaws??{}]] as const)
    for(const [name,text] of Object.entries(entries)){
      if(!name || /[\\/:\x00-\x1f]/.test(name) || name==='..'||name==='.') throw Error('Unsafe file name in package.');
      files[dir+'/'+name]=text;
    }
  const hashes=Object.fromEntries(await Promise.all(Object.entries(files).map(async ([path,text])=>[path,await hash(text)])));
  const {file,part,shop,setup,revision,options:{shopSource:_,...options}}=baseline;
  files['revision.json']=JSON.stringify({schema:'helios/plate-review/1',file,partTextSha256:part,shop,setup,revision,options,
    previous:previous?.revision,changes,identicalJaws:reuse,geometryOnly:nest.report.geometryOnly,
    scope:nest.report.assumptions,order:Object.keys(result.programs).sort(),sha256:hashes},null,2);
  return new Blob([Uint8Array.from(zipSync(Object.fromEntries(Object.entries(files).map(([path,text])=>[path,strToU8(text)])),{level:1})).buffer],{type:'application/zip'});
}
