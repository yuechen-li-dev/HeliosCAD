import type { AssemblyBom } from '@aetheris/cad';

export const bomHeader = 'Item,Part number,Revision,Description,Material,Per assembly,Assemblies,Total quantity,Definition,Status';

export const purchasingHeader=bomHeader+',Supplier,Supplier part,Supplier contact';
export type Supplier = {supplierName:string; supplierPart:string; supplierContact:string};
export type SourcedItem=AssemblyBom['items'][number] & Partial<Supplier>;

function cell(val: string | number | null | undefined) {
  const s = String(val ?? '');
  return '"' + (/^\s*[=+@-]/.test(s) ? "'" : '') + s.replaceAll('"','""') + '"';
}

export function partsCsv(bill: AssemblyBom, sets: number) {
  const items:readonly SourcedItem[]=bill.items;
  const sourcing=items.some(i=>i.supplierName||i.supplierPart||i.supplierContact);
  const rows = items.map(i => [i.item, i.partNumber, i.revision, i.definitionName, i.material,
    i.quantity, sets, i.quantity * sets, i.definition, i.unsupported ? 'Unsupported leaf' : bill.provisional ? 'Provisional STEP' : 'Compiled',
    ...(sourcing?[i.supplierName,i.supplierPart,i.supplierContact]:[])]);
  return '\uFEFF' + (sourcing?purchasingHeader:bomHeader) + '\r\n'
    + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n';
}
