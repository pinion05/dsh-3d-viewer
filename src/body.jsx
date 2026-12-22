/**
 * Document body of the 3D viewer: one canvas, a floating toolbar, and a details card.
 *
 * The component owns the loading state machine; the three.js scene lives in a
 * `Viewer3D` instance that is created on mount and released on unmount. Every
 * model load is bound to the tab's lifetime and to the generation that started it,
 * so a reload or a closed tab can never publish a stale model.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Viewer3D } from './viewer.js'
import { loadModel } from './load.js'
import { FORMAT_LABEL, baseNameOf, groupInt, humanBytes, sessionFileOf, suffixOf } from './shared/formats.js'

const CSS = `
.dsh3d { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 320px; min-width: 0; overflow: hidden; isolation: isolate; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-family: var(--dsw-font, sans-serif); font-size: 13px; line-height: 1.45; white-space: normal; user-select: none; }
.dsh3d-canvas { position: absolute; inset: 0; }
.dsh3d-canvas > canvas { position: absolute; inset: 0; outline: none; }
.dsh3d-progress { position: absolute; top: 0; left: 0; right: 0; height: 2px; overflow: hidden; pointer-events: none; background: var(--dsw-alias-border-l1); opacity: 0; transition: opacity 160ms ease; }
.dsh3d[data-dsh3d-state="parsing"] .dsh3d-progress { opacity: 1; }
.dsh3d-progress-bar { height: 100%; width: 0; background: var(--dsw-alias-brand-primary); transition: width 160ms ease; }
.dsh3d-progress[data-indeterminate="true"] .dsh3d-progress-bar { width: 36%; animation: dsh3d-slide 1.2s ease-in-out infinite; }
@keyframes dsh3d-slide { from { transform: translateX(-100%); } to { transform: translateX(300%); } }
@media (prefers-reduced-motion: reduce) { .dsh3d-progress[data-indeterminate="true"] .dsh3d-progress-bar { animation: none; width: 100%; opacity: 0.6; } .dsh3d-progress-bar, .dsh3d-progress { transition: none; } }
.dsh3d-status { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 24px; text-align: center; color: var(--dsw-alias-label-secondary); pointer-events: none; }
.dsh3d-status[data-tone="error"] { color: var(--dsw-alias-label-primary); pointer-events: auto; }
.dsh3d-status h3 { margin: 0; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dsh3d-status p { margin: 0; max-width: 46ch; }
.dsh3d-status code { font-family: var(--dsh-font-mono, ui-monospace, monospace); font-size: 12px; color: var(--dsw-alias-label-secondary); word-break: break-word; user-select: text; }
.dsh3d-retry { margin-top: 4px; padding: 4px 12px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: pointer; }
.dsh3d-retry:hover { background: var(--dsw-alias-bg-layer-2); }
.dsh3d-retry:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsh3d-toolbar { position: absolute; top: 8px; right: 8px; display: flex; gap: 2px; padding: 3px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 88%, transparent); backdrop-filter: blur(6px); box-shadow: 0 1px 2px rgb(0 0 0 / 0.08); }
.dsh3d-tool { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dsh3d-tool:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dsh3d-tool[aria-pressed="true"] { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-brand-primary); }
.dsh3d-tool:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.dsh3d-tool svg { width: 16px; height: 16px; display: block; }
.dsh3d-info { position: absolute; left: 8px; bottom: 8px; max-width: min(360px, calc(100% - 16px)); padding: 8px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 88%, transparent); backdrop-filter: blur(6px); font-size: 12px; color: var(--dsw-alias-label-secondary); }
.dsh3d-info dl { display: grid; grid-template-columns: auto auto; column-gap: 14px; row-gap: 2px; margin: 0; }
.dsh3d-info dt { }
.dsh3d-info dd { margin: 0; text-align: right; color: var(--dsw-alias-label-primary); font-variant-numeric: tabular-nums; }
.dsh3d-info .dsh3d-hint { margin-top: 6px; padding-top: 6px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dsh3d-warn { position: absolute; left: 8px; top: 46px; right: 8px; display: flex; gap: 8px; align-items: flex-start; padding: 6px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 12px; box-shadow: 0 1px 2px rgb(0 0 0 / 0.08); }
.dsh3d-warn[hidden] { display: none; }
.dsh3d-warn p { margin: 0; flex: 1; word-break: break-word; user-select: text; }
.dsh3d-warn code { font-family: var(--dsh-font-mono, ui-monospace, monospace); }
.dsh3d-warn-close { flex: none; width: 20px; height: 20px; padding: 0; border: 0; border-radius: 4px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; font-size: 14px; line-height: 20px; }
.dsh3d-warn-close:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
`

/** Inline icons, 16px, stroked with the current color. */
const ICONS = {
  reset: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.2 6.2A5.2 5.2 0 1 1 2.8 9.4" /><path d="M3 2.8v3.4h3.4" /></svg>,
  rotate: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13.2 6.5A5.4 5.4 0 0 0 3.3 5.2" /><path d="M3.2 2.4v3.1h3.1" /><path d="M2.8 9.5a5.4 5.4 0 0 0 9.9 1.3" /><path d="M12.8 13.6v-3.1H9.7" /></svg>,
  wireframe: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" aria-hidden="true"><path d="M8 1.8 14 5v6l-6 3.2L2 11V5z" /><path d="M2 5l6 3.2L14 5M8 8.2v6M5 3.4l6 3.2v6M11 3.4 5 6.6v6" /></svg>,
  grid: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" aria-hidden="true"><path d="M2 5.5h12M2 8h12M2 10.5h12M5.5 2v12M8 2v12M10.5 2v12" /><path d="M1.5 1.5h13v13h-13z" /></svg>,
  animate: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 3.2v9.6l8-4.8z" /></svg>,
  info: <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><circle cx="8" cy="8" r="6.2" /><path d="M8 7.2v3.6M8 5.1v.1" /></svg>,
}

