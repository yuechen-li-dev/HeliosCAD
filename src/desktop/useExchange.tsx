import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDesktop } from './LocalHostControl';
import { providers, providerOf, translate, translators, type Handoff } from './exchange';
import './exchange.css';

function Progress({message,job,finish}:{message:string;job?:Handoff;finish:(ok:boolean)=>void}) {
  const ref=useRef<HTMLDialogElement>(null);
  const [copied,setCopied]=useState('');
  useEffect(()=>{ref.current?.showModal()},[]);
  const path=(title:string,value:string)=><label>{title}
    <span><input readOnly onFocus={e=>e.target.select()} value={value}/>
      <button onClick={()=>void navigator.clipboard.writeText(value).then(()=>setCopied(value),()=>setCopied(''))}>{copied===value?'Copied':'Copy'}</button>
    </span>
  </label>;
  return createPortal(<dialog className="cad-exchange" ref={ref} aria-label="CAD import" onCancel={e=>{e.preventDefault();if(job)finish(false)}}>
    <h2>{job?'Translate in Fusion':'Import CAD'}</h2>
    <p role="status">{message}</p>
    {job&&<>
      <p>Press <kbd>Shift + S</kbd> in Fusion. Run <strong>AetherisExchange</strong> once for this batch. Paste the request path into the file picker.</p>
      {path('Request file · valid for 30 minutes',job.request)}
      <details><summary>First time using Fusion?</summary>
        <p>In Scripts and Add-Ins, add this local script folder. Install FreeCAD for the independent geometry check.</p>
        {path('Script folder',job.script)}
      </details>
      <p>Wait for Fusion to finish before checking the parts.</p>
      <footer><button onClick={()=>finish(false)}>Cancel</button><button onClick={()=>finish(true)}>Check translated parts</button></footer>
    </>}
  </dialog>,document.body);
}

export function useExchange() {
  const desktop=useDesktop();
  const enabled=providers.filter(p=>location.hostname==='127.0.0.1' && desktop?.connectors?.includes(p));
  const extensions=enabled.flatMap(p=>translators[p].extensions);
  const [status,show]=useState('');
  const [job,setJob]=useState<Handoff>();
  const resolve=useRef<(ok:boolean)=>void>(undefined);
  function finish(ok:boolean) {resolve.current?.(ok);resolve.current=undefined;setJob(undefined)}
  useEffect(()=>()=>resolve.current?.(false),[]);
  async function batch(files:File[]) {
    try {
      return await translate(files,enabled,show,request=>new Promise<boolean>(done=>{
        resolve.current=done;
        setJob(request);
      }));
    } finally { show(''); }
  }
  async function design(files:File[]) {
    if(!files.some(f=>providerOf(f.name))) return files;
    if(files.length!==1) throw Error('Open one CAD part at a time. Use Quote parts for a batch.');
    const [part]=await batch(files);
    if(!part.step) throw Error(part.name+' · '+part.error);
    return [part.step];
  }
  return {batch,design,accept:extensions.map(ext=>','+ext).join(''),
    formats:extensions.map(ext=>ext.slice(1).toUpperCase()).join(', '),
    dialog:status?<Progress message={status} job={job} finish={finish}/>:null};
}
