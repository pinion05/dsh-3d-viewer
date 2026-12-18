/**
 * Load every file under `samples/` through the browser chunk's own `loadModel`
 * to confirm each sample is well formed for the viewer (format, side files,
 * decoders). Run with `node test/samples.mjs`.
 */
import { build } from 'esbuild'
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import { Worker as ThreadWorker } from 'node:worker_threads'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const samples = resolve(root, 'samples')
const outDir = resolve(tmpdir(), 'dsh-3d-viewer-samples')
mkdirSync(outDir, { recursive: true })
const bundle = resolve(outDir, 'load.mjs')

await build({
  entryPoints: [resolve(root, 'src/load.js')],
  outfile: bundle,
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'node22',
  loader: { '.txt': 'text', '.wasm': 'dataurl' },
  logLevel: 'error',
  banner: { js: 'globalThis.self ??= globalThis;' },
})

// Browser stand-ins (same shape as test/smoke.mjs): Blob URLs become file URLs,
// fetch reads them, and an image element that fires `load` when `src` is set
// lets the glTF loader's texture promises settle without a real decoder.
let objectUrlSeq = 0
globalThis.Blob = class {
  constructor(parts) { this.__bytes = Buffer.concat(parts.map((part) => Buffer.from(part instanceof ArrayBuffer ? new Uint8Array(part) : part))) }
}
// Browser blob URLs start with `blob:`, which three's URL resolver passes through untouched; keep that shape.
const blobPaths = new Map()
URL.createObjectURL = (blob) => {
  const path = resolve(outDir, `blob-${++objectUrlSeq}`)
  writeFileSync(path, blob.__bytes)
  const url = `blob:${pathToFileURL(path).href}`
  blobPaths.set(url, path)
  return url
}
URL.revokeObjectURL = (url) => { blobPaths.delete(url) }
globalThis.ProgressEvent = class { constructor(type, init) { this.type = type; Object.assign(this, init) } }
globalThis.fetch = async (input) => {
  const url = typeof input === 'string' ? input : input.url ?? String(input)
  if (url.startsWith('blob:') && blobPaths.has(url)) return new Response(readFileSync(blobPaths.get(url)))
  if (url.startsWith('file://')) return new Response(readFileSync(fileURLToPath(url)))
  throw new Error(`samples: unsupported fetch ${url}`)
}
const fakeImage = () => {
  const listeners = new Map()
  const image = {
    style: {},
    width: 64,
    height: 64,
    addEventListener(type, fn) { listeners.set(type, [...(listeners.get(type) ?? []), fn]) },
    removeEventListener() {},
  }
  Object.defineProperty(image, 'src', {
    get: () => image._src,
    set(url) {
      image._src = url
      queueMicrotask(() => { for (const fn of listeners.get('load') ?? []) fn({ target: image }) })
    },
  })
  return image
}
globalThis.document = {
  createElementNS: (_ns, name) => fakeImage(name),
  createElement: (name) => fakeImage(name),
}
globalThis.createImageBitmap = async () => ({ width: 64, height: 64, close() {} })
// three's Draco and Meshopt decoders run in Blob workers; execute that source in a worker thread.
globalThis.Worker = class {
  constructor(url) {
    const source = readFileSync(blobPaths.get(url) ?? fileURLToPath(url.replace(/^blob:/, '')), 'utf8')
    const boot = "const { parentPort } = require('node:worker_threads'); globalThis.self = globalThis; globalThis.postMessage = (m) => parentPort.postMessage(m); parentPort.on('message', (d) => onmessage({ data: d }));\n"
    this._thread = new ThreadWorker(boot + source, { eval: true })
    this._thread.on('message', (data) => this.onmessage?.({ data }))
    this._thread.on('error', (error) => this.onmessage?.({ data: { type: 'error', error: error.message } }))
  }
  postMessage(message) { this._thread.postMessage(message) }
  terminate() { return this._thread.terminate() }
}

const { loadModel } = await import(bundle)
const EXTENSIONS = new Set(['glb', 'gltf', 'obj', 'stl', 'ply', 'fbx', 'dae', '3mf', 'vox', 'pcd', 'xyz', '3ds'])

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) yield* walk(path)
    else yield path
  }
}

if (!existsSync(resolve(samples, 'khronos'))) console.log('note: samples/khronos is absent — run `npm run samples` to also load the Khronos models')
let failures = 0
for (const path of walk(samples)) {
  const ext = path.split('.').pop().toLowerCase()
  if (!EXTENSIONS.has(ext)) continue
  const relativePath = relative(samples, path)
  const sessionId = 'samples'
  const reads = []
  try {
    const model = await loadModel({
      data: new Uint8Array(readFileSync(path)),
      path,
      sessionId,
      readRelated: async (id, target, baseFile) => {
        reads.push(target)
        const base = dirname(baseFile)
        const resolved = resolve(base, target)
        try {
          if (!statSync(resolved).isFile()) throw new Error('not a file')
        } catch {
          return { ok: false, error: { code: 'workspace-file/not-found', message: `missing ${target}` } }
        }
        return { ok: true, value: { data: new Uint8Array(readFileSync(resolved)), absolutePath: resolved } }
      },
      addResource: () => {},
      signal: new AbortController().signal,
    })
    let meshes = 0, points = 0, vertices = 0
    model.root.traverse((object) => {
      if (object.isMesh) { meshes++; vertices += object.geometry.attributes.position.count }
      if (object.isPoints) { points++; vertices += object.geometry.attributes.position.count }
    })
    const missing = model.missing.length ? ` missing=${JSON.stringify(model.missing)}` : ''
    console.log(`ok    ${relativePath.padEnd(44)} meshes=${meshes} points=${points} vertices=${vertices} animations=${model.animations.length} sideReads=${reads.length}${missing}`)
    if (model.missing.length > 0 && ext !== 'obj') failures++
    model.dispose()
  } catch (error) {
    failures++
    console.log(`FAIL  ${relativePath.padEnd(44)} ${error.code ?? ''} ${error.message}`)
    console.log((error.cause?.stack ?? error.stack ?? '').split('\n').slice(0, 6).join('\n'))
    if (error.cause?.cause?.stack) console.log(error.cause.cause.stack.split('\n').slice(0, 6).join('\n'))
  }
}
console.log(failures === 0 ? 'samples: every sample loads' : `samples: ${failures} failed`)
process.exit(failures === 0 ? 0 : 1)
