export const historyLimit = 48

// A snapshot holds the editable state and decoded assets. Rebuild only the final
// destination, and advance the cursor only after rebuilding succeeds.
export function createHistory(rebuild) {
  const states = [{ items: [], recipe: [], palette: new Map(), images: new Map() }]
  let cursor = 0
  let tri = 0
  const stats = () => {
    const { items, active, nodes } = states[cursor]
    return { n: items.length, tri, ...(active && { scene: active, nodes: nodes.size }) }
  }
  const counts = () => ({ undo: cursor, redo: states.length - 1 - cursor })

  function commit(state) {
    tri = rebuild(state)
    states.splice(cursor + 1, states.length, state)
    if (states.length > historyLimit + 1) states.shift()
    cursor = states.length - 1
  }

  function step(direction, steps = 1) {
    if (!['undo', 'redo'].includes(direction) || !Number.isInteger(steps) || steps < 1)
      throw Error('Expected undo or redo and a positive step count')
    const available = counts()[direction]
    if (steps > available && steps > 1)
      throw Error('Only ' + available + ' ' + direction + ' steps available. Scene unchanged.')
    const applied = Math.min(steps, available)
    if (applied) {
      const next = cursor + (direction === 'undo' ? -applied : applied)
      tri = rebuild(states[next])
      cursor = next
    }
    return { ...stats(), ...counts(), applied }
  }

  return {
    get state() {
      return states[cursor]
    },
    stats,
    counts,
    commit,
    step,
  }
}
