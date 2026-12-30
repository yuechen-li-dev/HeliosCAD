import type { Aetheris, QuoteDecision, QuoteLot, QuoteOffer, QuoteRoute } from '@aetheris/cad';
import library from '../../../Aetheris/fixtures/Canonical/CNC/quoting.firmament?raw';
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
  drawingRev:'', supplierName:'', supplierPart:'', supplierContact:'',
  part:'', quantity:'', material:'', blankUsd:'', cycleMinutes:'', setups:'', extraUsd:'0', notes:'',
  route:'auto',packUsd:'',packSize:'1',supplierRef:'',jawBlanksUsd:'',
  subcontractUsd:'',subcontractRef:'',makeDays:'',buyDays:'',subcontractDays:'',dueDays:'',
};
export type Line = typeof emptyLine;
export type Evidence = {
  translation?:import('../desktop/exchange').Translation;
  product?:Product;
  file:string; sha256:string; error?:string; restoreHolding?:string; shape?:Shape; geometryError?:string;
  plan?:{stockMm:number[]; feedMinutes:number; setups:number; tools:string[]; revision:string; holding:string;contour?:{jawMinutes:number;preform:boolean;pending:string[]}};
};
export const emptyBreak={quantity:'',packUsd:'',supplierRef:'',subcontractUsd:'',subcontractRef:''};
export type QuantityBreak=typeof emptyBreak;
export type Item = {input:Line; priorIndex?:number; breaks?:QuantityBreak[]; source:string; evidence?:Evidence; document?:string; issue?:string; fixture?:FixtureReview; needsFixture?:boolean};
export const defaultPolicy={profile:'Economy',library};
export type Batch = {reference:string; rates:Rates; items:Item[]; policy?:typeof defaultPolicy};
export const usd = (cents:number) => (cents/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const numeric = (s:string) => /^(?:\d+\.?\d*|\.\d+)$/.test(s.trim()) ? Number(s) : NaN;
const positive = (n:number) => Number.isFinite(n) && n>0;
const nonnegative = (n:number) => Number.isFinite(n) && n>=0;
export function price({input:i,evidence,issue,fixture,needsFixture}:Item,r:Rates) {
  const problems:string[]=[], assumptions:string[]=[];
  if(issue) problems.push(issue);
  const process=recognize(evidence?.product,evidence?.shape);
  const route=i.route.trim().toLowerCase(),sub=route==='subcontract',external=sub||route==='buy';
  if(!['auto','mill','buy','subcontract'].includes(route)) problems.push('Choose Make, Buy, Subcontract or Compare routes.');
  const plan=external?undefined:evidence?.plan;
  const packSize=numeric(i.packSize),packUsd=numeric(i.packUsd),buyMinutes=numeric(r.buyMinutes);
  const lotUsd=numeric(i.subcontractUsd);
  if(sub && (!positive(lotUsd)||!i.subcontractRef.trim()))
    problems.push('Enter the subcontractor quote reference and positive price for the complete lot.');
  if(external && !sub && (!Number.isSafeInteger(packSize)||packSize<1||!positive(packUsd)||!i.supplierRef.trim()))
    problems.push('Enter a supplier reference, positive pack price and whole pack size.');
  if(external && !nonnegative(buyMinutes)) problems.push('Check procurement time per order line.');
  const packs=Math.ceil(numeric(i.quantity||'1')/packSize);
  const quantity=numeric(i.quantity || '1'), material=i.material.trim() || (external?'As supplied':'6061-T6');
  if(!i.quantity) assumptions.push('Quantity 1');
  if(!external && !i.material.trim()) assumptions.push('6061-T6 aluminum');
  if(!i.part.trim()) problems.push('Name the part.');
  if(material==='Unspecified') problems.push('Confirm the missing BOM material or enter As supplied.');
  if(/[\r\n]/.test(i.part+material)) problems.push('Keep the part and material on one line.');
  if(!Number.isSafeInteger(quantity)||quantity<1) problems.push('Enter a positive whole quantity.');
  const aluminum=/^(?:(?:al|aluminum|aluminium)\s*)?6061[- ]?t6(?: aluminum)?$/i.test(material);
  const steel=/^(?:mild steel|carbon steel|steel|1018(?: steel)?|a36(?: steel)?)$/i.test(material);
  const usePlan=aluminum?plan:undefined;
  const shape=!external && !plan && (aluminum||steel) && (!i.cycleMinutes||!i.blankUsd) ? evidence?.shape : undefined;
  const factors=Object.fromEntries(Object.keys(fallbackRates).map(k=>[k,numeric(r[k as keyof Rates])])) as Factors;
  const valid=Object.values(factors).every(positive);
  if(shape && !valid) problems.push('Enter positive values for the geometry estimate rates.');
  const model=shape && valid ? complexity(shape,steel,factors,route==='mill'?{...process,turning:false,gear:false}:process) : undefined;
  if(model) {
    assumptions.push((model.base.stockMm.length===2?'Round bar':'Rectangular mill stock')+' · access and tolerances unverified');
    if(steel) assumptions.push('Plain carbon steel');
    if(!i.setups) assumptions.push(model.base.setups+' setups');
  } else if(!external && !usePlan && !i.setups) assumptions.push('One setup');
  if(!external && !aluminum && !(shape && steel) && (!i.cycleMinutes || !i.blankUsd))
    problems.push('Supply stock cost and run time for this material. CAM defaults cover 6061-T6 only.');
  const extra=numeric(i.extraUsd), hourly=numeric(r.hourly), setup=numeric(r.setupMinutes),
    handling=numeric(r.handlingMinutes), margin=numeric(r.marginPercent), minimum=numeric(r.minimumLot);
  if(!nonnegative(extra)) problems.push('Check extra costs per lot.');
  if(!positive(hourly)||![margin,...(external?[]:[setup,handling,minimum])].every(nonnegative)||margin>=100)
    problems.push('Check shop rates. Hourly cost must be positive and margin must be below 100%.');

  const blanks=numeric(i.jawBlanksUsd);
  const contour=plan?.contour;
  if(contour?.preform&&!i.blankUsd)problems.push('Enter the supplier price per preform. The rectangular envelope contains air.');
  if(contour && !aluminum)problems.push('The reviewed setup uses 6061-T6. Review the process before changing material.');
  const usingFixture=!external && fixture && fixture.stepSha256===evidence?.sha256 && (evidence.plan || evidence.shape);
  if(!external && (fixture || needsFixture || i.jawBlanksUsd && !contour) && !usingFixture)
    problems.push('Attach the revised STEP and its matching reuse.json before pricing the jaws.');
  if((usingFixture||contour) && !positive(blanks)) problems.push('Enter the new jaw blank pair cost in USD.');
  const jaws=usingFixture && positive(blanks) && positive(hourly)?fixtureCost(fixture,blanks,hourly):
    contour && positive(blanks) && positive(hourly)?fixtureCost({decision:'Replace',newFeedMinutes:contour.jawMinutes},blanks,hourly):undefined;
  if(jaws && !Number.isSafeInteger(Math.round(jaws.replacement*100))) problems.push('Check fixture price and feed time.');

  function scenario(level:Scenario) {
    const g=model?.[level];
    const blankKg=usePlan ? usePlan.stockMm.reduce((v,d)=>v*d,1)*2.7e-6 : g?.kg;
    const stock=external?0:i.blankUsd ? numeric(i.blankUsd) : (blankKg??NaN)*(steel?factors.steelPerKg:numeric(r.aluminumPerKg));
    const minutes=external?0:i.cycleMinutes ? numeric(i.cycleMinutes) : (usePlan?.feedMinutes??g?.minutes??NaN);
    const setups=external?0:i.setups ? numeric(i.setups) : (usePlan?.setups??g?.setups??1);
    if(!external && !positive(stock)) problems.push('Enter the blank cost per piece.');
    if(!external && !positive(minutes) && !(level==='low' && g && !i.cycleMinutes && minutes===0)) problems.push('Enter run minutes per piece.');
    if(!external && (!Number.isSafeInteger(setups)||setups<1)) problems.push('Check the setup count.');
    const costUsd:Record<string,number>=external?{[sub?'subcontract':'purchase']:sub?lotUsd:packs*packUsd,procurement:buyMinutes*hourly/60,extra}:{stock:stock*quantity,setup:setup*setups*hourly/60,run:minutes*quantity*hourly/60,
      handling:handling*quantity*hourly/60,extra};
    if(jaws) costUsd.jaws=jaws.selected;
    const cost=Object.values(costUsd).reduce((a,b)=>a+b,0);
    const unitCents=Math.ceil(Number((Math.max(external?0:minimum,cost/(1-margin/100))*100/quantity).toPrecision(15)));
    const lotCents=unitCents*quantity;
    if(!problems.length && (!Number.isSafeInteger(lotCents)||lotCents<=0)) problems.push('Check the size of this order.');
    return {quantity,material,packs:external&&!sub?packs:undefined,blankKg,minutes,setups,costUsd,unitCents,lotCents};
  }
  const base=scenario('base');
  const range=model && !problems.length ? {confidence:model.confidence,risks:model.risks,fill:model.fill,
    low:scenario('low'),high:scenario('high'),stockMm:model.base.stockMm,removedCm3:model.base.removedCm3,
    drivers:i.cycleMinutes?[]:Object.entries(model.base.byMinute).filter(([,v])=>v>0).map(([name,minutes])=>({
      name,minutes,lotUsd:minutes*quantity*hourly/60,
    })).sort((a,b)=>b.lotUsd-a.lotUsd)} : undefined;
  // Compare direct costs before margin or machining minimum. Extras apply
  // to both routes and cancel. Do not infer any supplier price.
  const buyThreshold=process.purchaseCandidate && !external && !problems.length && nonnegative(buyMinutes)
    ? Math.max(0,Object.values(base.costUsd).reduce((a,b)=>a+b,0)-extra-buyMinutes*hourly/60)
    : undefined;
  const basis=sub?'Subcontract':external?'Buy':model?(route!=='mill' && (process.gear||process.turning)?process.route:'Geometry'):usePlan && !i.cycleMinutes?'CAM feed':'Manual';
  return {problems,assumptions,basis,jaws,process,buyThreshold,amount:problems.length?null:base,range:problems.length?undefined:range};
}
export const comparing=(item:Item)=>item.input.route.trim().toLowerCase()==='compare';
const routes={Make:'auto',Buy:'buy',Subcontract:'subcontract'} as const;
function alternative(item:Item,rates:Rates,id:QuoteRoute) {
  return price({...item,input:{...item.input,route:routes[id]}},rates);
}
function days(value:string) {
  if(!value.trim()) return null;
  const n=numeric(value);
  return Number.isInteger(n)&&n>0&&n<=2147483647?n:0;
}
function offers(item:Item,rates:Rates):QuoteLot {
  const i=item.input;
  function offer(id:QuoteRoute,lead:string,reference?:string):QuoteOffer {
    const {amount,range,problems}=alternative(item,rates,id);
    // Compare the conservative case for geometry. Sales still show the complete band.
    const cost=range?.high??amount;
    const directUsd=cost?Object.values(cost.costUsd).reduce((a,b)=>a+b,0):null;
    const makeMinutes=id==='Make' && cost?
      cost.setups*numeric(rates.setupMinutes)+(cost.minutes+numeric(rates.handlingMinutes))*cost.quantity+
        (item.fixture?(item.fixture.decision==='Keep'?0:item.fixture.newFeedMinutes):item.evidence?.plan?.contour?.jawMinutes??0):undefined;
    if(!i.quantity||!i.material.trim()) problems.push('Specify quantity and material to compare equivalent offers.');
    return {directUsd,days:days(lead),reference,makeMinutes,geometry:!!range,problem:problems.join(' ')};
  }
  return {dueDays:days(i.dueDays),make:offer('Make',i.makeDays),buy:offer('Buy',i.buyDays,i.supplierRef),
    subcontract:offer('Subcontract',i.subcontractDays,i.subcontractRef)};
}

function quantities(item:Item):Item[] {
  return [item,...(item.breaks??[]).map(tier=>({...item,input:{...item.input,...tier},breaks:undefined}))];
}
type Review={batch:Batch; decisions:Map<Item,QuoteDecision[]>};
export async function judge(batch:Batch,worker:Pick<Aetheris,'judgeQuotes'>):Promise<Review> {
  const policy=batch.policy??defaultPolicy;
  const lines=batch.items.filter(comparing);
  const lots=lines.flatMap(quantities);
  const decisions=await worker.judgeQuotes(policy.library,policy.profile,lots.map(item=>offers(item,batch.rates)));
  if(decisions.length!==lots.length) throw Error('Incomplete sourcing review. Compare again.');
  let offset=0;
  const grouped=new Map<Item,QuoteDecision[]>();
  for(const item of lines) {
    const end=offset+1+(item.breaks?.length??0);
    grouped.set(item,decisions.slice(offset,end));
    offset=end;
  }
  return {batch,decisions:grouped};
}

export function estimate(batch:Batch,review?:Review) {
  const key=(item:Item)=>item.input.part.trim().replace(/\.(step|stp)$/i,'').toLowerCase();
  const ids=new Set<string>(), duplicates=new Set<string>();
  for(const item of batch.items) {
    const id=key(item);
    if(id && ids.has(id)) duplicates.add(id);
    ids.add(id);
  }
  function priceLot(item:Item,decision?:QuoteDecision) {
    const compare=comparing(item);
    const result=compare?alternative(item,batch.rates,decision?.winner?.id??'Make'):price(item,batch.rates);
    if(compare&&!decision?.winner) {
      result.problems=[decision?'No eligible route. Review the reasons above.':'Run Compare routes to price this line.'];
      result.amount=null;
      result.range=undefined;
      result.buyThreshold=undefined;
      result.jaws=undefined;
    }
    if(duplicates.has(key(item))) {
      result.problems.push('Repeated part. Combine supporting documents on one line and use + Quantity for alternative lots.');
      result.amount=null;
      result.range=undefined;
      result.buyThreshold=undefined;
    }
    return {...result,decision};
  }
  const lines=batch.items.map(item=>{
    const decisions=review?.batch===batch ? review.decisions.get(item) : undefined;
    const [primary,...options]=quantities(item).map((lot,i)=>priceLot(lot,decisions?.[i]));
    const qty=[item.input.quantity,...(item.breaks??[]).map(t=>t.quantity)];
    if(options.length && (qty.some(s=>!s.trim()) || new Set(qty.map(Number)).size!==qty.length))
      primary.problems.push('Enter a distinct quantity for every lot, including the first.');
    if(options.some(o=>!o.amount)) primary.problems.push('Resolve the unpriced quantity breaks below.');
    if(primary.problems.length) primary.amount=null;
    return {...item,...primary,options};
  });
  const priced=lines.filter(l=>l.amount).length;
  const sum=lines.reduce((s,l)=>s+(l.amount?.lotCents??0),0);
  const limit=(end:'low'|'high')=>lines.reduce((s,l)=>s+(l.range?.[end].lotCents??l.amount?.lotCents??0),0);
  const low=limit('low'),high=limit('high');
  const safeSum=Number.isSafeInteger(high) ? sum : null;
  const totalRange=priced===lines.length && safeSum!==null && lines.some(l=>l.range) ? {low,high} : undefined;
  // Batch totals always use the first quantity on each line. Never sum alternatives.
  const hasBreaks=lines.some(l=>l.options.length);
  const planning=lines.some(l=>l.range || l.options.some(o=>o.range));
  return {hasBreaks,planning,schema:'helios.rfq.v1',currency:'USD',reference:batch.reference,rates:batch.rates,policy:batch.policy??(batch.items.some(comparing)?defaultPolicy:undefined),lines,priced,
    subtotalCents:safeSum,totalCents:priced && priced===lines.length ? safeSum : null,totalRange};
}

export function reply(report:ReturnType<typeof estimate>) {
  if(report.totalCents===null) throw Error('Resolve all missing costs before preparing a reply.');
  const reference=report.reference.replace(/[\r\n]+/g,' ').trim();
  return ['Budgetary estimate'+(reference?' · '+reference:''),'',
    ...report.lines.flatMap(l=>[l,...l.options].map(lot=>{
      const a=lot.amount!, r=lot.range;
      return partLabel(l.input)+' — '+(lot.basis==='Buy'?'Purchased · ':lot.basis==='Subcontract'?'Subcontracted · ':'')+a.material+' · '+a.quantity+' × '+
        (r?usd(r.low.unitCents)+'–'+usd(r.high.unitCents)+' per piece · lot '+usd(r.low.lotCents)+'–'+usd(r.high.lotCents)+' (geometry estimate)':
          usd(a.unitCents)+' = '+usd(a.lotCents));
    })),
    '',report.hasBreaks?'Choose one quantity per part. Prices are for separate lots in USD.':
      'Estimated total (USD)  '+(report.totalRange?usd(report.totalRange.low)+'–'+usd(report.totalRange.high):usd(report.totalCents)), '',
    ...(report.planning?['Planning range only. Machining access, tooling and processes require review before acceptance.']:[]),
    ...(report.lines.some(l=>l.basis!=='Buy' && l.process.thread)?['Confirm thread pitch, fit, length and inspection.']:[]),
    ...(report.lines.some(l=>l.basis!=='Buy' && l.process.gearCandidate)?['Confirm tooth form, specialist tooling, heat treatment and gear inspection.']:[]),
    'Each line is a separate lot. Excludes freight and tax. Subject to drawing, tolerance, finish, inspection and availability review.',
    'Please confirm the revisions, materials and quantities above before ordering.'].join('\n');
}

export function partLabel(i:Line) {
  return [i.part,i.drawingRev.trim()?'Rev '+i.drawingRev.trim():''].filter(Boolean).join(' · ');
}
