import type { AnalyzeCapability, Run } from './capability';
import { siteName } from './gage';
import { type RecordSet, type Row } from './inspection';
import { digest, records } from './records';

export interface Citation {
  schema:'helios/dfm-citation/1';
  baseline:string; key:string; study:string; studyHash:string;
  reviewer:string; scope:string; created:string; expires:string;
  jobHash:string|null; jobLabel:string|null;
  withdrawn?:{time:string;reason:string};
}
export type JobScope={hash:string;label:string};

export function fingerprint(value:unknown) {
  return digest(new TextEncoder().encode(JSON.stringify(value)));
}

export function eligible(run:Run,baseline:string,rows:Row[]) {
  if(run.schema!=='helios/normal-capability/1' || run.baseline!==baseline) return 'Open the matching design revision.';
  if(!run.key) return 'Independent studies cannot support a design requirement. Run a study on the PMI characteristic.';
  const row=rows.find(r=>r.key===run.key);
  if(!row?.limits || siteName(row)!==run.characteristic || row.limits[0]!==run.study.lower || row.limits[1]!==run.study.upper)
    return 'The PMI site or its limits changed. Review this revision again.';
  if(run.result.decision!=='Meets policy' || run.result.holds.length) return 'Only a study that meets its qualification policy can be cited.';
  return '';
}

export function checkCitation(c:Citation,run:Run,hash:string,job:JobScope|null,now=Date.now()) {
  if(c.withdrawn) return 'Withdrawn';
  if(c.schema!=='helios/dfm-citation/1' || c.baseline!==run.baseline || c.key!==run.key ||
    c.study!==run.name || c.studyHash!==hash || c.jobHash!==(job?.hash??null) ||
    !c.scope?.trim() || !c.reviewer?.trim() || !Number.isFinite(Date.parse(c.created)) ||
    Date.parse(c.created)>now || !Number.isFinite(Date.parse(c.expires))) return 'Scope mismatch';
  return Date.parse(c.expires)<=now?'Expired':'Current';
}

export async function verifyRun(run:Run,data:RecordSet,rows:Row[],analyze:AnalyzeCapability) {
  const reason=eligible(run,data.baseline,rows);
  if(reason) throw new Error(reason);
  const calculated=await analyze(run.study);
  if(calculated.decision!=='Meets policy' || calculated.holds.length ||
    await fingerprint(calculated)!==await fingerprint(run.result))
    throw new Error('The current analysis differs from this snapshot. Repeat the study review.');
  return fingerprint(run);
}

export async function cite(data:RecordSet,run:Run,hash:string,job:JobScope|null,reviewer:string,scope:string,date:string) {
  const until=Date.parse(date+'T00:00:00Z');
  const now=Date.now();
  if(!reviewer.trim() || !scope.trim()) throw new Error('Identify the reviewer and describe where this evidence applies.');
  if(!Number.isFinite(until) || until<=now) throw new Error('Choose a future expiry date. Evidence expires at 00:00 UTC.');
  if(!run.key || run.baseline!==data.baseline || run.result.decision!=='Meets policy' || await fingerprint(run)!==hash)
    throw new Error('Review the saved PMI study again.');
  const citation:Citation={schema:'helios/dfm-citation/1',baseline:data.baseline,key:run.key,study:run.name,studyHash:hash,
    created:new Date(now).toISOString(),expires:new Date(until).toISOString(),scope:scope.trim(),reviewer:reviewer.trim(),
    jobHash:job?.hash??null,jobLabel:job?.label??null};
  return records(data.baseline,stored=>{
    if(data.version!==stored.version || !stored.capabilityRuns?.some(r=>r.name===run.name && r.time===run.time))
      throw new Error('The study list changed. Reopen this review.');
    const entries=stored.citations??[];
    if(entries.some(c=>checkCitation(c,run,hash,job)==='Current')) throw new Error('Withdraw the current citation before replacing it.');
    return {...stored,citations:[citation,...entries]};
  });
}

export function withdraw(data:RecordSet,entry:Citation,reason:string) {
  if(!reason.trim()) throw new Error('Give a reason for withdrawing this evidence.');
  return records(data.baseline,stored=>{
    if(data.version!==stored.version) throw new Error('Evidence changed. Reopen this review.');
    return {...stored,citations:stored.citations?.map(c=>c.created===entry.created && c.studyHash===entry.studyHash &&
      c.jobHash===entry.jobHash && !c.withdrawn?{...c,withdrawn:{time:new Date().toISOString(),reason:reason.trim()}}:c)};
  });
}
