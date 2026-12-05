// Bundles native/js/main.js into native/dist/wtk-native.js (one ES module for wtk-fb).
//   node native/js/build.mjs
import { build } from 'esbuild'
import { fileURLToPath } from 'url'
import path from 'path'

const here = path.dirname(fileURLToPath(import.meta.url))
await build({
  entryPoints: [path.join(here, 'main.js')],
  outfile: path.join(here, '../dist/wtk-native.js'),
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  // the browser-only dynamic imports in core/index.js stay as they are (never called here)
  external: ['qjs:std', 'qjs:os', 'wtk:fb', '/src/resource/config.js', '/src/js/*'],
  alias: {
    storejs: path.join(here, 'stubs/storejs.js'),
    gsap: path.join(here, 'stubs/empty.js'),
    'stacktrace-js': path.join(here, 'stubs/empty.js'),
  },
  loader: { '.json': 'json' },
  resolveExtensions: ['.ts', '.js', '.json'],
  logLevel: 'warning',
})
console.log('built native/dist/wtk-native.js')
