import { launchGame } from '../runtime/host.js'
import { validatePlay } from '../runtime/options.js'
import { authorize } from '../runtime/permissions.js'

export function runtimeSession({ label, fail, graph, animation, capture, suspend }) {
  let run, surface
  return {
    get active() {
      return !!run
    },
    info: () => run?.info ?? null,
    query: (args) => run.query(args),
    start(options, allow) {
      const current = graph()
      const policy = authorize(current?.scripts ?? [], allow)
      validatePlay(current, animation(), options)
      const canvas = document.createElement('canvas')
      canvas.id = 'game'
      const next = launchGame(canvas, capture, {
        ...policy,
        options,
        webgl: new URLSearchParams(location.search).has('webgl'),
        onError: fail,
        onLoad: suspend,
        onTitle: (text) => {
          if (label.textContent !== text) label.textContent = text
        },
      })
      run?.stop()
      surface?.remove()
      surface = canvas
      document.querySelector('#render').after(canvas)
      run = next
    },
    tick(...args) {
      run.tick(...args)
    },
    exit() {
      run?.stop()
      surface?.remove()
      run = surface = null
    },
  }
}
