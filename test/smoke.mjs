/**
 * Node smoke test of the parsing half: bundles `src/load.js` for Node and loads
 * small in-memory models through the same code the browser chunk runs. WebGL is
 * not involved; this covers manifest scanning, reference publishing, the URL
 * modifier, and each pure-JavaScript loader path.
 *
 *   node test/smoke.mjs
 */
import { build } from 'esbuild'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = resolve(tmpdir(), 'dsh-3d-viewer-smoke')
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

// Browser stand-ins for Node: Blob URLs become file URLs, fetch reads them, and an
// image element that never fires keeps ImageLoader from needing a real document.
const published = new Map()
let objectUrlSeq = 0
globalThis.Blob = class {
  constructor(parts) { this.__bytes = Buffer.concat(parts.map((part) => Buffer.from(part instanceof ArrayBuffer ? new Uint8Array(part) : part))) }
}
URL.createObjectURL = (blob) => {
  const path = resolve(outDir, `blob-${++objectUrlSeq}`)
  writeFileSync(path, blob.__bytes)
  const url = pathToFileURL(path).href
  published.set(url, path)
  return url
}
URL.revokeObjectURL = (url) => { published.delete(url) }
globalThis.ProgressEvent = class { constructor(type, init) { this.type = type; Object.assign(this, init) } }
globalThis.fetch = async (input) => {
  const url = typeof input === 'string' ? input : input.url ?? String(input)
  if (url.startsWith('file://')) return new Response(readFileSync(fileURLToPath(url)))
  throw new Error(`smoke: unsupported fetch ${url}`)
}
globalThis.document = {
  createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }),
  createElement: () => ({ addEventListener() {}, removeEventListener() {}, style: {} }),
}

const { loadModel, failure } = await import(bundle)
const { sessionFileOf, sessionFileAddress } = await import(resolve(root, 'src/shared/formats.js'))

/** Build a minimal glTF 2.0 GLB with one triangle whose buffer is embedded. */
function buildGlb({ externalBuffer = false } = {}) {
  const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])
  const bin = Buffer.from(positions.buffer)
  const json = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: undefined, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } }],
    buffers: [externalBuffer ? { uri: 'triangle.bin', byteLength: bin.length } : { byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.length, target: 34962 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
  }
  const jsonText = JSON.stringify(json)
  const jsonPadded = jsonText.padEnd(Math.ceil(jsonText.length / 4) * 4, ' ')
  const jsonBuf = Buffer.from(jsonPadded, 'utf8')
  const binPadded = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4, 0)])
  const header = Buffer.alloc(12)
  header.write('glTF', 0, 'ascii')
  header.writeUInt32LE(2, 4)
  const totalLength = externalBuffer ? 12 + 8 + jsonBuf.length : 12 + 8 + jsonBuf.length + 8 + binPadded.length
  header.writeUInt32LE(totalLength, 8)
  const jsonChunk = Buffer.alloc(8)
  jsonChunk.writeUInt32LE(jsonBuf.length, 0)
  jsonChunk.write('JSON', 4, 'ascii')
  const parts = [header, jsonChunk, jsonBuf]
  if (!externalBuffer) {
    const binChunk = Buffer.alloc(8)
    binChunk.writeUInt32LE(binPadded.length, 0)
    binChunk.write('BIN\0', 4, 'ascii')
    parts.push(binChunk, binPadded)
  }
  const bytes = Buffer.concat(parts)
  // Expose the raw bytes through a Blob-compatible object for the createObjectURL shim above.
  return { bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), bin, json }
}


const signal = () => new AbortController().signal
const noop = () => {}

// 1. Pure helpers through the public path: an unsupported suffix fails with a `parse` code.
await assert.rejects(
  () => loadModel({ data: new Uint8Array(8), path: 'x.unknown', sessionId: 's', readRelated: async () => ({ ok: false, error: {} }), addResource: noop, signal: signal() }),
  (error) => error.code === 'parse',
)

// 2. GLB with an embedded buffer loads without any related read.
{
  const glb = buildGlb()
  let reads = 0
  const model = await loadModel({
    data: new Uint8Array(glb.bytes), path: '/w/triangle.glb', sessionId: 's',
    readRelated: async () => { reads++; return { ok: false, error: { message: 'none' } } },
    addResource: noop, signal: signal(),
  })
  assert.equal(reads, 0)
  assert.equal(model.format, 'glb')
  assert.equal(model.missing.length, 0)
  let meshes = 0
  model.root.traverse((object) => { if (object.isMesh) meshes++ })
  assert.equal(meshes, 1)
  model.dispose()
}

