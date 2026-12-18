/**
 * Body of this plugin's own right-Sidebar tab type (`3d-model`): a slim header
 * with the path, size and reload, then the shared document body.
 *
 * The tab reads the model's bytes itself through the workspace Remote — the
 * same reader the document preview uses, cap included — and re-reads when the
 * file's metadata version changes or when a side file registered as a dependency
 * changes. The viewer itself is the shared `Model3DBody`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { GATE_CSS } from './chunk-gate.jsx'
import { Model3DBody } from './body.jsx'
import { humanBytes, sessionFileOf } from './shared/formats.js'

const CSS = `
.dsh3d-tab { display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-family: var(--dsw-font, sans-serif); font-size: 13px; white-space: normal; }
.dsh3d-tab-header { display: flex; align-items: center; gap: 8px; flex: none; height: 36px; padding: 0 6px 0 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); }
.dsh3d-tab-path { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--dsw-font-mono, ui-monospace, monospace); font-size: 12px; color: var(--dsw-alias-label-secondary); user-select: text; }
.dsh3d-tab-size { flex: none; font-size: 12px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dsh3d-tab-tool { display: inline-flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dsh3d-tab-tool:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dsh3d-tab-tool:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.dsh3d-tab-tool svg { width: 16px; height: 16px; display: block; }
.dsh3d-tab-main { position: relative; flex: 1 1 auto; min-height: 0; }
.dsh3d-tab-status { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 24px; text-align: center; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-size: 13px; }
.dsh3d-tab-status[data-tone="error"] { color: var(--dsw-alias-label-primary); }
.dsh3d-tab-status h3 { margin: 0; font-size: 13px; font-weight: 600; color: var(--dsw-alias-label-primary); }
`

const RELOAD_ICON = <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13.2 6.5A5.4 5.4 0 0 0 3.3 5.2" /><path d="M3.2 2.4v3.1h3.1" /><path d="M2.8 9.5a5.4 5.4 0 0 0 9.9 1.3" /><path d="M12.8 13.6v-3.1H9.7" /></svg>

/** Subscribes to one dependency's metadata and reports a version change. */
function DependencyWatch({ address, useResource, onChange }) {
  const meta = useResource(address)
  const version = meta.value?.version
  const seen = useRef(undefined)
  useEffect(() => {
    if (version === undefined) return
    if (seen.current === undefined) {
      seen.current = version
      return
    }
    if (seen.current !== version) {
      seen.current = version
      onChange()
    }
  }, [version, onChange])
  return null
}

/**
 * Body of a 3D model tab.
 * @param props - `useTabInfo`, `useResource`, `readBytes`, `readRelated`, `t`, and the standard tab props.
 * @returns the header and the viewer for the addressed model file.
 */
export function Model3DTabBody(props) {
  const { t, useTabInfo, useResource, readBytes, readRelated } = props
  const { tab } = useTabInfo()
  const address = tab.contentId
  const file = useMemo(() => sessionFileOf(address), [address])
  const meta = useResource(address)
  const version = meta.value?.version
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState({ status: 'loading' })
  const [deps, setDeps] = useState([])

  const reload = useCallback(() => setAttempt((current) => current + 1), [])
  const addResource = useCallback((dependency) => {
    setDeps((current) => (current.includes(dependency) ? current : [...current, dependency]))
  }, [])

  useEffect(() => {
    setDeps([])
  }, [address, attempt])

  useEffect(() => {
    if (file === undefined) {
      setState({ status: 'failed', message: 'The address names no session file.' })
      return undefined
    }
    // Metadata first: its version is the change signal, so no read starts before it is known.
    if (version === undefined) return undefined
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, tab.signal])
    let alive = true
    setState((current) => (current.status === 'ready' && current.address === address ? current : { status: 'loading', address }))
    readBytes(file.sessionId, file.path, signal).then((result) => {
      if (!alive) return
      if (result.ok) setState({ status: 'ready', address, data: result.value.data, version })
      else setState({ status: 'failed', address, message: result.error.message, code: result.error.code })
    }, (error) => {
      if (alive) setState({ status: 'failed', address, message: String(error?.message ?? error) })
    })
    return () => {
      alive = false
      controller.abort()
    }
  }, [file, address, version, attempt, tab.signal, readBytes])

  const displayPath = (file?.path ?? address).replace(/\\/g, '/')
  const body = useMemo(() => (state.status === 'ready' ? { kind: 'bytes', data: state.data } : undefined), [state])

  return (
    <div className="dsh3d-tab" data-dsh3d-tab data-dsh3d-state={state.status}>
      <style>{CSS}</style>
      <div className="dsh3d-tab-header">
        <span className="dsh3d-tab-path" title={displayPath}>{displayPath}</span>
        {state.status === 'ready' && <span className="dsh3d-tab-size">{humanBytes(state.data.byteLength)}</span>}
        <button type="button" className="dsh3d-tab-tool" title={t('action.reload')} aria-label={t('action.reload')} onClick={reload}>{RELOAD_ICON}</button>
      </div>
      <div className="dsh3d-tab-main">
        {deps.map((dependency) => <DependencyWatch key={dependency} address={dependency} useResource={useResource} onChange={reload} />)}
        {state.status === 'loading' && meta.status !== 'none' && (
          <div className="dsh3d-tab-status" role="status">
            <style>{GATE_CSS}</style>
            <span className="dsh3d-spinner" aria-hidden="true" />
            <span>{t('status.reading')}</span>
          </div>
        )}
        {(state.status === 'failed' || (state.status === 'loading' && meta.status === 'none')) && (
          <div className="dsh3d-tab-status" data-tone="error" role="alert">
            <h3>{t('error.read')}</h3>
            {state.message && <code style={{ fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)', fontSize: 12, color: 'var(--dsw-alias-label-secondary)', wordBreak: 'break-word', userSelect: 'text' }}>{state.code ? `${state.code}: ${state.message}` : state.message}</code>}
            <button type="button" className="dsh3d-retry" onClick={reload}>{t('retry')}</button>
          </div>
        )}
        {body !== undefined && (
          <Model3DBody
            {...props}
            content={body}
            resourceAddress={address}
            readRelated={readRelated}
            addResource={addResource}
          />
        )}
      </div>
    </div>
  )
}
