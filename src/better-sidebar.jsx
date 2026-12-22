/**
 * Optional integration with the dsh-better-sidebar plugin, entered through its
 * public `ctx.betterSidebar.registerFileViewer` hook when that service exists.
 *
 * When better-sidebar is installed it owns the file tab (it claims every file
 * address at the extension band) and this descriptor is what the built-in
 * editor renders for a model. Without better-sidebar the plugin keeps its own
 * native DSH tab type and document-preview implementation.
 *
 * This module stays in the entry bundle: it only resolves the lazy 3D chunk and
 * maps the viewer's props onto the same body the native seats use.
 */
import { useCallback, useState, useSyncExternalStore } from 'react'
import { BodyBoundary, ChunkStatus, useModel3DChunk } from './chunk-gate.jsx'
import { EXTENSIONS, sessionFileAddress, VIEWER_ID } from './shared/formats.js'

const noop = () => {}

/**
 * The component better-sidebar's editor calls with its FileViewerProps.
 * `t` and the side-file reader come from the plugin closure, not from better-sidebar.
 * @param props - better-sidebar viewer props plus this plugin's extras.
 * @returns the chunk gate and, once loaded, the viewer body.
 */
function BetterSidebarModelGate(props) {
  const { t, readRelated, subscribeTheme, getColorScheme, customData, scope, path } = props
  const [attempt, setAttempt] = useState(0)
  const chunk = useModel3DChunk(attempt)
  const retry = useCallback(() => setAttempt((current) => current + 1), [])
  const colorScheme = useSyncExternalStore(subscribeTheme, getColorScheme, getColorScheme)
  if (chunk.status !== 'ready') return <ChunkStatus state={chunk} t={t} retry={retry} />
  const data = customData instanceof Uint8Array ? customData : customData?.data
  const content = data === undefined ? { kind: 'missing' } : { kind: 'bytes', data }
  // The body reads session and path from a file address, exactly as in the
  // native document-preview seat.
  const resourceAddress = sessionFileAddress(scope.sessionId, path)
  return (
    <BodyBoundary t={t}>
      <chunk.module.Model3DBody
        content={content}
        resourceAddress={resourceAddress}
        readRelated={readRelated}
        addResource={noop}
        t={t}
        colorScheme={colorScheme}
        sessionId={scope.sessionId}
      />
    </BodyBoundary>
  )
}

/**
 * Build the better-sidebar file-viewer descriptor for this plugin.
 * @param ctx - the plugin's DSH client context (workspace byte reader, theme events).
 * @param t - translator bound to this plugin's locale namespace.
 * @returns a `FileViewerDescriptor` for better-sidebar's service.
 */
export function createBetterSidebarViewer(ctx, t) {
  const readBytes = (sessionId, path, signal) =>
    ctx.remote.workspaceFiles.readBytes(sessionId, path, {}, signal)
  const readRelated = (sessionId, path, baseFile, signal) =>
    ctx.remote.workspaceFiles.readBytes(sessionId, path, { baseFile }, signal)
  const subscribeTheme = (callback) => ctx.on('theme/change', () => callback())
  const getColorScheme = () => (ctx.theme.getTheme().active.colorScheme === 'dark' ? 'dark' : 'light')
  const component = (props) => (
    <BetterSidebarModelGate
      {...props}
      t={t}
      readRelated={readRelated}
      subscribeTheme={subscribeTheme}
      getColorScheme={getColorScheme}
    />
  )

  return {
    id: VIEWER_ID,
    title: () => t('viewer.title'),
    exts: [...EXTENSIONS],
    fetchStrategy: 'custom',
    load: async (path, scope, signal) => {
      const result = await readBytes(scope.sessionId, path, signal)
      if (!result.ok) {
        const error = new Error(result.error?.message ?? t('error.read'))
        error.code = result.error?.code
        throw error
      }
      return result.value.data
    },
    component,
  }
}
