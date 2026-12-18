/**
 * Turn complete file bytes into a three.js scene graph.
 *
 * External resources (glTF buffers and images, OBJ material libraries and their
 * textures, FBX and Collada textures) are read through the Host before parsing and
 * published as Blob URLs; the `LoadingManager` URL modifier maps the loaders'
 * `dsh3d:<relative>` requests onto them synchronously. Draco and Meshopt decoding
 * run from bytes embedded in this chunk, so no decoder download is needed.
 */
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js'
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js'
import { VOXLoader } from 'three/examples/jsm/loaders/VOXLoader.js'
import { PCDLoader } from 'three/examples/jsm/loaders/PCDLoader.js'
import { XYZLoader } from 'three/examples/jsm/loaders/XYZLoader.js'
import { TDSLoader } from 'three/examples/jsm/loaders/TDSLoader.js'
import dracoWrapperSource from './vendor/draco_wasm_wrapper.txt'
import dracoWasmDataUrl from './vendor/draco_decoder.wasm'
import { VIRTUAL, baseNameOf, sessionFileAddress, suffixOf } from './shared/formats.js'

/** A transparent 2×2 PNG published in place of a texture the Host could not read. */
const PLACEHOLDER_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAC0lEQVR4nGNgQAcAABIAAXfx+gAAAAAASUVORK5CYII='

/** Suffixes that name an image, so an unreadable one may be replaced by a placeholder. */
const IMAGE_NAME = /\.(?:png|jpe?g|tga|bmp|webp|gif|dds|tiff?|hdr|exr|ktx2)$/i

/** Candidates for the heuristic texture scan of formats without a readable manifest. */
const IMAGE_IN_BYTES = /[A-Za-z0-9_][A-Za-z0-9_.\-/\\]{0,180}?\.(?:png|jpe?g|tga|bmp|webp|gif|dds|tiff?|hdr|exr)\b/gi

/** Texture keywords of an MTL file; their last tokens are the image path. */
const MTL_TEXTURE_LINE = /^\s*(?:map_Ka|map_Kd|map_Ks|map_Ns|map_Ke|map_d|map_bump|map_refl|map_Pr|map_Pm|map_Ps|bump|refl|norm|disp)\s+(.+)$/gm

/** Option switches an MTL texture line may carry before the path, with their argument counts. */
const MTL_OPTIONS = new Map([
  ['-clamp', 1], ['-blendu', 1], ['-blendv', 1], ['-boost', 1], ['-texres', 1], ['-bm', 1], ['-imfchan', 1],
  ['-type', 1], ['-mm', 2], ['-s', 3], ['-o', 3], ['-t', 3],
])

/** Readable text formats that are parsed from a string. */
const TEXT_FORMATS = new Set(['obj', 'dae', 'xyz', 'gltf'])

/** Formats whose texture names can only be guessed from their bytes. */
const SCANNED_FORMATS = new Set(['fbx', 'dae', '3ds', 'obj'])

const MAX_SCANNED_REFERENCES = 64

function abortError() {
  const error = new Error('aborted')
  error.code = 'aborted'
  return error
}

/** A failure that carries a machine-readable code for localized copy. */
export function failure(code, message, cause) {
  const error = new Error(message ?? code, cause ? { cause } : undefined)
  error.code = code
  return error
}

function toArrayBuffer(data) {
  if (data instanceof ArrayBuffer) return data
  if (ArrayBuffer.isView(data)) {
    return data.byteOffset === 0 && data.byteLength === data.buffer.byteLength
      ? data.buffer
      : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  }
  return data
}

function decodeUtf8(buffer) {
  return new TextDecoder('utf-8').decode(buffer)
}

