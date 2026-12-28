import type { Shape } from './geometry';

export interface Product {
  catalog?:string;
  code?:string;
  description:string;
}

// Text is a sourcing hint only. Never take a price, material or process
// parameter from a STEP name. Keep metadata available even on import refusal.
export function product(name:string,text:string):Product {
  const header=text.slice(0,16384).match(/\bFILE_NAME\s*\([^;]{0,8192}\);/i)?.[0]??'';
  const catalog=/McMaster[ -]?Carr/i.test(header)?'McMaster-Carr':/TraceParts/i.test(header)?'TraceParts':undefined;
  const declared=text.match(/\bPRODUCT\s*\(\s*'([^']{1,300})'\s*,\s*'([^']{0,300})'/i);
  const title=declared?.[2]?.trim() || declared?.[1]?.trim();
  const filename=name.replace(/\.st(ep|p)$/i,'');
  const description=title && title.length>2?title:filename;
  const code=catalog==='McMaster-Carr'?description.match(/^\d{2,7}[A-Z]{1,3}\d{1,7}(?=[ _]|$)/i)?.[0]:
    catalog==='TraceParts'?filename.match(/^[a-z0-9-]{4,40}$/i)?.[0]:undefined;
  return {description,catalog,code};
}

export function recognize(product?:Product,shape?:Shape) {
  const title=(product?.description??'').replaceAll('_',' ').toLowerCase();
  const subject=title.split(/\s+(?:for|compatible with)\s+/)[0];
  const axis=shape?.rotation;
  const fastener=/\b(?:screw|bolt|stud|threaded rod)\b/.test(subject);
  const omitted=/\b(?:no threads?|threads? (?:omitted|suppressed|excluded))\b/.test(title);
  const thread=!/\b(?:unthreaded|non-threaded)\b/.test(subject) &&
    (fastener || /\b(?:tapped|threaded|m\d+(?:\.\d+)?\s*[x×]\s*\d+(?:\.\d+)?)\b/.test(subject));
  const gearLabel=/\b(?:gears?|pinion)\b/.test(subject) && !/\b(?:housing|case|cover|puller|shaft|pawl)\b/.test(subject);
  const gear=!!axis?.repeats && gearLabel;
  const turning=!!axis && !axis.repeats && !gearLabel;
  const bevel=gear && /\bbevel\b/.test(subject);
  const notes:string[]=[];
  if(product?.catalog) notes.push(product.catalog+(product.code?' · '+product.code:'')+
    '. Confirm supplier, revision and pack price before choosing Buy.');
  if(axis?.repeats) notes.push(axis.repeats+' evenly spaced rim peaks · '+axis.relief.toFixed(2)+' mm radial relief.');
  if(gearLabel || axis?.repeats) notes.push(gear?
    (bevel?'Bevel tooth forming':'Indexed tooth cutting')+'. Confirm tooth form, tooling, hardness and inspection.':
    'Possible gear or patterned rim. Verify the tooth count and method manually.');
  if(turning) notes.push('External cylinder Ø'+axis!.barrelDiameter.toFixed(2)+' × '+axis!.barrelLength.toFixed(2)+' mm. Check orientation and secondary operations.');
  if(thread) notes.push((omitted?'Threads suppressed in STEP. ':'Thread suggested by product text. ')+
    'Allowance only. Verify pitch, length, class and finish.');
  else if(omitted) notes.push('STEP mentions omitted threads. Confirm tapped features before quoting.');
  return {catalog:product?.catalog,code:product?.code,turning,thread,omitted,gear,bevel,fastener,
    purchaseCandidate:!!product?.catalog || fastener,
    gearCandidate:gearLabel || !!axis?.repeats,
    route:gear?'Gear cutting':gearLabel||axis?.repeats?'Gear review':turning?(thread?'Turn + thread':'Turning'):thread?'Threading review':shape?'Milling':'Review',
    notes};
}
export type Process=ReturnType<typeof recognize>;
