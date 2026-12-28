import { recognize, type Product } from './process';
import { fixtureCost, type FixtureReview } from './fixture';
import type { Shape } from './geometry';
import { complexity, fallbackRates, type Factors, type Scenario } from './complexity';
// Example inputs only. Amounts are USD, times are minutes. Keep blanks distinct from zero.
export const sampleRates = {
  hourly: '105', setupMinutes: '45', handlingMinutes: '4', aluminumPerKg: '12',
  marginPercent: '20', minimumLot: '125', buyMinutes:'10', ...fallbackRates,
};
export type Rates = typeof sampleRates;
export const emptyLine = {
  part:'', quantity:'', material:'', blankUsd:'', cycleMinutes:'', setups:'', extraUsd:'0', notes:'',
  route:'auto',packUsd:'',packSize:'1',supplierRef:'',jawBlanksUsd:'',
};
export type Line = typeof emptyLine;
export type Evidence = {
  product?:Product;
  file:string; sha256:string; error?:string; restoreHolding?:string; shape?:Shape; geometryError?:string;
  plan?:{stockMm:number[]; feedMinutes:number; setups:number; tools:string[]; revision:string; holding:string};
};
export type Item = {input:Line; source:string; evidence?:Evidence; document?:string; issue?:string; fixture?:FixtureReview; needsFixture?:boolean};
export type Batch = {reference:string; rates:Rates; items:Item[]};
export const usd = (cents:number) => (cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const numeric = (s:string) => /^(?:\d+\.?\d*|\.\d+)$/.test(s.trim()) ? Number(s) : NaN;
const positive = (n:number) => Number.isFinite(n) && n>0;
const nonnegative = (n:number) => Number.isFinite(n) && n>=0;
export function price({input:i,evidence,issue,fixture,needsFixture}:Item,r:Rates) {
  const problems:string[]=[], assumptions:string[]=[];
  if(issue) problems.push(issue);
  const process=recognize(evidence?.product,evidence?.shape);
  const route=i.route.trim().toLowerCase(),buy=route==='buy';
  if(!['auto','mill','buy'].includes(route)) problems.push('Choose Auto, Mill or Buy.');
  const plan=buy?undefined:evidence?.plan;
  const packSize=numeric(i.packSize),packUsd=numeric(i.packUsd),buyMinutes=numeric(r.buyMinutes);
  if(buy && (!Number.isSafeInteger(packSize)||packSize<1||!positive(packUsd)||!i.supplierRef.trim()))
    problems.push('Enter a supplier reference, positive pack price and whole pack size.');
  if(buy && !nonnegative(buyMinutes)) problems.push('Check procurement time per order line.');
  const packs=Math.ceil(numeric(i.quantity||'1')/packSize);
  const quantity=numeric(i.quantity || '1'), material=i.material.trim() || (buy?'As supplied':'6061-T6');
  if(!i.quantity) assumptions.push('Quantity 1');
  if(!buy && !i.material.trim()) assumptions.push('6061-T6 aluminum');
  if(!i.part.trim()) problems.push('Name the part.');
  if(/[\r\n]/.test(i.part+material)) problems.push('Keep the part and material on one line.');
  if(!Number.isSafeInteger(quantity)||quantity<1) problems.push('Enter a positive whole quantity.');
  const aluminum=/^(?:(?:al|aluminum|aluminium)\s*)?6061[- ]?t6(?: aluminum)?$/i.test(material);
  const steel=/^(?:mild steel|carbon steel|steel|1018(?: steel)?|a36(?: steel)?)$/i.test(material);
  const usePlan=aluminum?plan:undefined;
  const shape=!buy && !plan && (aluminum||steel) && (!i.cycleMinutes||!i.blankUsd) ? evidence?.shape : undefined;
  const factors=Object.fromEntries(Object.keys(fallbackRates).map(k=>[k,numeric(r[k as keyof Rates])])) as Factors;
  const valid=Object.values(factors).every(positive);
  if(shape && !valid) problems.push('Enter positive values for the geometry estimate rates.');
  const model=shape && valid ? complexity(shape,steel,factors,route==='mill'?{...process,turning:false,gear:false}:process) : undefined;
  if(model) {
    assumptions.push((model.base.stockMm.length===2?'Round bar':'Rectangular mill stock')+' · access and tolerances unverified');
    if(steel) assumptions.push('Plain carbon steel');
    if(!i.setups) assumptions.push(model.base.setups+' setups');
  } else if(!buy && !usePlan && !i.setups) assumptions.push('One setup');
  if(!buy && !aluminum && !(shape && steel) && (!i.cycleMinutes || !i.blankUsd))
    problems.push('Supply stock cost and run time for this material. CAM defaults cover 6061-T6 only.');
  const extra=numeric(i.extraUsd), hourly=numeric(r.hourly), setup=numeric(r.setupMinutes),
    handling=numeric(r.handlingMinutes), margin=numeric(r.marginPercent), minimum=numeric(r.minimumLot);
  if(!nonnegative(extra)) problems.push('Check extra costs per lot.');
  if(!positive(hourly)||![margin,...(buy?[]:[setup,handling,minimum])].every(nonnegative)||margin>=100)
    problems.push('Check shop rates. Hourly cost must be positive and margin must be below 100%.');

  const blanks=numeric(i.jawBlanksUsd);
  const usingFixture=!buy && fixture && fixture.stepSha256===evidence?.sha256 && (evidence.plan || evidence.shape);
  if(!buy && (fixture || needsFixture || i.jawBlanksUsd) && !usingFixture)
    problems.push('Attach the revised STEP and its matching reuse.json before pricing the jaws.');
  if(usingFixture && !positive(blanks)) problems.push('Enter the new jaw blank pair cost in USD.');
  const jaws=usingFixture && positive(blanks) && positive(hourly)?fixtureCost(fixture,blanks,hourly):undefined;
  if(jaws && !Number.isSafeInteger(Math.round(jaws.replacement*100))) problems.push('Check fixture price and feed time.');

  function scenario(level:Scenario) {
    const g=model?.[level];
    const blankKg=usePlan ? usePlan.stockMm.reduce((v,d)=>v*d,1)*2.7e-6 : g?.kg;
    const stock=buy?packs*packUsd/quantity:i.blankUsd ? numeric(i.blankUsd) : (blankKg??NaN)*(steel?factors.steelPerKg:numeric(r.aluminumPerKg));
    const minutes=buy?0:i.cycleMinutes ? numeric(i.cycleMinutes) : (usePlan?.feedMinutes??g?.minutes??NaN);
    const setups=buy?0:i.setups ? numeric(i.setups) : (usePlan?.setups??g?.setups??1);
    if(!buy && !positive(stock)) problems.push('Enter the blank cost per piece.');
    if(!buy && !positive(minutes) && !(level==='low' && g && !i.cycleMinutes && minutes===0)) problems.push('Enter run minutes per piece.');
    if(!buy && (!Number.isSafeInteger(setups)||setups<1)) problems.push('Check the setup count.');
    const costUsd:Record<string,number>=buy?{purchase:packs*packUsd,procurement:buyMinutes*hourly/60,extra}:{stock:stock*quantity,setup:setup*setups*hourly/60,run:minutes*quantity*hourly/60,
      handling:handling*quantity*hourly/60,extra};
    if(jaws) costUsd.jaws=jaws.selected;
    const cost=Object.values(costUsd).reduce((a,b)=>a+b,0);
    const unitCents=Math.ceil(Number((Math.max(buy?0:minimum,cost/(1-margin/100))*100/quantity).toPrecision(15)));
    const lotCents=unitCents*quantity;
    if(!problems.length && (!Number.isSafeInteger(lotCents)||lotCents<=0)) problems.push('Check the size of this order.');
    return {quantity,material,packs:buy?packs:undefined,blankKg,minutes,setups,costUsd,unitCents,lotCents};
  }
  const base=scenario('base');
  const range=model && !problems.length ? {confidence:model.confidence,risks:model.risks,fill:model.fill,
    low:scenario('low'),high:scenario('high'),stockMm:model.base.stockMm,removedCm3:model.base.removedCm3,
    drivers:i.cycleMinutes?[]:Object.entries(model.base.byMinute).filter(([,v])=>v>0).map(([name,minutes])=>({
      name,minutes,lotUsd:minutes*quantity*hourly/60,
    })).sort((a,b)=>b.lotUsd-a.lotUsd)} : undefined;
  // Compare direct costs before margin or machining minimum. Extras apply
  // to both routes and cancel. Do not infer any supplier price.
  const buyThreshold=process.purchaseCandidate && !buy && !problems.length && nonnegative(buyMinutes)
    ? Math.max(0,Object.values(base.costUsd).reduce((a,b)=>a+b,0)-extra-buyMinutes*hourly/60)
    : undefined;
  const basis=buy?'Buy':model?(route!=='mill' && (process.gear||process.turning)?process.route:'Geometry'):usePlan && !i.cycleMinutes?'CAM feed':'Manual';
  return {problems,assumptions,basis,jaws,process,buyThreshold,amount:problems.length?null:base,range:problems.length?undefined:range};
}
export function estimate(batch:Batch) {
  const key=(item:Item)=>item.input.part.trim().replace(/\.(step|stp)$/i,'').toLowerCase();
  const ids=new Set<string>(), duplicates=new Set<string>();
  for(const item of batch.items) {
    const id=key(item);
    if(id && ids.has(id)) duplicates.add(id);
    ids.add(id);
  }
  const lines=batch.items.map(item=>{
    const result=price(item,batch.rates);
    if(duplicates.has(key(item))) {
      result.problems.push('Repeated part. Combine supporting documents into one line or price alternative quantities separately.');
      result.amount=null;
      result.range=undefined;
      result.buyThreshold=undefined;
    }
    return {...item,...result};
  });
  const priced=lines.filter(l=>l.amount).length;
  const sum=lines.reduce((s,l)=>s+(l.amount?.lotCents??0),0);
  const limit=(end:'low'|'high')=>lines.reduce((s,l)=>s+(l.range?.[end].lotCents??l.amount?.lotCents??0),0);
  const low=limit('low'),high=limit('high');
  const safeSum=Number.isSafeInteger(high) ? sum : null;
  const totalRange=priced===lines.length && safeSum!==null && lines.some(l=>l.range) ? {low,high} : undefined;
  return {schema:'helios.rfq.v1',currency:'USD',reference:batch.reference,rates:batch.rates,lines,priced,
    subtotalCents:safeSum,totalCents:priced && priced===lines.length ? safeSum : null,totalRange};
}

export function reply(report:ReturnType<typeof estimate>) {
  if(report.totalCents===null) throw Error('Resolve all missing costs before preparing a reply.');
  const reference=report.reference.replace(/[\r\n]+/g,' ').trim();
  return ['Budgetary estimate'+(reference?' · '+reference:''),'',
    ...report.lines.map(l=>l.input.part+' — '+(l.basis==='Buy'?'Purchased · ':'')+l.amount!.material+' · '+l.amount!.quantity+' × '+
      (l.range?usd(l.range.low.unitCents)+'–'+usd(l.range.high.unitCents)+' per piece · lot '+usd(l.range.low.lotCents)+'–'+usd(l.range.high.lotCents)+' (geometry estimate)':
        usd(l.amount!.unitCents)+' = '+usd(l.amount!.lotCents))),
    '', 'Estimated total (USD)  '+(report.totalRange?usd(report.totalRange.low)+'–'+usd(report.totalRange.high):usd(report.totalCents)), '',
    ...(report.totalRange?['Planning range only. Machining access, tooling and processes require review before acceptance.']:[]),
    ...(report.lines.some(l=>l.basis!=='Buy' && l.process.thread)?['Confirm thread pitch, fit, length and inspection.']:[]),
    ...(report.lines.some(l=>l.basis!=='Buy' && l.process.gearCandidate)?['Confirm tooth form, specialist tooling, heat treatment and gear inspection.']:[]),
    'Each line is a separate lot. Excludes freight and tax. Subject to drawing, tolerance, finish, inspection and availability review.',
    'Please confirm the revisions, materials and quantities above before ordering.'].join('\n');
}