function base64Bytes(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/** Blob URL shared by every placeholder texture of this page. */
let placeholderUrl
function placeholderTexture() {
  if (placeholderUrl === undefined) placeholderUrl = URL.createObjectURL(new Blob([base64Bytes(PLACEHOLDER_PNG)], { type: 'image/png' }))
  return placeholderUrl
}

/** Key under which a referenced path is stored: NFC, forward slashes, no leading "./". */
function normalizeKey(value) {
  return value.normalize('NFC').replaceAll('\\', '/').replace(/^(?:\.\/)+/, '')
}

/** Decode a glTF or GLB manifest without the loader; undefined when the bytes are not glTF. */
function gltfManifest(format, buffer) {
  try {
    if (format === 'gltf') return JSON.parse(decodeUtf8(buffer))
    const view = new DataView(buffer)
    if (buffer.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) return undefined
    const length = view.getUint32(12, true)
    const type = view.getUint32(16, true)
    if (type !== 0x4e4f534a || 20 + length > buffer.byteLength) return undefined
    return JSON.parse(decodeUtf8(new Uint8Array(buffer, 20, length)))
  } catch {
    return undefined
  }
}

/** External URIs of a glTF manifest: buffers and images that are not data URIs. */
function gltfReferences(manifest) {
  const references = new Set()
  for (const buffer of manifest.buffers ?? []) {
    if (typeof buffer.uri === 'string' && !/^data:/i.test(buffer.uri)) references.add(buffer.uri)
  }
  for (const image of manifest.images ?? []) {
    if (typeof image.uri === 'string' && !/^data:/i.test(image.uri)) references.add(image.uri)
  }
  return references
}

/** Image paths an MTL file names, after its option switches. */
function mtlTextureReferences(text) {
  const references = new Set()
  for (const match of text.matchAll(MTL_TEXTURE_LINE)) {
    const tokens = match[1].trim().split(/\s+/)
    let index = 0
    while (index < tokens.length && tokens[index].startsWith('-')) {
      index += 1 + (MTL_OPTIONS.get(tokens[index]) ?? 0)
    }
    const path = tokens.slice(index).join(' ')
    if (path !== '' && !/^[a-z][a-z\d+.-]*:/i.test(path)) references.add(path)
  }
  return references
}

/** Material library names an OBJ file declares with `mtllib`. */
function objMaterialLibraries(text) {
  const names = []
  for (const match of text.matchAll(/^mtllib\s+(.+)$/gm)) {
    for (const name of match[1].trim().split(/\s+/)) if (name !== '') names.push(name)
  }
  return names
}

/** Image-looking paths in a binary file, best effort, for formats without a manifest. */
function scannedReferences(buffer) {
  const references = new Set()
  const text = new TextDecoder('latin1').decode(buffer)
  for (const match of text.matchAll(IMAGE_IN_BYTES)) {
    const name = normalizeKey(match[0]).replace(/^\/+/, '')
    if (name !== '' && !references.has(name)) {
      references.add(name)
      if (references.size >= MAX_SCANNED_REFERENCES) break
    }
  }
  return references
}

/** A Draco loader whose decoder ships inside this chunk instead of a download. */
function createDracoLoader(manager) {
  const loader = new DRACOLoader(manager)
  let wasm
  loader._loadLibrary = (_url, responseType) => {
    if (responseType === 'arraybuffer') {
      wasm ??= base64Bytes(dracoWasmDataUrl.slice(dracoWasmDataUrl.indexOf(',') + 1))
      return Promise.resolve(wasm.buffer)
    }
    return Promise.resolve(dracoWrapperSource)
  }
  return loader
}

/** Map loader errors of a glTF parse onto viewer error codes. */
function gltfFailure(error) {
  const message = String(error?.message ?? error)
  if (/KTX2/i.test(message)) return failure('ktx2', message, error)
  if (/draco/i.test(message)) return failure('draco', message, error)
  return failure('parse', message, error)
}

/** Parse per format; `path` is the virtual base every relative reference resolves against. */
async function parseFormat({ format, buffer, text, manager, materialCreator }) {
  const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 16))
  await nextFrame()
  switch (format) {
    case 'glb':
    case 'gltf': {
      const loader = new GLTFLoader(manager)
      const draco = createDracoLoader(manager)
      loader.setDRACOLoader(draco)
      loader.setMeshoptDecoder(MeshoptDecoder)
      try {
        const gltf = await new Promise((resolve, reject) => {
          loader.parse(buffer, VIRTUAL, resolve, reject)
        })
        return { root: gltf.scene ?? gltf.scenes?.[0], animations: gltf.animations ?? [] }
      } catch (error) {
        throw gltfFailure(error)
      } finally {
        draco.dispose()
      }
    }
    case 'obj': {
      const loader = new OBJLoader(manager)
      if (materialCreator) loader.setMaterials(materialCreator)
      return { root: loader.parse(text) }
    }
    case 'stl':
      return geometryModel(new STLLoader(manager).parse(buffer))
    case 'ply': {
      const geometry = new PLYLoader(manager).parse(buffer)
      return geometry.index === null ? pointsModel(geometry) : geometryModel(geometry)
    }
    case 'fbx': {
      const group = new FBXLoader(manager).parse(buffer, VIRTUAL)
      return { root: group, animations: group.animations ?? [] }
    }
    case 'dae': {
      const collada = new ColladaLoader(manager).parse(text, VIRTUAL)
      return { root: collada.scene, animations: collada.scene.animations ?? [] }
    }
    case '3mf':
      return { root: new ThreeMFLoader(manager).parse(buffer) }
    case 'vox': {
      const vox = new VOXLoader(manager).parse(buffer)
      const root = vox?.scene ?? vox
      if (!root?.isObject3D) throw failure('parse', 'THREE.VOXLoader: Invalid VOX file.')
      return { root }
    }
    case 'pcd':
      return { root: new PCDLoader(manager).parse(buffer) }
    case 'xyz':
      return pointsModel(new XYZLoader(manager).parse(text))
    case '3ds':
      return { root: new TDSLoader(manager).parse(buffer, VIRTUAL) }
    default:
      throw failure('parse', `Unsupported format "${format}"`)
  }
}

