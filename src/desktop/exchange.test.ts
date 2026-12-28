import { expect, it, vi } from 'vitest';
import { translate } from './exchange';

const input=(name:string)=>new File([new Uint8Array([0,255,42])],name);
const ok={step:'ISO-10303-21;',sourceSha256:'a'.repeat(64)};
const job={id:'123',request:'request.json',script:'AetherisExchange'};

it('groups binary inputs by host, preserves order and keeps mixed failures visible',async()=>{
  const files=['A.smt','B.X_B','parts.csv','C.SAT','D.x_t'].map(input);
  const send=vi.fn()
    .mockResolvedValueOnce({provider:'solidworks',version:'35',items:[ok,{error:'Open shell'}]})
    .mockResolvedValueOnce(job).mockResolvedValueOnce({waiting:true})
    .mockResolvedValueOnce({provider:'fusion',version:'27',items:[ok,ok]});
  const confirm=vi.fn().mockResolvedValue(true);
  const result=await translate(files,['solidworks','fusion'],vi.fn(),confirm,send);
  expect(send.mock.calls.map(c=>c[0])).toEqual(['start','start','123/check','123/check']);
  expect(send.mock.calls[0][1].getAll('parts').map((f:File)=>f.name)).toEqual(['B.X_B','D.x_t']);
  expect(result.map(r=>r.step?.name)).toEqual(['A.step','B.step',undefined,'C.step',undefined]);
  expect(result[1].translation?.sourceSha256).toBe(ok.sourceSha256);
  expect(result[4].error).toContain('Open shell');
  expect(confirm).toHaveBeenCalledTimes(2);
});

it('never forwards absent modules or empty inputs, and releases cancelled jobs',async()=>{
  const send=vi.fn().mockResolvedValueOnce(job).mockResolvedValueOnce(undefined);
  const result=await translate([input('A.X_T'),new File([],'B.smt'),input('C.sat')],['fusion'],vi.fn(),async()=>false,send);
  expect(send.mock.calls.map(c=>c[0])).toEqual(['start','123/cancel']);
  expect(result[0].error).toContain('Desktop');
  expect(result[1].error).toContain('nonempty');
  expect(result[2].error).toContain('cancelled');
  expect(result.every(r=>!r.step)).toBe(true);
});
