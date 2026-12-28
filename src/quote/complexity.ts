import type { Shape } from './geometry';

import type { Process } from './process';

// Uncalibrated machining scenarios. These are estimating assumptions, never feeds
// for a machine. Face patches represent detail effort, not recognized features.
export const fallbackRates={
  steelPerKg:'6',steelTimeFactor:'1.8',roughCm3Min:'12',flatMm2Min:'1000',
  roundMm2Min:'400',complexMm2Min:'80',detailSeconds:'3',stockAllowanceMm:'2',
  turnMm2Min:'1600',threadMinutes:'0.8',indexSeconds:'6',bevelSeconds:'30',secondaryMinutes:'1.5',
};
export type Factors={ [K in keyof typeof fallbackRates]:number };
export type Scenario='low'|'base'|'high';
export function complexity(shape:Shape,steel:boolean,f:Factors,process:Process) {
  const rotary=process.turning||process.gear?shape.rotation:undefined;
  const secondary=rotary && !process.gear && rotary.barrelDiameter<rotary.diameter*0.95;
  const {boundsMm,areaMm2:a,volumeMm3,faces,smallCylinderPatches}=shape;
  const area=a.flat+a.round+a.complex;
  const envelope=boundsMm.reduce((x,y)=>x*y,1);
  const fill=volumeMm3/envelope;
  const inset=Math.max(0,a.flat-shape.envelopeFlatMm2);
  const risks:string[]=[];
  if(rotary) {
    if(process.gear) risks.push('Allow separately for special tooling, hardening and gear inspection.');
    if(secondary) risks.push('Check the allowance for secondary features or a non-round head.');
  } else {
    if(inset>area*0.25) risks.push('Large non-stock planar area. Check recesses, side access and re-clamping.');
    if(a.complex>area*0.05) risks.push('Complex surfaces exceed 5% of area. Check form tooling and access.');
    if(faces>100) risks.push('Over 100 face patches. Review repeated details and specialist processes.');
    if(smallCylinderPatches) risks.push('Cylindrical patches below Ø4 mm. Check reach and tooling.');
    if(fill<0.3) risks.push('Under 30% envelope fill. Review blank orientation, deflection and workholding.');
  }
  if(process.thread) risks.push('Confirm thread requirements and gauge cost.');
  if(shape.repaired) risks.push('The importer repaired geometry. Confirm the original dimensions.');
  const broad=risks.length>0;
  const baseSetups=rotary?(process.gear||secondary?2:1):a.complex>area*0.2?3:2;
  const confidence=broad?'Low':'Limited';
  const scenario=(level:Scenario)=>{
    const low=level==='low', high=level==='high';
    const allowance=f.stockAllowanceMm*(low?0:high?1.5:1);
    const stockMm=rotary?[rotary.diameter+2*allowance,rotary.length+2*allowance]:boundsMm.map(d=>d+2*allowance);
    const blankMm3=rotary?Math.PI*stockMm[0]**2*stockMm[1]/4:stockMm.reduce((x,y)=>x*y,1);
    const removedCm3=Math.max(0,blankMm3-volumeMm3)/1000;
    const kg=blankMm3*(steel?7.85:2.7)*1e-6;
    const factor=(steel?f.steelTimeFactor:1)*(low?(broad?0.55:0.65):high?(broad?2.5:1.5):1);
    const threading=process.thread?f.threadMinutes*factor:0;
    const byMinute:Record<string,number>=rotary?{
      roughing:removedCm3/f.roughCm3Min*factor,
      turning:Math.PI*rotary.diameter*(rotary.length+rotary.diameter/2)/f.turnMm2Min*factor,
      secondary:secondary?f.secondaryMinutes*factor:0,
      toothCutting:process.gear?rotary.repeats*(process.bevel?f.bevelSeconds:f.indexSeconds)/60*factor:0,
      threading,
    }:{
      threading,
      roughing:removedCm3/f.roughCm3Min*factor,
      facing:low?0:shape.envelopeFlatMm2/f.flatMm2Min*factor,
      inset:inset/f.flatMm2Min*factor*(low?1:2),
      round:a.round/f.roundMm2Min*factor,
      complex:a.complex/f.complexMm2Min*factor,
      detail:(faces-(low?shape.envelopeFaces:0)+smallCylinderPatches)*f.detailSeconds/60*factor,
    };
    return {stockMm,kg,removedCm3,byMinute,minutes:Object.values(byMinute).reduce((x,y)=>x+y,0),
      setups:low?Math.max(1,baseSetups-1):high?baseSetups+(broad?2:1):baseSetups};
  };
  return {confidence,risks,fill,low:scenario('low'),base:scenario('base'),high:scenario('high')};
}
