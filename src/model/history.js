export const historyLimit = 48

// A snapshot holds the editable state and decoded assets. Rebuild only the final
// destination, and advance the cursor only after rebuilding succeeds.
export function createHistory(rebuild) {
  const states = [{ items: [], recipe: [], palette: new Map(), images: new Map() }]
  let cursor = 0
  let tri = 0
  const stats = () => {
    const { items, active, nodes, source } = states[cursor]
    return {
      n: items.length,
      tri,
      ...(source && { imported: source.name }),
      ...(active && { scene: active, nodes: nodes.size }),
    }
  }
  const counts = () => ({ undo: cursor, redo: states.length - 1 - cursor })

  // A worker can reject a budget. Publish the snapshot and move the cursor
  // only once the entire replacement (including its levels) is ready.
  function stage(state, publish, previous) {
    function finish(count) {
      tri = count
      return publish()
    }
    const pending = rebuild(state, previous, tri)
    return pending instanceof Promise ? pending.then(finish) : finish(pending)
  }
  function commit(state) {
    return stage(state, () => {
      states.splice(cursor + 1, states.length - cursor - 1, state)
      if (states.length > historyLimit + 1) states.shift()
      cursor = states.length - 1
    })
  }

  function step(direction, steps = 1) {
    if (!['undo', 'redo'].includes(direction) || !Number.isInteger(steps) || steps < 1)
      throw Error('Expected undo or redo and a positive step count')
    const available = counts()[direction]
    if (steps > available && steps > 1)
      throw Error('Only ' + available + ' ' + direction + ' steps available. Scene unchanged.')
    const applied = Math.min(steps, available)
    const result = () => ({ ...stats(), ...counts(), applied })
    if (!applied) return result()
    const next = cursor + (direction === 'undo' ? -applied : applied)
    return stage(states[next], () => {
      cursor = next
      return result()
    })
  }

  return {
    get state() {
      return states[cursor]
    },
    stats,
    counts,
    commit,
    // An external revision replaces the current render without consuming an undo slot.
    refresh(state) {
      return stage(
        state,
        () => {
          states[cursor] = state
        },
        states[cursor],
      )
    },
    step,
  }
}
