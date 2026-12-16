import { useRef, useState } from 'react';
import { saveFile } from '../platform/saveFile';
import { columnar, headers, importFile, type Destination, type SourceFile } from './measurementFile';
import './measurementDrop.css';

interface Props extends Destination {
  disabled:boolean;
  template?:()=>string[][];
  validate:(text:string)=>void;
  stage:(text:string,source:SourceFile)=>void;
}

export default function MeasurementDrop({purpose,baseline,subject,template,validate,stage,disabled}:Props) {
  const [preview,show]=useState<Awaited<ReturnType<typeof importFile>>>();
  const [error,fail]=useState('');
  const [busy,wait]=useState(false);
  const request=useRef(0);
  const dest={purpose,baseline,subject};
  async function read(files:FileList) {
    if(disabled || busy || !files.length) return;
    const id=++request.current;
    fail(''); show(undefined); wait(true);
    try {
      if(files.length!==1) throw new Error('Drop one measurement file at a time.');
      const parsed=await importFile(files[0],dest);
      if(request.current===id){validate(parsed.text);show(parsed);}
    } catch(e){ fail(e instanceof Error?e.message:'Could not read this file.'); }
    finally{wait(false);}
  }
  async function download(json:boolean) {
    try {
      if(!subject && json) throw new Error('Name the independent measurement before downloading its template.');
      const table=template?.()??[headers[purpose],['']];
      const content=json?columnar(dest,table):table.map(r=>r.map(v=>'"'+v.replaceAll('"','""')+'"').join(',')).join('\r\n');
      await saveFile(new Blob([content],{type:json?'application/json':'text/csv'}),purpose+'-template.'+(json?'json':'csv'));
    } catch(e){fail(e instanceof Error?e.message:'Cannot save template.');}
  }
  return <div className="measure-drop" onDragOver={e=>e.preventDefault()}
    onDrop={e=>{e.preventDefault();e.stopPropagation();void read(e.dataTransfer.files);}}>
    <label>{busy?'Reading file…':'Drop or choose measurements'}
      <input type="file" aria-label="Import measurements" disabled={busy||disabled} accept=".csv,.tsv,.xlsx,.json"
        onChange={e=>{if(e.target.files) void read(e.target.files);e.target.value='';}}/>
    </label>
    <small>CSV · TSV · XLSX values · columnar JSON · mm</small>
    <div>Template <button type="button" onClick={()=>void download(false)}>CSV</button> <button type="button" onClick={()=>void download(true)}>JSON</button></div>
    {error && <p role="alert">{error}</p>}
    {preview && <div className="measure-review">
      <strong>{preview.source.name} · {preview.table.length-1} rows</strong>
      <p>Check the revision, IDs and units. This replaces the current input.</p>
      <div className="measure-scroll"><table><thead><tr>{preview.table[0].map(h=><th key={h}>{h}</th>)}</tr></thead>
        <tbody>{preview.table.slice(1,6).map((line,i)=><tr key={i}>{line.map((cell,j)=><td key={j}>{cell}</td>)}</tr>)}</tbody>
      </table></div>
      <button type="button" disabled={disabled} onClick={()=>{
        try {validate(preview.text);stage(preview.text,preview.source);show(undefined);fail('');}
        catch(e){fail(e instanceof Error?e.message:'Check the measurements.');}
      }}>Use these readings</button> <button type="button" onClick={()=>{show(undefined);fail('');}}>Cancel import</button>
    </div>}
  </div>;
}
