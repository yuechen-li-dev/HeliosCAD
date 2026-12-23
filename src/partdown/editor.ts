import type * as Monaco from 'monaco-editor';
import { complete, keywords, lookup } from './partdown';

let registered = false;
/** Highlighting, completion, hover and go to definition for Partdown files. */
export function registerPartdown(monaco: typeof Monaco) {
  if (registered) return;
  registered = true;
  monaco.languages.register({ id: 'partdown' });
  monaco.languages.setMonarchTokensProvider('partdown', {
    keywords,
    tokenizer: { root: [[/\/\/.*$/, 'comment'], [/"(?:[^"\\]|\\.)*"?/, 'string'], [/\d+(?:\.\d+)?/, 'number'], [/[{}()[\]]/, '@brackets'],
      [/\.[a-z_]\w*/, 'field'], [/[a-z_]\w*(?=\s*\()/, 'construct'], [/[A-Za-z_]\w*/, { cases: { '@keywords': 'keyword', '@default': 'identifier' } }]] },
  });
  monaco.languages.setLanguageConfiguration('partdown', {
    comments: { lineComment: '//' }, brackets: [['{', '}'], ['(', ')'], ['[', ']']],
    autoClosingPairs: ['{}', '()', '[]', '""'].map(([open, close]) => ({ open, close, notIn: ['string', 'comment'] })),
  });
  const kinds = { face: monaco.languages.CompletionItemKind.Field, name: monaco.languages.CompletionItemKind.Variable, keyword: monaco.languages.CompletionItemKind.Keyword };
  monaco.languages.registerCompletionItemProvider('partdown', { triggerCharacters: ['.'], provideCompletionItems: (document, position) => {
    const word = document.getWordUntilPosition(position), range = new monaco.Range(position.lineNumber, word.startColumn, position.lineNumber, word.endColumn);
    return { suggestions: complete(document.getValue(), document.getOffsetAt(position)).map(s => ({ label: s.label, kind: kinds[s.kind], detail: s.detail, insertText: s.label, range })) };
  } });
  const range = (document: Monaco.editor.ITextModel, start: number, end: number) => monaco.Range.fromPositions(document.getPositionAt(start), document.getPositionAt(end));
  monaco.languages.registerHoverProvider('partdown', { provideHover: (document, position) => {
    const found = lookup(document.getValue(), document.getOffsetAt(position));
    return found && { range: range(document, found.from, found.to), contents: [{ value: '```\n' + `${found.name}: ${found.detail}` + '\n```' }] };
  } });
  monaco.languages.registerDefinitionProvider('partdown', { provideDefinition: (document, position) => {
    const found = lookup(document.getValue(), document.getOffsetAt(position));
    return found && { uri: document.uri, range: range(document, found.start, found.start + found.name.length) };
  } });
}
