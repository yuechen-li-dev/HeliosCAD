import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Helios as a claude.ai artifact (`npm run build:artifact`, which also swaps in the trimmed
 * runtime and writes the publish manifest). With HELIOS_EDITION=claude it builds Helios Nightly, the
 * Claude edition: the AI Author on the viewer's own Claude, and checkpoints kept with the artifact.
 * The page is one fixed document in a sandboxed frame:
 * asset paths are relative, public files are addressed from the page, the WASM runtime sits next
 * to it, and src/platform/target.ts switches on hash routes, viewer-prompted saves and no cloud UI.
 */
export default mergeConfig(base, defineConfig({
  base: './',
  plugins: [{
    // Public files (previews, branding, models) are addressed from the site root in source.
    name: 'helios-artifact-public-paths',
    transform(code, id) {
      if (!/\/src\/.*\.tsx?$/.test(id)) return;
      const next = code.replace(/(['"`])\/(previews|branding|models)\//g, '$1./$2/');
      return next === code ? undefined : { code: next, map: null };
    },
  }, {
    // Telos fetches its WGSL from `new URL('./shaders/x.wgsl', import.meta.url)`. In the artifact
    // frame that fetch fails: Vite inlines the small shaders as data: URLs, which the frame may not
    // fetch, and .wgsl is not a type the artifact serves. Bundle every shader as a string instead.
    name: 'helios-artifact-inline-telos-shaders',
    enforce: 'pre',
    transform(code, id) {
      if (!/three-telos[\\/](dist|src)[\\/]shaderSources\.[jt]s$/.test(id.split('?')[0])) return;
      const next = code.replace(/loadShader\(new URL\((['"])\.\/shaders\/([\w-]+\.wgsl)\1, import\.meta\.url\)\)/g,
        (_, _q, file: string) => `Promise.resolve(${JSON.stringify(readFileSync(join(dirname(id.split('?')[0]), 'shaders', file), 'utf8'))})`);
      if (/new URL\([^)]*\.wgsl/.test(next)) throw new Error(`${id}: a Telos shader URL was not inlined`);
      return next === code ? undefined : { code: next, map: null };
    },
  }, {
    name: 'helios-artifact-target',
    config: () => ({ define: {
      __AETHERIS_RUNTIME_BASE__: JSON.stringify('./aetheris-runtime/'),
      __AETHERIS_WORKER_RUNTIME_BASE__: JSON.stringify('./aetheris-runtime/'),
      'import.meta.env.VITE_HELIOS_TARGET': JSON.stringify('artifact'),
      'import.meta.env.VITE_HELIOS_EDITION': JSON.stringify(process.env.HELIOS_EDITION ?? ''),
      'import.meta.env.VITE_HELIOS_BUILD_STAMP': JSON.stringify(process.env.HELIOS_BUILD_STAMP ?? ''),
    } }),
  }],
  build: { outDir: `artifacts/local/${process.env.HELIOS_EDITION === 'claude' ? 'helios-nightly' : 'helios-artifact'}/build`, emptyOutDir: true, sourcemap: false },
}));
