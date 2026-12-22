/**
 * Client half of the 3D viewer. It fills the seats a model file can arrive through:
 *
 * 1. With dsh-better-sidebar installed: a file viewer registered through its public
 *    `ctx.betterSidebar.registerFileViewer`. The editor tab opens the model with
 *    the same body. While that viewer is registered this plugin's own tab type
 *    stands down, so better-sidebar keeps owning the file tab.
 * 2. Without better-sidebar: its own right-Sidebar tab type `3d-model` claims
 *    session file addresses with a 3D suffix at the `extension` band with
 *    whole-address globs. A type that names the file kind outranks a type holding
 *    all file addresses (`fallback` document preview, or an editor plugin at the
 *    same band), so the file reaches this plugin from the file tree, chat
 *    references and deliverables alike.
 * 3. An external document-preview implementation under the same id, for profiles
 *    where DSH's built-in preview owns the address; it is the same body in the
 *    preview's seat and needs no extra wiring.
 *
 * Registration follows the public paths only: `ctx.sidebarRightTabs`, the bodies
 * into `sidebar.right.pane.tab` and the keyed `sidebar.right.tab.document` seat,
 * the preview metadata into `ctx.documentPreviews`, and the better-sidebar viewer
 * into its service when present. Files arrive through the workspace byte reader;
 * this plugin only reads the side files a model names.
 */
import { en, ja, ko, zh } from './shared/locales.js'
import { BINARY_EXTENSIONS, EXTENSIONS, NS, VIEWER_ID } from './shared/formats.js'
import { sessionFileOf } from './shared/formats.js'
import { Model3DGate } from './gate.jsx'
import { Model3DTabGate } from './tab-gate.jsx'
import { createBetterSidebarViewer } from './better-sidebar.jsx'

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

  // Set while the better-sidebar file viewer is registered. Its editor owns the
  // file tab then; our own type claims nothing and the registry falls through to it.
  let betterSidebarActive = false

  ctx.effect(() => ctx.sidebarRightTabs.register({
    id: VIEWER_ID,
    kind: TAB_KIND,
    patterns: TAB_PATTERNS,
    priority: 'extension',
    canOpen: (address) => !betterSidebarActive && sessionFileOf(address) !== undefined,
    title: titleOf,
  }), '3d-viewer: tab type')

  // Optional service: when better-sidebar is present it renders the model in its
  // own editor tab through the same body. ctx.inject activates this only in
  // profiles that provide the service, and runs the cleanup when it goes away.
  ctx.inject(['betterSidebar'], (scope) => {
    scope.effect(() => {
      let dispose
      try {
        dispose = scope.betterSidebar.registerFileViewer(createBetterSidebarViewer(ctx, t))
      } catch (error) {
        console.error('[dsh-3d-viewer] better-sidebar viewer registration failed:', error)
        return undefined
      }
      betterSidebarActive = true
      return () => {
        betterSidebarActive = false
        if (typeof dispose === 'function') dispose()
      }
    }, '3d-viewer: better-sidebar viewer')
  })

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
