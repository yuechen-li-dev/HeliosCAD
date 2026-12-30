import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { displayKind } from '../inspector/displayKind';
import type { ModelTree as SdkModelTree, ModelTreeNode } from '@aetheris/cad';

interface Props {
  tree: SdkModelTree | null;
  selectedId: string | null;
  onSelect(id: string): void;
}

export function ModelTree({ tree, selectedId, onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState('');
  const nodes = useMemo(() => new Map(tree?.nodes.map(node => [node.id, node]) ?? []), [tree]);
  const kinds = useMemo(() => [...new Set(tree?.nodes.map(node => node.kind) ?? [])].sort((left, right) => left.localeCompare(right)), [tree]);
  const selectedKind = kinds.includes(kind) ? kind : '';
  const visible = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized && !selectedKind) return null;

    const matches = new Set(tree?.nodes
      .filter(node => (!normalized || `${node.name} ${node.kind}`.toLowerCase().includes(normalized)) && (!selectedKind || node.kind === selectedKind))
      .map(node => node.id));
    for (const id of [...matches]) {
      let parentId = nodes.get(id)?.parentId;
      while (parentId) {
        matches.add(parentId);
        parentId = nodes.get(parentId)?.parentId;
      }
    }
    return matches;
  }, [nodes, query, selectedKind, tree]);

  const [closed, setClosed] = useState<Set<string>>(() => new Set());
  const rows = useMemo(() => {
    const list: { node: ModelTreeNode; depth: number }[] = [];
    function add(id: string, depth: number) {
      const node = nodes.get(id);
      if (!node || (visible && !visible.has(id))) return;
      list.push({ node, depth });
      if (!closed.has(id)) for (const child of node.children) add(child, depth + 1);
    }
    if (tree) add(tree.rootId, 0);
    return list;
  }, [tree, nodes, visible, closed]);
  const toggle = (id: string, open: boolean) => setClosed(previous => {
    const next = new Set(previous);
    if (open) next.delete(id); else next.add(id);
    return next;
  });

  // Match the fixed row height in helios.css. Keep the scrollbar at full
  // length while rendering a buffer on either side of the visible rows.
  const height = 28, buffer = 12;
  const scroll = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [page, setPage] = useState(16);
  useLayoutEffect(() => {
    const element = scroll.current!;
    const size = () => setPage(Math.max(1, Math.ceil(element.clientHeight / height)));
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(size);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const start = Math.max(0, Math.min(rows.length - page, top) - buffer);
  const end = Math.min(rows.length, start + page + 2 * buffer);
  const focus = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (focus.current !== null) {
      scroll.current?.querySelector<HTMLElement>(`[data-row="${focus.current}"]`)?.focus();
      focus.current = null;
    }
  });
  useLayoutEffect(() => {
    const element = scroll.current!;
    const index = selectedId ? rows.findIndex(row => row.node.id === selectedId) : -1;
    if (index >= 0 && (index * height < element.scrollTop || (index + 1) * height > element.scrollTop + element.clientHeight))
      element.scrollTop = Math.max(0, index - Math.floor(page / 2)) * height;
    setTop(Math.floor(element.scrollTop / height));
  }, [selectedId, rows, page]);

  return <section className="panel model-browser" aria-label="Model browser">
    <div className="panel-heading"><span>Model</span><span className="panel-meta">{tree?.nodes.length ?? 0}</span></div>
    <div className="tree-filters">
      <div className="tree-search"><span>⌕</span><input aria-label="Filter model" value={query} onChange={event => setQuery(event.target.value)} placeholder="Filter model" /></div>
      <select aria-label="Filter model by kind" value={selectedKind} onChange={event => setKind(event.target.value)}>
        <option value="">All</option>
        {kinds.map(option => <option key={option} value={option}>{option}</option>)}
      </select>
    </div>
    <div ref={scroll} className="tree-scroll" role="tree" aria-label="Compiled model hierarchy"
      onScroll={event => setTop(Math.floor(event.currentTarget.scrollTop / height))}>
      {!tree ? <div className="empty-state">No model loaded</div> :
        <div style={{ paddingTop: start * height, paddingBottom: (rows.length - end) * height }}>
          {rows.slice(start, end).map(({ node, depth }, i) => {
            const index = start + i, open = !closed.has(node.id), branch = !!node.children.length;
            return <div key={node.id} role="treeitem" tabIndex={0} aria-level={depth + 1}
              aria-selected={selectedId === node.id} aria-expanded={branch ? open : undefined}
              className={`tree-row ${selectedId === node.id ? 'selected' : ''}`}
              style={{ paddingLeft: 10 + depth * 14 }} data-entity-id={node.id} data-row={index}
              onClick={() => onSelect(node.id)} onKeyDown={event => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(node.id); }
                if (branch && (event.key === 'ArrowRight' || event.key === 'ArrowLeft')) toggle(node.id, event.key === 'ArrowRight');
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                  event.preventDefault();
                  const next = index + (event.key === 'ArrowDown' ? 1 : -1);
                  if (next < 0 || next >= rows.length) return;
                  const row = scroll.current?.querySelector<HTMLElement>(`[data-row="${next}"]`);
                  if (row) row.focus();
                  else {
                    focus.current = next;
                    scroll.current!.scrollTop = next * height;
                    setTop(next);
                  }
                }
              }}>
              <button className="disclosure" aria-label={`${open ? 'Collapse' : 'Expand'} ${node.name}`}
                disabled={!branch} onClick={event => { event.stopPropagation(); toggle(node.id, !open); }}>
                {branch ? (open ? '⌄' : '›') : '·'}
              </button>
              <span className={`kind-icon kind-${node.kind.toLowerCase()}`}>{kindGlyph(node.kind)}</span>
              <span className="tree-name">{node.name}</span>
              <span className="tree-kind" title={node.kind}>{displayKind(node.kind)}</span>
            </div>;
          })}
        </div>}
    </div>
  </section>;
}

function kindGlyph(kind: string) {
  const normalized = kind.toLowerCase();
  if (normalized.includes('assembly')) return '◇';
  if (normalized.includes('hole')) return '⊙';
  if (normalized.includes('model') || normalized.includes('part')) return '◆';
  return '▧';
}
