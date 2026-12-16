import type { CrossedResult, GageAnovaRow } from '@aetheris/cad';
import { currentReadings, slotKey, type Study } from './gage';
import './gageReport.css';

function num(x: number | null, digits=5) {
  if (x == null) return '—';
  if (x !== 0 && Math.abs(x) < 0.5*10**(-digits)) return x.toExponential(2);
  return x.toFixed(digits);
}
function Anova({rows,title}:{rows:GageAnovaRow[];title:string}) {
  return <div className="gr-scroll"><table><caption>{title}</caption>
    <thead><tr>{['Source','DF','SS','MS','F','p'].map(c=><th key={c}>{c}</th>)}</tr></thead>
    <tbody>{rows.map(r=><tr key={r.source}><th>{r.source}</th><td>{r.df}</td><td>{num(r.ss,4)}</td><td>{num(r.ms)}</td>
      <td>{num(r.f,3)}</td><td>{r.p!=null && r.p<.001 ? '<0.001' : num(r.p,3)}</td></tr>)}</tbody>
  </table></div>;
}

const colors=['#178a84','#d07c11','#7871cb','#ca5676','#71973b','#3689b7','#bb703b','#9479a9','#6f9287','#cd965f'];
function Plot({s,r,range=false}:{s:Study;r:CrossedResult;range?:boolean}) {
  const values = r.cells.map(x=>range?x.range:x.mean);
  const min = range ? 0 : Math.min(...values);
  const max = Math.max(...values,range?r.upperRange:min);
  const x = (index:number) => 80 + 405*index/(s.parts.length-1);
  const y = (v:number) => max===min ? 96 : 170-146*(v-min)/(max-min);
  const title = range?'Within-cell ranges by operator':'Part × operator means';
  const step=Math.max(1,Math.ceil(s.parts.length/10));
  return <section><h3>{title}</h3>
    <svg viewBox="0 0 510 206" role="img" aria-label={title}>
      {[max,...(max===min?[]:[(max+min)/2,min])].map((v,i)=><g key={i}>
        <text x={73} y={y(v)+4} textAnchor="end">{num(v,4)}</text>
        <path stroke="currentColor" opacity=".18" d={`M80,${y(v)}h405`}/></g>)}
      {range && [r.lowerRange,r.meanRange,r.upperRange].map((v,i)=><path key={i} stroke={i===1?'currentColor':'#ca6348'}
        strokeDasharray="5 4" d={`M80,${y(v)}h405`}/>)}
      {s.parts.map((p,i)=>i%step===0 && <text key={p} x={x(i)} y={192} textAnchor="middle">{p.length>6?i+1:p}</text>)}
      {s.operators.map((op,j)=>{
        const cells=r.cells.filter(c=>c.operator===op);
        const value=(i:number)=>range?cells[i].range:cells[i].mean;
        return <g key={op} fill={colors[j]}><polyline stroke={colors[j]} strokeWidth="1.8" fill="none"
          points={cells.map((_,i)=>x(i)+','+y(value(i))).join(' ')}/>
          {cells.map((c,i)=><circle key={c.part} cx={x(i)} cy={y(value(i))} r={range && (value(i)>r.upperRange || value(i)<r.lowerRange)?5:2.8}>
            <title>{op} · {c.part} · {num(value(i))} mm</title></circle>)}</g>;
      })}
    </svg>
    <small>{range ? `Range limits ${num(r.lowerRange)} – ${num(r.upperRange)} mm · R̄ ${num(r.meanRange)} mm`
      : 'Means by part in study order · mm. Long part IDs use their sequence number.'}</small>
  </section>;
}

export default function GageReport({study:s,result:r}:{study:Study;result:CrossedResult}) {
  const readings=currentReadings(s);
  const trials=Array.from({length:s.trials},(_,i)=>i+1);
  const g=r.components[0];
  const p=r.full[2].p;
  return <article className="gr-report">
    <div className="gr-title"><h2>{s.name}</h2><span>Crossed Gage R&amp;R · ANOVA</span></div>
    <p>{s.characteristic} · {s.target===null?'Independent specification':'PMI'} · width {s.tolerance} mm · {s.method} · {s.gage}</p>
    <small>{s.parts.length} parts × {s.operators.length} operators × {s.trials} trials{s.details && " · "+s.details} · Revision {s.baseline}</small>
    <div className="gr-stats">{[['Study variation',num(g.percentStudy,2)],['Tolerance',num(g.percentTolerance,2)],
      ['Contribution',num(g.contribution,2)],['Distinct categories',r.ndc?.toString() ?? '—']].map(([name,value],i)=>
      <div key={name}><span>{name}</span><strong>{value}{i<3 && value!=='—'?'%':''}</strong></div>)}</div>
    <p><b>{r.reduced?'Interaction pooled':'Interaction retained'}</b> · {p==null?'Interaction test undefined':p<.001?'p < 0.001':'p = '+num(p,6)}
      {s.keepInteraction?' · Full model selected':' · Pool at p ≥ 0.05'}. Study variation uses 6σ. Review suitability against the customer’s criteria.</p>
    {r.warnings.length>0 && <ul>{r.warnings.map(w=><li key={w}>{w}</li>)}</ul>}
    <div className="gr-scroll"><table><caption>Components of variation</caption>
      <thead><tr>{['Source','Raw variance','Variance','Contribution','SD','6σ','% Study','% Tolerance'].map(c=><th key={c}>{c}</th>)}</tr></thead>
      <tbody>{r.components.map(c=><tr key={c.source}><th>{c.source}</th>
        <td>{num(c.rawVariance)}</td><td>{num(c.variance)}</td><td>{num(c.contribution,2)}</td><td>{num(c.sd)}</td>
        <td>{num(c.studyVariation)}</td><td>{num(c.percentStudy,2)}</td><td>{num(c.percentTolerance,2)}</td></tr>)}</tbody>
    </table></div>
    <div className="gr-legend">{s.operators.map((op,i)=><span key={op}><b style={{color:colors[i]}}>●</b> {op}</span>)}</div>
    <div className="gr-pair"><Plot s={s} r={r}/><Plot s={s} r={r} range/></div>
    <Anova rows={r.full} title="Two-way ANOVA · with interaction"/>
    {r.reduced && <Anova rows={r.reduced} title="Two-way ANOVA · pooled interaction"/>}
    <small>Variance, SS and MS in mm² · SD and 6σ in mm · Contribution in percent · Dashes mark undefined or inapplicable values.</small>
    <details><summary>Readings, means and ranges by cell (mm)</summary><div className="gr-scroll"><table><thead><tr><th>Part</th><th>Operator</th>
      {trials.map(t=><th key={t}>Trial {t}</th>)}<th>Mean</th><th>Range</th></tr></thead>
      <tbody>{r.cells.map((c,i)=><tr key={i}><th>{c.part}</th><td>{c.operator}</td>
        {trials.map(trial=><td key={trial}>{readings.get(slotKey({...c,trial}))?.raw}</td>)}
        <td>{num(c.mean)}</td><td>{num(c.range)}</td></tr>)}</tbody></table></div></details>
  </article>;
}
