import type { LanguageOutline, OutlineNode, SelectionDescription } from '@aetheris/cad';
import { formatNumber, parseQuantity, splitSequence } from './fieldEdit';

export type PlacementMode = 'absolute' | 'center' | 'low' | 'high';
export interface PlacementAxis {
  axis: number;
  min: number;
  max: number;
  lower: string;
  upper: string;
  middle: string;
  driver: string;
}

export function hostProfile(outline: LanguageOutline, host?: OutlineNode) {
  if (host?.kind !== 'Extrude') return;
  const profile = host.fields.find(f => f.name.toLowerCase() === 'profile')?.text;
  return outline.nodes.find(n => n.kind === 'Profile' && n.parentId === host.parentId && n.name === profile);
}

const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;

// Only offer constraints on untrimmed extents tied to this body's source.
// Equal lengths alone cannot tell us which way an extrusion runs.
export function placementAxes(outline: LanguageOutline, host: OutlineNode | undefined,
  selection: SelectionDescription | null, profileNormal?: readonly number[]): PlacementAxis[] {
  const frame = selection?.support;
  if (!frame || !host || !frame.boundary.length) return [];
  const boundary = frame.boundary;
  const field = (name: string) => host.fields.find(f => f.name.toLowerCase() === name)?.text.trim();
  const length = (text: string) => {
    const parameter = outline.nodes.find(n => n.kind === 'Static' && n.name === text && n.parentId === host.parentId);
    const quantity = parseQuantity(parameter?.value?.text ?? text);
    return quantity?.unit === 'mm' ? quantity.number : NaN;
  };
  const axes: PlacementAxis[] = [];
  function admit(rule: PlacementAxis) {
    const values = boundary.map(p => p[rule.axis]);
    if (close(Math.min(...values), rule.min) && close(Math.max(...values), rule.max) && rule.max > rule.min)
      axes.push(rule);
  }
  if (host.kind === 'Extrude' && selection?.selector?.startsWith('face(' + host.name + '.Side(') && profileNormal) {
    const axis = [frame.x, frame.y].findIndex(v => close(Math.abs(v.reduce((d, x, i) => d + x * profileNormal[i], 0)), 1));
    const to = field('to'), from = field('from') ?? '0mm';
    if (axis < 0 || !to || (parseQuantity(to) && parseQuantity(from))) return [];
    const span = parseQuantity(from)?.number === 0 ? to : '(' + to + ' - ' + from + ')';
    admit({ axis, min: 0, max: length(to) - length(from), lower: '0mm', upper: span, middle: span + ' / 2', driver: span });
  }
  if (host.kind === 'Box' && selection?.selector === 'face(+Z)') {
    const size = splitSequence(field('size') ?? '');
    size?.slice(0, 2).forEach((text, axis) => {
      if (parseQuantity(text)) return;
      const half = length(text) / 2;
      admit({ axis, min: -half, max: half, lower: '-' + text + ' / 2', upper: text + ' / 2', middle: '0mm', driver: text });
    });
  }
  return axes;
}

export function placementValue(rule: PlacementAxis, mode: PlacementMode, coordinate: number) {
  return formatNumber(mode === 'high' ? rule.max - coordinate : mode === 'low' ? coordinate - rule.min : coordinate);
}

export function resolveCenter(values: string[], modes: PlacementMode[], axes: PlacementAxis[]) {
  const components = values.map((value, axis) => {
    const rule = axes.find(a => a.axis === axis);
    const mm = Number(value);
    if (!rule || modes[axis] === 'absolute') return { coordinate: value, expression: mm + 'mm' };
    if (modes[axis] === 'center') return { coordinate: formatNumber((rule.min + rule.max) / 2), expression: rule.middle };
    const high = modes[axis] === 'high';
    const coordinate = value.trim() ? formatNumber(high ? rule.max - mm : rule.min + mm) : '';
    const expression = high ? rule.upper + ' - ' + mm + 'mm' : (rule.min ? rule.lower + ' + ' : '') + mm + 'mm';
    return { coordinate, expression };
  });
  return { coordinates: components.map(c => c.coordinate), point: 'Point2(' + components.map(c => c.expression).join(', ') + ')' };
}
