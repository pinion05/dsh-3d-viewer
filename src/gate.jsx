/**
 * Document body for the document preview's keyed `sidebar.right.tab.document` seat.
 */
import { useCallback, useState } from 'react'
import { BodyBoundary, ChunkStatus, useModel3DChunk } from './chunk-gate.jsx'

/**
 * Document body that resolves the 3D chunk and then renders the real body.
 * @param props - the document slot's props, forwarded unchanged to the chunk's body.
 * @returns the loaded body, or a loading or failure status.
 */
export function Model3DGate(props) {
  const [attempt, setAttempt] = useState(0)
  const state = useModel3DChunk(attempt)
  const retry = useCallback(() => setAttempt((current) => current + 1), [])
  if (state.status === 'ready') return <BodyBoundary t={props.t}><state.module.Model3DBody {...props} /></BodyBoundary>
  return <ChunkStatus state={state} t={props.t} retry={retry} />
}