// 3. `.gltf` naming an external `.bin`: the reference is read through the Host,
//    registered as a dependency, and served to FileLoader through the URL modifier.
{
  const glb = buildGlb({ externalBuffer: true })
  const jsonBytes = new TextEncoder().encode(JSON.stringify(glb.json))
  const requested = []
  const resources = []
  const model = await loadModel({
    data: jsonBytes, path: '/w/triangle.gltf', sessionId: 'session-1',
    readRelated: async (sessionId, path, baseFile) => {
      requested.push({ sessionId, path, baseFile })
      assert.equal(sessionId, 'session-1')
      assert.equal(baseFile, '/w/triangle.gltf')
      return { ok: true, value: { data: new Uint8Array(glb.bin), absolutePath: '/w/triangle.bin' } }
    },
    addResource: (address) => resources.push(address),
    signal: signal(),
  })
  assert.deepEqual(requested, [{ sessionId: 'session-1', path: 'triangle.bin', baseFile: '/w/triangle.gltf' }])
  // Absolute paths travel as an empty first segment, exactly as the workspace-path utility encodes them.
  assert.deepEqual(resources, [sessionFileAddress('session-1', '/w/triangle.bin')])
  assert.deepEqual(sessionFileOf(resources[0]), { sessionId: 'session-1', path: '/w/triangle.bin' })
  assert.equal(model.missing.length, 0)
  let mesh
  model.root.traverse((object) => { if (object.isMesh && mesh === undefined) mesh = object })
  assert.ok(mesh, 'the external buffer produced a mesh')
  assert.equal(mesh.geometry.attributes.position.count, 3)
  model.dispose()
}

// 4. OBJ with an `mtllib` whose texture is unreadable: the model still loads and the
//    missing texture is reported, while the material library is registered.
{
  const obj = 'mtllib scene.mtl\no Cube\nusemtl Red\nv 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'
  const mtl = 'newmtl Red\nKd 1 0 0\nmap_Kd -s 1 1 1 textures/diffuse.png\nbump -bm 1 normal.png\n'
  const resources = []
  const model = await loadModel({
    data: new TextEncoder().encode(obj), path: '/w/scene.obj', sessionId: 's',
    readRelated: async (_session, path) => path === 'scene.mtl'
      ? { ok: true, value: { data: new TextEncoder().encode(mtl), absolutePath: '/w/scene.mtl' } }
      : { ok: false, error: { message: 'missing' } },
    addResource: (address) => resources.push(address),
    signal: signal(),
  })
  assert.ok(resources.includes(sessionFileAddress('s', '/w/scene.mtl')))
  assert.ok(model.missing.includes('textures/diffuse.png'), 'texture reference is reported missing')
  assert.ok(model.missing.some((name) => name.endsWith('normal.png')), 'bump reference is reported missing')
  assert.equal(model.root.children.length, 1)
  model.dispose()
}

// 5. Binary STL becomes a mesh and a faceless ASCII PLY a point cloud, both with the viewer's default material.
{
  const stl = Buffer.alloc(84 + 50)
  stl.writeUInt32LE(1, 80)
  const normalsAndVertices = new Float32Array([0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0])
  stl.fill(normalsAndVertices, 84)
  const ply = 'ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n1 0 0\n0 1 0\n'
  for (const [path, data] of [['/w/part.stl', stl], ['/w/cloud.ply', new TextEncoder().encode(ply)]]) {
    const model = await loadModel({ data: new Uint8Array(data), path, sessionId: 's', readRelated: async () => ({ ok: false, error: {} }), addResource: noop, signal: signal() })
    // STL always yields triangles; a PLY without faces is a point cloud.
    assert.ok(path.endsWith('.stl') ? model.root.isMesh : model.root.isPoints, `${path} is a ${path.endsWith('.stl') ? 'mesh' : 'point cloud'}`)
    assert.ok(model.root.material.userData.viewerDefault)
    model.dispose()
  }
}

// 6. KTX2 is refused up front with its own code; an invalid VOX reports a parse failure.
{
  const ktx2 = JSON.stringify({ asset: { version: '2.0' }, extensionsUsed: ['KHR_texture_basisu'], buffers: [{ byteLength: 4 }] })
  await assert.rejects(
    () => loadModel({ data: new TextEncoder().encode(ktx2), path: '/w/a.gltf', sessionId: 's', readRelated: async () => ({ ok: false, error: {} }), addResource: noop, signal: signal() }),
    (error) => error.code === 'ktx2',
  )
  await assert.rejects(
    () => loadModel({ data: new Uint8Array(16), path: '/w/a.vox', sessionId: 's', readRelated: async () => ({ ok: false, error: {} }), addResource: noop, signal: signal() }),
    (error) => error.code === 'parse',
  )
}

// 7. The embedded Draco decoder library: the wrapper declares the module factory and the wasm is well formed.
{
  assert.equal(typeof failure, 'function')
  const wrapper = readFileSync(resolve(root, 'src/vendor/draco_wasm_wrapper.txt'), 'utf8')
  assert.ok(wrapper.includes('DracoDecoderModule'))
  const bytes = readFileSync(resolve(root, 'src/vendor/draco_decoder.wasm'))
  assert.equal(bytes.subarray(0, 4).toString('ascii'), '\0asm')
}

console.log('smoke: all assertions passed')
