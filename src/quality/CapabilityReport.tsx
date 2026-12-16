import type { ProcessChart } from '@aetheris/cad';
import type { Run } from './capability';

const num=(x:number|null,digits=5)=>x==null?'—':x!==0 && Math.abs(x)<.5*10**-digits?x.toExponential(2):x.toFixed(digits);
const count=(c:ProcessChart)=>new Set([...c.outside,...c.runs,...c.trends]);
const labels=(points:number[])=>points.length?points.join(', '):'None';
function Control({chart:c}:{chart:ProcessChart}) {
  const a=Math.min(c.lcl,...c.points), b=Math.max(c.ucl,...c.points);
  const x=(i:number)=>92+(c.points.length===1?211:422*i/(c.points.length-1));
  const y=(v:number)=>b===a?95:168-146*(v-a)/(b-a);
  const signal=count(c);
  return <section>
    <h3>{c.name}<span>{signal.size} flagged</span></h3>
    <div className="cap-limits"><span>UCL {num(c.ucl)}</span><span>Center {num(c.center)}</span><span>LCL {num(c.lcl)}</span></div>
    <svg viewBox="0 0 540 204" role="img" aria-label={c.name+' chart'}>
      {(a===b?[a]:[b,(a+b)/2,a]).map((v,i)=>
        <text key={i} x="84" y={y(v)+4} textAnchor="end">{num(v,6)}</text>)}
      {[c.ucl,c.center,c.lcl].map((v,i)=> <g key={i}>
        <path stroke={i===1?'currentColor':'#d57442'} strokeDasharray={i===1?'':'5 4'} d={'M92,'+y(v)+'h422'}/>
      </g>)}
      <polyline fill="none" stroke="#179993" strokeWidth="1.6" points={c.points.map((v,i)=>x(i)+','+y(v)).join(' ')}/>
      {c.points.map((v,i)=>{
        const index=i+c.start, bad=signal.has(index);
        return <g key={i}><circle cx={x(i)} cy={y(v)} r={bad?4:c.points.length>100?1:2.7} fill={bad?'#dc5027':'#179993'}>
          <title>#{index} · {num(v,7)} mm</title></circle>
          {i%Math.ceil(c.points.length/9)===0 && <text x={x(i)} y="193" textAnchor="middle">{index}</text>}</g>;
      })}
    </svg>
    <p>Outside limits · {labels(c.outside)}<br/>Run ends · {labels(c.runs)}<br/>Trend ends · {labels(c.trends)}</p>
  </section>;
}

function Distribution({run}:{run:Run}) {
  const {study:s,result:r}=run;
  const values=s.readings.map(x=>x.value);
  const a=Math.min(...values,s.lower??Infinity),b=Math.max(...values,s.upper??-Infinity);
  const pad=(b-a)*.06 || 1;
  const x=(v:number)=>30+474*(v-a+pad)/(b-a+2*pad);
  const bins=new Array<number>(Math.min(40,Math.ceil(Math.sqrt(r.count)))).fill(0);
  const step=(Math.max(...values)-Math.min(...values))/bins.length || pad/8;
  const min=Math.min(...values);
  for(const v of values) bins[Math.min(bins.length-1,Math.floor((v-min)/step))]++;
  const peak=Math.max(...bins);
  return <section>
    <h3>Observed distribution<span>Specification limits · mm</span></h3>
    <svg viewBox="0 0 540 204" role="img" aria-label="Histogram and specifications">
      {bins.map((n,i)=><rect key={i} x={x(min+i*step)} y={168-124*n/peak} width={Math.max(.8,x(min+step)-x(min)-.7)} height={124*n/peak} fill="#4287a8">
        <title>{num(min+i*step)} to {num(min+(i+1)*step)} · {n}</title></rect>)}
      <path stroke="currentColor" d="M30 168h474"/>
      {[s.lower,s.upper,r.mean].map((v,i)=>v!=null && <g key={i}>
        <path stroke={i===2?'currentColor':'#d57442'} strokeDasharray="5 3" d={'M'+x(v)+',32v136'}/>
        <text x={x(v)} y={i===2?15:29} textAnchor="middle">{['LSL','USL','Mean'][i]}</text></g>)}
      <text x="30" y="190">{num(a)}</text><text x="504" y="190" textAnchor="end">{num(b)}</text>
    </svg>
  </section>;
}

