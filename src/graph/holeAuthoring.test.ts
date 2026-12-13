import { describe, expect, it } from 'vitest';
import { holePreviewAdvice, sideDrillLimit } from './holeAuthoring';

describe('blind drill guidance', () => {
  it('rounds the usable full-diameter depth down and keeps the tip separate', () => {
    const refusal = 'BlindHoleBreakthrough: totalDepth=6.80258; hostInterval=[0, 3]; tipLength=1.80258; maxShaftDepth=1.18742';
    expect(sideDrillLimit([], refusal)).toEqual({ stock: 3, tip: 1.803, limit: 1.187, preset: 1 });
    expect(holePreviewAdvice([], refusal, 'hole')).toContain('1.187 mm or less');
  });

  it('never suggests a shaft when even the point would break through', () => {
    const refusal = 'hostInterval=[-1, 0]; tipLength=1.80258; maxShaftDepth=-0.81258';
    expect(sideDrillLimit([], refusal)?.preset).toBeNull();
    expect(holePreviewAdvice([], refusal, 'hole-blind')).toContain('Reduce Diameter');
  });

  it('leaves generic depth errors alone without verified tip and floor data', () => {
    const refusal = 'BlindHoleBreakthrough: totalDepth=8.5; hostInterval=[0, 8]';
    expect(sideDrillLimit([], refusal)).toBeNull();
    expect(holePreviewAdvice([], refusal, 'hole-blind')).toContain('Reduce Blind depth');
  });
});
