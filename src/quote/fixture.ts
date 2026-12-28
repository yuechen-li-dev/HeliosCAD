// Imported shop evidence. No pricing or verification flag is accepted from the file.
export type FixtureReview = {
  originalStepSha256:string; stepSha256:string; shopSha256:string; profile:string; mount:string;
  decision:'Keep'|'Recut'|'Replace'; reason:string; newFeedMinutes:number; outstanding:string[];
};
export const reuseSchema='aetheris.fixture-reuse.v1';

export function readFixture(text:string):FixtureReview {
  const {schema,originalStepSha256,stepSha256,shopSha256,profile,mount,review}=JSON.parse(text)??{};
  const {decision,reason,newFeedMinutes,reuseFeedMinutes,outstanding,jaws,clearanceMm}=review??{};
  const label=(v:unknown)=>typeof v==='string' && !!v.trim();
  const positive=(v:unknown)=>typeof v==='number' && Number.isFinite(v) && v>0;
  const distance=(v:unknown)=>v===0 || positive(v);
  if(schema!==reuseSchema || ![stepSha256,originalStepSha256,shopSha256].every(v=>label(v)&&/^[0-9a-f]{64}$/.test(v)) ||
    ![profile,mount,reason].every(label) || !['Keep','Recut','Replace'].includes(decision) ||
    !positive(newFeedMinutes) || reuseFeedMinutes!==(decision==='Keep'?0:newFeedMinutes) ||
    !positive(clearanceMm) || !Array.isArray(outstanding) || !outstanding.every(label) ||
    !Array.isArray(jaws) || jaws.length!==2 || !['FixedJaw','MovingJaw'].every(name=>jaws.some(j=>j?.jaw===name &&
      positive(j.contactMm2) && positive(j.supportedSeatMm2) && positive(j.backWallMm) &&
      distance(j.cutMm) && distance(j.missingMm) && (decision==='Replace' ||
        (distance(j.recutVolumeMm3) && j.missingMm<=1e-7 && (decision!=='Keep'||j.cutMm<=1e-7))))) ||
    (decision==='Recut' && !jaws.some(j=>j.cutMm>1e-7)))
    throw Error('Invalid fixture review. Regenerate reuse.json from the mounted package.');
  return {originalStepSha256,stepSha256,shopSha256,profile,mount,decision,reason,newFeedMinutes,outstanding};
}

// One pair per independent lot. Keep and recut avoid buying blanks. The
// current recut plan traverses the complete path so it saves no feed time.
export function fixtureCost(review:Pick<FixtureReview,'decision'|'newFeedMinutes'>,blanks:number,hourly:number) {
  const feed=review.newFeedMinutes*hourly/60;
  const replacement=blanks+feed;
  const selected=review.decision==='Keep'?0:review.decision==='Recut'?feed:replacement;
  return {replacement,selected,saved:replacement-selected};
}
