import type { CapabilityResult, CapabilityStudy } from '@aetheris/cad';
import type { RecordSet, Row } from './inspection';
import { readingError } from './inspection';
import { records } from './records';
import { siteName } from './gage';

export type AnalyzeCapability = (input:CapabilityStudy)=>Promise<CapabilityResult>;
export type RunInput = {
  schema:'helios/normal-capability/1'; baseline:string; key:string|null; characteristic:string;
  name:string; time:string; process:string; lot:string; policyName:string; raw:string;
  sourceFile?:import('./measurementFile').SourceFile; study:CapabilityStudy;
};
export type Run = RunInput & { result:CapabilityResult };

export function parseReadings(raw:string,size:number,process:string) {
  if(!Number.isInteger(size) || size<1 || size>100) throw new Error('Choose a subgroup size from 1 to 100.');
  if(!raw.trim()) throw new Error('Enter measurements in time order.');
  const lines=raw.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n');
  const cells=lines.map(line=>line.split(/[\t,]/).map(v=>v.trim()));
  const header=cells[0].join(',').toLowerCase();
  const tagged=header==='stream,measurement';
  const first=tagged || header==='measurement' ? 1 : 0;
  const width=tagged ? 2 : cells[first]?.length;
  if(!tagged && width!==1 && width!==size) throw new Error('Use one column or one complete subgroup per row.');
  const readings:CapabilityStudy['readings']=[];
  for(let i=first;i<cells.length;i++) {
    const line=cells[i];
    const stream=tagged ? line[0] : process;
    if(line.length!==width || !stream || stream.length>160 || (tagged && /^[=+@-]/.test(stream)))
      throw new Error('Line '+(i+1)+' · Check the stream and column count.');
    for(const value of tagged?[line[1]]:line) {
      if(readingError(value)) throw new Error('Line '+(i+1)+' · Enter a decimal measurement in mm. Leave no gaps.');
      readings.push({value:Number(value),stream});
    }
    if(readings.length>5000) throw new Error('Use up to 5000 readings per study.');
  }
  if(readings.length%size) throw new Error('Incomplete final subgroup. Add '+(size-readings.length%size)+' readings.');
  if(readings.length<2*size) throw new Error('Enter at least two complete subgroups.');
  return readings;
}

export function readStudy(form:FormData,baseline:string,row?:Row):RunInput {
  const field=(name:string)=>String(form.get(name) ?? '').trim();
  const optional=(name:string)=>field(name)===''?null:Number(field(name));
  const check=(name:string)=>form.has(name);
  const process=field('process'), size=Number(field('size')), raw=String(form.get('raw') ?? '');
  const lower=row?.limits?.[0] ?? optional('lower'), upper=row?.limits?.[1] ?? optional('upper');
  if(lower===null && upper===null) throw new Error('Enter a lower or upper specification limit.');
  if(lower!==null && upper!==null && lower>=upper) throw new Error('Upper specification must exceed lower specification.');
  if(!field('name') || !process || !field('lot') || (!row && !field('characteristic')) || !field('policyName'))
    throw new Error('Enter a study name, characteristic, process, lot and policy.');
  return {
    schema:'helios/normal-capability/1',baseline,key:row?.key ?? null,characteristic:row?siteName(row):field('characteristic'),
    name:field('name'),time:new Date().toISOString(),process,lot:field('lot'),policyName:field('policyName'),raw,
    study:{readings:parseReadings(raw,size,process),size,lower,upper,target:optional('target'),correctBias:size>1 && check('correctBias'),
      policy:{minimumIndex:Number(field('minimumIndex')),minimumCount:Number(field('minimumCount')),requireLower95:check('bound')},
      independent:check('independent'),ordered:check('ordered'),distributionReviewed:check('distribution'),
      sampling:field('sampling'),measurementReview:field('evidence'),reviewer:field('reviewer'),resolution:optional('resolution')}
  };
}

export async function saveCapability(data:RecordSet,run:Run) {
  if (run.baseline!==data.baseline) throw new Error('Reopen the correct revision.');
  return records(data.baseline,stored=>{
    if(stored.version!==data.version) throw new Error('Quality changed in another tab. Reopen to reload the revision.');
    const runs=stored.capabilityRuns ?? [];
    if(runs.some(r=>r.name.toLowerCase()===run.name.toLowerCase())) throw new Error('That study is archived. Use a new name.');
    return {...stored,capabilityRuns:[run,...runs]};
  });
}
