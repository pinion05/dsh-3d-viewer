/**
 * Build the two browser artifacts of this package with esbuild:
 *   client.js      — the entry registered by the module loader (thin: metadata + gate)
 *   client.3d.js   — the lazy package-local chunk (three.js, loaders, document body)
 *
 * Both use the registration form the DSH module system accepts: a factory that
 * receives the package's module-table `require` and returns CommonJS exports.
 * React stays external and comes from the module table (`react`, `react/jsx-runtime`).
 */
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = dirname(fileURLToPath(import.meta.url))
const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
const id = pkg.name

// Decoder bytes travel inside the chunk, so a Draco-compressed glTF needs no download.
const draco = resolve(root, 'node_modules/three/examples/jsm/libs/draco')
mkdirSync(resolve(root, 'src/vendor'), { recursive: true })
copyFileSync(resolve(draco, 'draco_wasm_wrapper.js'), resolve(root, 'src/vendor/draco_wasm_wrapper.txt'))
copyFileSync(resolve(draco, 'draco_decoder.wasm'), resolve(root, 'src/vendor/draco_decoder.wasm'))

const shared = {
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['chrome110', 'firefox110', 'safari16'],
  jsx: 'automatic',
  jsxImportSource: 'react',
  external: ['react', 'react/jsx-runtime', 'react-dom'],
  // 'dataurl', not 'binary': esbuild's binary loader emits Uint8Array.fromBase64, which only the newest browsers define.
  loader: { '.txt': 'text', '.wasm': 'dataurl' },
  // three's DRACOLoader resolves its default decoder paths from import.meta.url, which a CJS
  // factory has no value for; the viewer overrides those paths with embedded decoders, so any
  // absolute base keeps the module-level `new URL(...)` calls from throwing.
  define: { 'import.meta.url': JSON.stringify('https://dsh.invalid/') },
  minify: true,
  legalComments: 'inline',
  logLevel: 'info',
  banner: {
    js: `window.__ModuleLoader__.load({id:${JSON.stringify(id)},factory(require){"use strict";var module={exports:{}};var exports=module.exports;const __require=require;`,
  },
  footer: { js: 'return module.exports;}});' },
}

const chunk = {
  ...shared,
  banner: {
    js: `window.__ModuleLoader__.load({id:${JSON.stringify(id)},chunk:"client.3d.js",factory(require){"use strict";var module={exports:{}};var exports=module.exports;const __require=require;`,
  },
}

await build({ ...shared, entryPoints: [resolve(root, 'src/entry.js')], outfile: resolve(root, 'client.js') })
await build({ ...chunk, entryPoints: [resolve(root, 'src/chunk.js')], outfile: resolve(root, 'client.3d.js') })

for (const file of ['client.js', 'client.3d.js']) {
  const source = readFileSync(resolve(root, file), 'utf8')
  if (!source.startsWith('window.__ModuleLoader__.load({')) throw new Error(`${file} is not a module-loader registration`)
}
console.log('built client.js (entry) and client.3d.js (lazy chunk)')