/** A bare geometry (STL, PLY) becomes a mesh with a theme-adopting standard material. */
function geometryModel(geometry) {
  if (!geometry?.attributes?.position || geometry.attributes.position.count === 0) throw failure('empty')
  if (!geometry.attributes.normal) geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  const material = new THREE.MeshStandardMaterial({
    color: 0x8e969f,
    metalness: 0.05,
    roughness: 0.8,
    side: THREE.DoubleSide,
    vertexColors: geometry.attributes.color !== undefined,
  })
  material.userData.viewerDefault = true
  return { root: new THREE.Mesh(geometry, material) }
}

/**
 * Promote effectively opaque materials out of the transparent pass.
 *
 * Sketchfab and a few other exporters declare every material `alphaMode: BLEND`; three.js then
 * draws whole objects without depth writes, so surfaces show through each other. A BLEND material
 * whose pixels are opaque (fully transparent pixels are texture seams, under 1%) is made opaque
 * again; anything genuinely transparent keeps its blending.
 * @param root - the parsed model.
 */
export function solidifyOpaqueMaterials(root) {
  const seen = new Set()
  root.traverse((object) => {
    const list = Array.isArray(object.material) ? object.material : object.material === undefined || object.material === null ? [] : [object.material]
    for (const material of list) {
      if (seen.has(material) || !material.transparent || (material.alphaTest ?? 0) > 0 || material.opacity < 1) continue
      seen.add(material)
      if (material.map !== undefined && material.map !== null && !textureMostlyOpaque(material.map)) continue
      material.transparent = false
      material.depthWrite = true
      material.userData.viewerSolidified = true
    }
  })
}

/** Whether fewer than 1% of a texture's texels are fully transparent, sampled through a small canvas. */
function textureMostlyOpaque(texture) {
  const image = texture.image
  if (image === undefined || image === null) return true
  const size = 64
  const canvas = textureMostlyOpaque.canvas ??= document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  if (typeof canvas.getContext !== 'function') return true
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (context === null || typeof context.drawImage !== 'function') return true
  context.clearRect(0, 0, size, size)
  context.drawImage(image, 0, 0, size, size)
  const data = context.getImageData(0, 0, size, size).data
  let clear = 0
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) clear++
  return clear / (size * size) < 0.01
}

/** A bare point-cloud geometry (XYZ, faceless PLY) becomes points sized to the model by the viewer. */
function pointsModel(geometry) {
  if (!geometry?.attributes?.position || geometry.attributes.position.count === 0) throw failure('empty')
  geometry.computeBoundingSphere()
  const material = new THREE.PointsMaterial({ size: 0.01, sizeAttenuation: true, vertexColors: geometry.attributes.color !== undefined })
  material.userData.viewerDefault = geometry.attributes.color === undefined
  return { root: new THREE.Points(geometry, material) }
}

/** Read every referenced file through the Host and publish it as a Blob URL. */
async function publishReferences({ references, sessionId, baseFile, readRelated, addResource, signal, onProgress }) {
  const blobs = new Map()
  const missing = new Set()
  const entries = [...references]
  let settled = 0
  await Promise.all(entries.map(async (reference) => {
    let path = reference
    try {
      path = decodeURIComponent(reference)
    } catch {
      // A malformed escape keeps the raw reference; the Host decides.
    }
    let result
    try {
      result = await readRelated(sessionId, path, baseFile, signal)
    } catch (error) {
      if (signal.aborted) throw abortError()
      missing.add(reference)
      return
    } finally {
      settled += 1
      onProgress?.(settled, entries.length)
    }
    if (signal.aborted) throw abortError()
    if (!result.ok) {
      missing.add(reference)
      return
    }
    blobs.set(normalizeKey(reference), URL.createObjectURL(new Blob([toArrayBuffer(result.value.data)])))
    if (typeof result.value.absolutePath === 'string') addResource(sessionFileAddress(sessionId, result.value.absolutePath))
  }))
  return { blobs, missing }
}