/** Three significant digits for a dimension. */
function dimension(value) {
  if (!Number.isFinite(value)) return '—'
  const digits = Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 ? 1 : 2
  return value.toFixed(digits)
}

/** Localized error copy for a failure code, plus the raw detail for diagnosis. */
function describeFailure(failure, t, format) {
  const label = FORMAT_LABEL[format] ?? format.toUpperCase()
  switch (failure.code) {
    case 'ktx2': return { title: t('error.ktx2'), detail: failure.message }
    case 'draco': return { title: t('error.draco'), detail: failure.message }
    case 'empty': return { title: t('error.empty'), detail: failure.message }
    case 'aborted': return { title: t('error.aborted'), detail: failure.message }
    default: return { title: t('error.parse', { format: label }), detail: failure.message }
  }
}

function ToolbarButton({ icon, label, pressed, onClick, disabled }) {
  return (
    <button type="button" className="dsh3d-tool" title={label} aria-label={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      {icon}
    </button>
  )
}

/**
 * Document body of the 3D viewer.
 * @param props - `content` complete bytes, `resourceAddress`, `readRelated`, `t`, standard slot hooks.
 * @returns the viewer surface for the addressed model file.
 */
export function Model3DBody(props) {
  const {
    content, resourceAddress, readRelated, addResource, t,
    // The native document-preview and tab seats inject these slot props. The
    // better-sidebar file-viewer seat has no tab/theme hooks: it supplies the
    // document lifetime signal and the resolved colour scheme itself.
    useTabInfo, useTheme, signal: lifeSignal, colorScheme: colorSchemeProp, sessionId: sessionIdProp,
  } = props
  const tab = useTabInfo === undefined ? undefined : useTabInfo().tab
  const themedColorScheme = useTheme === undefined
    ? undefined
    : useTheme((theme) => theme.active?.colorScheme === 'dark' ? 'dark' : 'light')
  const colorScheme = colorSchemeProp ?? themedColorScheme ?? 'light'
  const tabSignal = lifeSignal ?? tab?.signal
  const file = useMemo(() => sessionFileOf(resourceAddress), [resourceAddress])
  const path = file?.path ?? ''
  const format = suffixOf(path)
  const data = content.kind === 'bytes' ? content.data : undefined
  const unsupported = content.kind !== 'bytes'
  const containerRef = useRef(null)
  const viewerRef = useRef(null)
  const tRef = useRef(t)
  tRef.current = t
  const generation = useRef(0)
  const [state, setState] = useState({ status: 'parsing' })
  const [progress, setProgress] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [flags, setFlags] = useState({ rotate: false, wireframe: false, grid: true, info: true, animate: true })
  const [stats, setStats] = useState(null)
  const [warnings, setWarnings] = useState([])
  const [warningsOpen, setWarningsOpen] = useState(true)

  useEffect(() => {
    const viewer = new Viewer3D(containerRef.current, { colorScheme, label: tRef.current('viewer.title') })
    viewerRef.current = viewer
    return () => {
      viewer.dispose()
      viewerRef.current = null
    }
    // The viewer follows theme changes through setTheme, so colorScheme is deliberately absent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A throwing effect or handler would take the whole slot entry down with it (the tab goes blank
  // until reload), so every viewer call reports through state instead of throwing into React.
  const [viewerError, setViewerError] = useState(null)
  const apply = useCallback((operation) => {
    try {
      const viewer = viewerRef.current
      if (viewer) operation(viewer)
    } catch (error) {
      console.error('[dsh-3d-viewer]', error)
      setViewerError(String(error?.message ?? error))
    }
  }, [])
  useEffect(() => { apply((viewer) => viewer.setTheme(colorScheme)) }, [colorScheme, apply])
  useEffect(() => { apply((viewer) => viewer.setAutoRotate(flags.rotate)) }, [flags.rotate, apply])
  useEffect(() => { apply((viewer) => viewer.setWireframe(flags.wireframe)) }, [flags.wireframe, apply])
  useEffect(() => { apply((viewer) => viewer.setGrid(flags.grid)) }, [flags.grid, apply])
  useEffect(() => { apply((viewer) => viewer.setAnimation(flags.animate)) }, [flags.animate, apply])

  useEffect(() => {
    const viewer = viewerRef.current
    if (viewer === null || data === undefined) return undefined
    const id = ++generation.current
    const controller = new AbortController()
    const signal = tabSignal === undefined
      ? controller.signal
      : AbortSignal.any([controller.signal, tabSignal])
    const sessionId = file?.sessionId ?? sessionIdProp
    let model = null
    setState({ status: 'parsing' })
    setProgress(null)
    setStats(null)
    setWarnings([])
    setWarningsOpen(true)
    // Late textures (OBJ/MTL, FBX, DAE) must not wait for the first camera move to appear: the
    // loading manager reports their arrival, and a few spare frames cover loaders that bypass it.
    const settleTimers = []
    const settle = () => { if (generation.current === id) viewer.invalidate() }
    loadModel({
      data,
      path,
      sessionId,
      readRelated,
      addResource,
      signal,
      onSettled: settle,
      onProgress: (loaded, total) => {
        if (generation.current === id) setProgress(total > 0 ? Math.min(loaded / total, 1) : null)
      },
    }).then((result) => {
      if (generation.current !== id || viewerRef.current !== viewer) {
        result.dispose()
        return
      }
      model = result
      try {
        const next = viewer.show({ root: result.root, animations: result.animations, format: result.format })
        for (const delay of [250, 1000, 3000]) settleTimers.push(setTimeout(settle, delay))
        setProgress(1)
        setStats({ ...next, bytes: data.byteLength, format: result.format })
        setWarnings(result.missing)
        setState({ status: 'ready' })
      } catch (error) {
        viewer.clearModel()
        result.dispose()
        model = null
        setState({ status: 'failed', code: error?.code, message: String(error?.message ?? error) })
      }
    }, (error) => {
      if (generation.current !== id) return
      setState({ status: 'failed', code: error?.code, message: String(error?.message ?? error) })
    })
    return () => {
      controller.abort()
      for (const timer of settleTimers) clearTimeout(timer)
      model?.dispose()
    }
    // A model reloads only when its bytes, its address, or an explicit retry change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, path, attempt])

  const toggle = useCallback((key) => setFlags((current) => ({ ...current, [key]: !current[key] })), [])
  const retry = useCallback(() => setAttempt((current) => current + 1), [])

  const failure = state.status === 'failed' ? describeFailure(state, t, format) : null
  const shownWarnings = warnings.slice(0, 5)
  const moreWarnings = warnings.length - shownWarnings.length

  return (
    <div className="dsh3d" data-dsh3d data-dsh3d-state={state.status} data-dsh3d-format={format}>
      <style>{CSS}</style>
      <div className="dsh3d-canvas" ref={containerRef} />
      <div className="dsh3d-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress === null ? undefined : Math.round(progress * 100)} data-indeterminate={progress === null ? 'true' : 'false'}>
        <div className="dsh3d-progress-bar" style={{ width: progress === null ? undefined : `${progress * 100}%` }} />
      </div>
      {state.status === 'parsing' && (
        <div className="dsh3d-status" role="status">
          <h3>{t('status.parsing')}</h3>
        </div>
      )}
      {unsupported && (
        <div className="dsh3d-status" data-tone="error" role="alert">
          <h3>{t('error.parse', { format: FORMAT_LABEL[format] ?? format.toUpperCase() })}</h3>
        </div>
      )}
      {viewerError !== null && (
        <div className="dsh3d-status" data-tone="error" role="alert">
          <h3>{t('error.viewer')}</h3>
          <p><code>{viewerError}</code></p>
          <button type="button" className="dsh3d-retry" onClick={() => setViewerError(null)}>{t('action.dismiss')}</button>
        </div>
      )}
      {state.status === 'failed' && failure && (
        <div className="dsh3d-status" data-tone="error" role="alert">
          <h3>{failure.title}</h3>
          {failure.detail && failure.detail !== failure.title && <p><code>{failure.detail}</code></p>}
          {state.code === 'aborted' || state.code === 'empty' ? null : (
            <button type="button" className="dsh3d-retry" onClick={retry}>{t('retry')}</button>
          )}
        </div>
      )}
      {state.status === 'ready' && stats && (
        <>
          <div className="dsh3d-toolbar" role="toolbar" aria-label={t('viewer.title')}>
            <ToolbarButton icon={ICONS.reset} label={t('action.reset')} onClick={() => apply((viewer) => viewer.resetView())} />
            <ToolbarButton icon={ICONS.rotate} label={t('action.rotate')} pressed={flags.rotate} onClick={() => toggle('rotate')} />
            <ToolbarButton icon={ICONS.wireframe} label={t('action.wireframe')} pressed={flags.wireframe} onClick={() => toggle('wireframe')} />
            <ToolbarButton icon={ICONS.grid} label={t('action.grid')} pressed={flags.grid} onClick={() => toggle('grid')} />
            <ToolbarButton icon={ICONS.animate} label={t('action.animate')} pressed={flags.animate} disabled={stats.animations === 0} onClick={() => toggle('animate')} />
            <ToolbarButton icon={ICONS.info} label={t('action.info')} pressed={flags.info} onClick={() => toggle('info')} />
          </div>
          {warnings.length > 0 && warningsOpen && (
            <div className="dsh3d-warn" role="status">
              <p>
                {t('warn.missing', { names: shownWarnings.map(baseNameOf).join(', ') })}
                {moreWarnings > 0 ? ` (+${moreWarnings})` : ''}
              </p>
              <button type="button" className="dsh3d-warn-close" aria-label={t('action.dismiss')} title={t('action.dismiss')} onClick={() => setWarningsOpen(false)}>×</button>
            </div>
          )}
          {flags.info && (
            <div className="dsh3d-info" data-dsh3d-info>
              <dl>
                <dt>{t('info.format')}</dt><dd>{FORMAT_LABEL[stats.format ?? format] ?? format.toUpperCase()}</dd>
                {stats.bytes !== undefined && <><dt>{t('info.size')}</dt><dd>{humanBytes(stats.bytes)}</dd></>}
                {stats.meshes > 0 && <><dt>{t('info.meshes')}</dt><dd>{groupInt(stats.meshes)}</dd></>}
                {stats.points > 0 && <><dt>{t('info.points')}</dt><dd>{groupInt(stats.vertices)}</dd></>}
                {stats.lines > 0 && <><dt>{t('info.lines')}</dt><dd>{groupInt(stats.lines)}</dd></>}
                {stats.meshes > 0 && <><dt>{t('info.vertices')}</dt><dd>{groupInt(stats.vertices)}</dd></>}
                {stats.triangles > 0 && <><dt>{t('info.triangles')}</dt><dd>{groupInt(stats.triangles)}</dd></>}
                <dt>{t('info.materials')}</dt><dd>{groupInt(stats.materials)}</dd>
                <dt>{t('info.textures')}</dt><dd>{groupInt(stats.textures)}</dd>
                {stats.animations > 0 && <><dt>{t('info.animations')}</dt><dd>{groupInt(stats.animations)}</dd></>}
                <dt>{t('info.dimensions')}</dt><dd>{`${dimension(stats.size.x)} × ${dimension(stats.size.y)} × ${dimension(stats.size.z)}`}</dd>
              </dl>
              <div className="dsh3d-hint">{t('hint.controls')}</div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
