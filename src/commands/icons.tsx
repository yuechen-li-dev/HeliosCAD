/**
 * Line glyphs for the action bar, drawn on a 16 px grid in the current text colour. Shop symbols where one exists:
 * counterbore ⌴ and countersink ⌵ are drawn as their ASME Y14.5 shapes.
 */
const GLYPHS: Readonly<Record<string, readonly string[]>> = {
  hole: ['M8 3a5 5 0 1 0 0 10a5 5 0 1 0 0-10z', 'M8 6.5v3M6.5 8h3'],
  'hole-blind': ['M8 3a5 5 0 1 0 0 10a5 5 0 1 0 0-10z', 'M8 8m-1.5 0a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0'],
  counterbore: ['M3 4v6h10V4'],
  countersink: ['M2.5 4.5L8 12l5.5-7.5'],
  pocket: ['M2 3.5h12v9H2z', 'M5 6.5h6v3H5z'],
  extrude: ['M2.5 10.5h8v3h-8z', 'M12.5 12V3M10 5.5L12.5 3L15 5.5'],
  'pattern-editor': ['M4.5 4.5m-1.8 0a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0', 'M11.5 4.5m-1.8 0a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0',
    'M4.5 11.5m-1.8 0a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0', 'M11.5 11.5m-1.8 0a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0'],
  'pick-fillet': ['M3 13.5V9a6 6 0 0 1 6-6h4.5'],
  'pick-chamfer': ['M3 13.5V8l5-5h5.5'],
  label: ['M2.5 3.5h6l5 5l-5 5l-6-6z', 'M5.5 6.5h.01'],
  'new-mate': ['M6 8m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0', 'M10 8m-3.5 0a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0'],
  placement: ['M8 2v12M2 8h12', 'M6 4l2-2l2 2M6 12l2 2l2-2M4 6l-2 2l2 2M12 6l2 2l-2 2'],
  // A pencil over a sketch line.
  sketch: ['M2.5 13.5h6', 'M10.5 2.5l3 3l-7 7H3.5v-3z'],
  // A caliper span: two jaws and the dimension line between them.
  measure: ['M3 3v10M13 3v10', 'M3 8h10', 'M5 6l-2 2l2 2M11 6l2 2l-2 2'],
  // Rim finishes: the face outline with a rounded or cut corner.
  'rim-fillet': ['M2.5 13.5v-7a4 4 0 0 1 4-4h7v11z'],
  'rim-chamfer': ['M2.5 13.5V6.5l4-4h7v11z'],
  // Label records: the datum feature triangle ▲ with its letter box, a dimension, a tolerance frame, a note.
  datum: ['M5 13.5h6L8 9.5z', 'M5.5 2.5h5v5h-5z'],
  size: ['M2.5 4v8M13.5 4v8', 'M2.5 8h11', 'M4.5 6.5L2.5 8l2 1.5M11.5 6.5l2 1.5l-2 1.5'],
  tolerance: ['M1.5 5h13v6h-13z', 'M6 5v6M10 5v6'],
  note: ['M3 2.5h7l3 3v8H3z', 'M5.5 7h5M5.5 9.5h5'],
};

export function hasIcon(id: string): boolean { return id in GLYPHS; }

export function CommandIcon({ id }: { id: string }) {
  const paths = GLYPHS[id];
  return paths ? <svg className="command-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false"
    fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
    {paths.map(d => <path key={d} d={d} />)}
  </svg> : null;
}
