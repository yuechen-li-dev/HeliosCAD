import { request } from '../cloud/api';

export const translators = {
  solidworks: { name: 'SOLIDWORKS', extensions: ['.x_t', '.x_b'] },
  fusion: { name: 'Fusion', extensions: ['.sat', '.smt'] },
};
export type Provider = keyof typeof translators;
export const providers = Object.keys(translators) as Provider[];
export const providerOf = (name:string) => providers.find(p =>
  translators[p].extensions.some(ext => name.toLowerCase().endsWith(ext)));
export type Translation = {provider:Provider; version:string; sourceSha256:string};
export type ExchangeFile = {name:string; step?:File; translation?:Translation; error?:string};
export type Handoff = {id:string; request:string; script:string};
type Output = {provider:Provider; version:string; items:{error?:string; step?:string; sourceSha256?:string}[]};
type Response = Handoff | Output | {waiting:true};
const endpoint = '/__helios/exchange';
const post = (action:string, body:FormData|string = '{}') => request<Response>(endpoint+'/'+action,{method:'POST',body});

// Preserve batch order, including rows for refused parts. Only qualified output becomes a STEP input.
export async function translate(files:File[], enabled:Provider[], show:(message:string)=>void,
  waitForFusion:(job:Handoff)=>Promise<boolean>, send=post):Promise<ExchangeFile[]> {
  const results:ExchangeFile[]=files.map(file=>({name:file.name}));
  for(const provider of providers) {
    const group=files.map((file,i)=>({file,i})).filter(x=>providerOf(x.file.name)===provider);
    const {name}=translators[provider];
    const valid=group.filter(({file,i})=>{
      if(!enabled.includes(provider)) results[i].error='Use Helios Desktop with the '+name+' module or attach STEP.';
      else if(!file.size || file.size>64*1024*1024) results[i].error='Use a nonempty part up to 64 MiB.';
      return !results[i].error;
    });
    if(!valid.length) continue;
    try {
      if(valid.length>64 || valid.reduce((n,x)=>n+x.file.size,0)>64*1024*1024)
        throw Error('Split the selection into batches of up to 64 files and 64 MiB per translator.');
      const body=new FormData();
      for(const {file} of valid) body.append('parts',file);
      const message=name+' · '+valid.length+' file'+(valid.length===1?'':'s');
      show(message+(provider==='fusion'?' · Preparing local request…':' · Keep one licensed session open and idle. Translating and checking solids…'));
      let response=await send('start',body);
      if('id' in response) {
        const job=response;
        show(message+' · Ready for the Fusion script');
        do {
          if(!await waitForFusion(job)) {
            await send(job.id+'/cancel').catch(()=>{});
            throw Error('Fusion translation cancelled. Reattach the source files to retry.');
          }
          show(message+' · Checking translated solids with Aetheris and FreeCAD…');
          response=await send(job.id+'/check');
          if('waiting' in response) show('No Fusion result yet. Wait for Fusion to return to your design, then check again.');
        } while('waiting' in response);
      }
      if(!('items' in response) || response.provider!==provider || response.items.length!==valid.length)
        throw Error('Missing or mismatched translation results.');
      const {items,version}=response;
      valid.forEach(({file,i},j)=>{
        const {step,sourceSha256,error}=items[j];
        if(error || !step || !sourceSha256) results[i].error=name+' · '+(error||'Unverified geometry. Supply a single solid or STEP.');
        else {
          results[i].step=new File([step],file.name.replace(/\.[^.]+$/,'.step'),{type:'model/step'});
          results[i].translation={provider,version,sourceSha256};
        }
      });
    } catch(e) {
      for(const {i} of valid) results[i].error=name+' · '+(e instanceof Error?e.message:String(e));
    }
  }
  return results;
}
