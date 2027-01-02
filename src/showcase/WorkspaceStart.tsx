import { AreaIcon, areas, type Area, type DesignArea } from '../app/Workspaces';
import { presets } from '../cam/presets';
import type { WorkspaceProject } from './catalog';
import beam from '../../../Aetheris/fixtures/Canonical/FEA/cantilever.firmament?raw';
import bars from '../../../Aetheris/fixtures/Canonical/FEA/Vibration/tuned-bars.firmament?raw';
import plate from '../../../Aetheris/fixtures/Canonical/FEA/layered-plate.firmament?raw';

type Props = {
  area:DesignArea;
  select:(area:DesignArea)=>void;
  create:(kind:'part'|'assembly')=>void;
  choose:(step:boolean)=>void;
  example:(id:string)=>void;
  study:(project:WorkspaceProject)=>void;
  contour:()=>void;
  quotes:()=>void;
  busy:boolean;
  formats?:string;
};
const hint = {
  Project:'See what has to be delivered, who owes it, which revision went out, and the emails behind it.',
  Design:'Create a model or open a local design.',
  CAM:'Plan +Z milling on a Compose part or prepare workholding for a STEP plate.',
  FEA:'Open a self-contained Firmament study, box or rectangular plate. Review loads and restraints before solving.',
  Quality:'Start from a model with inspection characteristics. You can add missing dimensions in Design.',
};
export function WorkspaceStart({area,select,create,choose,example,study,contour,quotes,busy,formats}:Props) {
  function sample(title:string, root:string, text:string) {
    study({title,root,documents:{[root]:text}});
  }
  return <div className="start-workspaces">
    <nav aria-label="Workspaces">
      {(Object.keys(areas) as Area[]).map(id=><button key={id} disabled={busy} title={areas[id].title}
        aria-pressed={id==='Quotes'?undefined:area===id} onClick={()=>id==='Quotes'?quotes():select(id)}>
        <AreaIcon area={id}/>{id==='Quotes'?'Quote parts':id}
      </button>)}
    </nav>
    <div className="start-options">
      <div><h2>{area==='Design'?'Start a design':areas[area].title}</h2>
        <p>{area==='Design'&&formats?'Open a design or import STEP, '+formats+'.':hint[area]}</p>
        {area!=='FEA'&&formats&&<p>Native files need their CAD app and FreeCAD.</p>}
      </div>
      <fieldset disabled={busy} aria-label={area+' actions'}>
        {area==='Design'&&<>
          <button onClick={()=>create('part')}>New part</button>
          <button onClick={()=>create('assembly')}>New assembly</button>
        </>}
        <button onClick={()=>choose(false)}>{area==='FEA'?'Open study or part…':'Open design…'}</button>
        {area!=='FEA'&&<button onClick={()=>choose(true)}>{formats?'Import CAD…':'Import STEP…'}</button>}
        {area==='CAM'&&<button onClick={contour} title="Fit soft jaws to a STEP profile and compare revisions">Contour jaws</button>}
      </fieldset>

    </div>
    {area!=='Design'&&<div className="start-examples">
      <span>Examples</span>
      {area==='FEA'?<>
        <button disabled={busy} onClick={()=>sample('Cantilever','cantilever.firmament',beam)}>Solid cantilever</button>
        <button disabled={busy} onClick={()=>sample('Perforated plate','layered-plate.firmament',plate)}>Perforated plate</button>
        <button disabled={busy} onClick={()=>sample('Tuned bars','tuned-bars.firmament',bars)}>Tuned bars</button>
      </>:area==='Project'?<button disabled={busy} onClick={()=>example('power-header')}>Power header</button>
      :presets.filter(p=>area==='CAM'||p.id==='bearing-mount').map(p=>
        <button key={p.id} disabled={busy} onClick={()=>example(p.id)}>{p.title}</button>)}
    </div>}
  </div>;
}
