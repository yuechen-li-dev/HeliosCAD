import { partsCsv, type SourcedItem } from './partsCsv';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AssemblyBom } from '@aetheris/cad';
import './bom.css';

type Props = {
  bill: AssemblyBom;
  disabled?: boolean;
  warnings?: readonly string[];
  file?: string;
  locate: (id: string, definition: string) => void;
};

function save(name: string, data: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], {type}));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function BomButton(props: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button disabled={props.disabled} title={props.disabled ? 'Build the current assembly to see its parts' : 'Bill of materials'}
      onClick={() => setOpen(true)}>BOM</button>
    {open && !props.disabled && createPortal(<Parts {...props} close={() => setOpen(false)} />, document.body)}
  </>;
}

function Parts({bill:source, warnings, file, locate, close}: Props & {close: () => void}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, search] = useState('');
  const [quantity, scale] = useState('1');
  const [structure, showStructure] = useState(false);
  const [expanded, expand] = useState<number>();
  useEffect(() => { const dialog = ref.current!; dialog.showModal(); return () => dialog.close(); }, []);
  const [edits,update]=useState<Record<number,Partial<SourcedItem>>>({});
  const bill={...source,items:source.items.map(i=>({...i,...edits[i.item]}))};
  const changed=Object.keys(edits).length>0;
  function finish(){
    if(!changed || confirm('Close the parts list? Export Parts CSV or BOM JSON first to keep supplier edits.'))close();
  }
  function field(i:SourcedItem,k:'partNumber'|'material'|'revision'|'supplierName'|'supplierPart'|'supplierContact',title:string) {
    return <label>{title}<input value={i[k]??''} onChange={e=>update({...edits,[i.item]:{...edits[i.item],[k]:e.target.value}})}/></label>;
  }
  const count = bill.items.reduce((n, item) => n + item.quantity, 0);
  const sets = Number(quantity);
  const ok = /^\d+$/.test(quantity) && sets > 0 && count > 0 && Number.isSafeInteger(count * sets);
  const byId = new Map(bill.structure.map(o => [o.id, o]));
  const match = (fields: (string | null | undefined)[]) => fields.join(' ').toLowerCase().includes(query.trim().toLowerCase());
  const items = bill.items.filter(i => match([i.definitionName, i.material, i.partNumber, i.revision, i.definition, i.supplierName, i.supplierPart]));
  const rows = bill.structure.filter(o => match([o.path, o.definitionName, o.material, o.partNumber, o.revision, o.definition]));
  const numbered = bill.items.some(i=>i.partNumber);
  const revised = bill.items.some(i=>i.revision);
  const materials = bill.items.some(i=>i.material);
  const name = (file || bill.name).replace(/[^\w.-]+/g,'-').slice(0,80) + '-BOM';
  const jump = (id: string) => {
    const o = byId.get(id)!;
    return <button title={'Select this occurrence'} disabled={o.unsupported}
      key={id} onClick={() => { if(!changed||confirm('Leave the list and discard any unexported supplier edits?')){close(); locate(id, o.definition);} }}>{o.path} ↗</button>;
  };
  return <dialog className="parts-sheet" ref={ref} aria-label="Bill of materials" onKeyDown={e=>e.stopPropagation()}
    onCancel={e => {e.preventDefault();finish();}}>
    <header><div><strong>Bill of materials</strong> · {file || bill.name}<div>{bill.items.length} items · {count} parts per assembly</div></div>
      <label>Assemblies <input aria-label="Assemblies" type="number" min="1" value={quantity} onChange={e => scale(e.target.value)}/></label>
      <strong>{ok ? (sets * count).toLocaleString('en-US') + ' parts' : 'Check quantity'}</strong>
      <button disabled={!ok} onClick={() => save(name + '.csv', partsCsv(bill, sets), 'text/csv;charset=utf-8')}>Parts CSV</button>
      <button disabled={!ok} onClick={() => save(name + '.json', JSON.stringify({...bill, sourceFile:file, orderQuantity:sets, warnings,
        items:bill.items.map(i=>({...i,totalQuantity:i.quantity*sets}))}, null, 2), 'application/json')}>BOM JSON</button>
      <button onClick={finish}>Close</button>
    </header>
    {bill.provisional && <aside>Provisional STEP list · Counts indexed placements, including unverified parts. Check supplier identities before ordering.
      {!!warnings?.length && <details><summary>{warnings.length} import {warnings.length===1?'warning':'warnings'}</summary>{warnings.map((w,i)=><div key={i}>{w}</div>)}</details>}</aside>}
    <section><button aria-pressed={!structure} onClick={()=>showStructure(false)}>Parts</button>
      <button aria-pressed={structure} onClick={()=>showStructure(true)}>Structure</button>
      <input type="search" placeholder="Find a part…" aria-label="Find a part" value={query} onChange={e=>search(e.target.value)}/>
      {structure ? rows.length + ' placements and groups' : items.length + ' items'} · Exports include all items</section>
    <div className="parts-scroll">{structure ?
      <table><thead><tr><th>Placement in one assembly</th><th>Definition</th><th>Type</th></tr></thead><tbody>
        {rows.map(o=><tr key={o.id}><td>{o.isPart ? jump(o.id) : <strong>{o.path}</strong>}</td>
          <td>{o.definitionName}</td><td>{o.unsupported ? 'Unsupported' : o.isPart ? 'Part' : 'Assembly'}</td></tr>)}
      </tbody></table> :
      <table><thead><tr><th>Item</th><th>Part / locations</th>{numbered && <th>Part no.</th>}{revised && <th>Rev</th>}{materials && <th>Material</th>}<th>Per assembly</th><th>Total</th></tr></thead>
      {items.map(i=><tbody key={i.item}><tr><td>{i.item}</td>
        <td><button aria-expanded={expanded===i.item} onClick={()=>expand(expanded===i.item ? undefined : i.item)}>
          {expanded===i.item?'▾':'▸'} {i.definitionName}</button>{i.supplierName && <small>{i.supplierName} · {i.supplierPart}</small>}{i.unsupported && ' · Unsupported'}</td>
        {numbered && <td>{i.partNumber || '—'}</td>}{revised && <td>{i.revision || '—'}</td>}{materials && <td>{i.material || '—'}</td>}<td>{i.quantity}</td>
        <td><strong>{ok ? sets*i.quantity : '—'}</strong></td></tr>
        {expanded===i.item && <tr><td/><td colSpan={3+Number(numbered)+Number(revised)+Number(materials)}>
          <div className="parts-fields">
            {field(i,'partNumber','Part number')}{field(i,'revision','Revision')}{field(i,'material','Material')}
            {field(i,'supplierName','Supplier')}{field(i,'supplierPart','Supplier part')}{field(i,'supplierContact','Supplier contact')}
          </div>
          <small>Export to keep these purchasing details. Model and placement records stay unchanged.</small>
          {i.occurrences.map(jump)}</td></tr>}</tbody>)}</table>}
    </div>
    <footer>Groups are excluded from totals. Expand a part to edit supplier details or locate it in the model.</footer>
  </dialog>;
}