export default function CapabilityReport({run}:{run:Run}) {
  const {study:s,result:r}=run;
  const w=r.within, o=r.overall;
  const scores=[['Cp',w.potential],['Cpk',w.critical],['Pp',o.potential],['Ppk',o.critical]] as const;
  const checks=[['Time order',s.ordered],['Independence',s.independent],['Normal model',s.distributionReviewed]] as const;
  return <article className="cap-report">
    <div className="cap-heading"><h2>{run.name}</h2><strong data-pass={r.decision==='Meets policy'}>{r.decision}</strong></div>
    <p>{run.characteristic} · {run.key?'PMI':'Independent'} · {run.process} · {run.lot} · {r.count} readings · {r.count/s.size} × {s.size}</p>
    <div className="cap-scores">{scores.map(([label,value])=>
      <div key={label}><span>{label}</span><strong title={String(value??'Unavailable')}>{num(value,2)}</strong></div>)}
      <div><span>Outside spec</span><strong>{r.below+r.above} / {r.count}</strong></div></div>
    <p><b>{run.policyName}</b> · Both {s.policy.requireLower95?'95% lower bounds':'Cpk and Ppk'} ≥ {s.policy.minimumIndex} · minimum {s.policy.minimumCount} measurements · requires zero observed defects</p>
    {r.holds.length>0 && <ul>{r.holds.map(h=><li key={h}>{h}</li>)}</ul>}
    <div className="cap-pair">
      <Control chart={r.location}/><Control chart={r.spread}/>
    </div>
    <p>Control limits estimated from this run. Flags mark points beyond limits, nine on one side or six rising or falling. Numbers identify {s.size===1?'readings. Moving ranges start at reading 2.':'subgroups.'}</p>
    <div className="cap-pair">
      <Distribution run={run}/>
      <section><h3>Statistical checks</h3>
        <p>LSL {s.lower??'—'} · Target {s.target??'—'} · USL {s.upper??'—'} mm</p>
        <p>Mean {num(r.mean,7)} mm · Cpm {num(r.cpm,3)}</p>
        <p>Anderson–Darling A²* {num(r.adjustedAd,4)} · threshold 0.752<br/>
          Lag-one correlation {num(r.lagOne,4)} · screen ±{num(1.96/Math.sqrt(r.count),4)}</p>
        <p>{checks.map(([name,checked])=>name+(checked?' confirmed':' pending')).join(' · ')}</p>
        <p>Observed below / above · {r.below} / {r.above}</p>
      </section>
    </div>
    <div className="cap-scroll"><table>
      <thead><tr>{['Estimate','SD (mm)','Width index','Lower side','Upper side','Limiting index','95% lower','PPM below','PPM above'].map(t=><th key={t}>{t}</th>)}</tr></thead>
      <tbody>{[w,o].map((v,i)=><tr key={i}><th>{i?'Overall':'Within'}</th><td>{num(v.sigma,7)}</td><td>{num(v.potential,6)}</td>
        <td>{num(v.lower,6)}</td><td>{num(v.upper,6)}</td><td>{num(v.critical,6)}</td><td>{num(v.lower95,5)}</td>
        <td>{num(v.belowPpm,2)}</td><td>{num(v.abovePpm,2)}</td></tr>)}</tbody>
    </table></div>
    <p>Within · {s.size===1?'MR(2) / 1.128':s.correctBias?'Pooled SD / c₄':'Uncorrected pooled SD'} · Overall · sample SD. PPM estimates assume normality. Lower bounds are approximate, one-sided and individual. Dashes indicate unavailable estimates.</p>
    <p>Sampling · {s.sampling||'Pending'}<br/>Gage · {s.measurementReview||'Pending'} · resolution {s.resolution??'—'} mm<br/>Reviewer · {s.reviewer||'Pending'}</p>
    {run.sourceFile && <p>{run.sourceFile.name} · SHA-256 {run.sourceFile.sha256}</p>}
    <small>{run.schema} · {run.time} · Revision {run.baseline}</small>
    <details><summary>Ordered readings and process streams</summary><table><thead><tr><th>Order</th><th>Group</th><th>Stream</th><th>mm</th></tr></thead>
      <tbody>{s.readings.map((p,i)=><tr key={i}><th>{i+1}</th><td>{Math.floor(i/s.size)+1}</td><td>{p.stream}</td><td>{p.value}</td></tr>)}</tbody></table></details>
  </article>;
}
