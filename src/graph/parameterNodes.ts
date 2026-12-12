import type { LanguageOutline } from '@aetheris/cad';

/** The parameters of a document: its named value declarations (`Static Thickness: Length = 8mm`). */
export function parameterNodes(outline: LanguageOutline | null) {
  return (outline?.nodes ?? []).filter(node => node.kind === 'Static' && !!node.value && !!node.name);
}
