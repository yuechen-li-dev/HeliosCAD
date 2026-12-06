import { Aetheris } from '@aetheris/cad';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * The real Aetheris runtime for Node tests: the SDK's .NET WebAssembly runtime, booted once per test file without a
 * browser (about a second). Kernel tests check what Helios sends and reads against the compiler itself, which is most
 * of what a browser test of the same flow checks, at a fraction of its cost. The AOT runtime is used when the SDK has
 * one (`npm run sdk:install:production`): builds are many times faster than on the interpreted development runtime.
 */
const sdk = new URL('../../node_modules/@aetheris/cad/dist/', import.meta.url);
export const kernelRuntime = existsSync(fileURLToPath(new URL('runtime-aot/_framework/dotnet.js', sdk))) ? 'aot' : 'interpreted';

let shared: Promise<Aetheris> | null = null;
export function kernel(): Promise<Aetheris> {
  return shared ??= Aetheris.create({ wasmUrl: new URL(kernelRuntime === 'aot' ? 'runtime-aot/' : 'runtime/', sdk).href });
}
