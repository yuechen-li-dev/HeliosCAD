import { useEffect, useRef, useState } from 'react';
import type { LanguageOutline, OutlineField } from '@aetheris/cad';

export type StudyOutline = (text:string, revision:string)=>Promise<LanguageOutline>;
type Props = { text:string; outline:StudyOutline; update:(text:string)=>void; disabled:boolean };
type Section = { title:string; fields:readonly OutlineField[] };
const labels:Record<string,string>={
  material:'Material',body:'Body',region:'Region',components:'Restrained axes',vector:'Force vector · X, Y, Z',
  modes:'Tones',lossfactor:'Loss factor',at:'Struck at · X, Y, Z mm',along:'Struck along',lattice:'Grid · X, Y, Z',mastergrid:'Plate grid',mode:'Method',results:'Requested results',
};

// The compiler identifies each value, including expressions and nested calls. Keep its original
// source offsets until the author switches to source editing and requests a fresh outline.
export function studySections(document:LanguageOutline):Section[] {
  const analyses=document.nodes.filter(n=>n.kind==='LinearElastic'||n.kind==='Vibration');
  return analyses.flatMap(analysis=>{
    const fields=analysis.fields.filter(f=>['material','body','mode'].includes(f.name.toLowerCase()));
    const settings=analysis.fields.filter(f=>!fields.includes(f));
    const children=document.nodes.filter(n=>n.parentId===analysis.id && n.fields.length);
    return [
      {title:analysis.name||'Study', fields},
      ...children.map(n=>({title:[n.kind,n.name].filter(Boolean).join(' · '),fields:n.fields})),
      {title:'Solver settings',fields:settings},
    ].filter(s=>s.fields.length);
  });
}

export function replaceValues(source:string,values:Map<OutlineField,string>) {
  return Array.from(values).sort(([a],[b])=>b.valueSpan.start-a.valueSpan.start)
    .reduce((text,[field,next])=>{
      const {start,length}=field.valueSpan;
      return text.slice(0,start)+next+text.slice(start+length);
    },source);
}

export function StudyFields({text,outline,update,disabled}:Props) {
  const [groups,setGroups]=useState<Section[]>();
  const [values,setValues]=useState(new Map<OutlineField,string>());
  const original=useRef(''),printed=useRef<string | undefined>(undefined),revision=useRef(0);
  useEffect(()=>{
    if(printed.current===text)return;
    printed.current=undefined;
    setGroups(undefined);
    const id=++revision.current;
    let live=true;
    const timer=setTimeout(()=>{
      outline(text,'study-'+id).then(document=>{
        if(!live)return;
        original.current=text;
        printed.current=text;
        setValues(new Map());
        setGroups(studySections(document));
      }).catch(()=>{if(live)setGroups([])});
    },180);
    return ()=>{clearTimeout(timer);live=false};
  },[text,outline]);
  if(!groups||printed.current!==text&&groups.length>0)return <p>Reading study fields…</p>;
  if(!groups.length)return <p>Edit the analysis in the source panel. Check the declaration and field values.</p>;
  return <div className="study-fields">
    {groups.map(({title,fields},index)=><fieldset key={index} disabled={disabled}>
      <legend>{title}</legend>
      {fields.map(f=><label key={f.valueSpan.start}>{labels[f.name.toLowerCase()]??f.name}
        <input spellCheck={false} value={values.get(f)??f.text} onChange={e=>{
          const next=new Map(values).set(f,e.target.value);
          const rendered=replaceValues(original.current,next);
          setValues(next);printed.current=rendered;update(rendered);
        }}/>
      </label>)}
    </fieldset>)}
  </div>;
}
