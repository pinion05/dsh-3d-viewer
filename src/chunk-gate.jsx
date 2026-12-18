/**
 * Chunk gate shared by the two seats this plugin fills: the document preview's
 * keyed body and its own right-Sidebar tab type. The entry bundle stays small and
 * the three.js chunk (`client.3d.js`) is requested only once a 3D body first
 * mounts; a failed request can be retried without reloading the page.
 */
import { Component, useEffect, useState } from 'react'

/** Last-resort boundary: a render fault in a body becomes a retryable status instead of a crashed slot entry. */
export class BodyBoundary extends Component {
  state = { error: null }

  static getDerivedStateFromError(error) { return { error } }

  render() {
    const { error } = this.state
    if (error === null) return this.props.children
    return (
      <div className="dsh3d-gate" role="alert">
        <style>{GATE_CSS}</style>
        <span>{this.props.t('error.viewer')}</span>
        <code>{String(error?.message ?? error)}</code>
        <button type="button" className="dsh3d-retry" onClick={() => this.setState({ error: null })}>{this.props.t('retry')}</button>
      </div>
    )
  }
}

/** Exports of the chunk, kept for the page lifetime once they arrived. */
let shared = null

/**
 * Resolve the 3D chunk once per page.
 * @param attempt - increments to retry after a failed request.
 * @returns the chunk exports, a loading flag, or the failure message.
 */
export function useModel3DChunk(attempt) {
  const [state, setState] = useState(() => (shared ? { status: 'ready', module: shared } : { status: 'loading' }))

  useEffect(() => {
    let alive = true
    if (shared) {
      setState({ status: 'ready', module: shared })
      return () => { alive = false }
    }
    setState({ status: 'loading' })
    __require.async('./client.3d.js').then(
      (module) => {
        if (!alive) return
        if (typeof module?.Model3DBody !== 'function') {
          setState({ status: 'failed', message: 'client.3d.js exports no Model3DBody' })
          return
        }
        shared = module
        setState({ status: 'ready', module })
      },
      (error) => {
        if (alive) setState({ status: 'failed', message: String(error?.message ?? error) })
      },
    )
    return () => { alive = false }
  }, [attempt])

  return state
}

/** Whether the host already serves a transparent backdrop blur; harmless when unsupported. */
export const GATE_CSS = `
.dsh3d-gate { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; height: 100%; min-height: 320px; padding: 24px; text-align: center; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-secondary); font-family: var(--dsw-font, sans-serif); font-size: 13px; white-space: normal; }
.dsh3d-gate[role="alert"] { color: var(--dsw-alias-label-primary); }
.dsh3d-spinner { width: 18px; height: 18px; border-radius: 50%; background: conic-gradient(var(--dsw-alias-brand-primary) 0 25%, var(--dsw-alias-border-l2) 25% 100%); -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px)); mask: radial-gradient(farthest-side, transparent calc(100% - 2.5px), #000 calc(100% - 2px)); animation: dsh3d-spin 0.9s linear infinite; }
@keyframes dsh3d-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .dsh3d-spinner { animation-duration: 2.4s; } }
.dsh3d-gate code { font-family: var(--dsh-font-mono, ui-monospace, monospace); font-size: 12px; color: var(--dsw-alias-label-secondary); word-break: break-word; user-select: text; max-width: 48ch; }
.dsh3d-retry { padding: 4px 12px; border-radius: 6px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: pointer; }
.dsh3d-retry:hover { background: var(--dsw-alias-bg-layer-2); }
.dsh3d-retry:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
`

/**
 * Status surface while the chunk loads, or after it failed.
 * @param state - the hook's state.
 * @param t - translator of this plugin's namespace.
 * @param retry - requests another attempt.
 * @returns the loading or failure status.
 */
export function ChunkStatus({ state, t, retry }) {
  return (
    <div className="dsh3d-gate" role={state.status === 'failed' ? 'alert' : 'status'}>
      <style>{GATE_CSS}</style>
      {state.status === 'loading' && <span className="dsh3d-spinner" aria-hidden="true" />}
      <span>{state.status === 'failed' ? t('error.engine') : t('status.engine')}</span>
      {state.status === 'failed' && state.message && <code>{state.message}</code>}
      {state.status === 'failed' && <button type="button" className="dsh3d-retry" onClick={retry}>{t('retry')}</button>}
    </div>
  )
}
