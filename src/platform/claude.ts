import { claudeEdition } from './target';

/**
 * The claude.ai artifact runtime, for the Claude edition only. `window.claude.use(name)` resolves a
 * capability's namespace, or null when this view cannot run it (not served, not granted, signed
 * out). Every feature built on it is optional: the page works without it and lights up when it resolves.
 */
interface ClaudeRuntime { use(name: string): Promise<unknown> }
declare global { interface Window { claude?: ClaudeRuntime } }

export interface SampleTool {
  name: string;
  description: string;
  inputSchema?: { type: 'object'; properties?: Record<string, unknown>; required?: string[] };
  execute(input: Record<string, unknown>, context: { signal: AbortSignal }): unknown;
}
export interface SampleOptions {
  onText?(update: { text: string; delta: string }): void;
  signal?: AbortSignal;
  tools?: SampleTool[];
  modelTier?: 'default' | 'complex' | 'quick';
  cache?: false;
}
export interface SampleResult { text: string; truncated: boolean; modelTierApplied: string; model?: string }
/** What `sample()` rejects with: a plain object, not an Error. */
export interface SampleError { code: string; message: string; text?: string }
export interface Sample {
  (input: string | { role: 'user' | 'assistant'; content: string }[], options?: SampleOptions): Promise<SampleResult>;
  limits(): Promise<{ maxInputBytes?: number; tools?: { maxCount: number }; modelTiers?: string[] }>;
}

export interface DocumentSnapshot { id: string; exists: boolean; data(): Record<string, unknown> | undefined }
export interface DocumentRef {
  get(): Promise<DocumentSnapshot>;
  set(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
}
export interface Query {
  where(field: string, op: string, value: unknown): Query;
  orderBy(field: string, direction?: 'asc' | 'desc'): Query;
  limit(n: number): Query;
  get(): Promise<{ docs: DocumentSnapshot[] }>;
}
export interface CollectionRef extends Query { doc(id: string): DocumentRef }
export interface Database { collection(path: string): CollectionRef; doc(path: string): DocumentRef }
export interface ClaudeUser { id(): Promise<string> }

const cache = new Map<string, Promise<unknown>>();
/** The capability's namespace, or null outside the Claude edition or when this view cannot run it. */
export function capability<T>(name: 'sample' | 'db' | 'user' | 'downloads'): Promise<T | null> {
  if (!claudeEdition || typeof window === 'undefined' || !window.claude?.use) return Promise.resolve(null);
  if (!cache.has(name)) cache.set(name, window.claude.use(name).catch(() => null));
  return cache.get(name)! as Promise<T | null>;
}

export const isSampleError = (value: unknown): value is SampleError =>
  !!value && typeof value === 'object' && typeof (value as SampleError).code === 'string' && typeof (value as SampleError).message === 'string';
