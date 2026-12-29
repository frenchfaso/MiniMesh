const key = 'slopstudio.theme'

function swatch(name, base, glow, surface, edge, ink, logo, active, pressed, line) {
  return { name, base, glow, surface, edge, ink, logo, active, pressed, line }
}

// Each row pairs the light and dark variants of one theme.
// prettier-ignore
export const themes = [
  [
    swatch('Paper', '#E3E3E3', '#F7F7F7', '#FCFCFC', '#BDBDBD', '#474747', '#202020', '#383838', '#FFFFFF', '#595959'),
    swatch('Ink', '#1D1D1D', '#333333', '#2B2B2B', '#525252', '#DEDEDE', '#FFFFFF', '#E7E7E7', '#1B1B1B', '#B3B3B3'),
  ],
  [
    swatch('Linen', '#E9DFD1', '#F7F1E7', '#FFFBF4', '#C6B8A7', '#54483F', '#99502F', '#EBD0B8', '#753A22', '#74513D'),
    swatch('Cocoa', '#292325', '#403636', '#3D3434', '#605352', '#EADBD0', '#F2B883', '#624638', '#FFE2C9', '#DAB398'),
  ],
  [
    swatch('Sage', '#D7E4D9', '#EFF5EA', '#F7FCF5', '#ABBFAD', '#344D43', '#276249', '#C0DDC7', '#164B35', '#43654E'),
    swatch('Pine', '#172A29', '#253F3B', '#233B37', '#405C57', '#D4E5DF', '#89D6B6', '#29574B', '#CAFAE5', '#99CDB9'),
  ],
  [
    swatch('Glacier', '#D8E4F0', '#F0F6FA', '#F8FBFF', '#AABED1', '#33485C', '#295E91', '#BBD6EF', '#1F476B', '#41678E'),
    swatch('Iris', '#202235', '#32354D', '#2C3048', '#4C526C', '#DDDEF2', '#BDB1FA', '#48446B', '#F2ECFF', '#ADAEDC'),
  ],
  [
    swatch('Petal', '#EFDBDE', '#FBEEF0', '#FFF7F8', '#CFADB6', '#59414A', '#923C5B', '#F1C4D0', '#722641', '#905366'),
    swatch('Mulberry', '#30212D', '#473142', '#402E3A', '#684859', '#F1DCE4', '#FFA6BB', '#693A52', '#FFE5EB', '#DA99AB'),
  ],
  [
    swatch('Oat', '#EAE5C9', '#FAF6DF', '#FFFCEE', '#C5BE91', '#504D32', '#6C5A12', '#E9DE9D', '#534507', '#746522'),
    swatch('Olive', '#272B20', '#383E2B', '#323729', '#515B40', '#E6E7D2', '#E7D681', '#525330', '#FFF2B7', '#C8C188'),
  ],
  [
    swatch('Pearl', '#DFE3E4', '#F3F5F5', '#FAFBFB', '#B4C0C3', '#34474D', '#006572', '#B4E2E4', '#0C4C53', '#46656E'),
    swatch('Graphite', '#1D2124', '#333A3E', '#292F33', '#49555B', '#D9E5E8', '#80D9E5', '#224A54', '#CCF6F8', '#A6BDC4'),
  ],
]

const neutralAxes = [
  ['#ae5256', '#357458', '#476ba2'],
  ['#ec8987', '#80c9a1', '#8aaef0'],
]
const tintedAxes = [
  ['#b55156', '#31785d', '#436eaa'],
  ['#ed8d8b', '#7fcea0', '#83aef3'],
]

export function resolveTheme(saved, dark) {
  const mode = ['light', 'dark'].includes(saved?.mode) ? saved.mode : 'system'
  const pair = themes.find(([light]) => light.name === saved?.theme) ?? themes[0]
  const light = mode === 'system' ? !dark : mode === 'light'
  const variant = light ? 0 : 1
  const palette = pair[variant]
  const axes = (pair === themes[0] ? neutralAxes : tintedAxes)[variant]
  return { mode, theme: pair[0].name, palette, light, axes }
}

export let theme = resolveTheme(null, false)

// Browser preferences are independent of project, history and exported scenes.
export function watchTheme(browser, apply) {
  const system = browser.matchMedia('(prefers-color-scheme: dark)')
  let current
  function select(saved) {
    current = resolveTheme(saved, system.matches)
    apply(current)
  }
  function restore() {
    let saved
    try {
      saved = JSON.parse(browser.localStorage.getItem(key))
    } catch {
      // Storage may be disabled or contain an obsolete preference.
    }
    select(saved)
  }
  system.addEventListener('change', () => {
    if (current.mode === 'system') select(current)
  })
  browser.addEventListener('storage', (event) => {
    if (event.key === key || event.key === null) restore()
  })
  restore()
  return (name, value) => {
    const saved = { mode: current.mode, theme: current.theme, [name]: value }
    select(saved)
    try {
      browser.localStorage.setItem(key, JSON.stringify(saved))
    } catch {
      // Keep the choice for this tab even when persistence is blocked.
    }
  }
}

export function setupTheme(redraw) {
  const button = document.querySelector('#theme')
  const dialog = document.querySelector('#themes')
  const list = dialog.querySelector('.pairs')
  for (const [light, dark] of themes) {
    const label = document.createElement('label')
    label.innerHTML = '<input type="radio" name="theme"><i></i><i></i><span></span>'
    label.querySelector('input').value = light.name
    label.querySelector('span').textContent = light.name + ' / ' + dark.name
    label.querySelectorAll('i').forEach((icon, i) => {
      const sample = i ? dark : light
      icon.style.background = sample.base
      icon.style.color = sample.logo
    })
    list.append(label)
  }

  let applied
  function apply(next) {
    theme = next
    const { mode, palette, light } = theme
    button.title = 'Theme · ' + palette.name + ' (' + mode + ')'
    for (const radio of dialog.querySelectorAll('input')) {
      radio.checked = radio.value === theme[radio.name]
    }
    const root = document.documentElement
    if (applied === palette) return
    applied = palette
    root.style.colorScheme = light ? 'light' : 'dark'
    for (const [name, value] of Object.entries(palette)) {
      if (name !== 'name') root.style.setProperty('--' + name, value)
    }
    redraw()
  }
  const choose = watchTheme(window, apply)
  dialog.onchange = ({ target }) => choose(target.name, target.value)
  function position() {
    dialog.style.setProperty('--top', button.getBoundingClientRect().bottom + 8 + 'px')
  }
  button.onclick = () => {
    position()
    dialog.showModal()
    window.addEventListener('resize', position)
  }
  dialog.onclose = () => window.removeEventListener('resize', position)
  dialog.onclick = (event) => {
    if (event.target !== dialog) return
    const { left, right, top, bottom } = dialog.getBoundingClientRect()
    if (
      event.clientX < left ||
      event.clientX > right ||
      event.clientY < top ||
      event.clientY > bottom
    )
      dialog.close()
  }
}
