// One writer per tab. Status must never wait behind the bake it monitors.
let report
export function progress(phase, fraction) {
  report?.(phase, fraction)
}

export function jobs(painted) {
  let serial = 0,
    last
  function guard() {
    if (last?.state === 'running')
      throw Error('Job ' + last.job + ' running. Query status before editing.')
  }
  function submit(background, phase, work) {
    guard()
    if (!background) {
      // Do not report the previous project's job alongside a new edit.
      last = undefined
      return work()
    }
    const job = ++serial
    report = (phase, progress) => {
      last = {
        job,
        state: 'running',
        phase,
        ...(progress != null && { progress: +progress.toFixed(3) }),
      }
    }
    report(phase)
    // Let the browser return the ticket before starting synchronous preparation.
    setTimeout(async () => {
      try {
        const result = await work()
        if (phase === 'editing') await painted?.()
        last = { job, state: 'done', result }
      } catch (error) {
        last = { job, state: 'failed', error: error.message }
      } finally {
        report = undefined
      }
    }, 0)
    return { ...last }
  }
  return { submit, guard, status: () => last && { ...last } }
}
