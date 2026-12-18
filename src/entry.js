/**
 * Client half of the 3D viewer. It fills two seats so a model file opens in the
 * viewer however it is reached:
 *
 * 1. Its own right-Sidebar tab type `3d-model` claims every session file address
 *    with a 3D suffix at the `extension` band with whole-address globs. A type that
 *    names the file kind outranks a type holding all file addresses (`fallback`
 *    document preview, or an editor plugin at the same band), so the file reaches
 *    this plugin from the file tree, chat references and deliverables alike.
 * 2. An external document-preview implementation under the same id, for profiles
 *    where the built-in preview owns the address; it is the same body in the
 *    preview's seat and needs no extra wiring.
 *
 * Registration follows the public paths only: the tab type into
 * `ctx.sidebarRightTabs`, the bodies into `sidebar.right.pane.tab` and the keyed
 * `sidebar.right.tab.document` seat, the preview metadata into
 * `ctx.documentPreviews`. Files arrive through the workspace byte reader; this
 * plugin only reads the side files a model names.
 */
import { en, ja, ko, zh } from './shared/locales.js'
import { BINARY_EXTENSIONS, EXTENSIONS, NS, VIEWER_ID } from './shared/formats.js'
import { sessionFileOf } from './shared/formats.js'
import { Model3DGate } from './gate.jsx'
import { Model3DTabGate } from './tab-gate.jsx'

/** The tab kind this plugin owns: what `openTab` names to open a model file. */
export const TAB_KIND = '3d-model'

/** Whole-address globs, one per suffix; longer than any all-files pattern in the same band. */
const TAB_PATTERNS = EXTENSIONS.map((extension) => `dsh-resource://file/**/*.${extension}`)

/** Tab chip text: the decoded file name, matching how the address was built. */
function titleOf(address) {
  const name = address.slice(address.lastIndexOf('/') + 1)
  if (name === '') return address
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

/** Browser services these bodies need: tabs, slots, copy, theme, the preview registry, and the workspace byte reader. */
export const inject = ['slots', 'locale', 'theme', 'sidebarRightTabs', 'documentPreviews', 'remote', 'remote.workspaceFiles']

export function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { en, zh, ko, ja }), '3d-viewer: dictionaries')
  const t = ctx.locale.bind(NS)

  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: VIEWER_ID,
    kind: TAB_KIND,
    patterns: TAB_PATTERNS,
    priority: 'extension',
    canOpen: (address) => sessionFileOf(address) !== undefined,
    title: titleOf,
  }), '3d-viewer: tab type')

  ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: VIEWER_ID,
    locale: NS,
    inject: () => ({
      readBytes: (sessionId, path, signal) => ctx.remote.workspaceFiles.readBytes(sessionId, path, {}, signal),
      readRelated: (sessionId, path, baseFile, signal) =>
        ctx.remote.workspaceFiles.readBytes(sessionId, path, { baseFile }, signal),
    }),
  }, Model3DTabGate)), '3d-viewer: tab body')

  ctx.effect(() => ctx.documentPreviews.register({
    id: VIEWER_ID,
    extensions: EXTENSIONS,
    binaryExtensions: BINARY_EXTENSIONS,
    priority: 'extension',
    title: () => t('viewer.title'),
    loading: 'bytes-complete',
    wrap: false,
  }), '3d-viewer: preview metadata')
  ctx.effect(() => ctx.slots.inject('sidebar.right.tab.document', () => ctx.slots.register({
    name: 'sidebar.right.tab.document',
    key: VIEWER_ID,
    locale: NS,
    inject: () => ({
      readRelated: (sessionId, path, baseFile, signal) =>
        ctx.remote.workspaceFiles.readBytes(sessionId, path, { baseFile }, signal),
    }),
  }, Model3DGate)), '3d-viewer: preview body')
}
