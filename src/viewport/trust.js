import { project } from '../assets/projects.js'
import { hasTrust, trustProject } from '../runtime/permissions.js'

export function scriptTrust(graph) {
  const button = document.querySelector('#script-trust')
  const dialog = document.querySelector('#review')
  if (!dialog) return
  const grant = dialog.querySelector('#grant')
  const revoke = dialog.querySelector('#revoke')
  const list = dialog.querySelector('div')
  const error = dialog.querySelector('#trust-error')
  const scripts = () => graph()?.scripts ?? []

  function refresh() {
    if (dialog.open) dialog.close()
    const trusted = hasTrust()
    button.hidden = project === null && !scripts().length && !trusted
    button.setAttribute('aria-pressed', String(trusted))
    button.title = 'Project trust · ' + (trusted ? 'Trusted' : 'Restricted')
  }

  button.onclick = () => {
    const scope = project
    const active = scripts()
    const foreign = active.some((s) => s.scope !== scope)
    dialog.querySelector('strong').textContent = scope ?? 'Default library'
    dialog.querySelector('#scope').textContent =
      'Trust covers current and future code, including imports and agent updates. ' +
      (scope === null
        ? 'The default library stays trusted in this tab until reload or revocation.'
        : 'It applies across tabs and reloads in this browser until revoked.')
    error.hidden = !foreign
    if (foreign)
      error.textContent =
        'Scripts from another project are open. Play stays restricted until you reopen the scene in its own project.'
    grant.textContent = scope === null ? 'Trust this tab' : 'Trust project'
    grant.hidden = hasTrust()
    revoke.hidden = !grant.hidden
    for (const [js, name] of new Map(active.map((s) => [s.js, s.name]))) {
      const item = document.createElement('details')
      const title = document.createElement('summary')
      title.textContent = name
      const code = document.createElement('pre')
      code.textContent = js
      item.append(title, code)
      list.append(item)
    }
    function change(event, enabled) {
      if (!event.isTrusted || !dialog.open || scope !== project) return
      try {
        trustProject(enabled)
        refresh()
      } catch {
        error.hidden = false
        error.textContent = 'Cannot change project trust. Check browser storage permissions.'
      }
    }
    grant.onclick = (event) => change(event, true)
    revoke.onclick = (event) => change(event, false)
    dialog.showModal()
  }
  dialog.onclose = () => {
    list.replaceChildren()
    grant.onclick = revoke.onclick = null
  }
  return { refresh, dialog }
}
