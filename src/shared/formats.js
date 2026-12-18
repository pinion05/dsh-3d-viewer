/**
 * Format tables and pure helpers shared by the thin Client entry and the lazy 3D chunk.
 * Everything here must stay free of React and three.js so the entry bundle stays small.
 */

/** Locale namespace of this plugin's copy. */
export const NS = 'viewer3d'

/** Implementation id: the document preview registry key and the keyed document slot key. */
export const VIEWER_ID = '@local/dsh-3d-viewer/model'

/** Virtual path prefix handed to three.js loaders; `LoadingManager.resolveURL` maps it to Blob URLs. */
export const VIRTUAL = 'dsh3d:'

/** File suffixes this implementation claims, without a leading dot. */
export const EXTENSIONS = ['glb', 'gltf', 'obj', 'stl', 'ply', 'fbx', 'dae', '3mf', 'vox', 'pcd', 'xyz', '3ds']

/**
 * Suffixes whose bytes are never readable text: these lose the plain-text fallback in the
 * viewer menu. glTF, OBJ, DAE and XYZ stay text-capable so their source remains readable.
 */
export const BINARY_EXTENSIONS = ['glb', 'stl', 'ply', 'fbx', '3mf', 'vox', 'pcd', '3ds']

/** Human-readable label per format. */
export const FORMAT_LABEL = {
  glb: 'glTF Binary', gltf: 'glTF', obj: 'Wavefront OBJ', stl: 'STL', ply: 'PLY', fbx: 'Autodesk FBX',
  dae: 'Collada DAE', '3mf': '3D Manufacturing Format', vox: 'MagicaVoxel VOX', pcd: 'Point Cloud Data',
  xyz: 'XYZ point cloud', '3ds': '3DS',
}

/** Lowercase suffix of a file path, or an empty string. */
export function suffixOf(path) {
  const normalized = String(path ?? '').replaceAll('\\', '/')
  const name = normalized.slice(normalized.lastIndexOf('/') + 1).toLowerCase()
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot + 1)
}

/** Basename of a path with either separator. */
export function baseNameOf(path) {
  const normalized = String(path ?? '').replaceAll('\\', '/')
  return normalized.slice(normalized.lastIndexOf('/') + 1)
}

/** Byte size for people: 1 B, 12 KB, 3.4 MB. */
export function humanBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return ''
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 ** 3)).toFixed(1)} GB`
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 ** 2)).toFixed(bytes >= 10 * 1024 * 1024 ? 0 : 1)} MB`
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
  return `${bytes} B`
}

/** Integer grouping for people: 12345 -> 12,345 (locale-independent, grouped by 3). */
export function groupInt(value) {
  return String(Math.round(value)).replaceAll(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const FILE_ADDRESS_PREFIX = 'dsh-resource://file/'

/** Address of one session-scoped file, matching the workspace-path utility's encoding. */
export function sessionFileAddress(sessionId, path) {
  const segment = (value) => encodeURIComponent(value).replaceAll('%3A', ':')
  const normalized = String(path).replaceAll('\\', '/').replace(/^(?:\.\/)+/, '')
  return `${FILE_ADDRESS_PREFIX}session/${segment(sessionId)}/${normalized.split('/').map(segment).join('/')}`
}

/** Session and path of a session-scoped file address, or undefined for any other address. */
export function sessionFileOf(address) {
  const prefix = `${FILE_ADDRESS_PREFIX}session/`
  if (typeof address !== 'string' || !address.startsWith(prefix)) return undefined
  const end = address.search(/[?#]/)
  const rest = address.slice(prefix.length, end === -1 ? undefined : end)
  const slash = rest.indexOf('/')
  if (slash <= 0) return undefined
  try {
    return {
      sessionId: decodeURIComponent(rest.slice(0, slash)),
      path: rest.slice(slash + 1).split('/').map((segment) => decodeURIComponent(segment)).join('/'),
    }
  } catch {
    return undefined
  }
}
