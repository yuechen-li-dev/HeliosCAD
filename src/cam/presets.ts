// A preset links a specific gallery project and its model to an editable setup.
// A local file with the same name does not carry that project identity.
export const presets = [
  { id: 'bearing-mount', model: 'BearingMount', title: 'Bearing mount', island: 'hub', features: 'Pockets and hub',
    root: 'bearing-mount-production.firmament', target: '../PMI/showcase-bearing-mount',
    stock: { width: '140', depth: '100', top: '32' } },
  { id: 'machined-block', model: 'MachinedBlock', title: 'Machined block', island: 'pad', features: 'Pocket and pad',
    root: 'machined-block.firmament', target: '../Learn/03-machined-block',
    stock: { width: '78', depth: '52', top: '20' } },
] as const;
type Proposal = Awaited<ReturnType<import('@aetheris/cad').Aetheris['proposeCnc']>>;

export function generatedSetup(proposal: Proposal) {
  const { width, depth, top, bottom } = proposal.blank;
  return {
    id: 'generated' as const, model: proposal.model, title: proposal.model, proposal,
    features: 'Pockets and islands', target: 'part', root: 'review.firmament',
    stock: { width: mm(width), depth: mm(depth), top: mm(top - bottom) },
  };
}

// Match the compiler's millimetre literals without exposing binary subtraction noise.
export const mm = (value: number) => String(Number(value.toFixed(12)));
export type Preset = typeof presets[number] | ReturnType<typeof generatedSetup>;
export const presetFor = (exampleId?: string) => presets.find(p => p.id === exampleId);