/**
 * Load one model from its complete bytes.
 * @param options - `data` complete file bytes; `path` workspace path of the file; `sessionId`
 *   the Session the read runs under; `readRelated` the workspace byte reader; `addResource`
 *   registers a dependency for automatic refresh; `signal` cancels; `onProgress(loaded, total)`;
 *   `onSettled` runs when every texture the loaders requested has arrived.
 * @returns the scene root, animation clips, format, unreadable references, and a `dispose` that
 *   releases the Blob URLs.
 */
export async function loadModel({ data, path, sessionId, readRelated, addResource, signal, onProgress, onSettled }) {
  const format = suffixOf(path)
  const buffer = toArrayBuffer(data)
  const manager = new THREE.LoadingManager()
  const missing = new Set()
  manager.onProgress = (_url, loaded, total) => onProgress?.(loaded, total)
  // OBJ, FBX and Collada textures finish after the model is shown; the viewer re-renders once they all arrive.
  manager.onLoad = () => onSettled?.()
  manager.onError = (url) => {
    if (typeof url === 'string' && url.startsWith(VIRTUAL)) missing.add(url.slice(VIRTUAL.length))
  }

  const text = TEXT_FORMATS.has(format) ? decodeUtf8(buffer) : undefined
  const manifest = format === 'glb' || format === 'gltf' ? gltfManifest(format, buffer) : undefined
  if (format === 'gltf' && manifest === undefined) throw failure('parse', 'Not a glTF document')
  if (manifest?.extensionsUsed?.includes('KHR_texture_basisu')) throw failure('ktx2')

  const references = new Set(manifest ? gltfReferences(manifest) : [])
  let materialCreator
  if (format === 'obj') {
    for (const name of objMaterialLibraries(text)) {
      let library
      try {
        library = await readRelated(sessionId, name, path, signal)
      } catch (error) {
        if (signal.aborted) throw abortError()
        continue
      }
      if (signal.aborted) throw abortError()
      if (!library.ok) continue
      const libraryText = decodeUtf8(toArrayBuffer(library.value.data))
      for (const reference of mtlTextureReferences(libraryText)) references.add(reference)
      materialCreator = new MTLLoader(manager).parse(libraryText, VIRTUAL)
      if (typeof library.value.absolutePath === 'string') addResource(sessionFileAddress(sessionId, library.value.absolutePath))
      break
    }
  }
  if (SCANNED_FORMATS.has(format)) for (const reference of scannedReferences(buffer)) references.add(reference)

  const published = await publishReferences({ references, sessionId, baseFile: path, readRelated, addResource, signal, onProgress })
  for (const reference of published.missing) missing.add(reference)

  const byBaseName = new Map()
  for (const [key, url] of published.blobs) {
    const name = baseNameOf(key)
    if (!byBaseName.has(name)) byBaseName.set(name, url)
  }
  manager.setURLModifier((url) => {
    if (typeof url !== 'string' || !url.startsWith(VIRTUAL)) return url
    const key = normalizeKey(url.slice(VIRTUAL.length))
    let direct = published.blobs.get(key)
    if (direct === undefined) {
      try {
        direct = published.blobs.get(normalizeKey(decodeURIComponent(key)))
      } catch {
        direct = undefined
      }
    }
    if (direct !== undefined) return direct
    // Loaders in these formats spell Windows separators or bare names; match on the file name.
    const byName = byBaseName.get(baseNameOf(key))
    if (byName !== undefined) return byName
    return IMAGE_NAME.test(key) ? placeholderTexture() : url
  })

  let parsed
  try {
    parsed = await parseFormat({ format, buffer, text, manager, materialCreator })
    solidifyOpaqueMaterials(parsed.root)
  } catch (error) {
    if (error?.code === 'aborted') throw error
    if (error?.code) throw error
    throw failure('parse', String(error?.message ?? error), error)
  }
  if (signal.aborted) throw abortError()
  if (!parsed.root?.isObject3D) throw failure('empty')

  return {
    root: parsed.root,
    animations: parsed.animations ?? [],
    format,
    missing: [...missing],
    dispose() {
      for (const url of published.blobs.values()) URL.revokeObjectURL(url)
    },
  }
}
