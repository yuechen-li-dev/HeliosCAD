// Monaco stores one EOL style per document; normalize before starting builds so
// opening or applying external edits cannot invalidate their source revision.
export function editorSource(source: string, style = source): string { return source.replace(/\r\n?|\n/g, style.includes('\r\n') ? '\r\n' : '\n'); }
