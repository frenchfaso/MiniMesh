import { zipSync, strToU8 } from 'three/addons/libs/fflate.module.js'
import { encodeGame } from '../runtime/package.js'

// Keep all authored data out of HTML and the host's JS execution context.
const page = (scripted) => `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SlopStudio Game</title>
<style>
body{margin:0;background:#191a21;color:white;font:16px system-ui}
canvas,main{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
main:not([hidden]){display:grid;place-content:center;text-align:center}
button{color:inherit;background:#393453;border:1px solid #867caa;border-radius:10px;padding:12px 32px;font:inherit;cursor:pointer}
</style>
<canvas></canvas><main><button>Play</button><p></p></main>
<script type="module">
import {play} from './slopstudio-player.js'
// Use 'trusted' only for reviewed game code on a dedicated origin.
const mode='${scripted ? 'sandbox' : 'native'}'
const menu=document.querySelector('main')
document.querySelector('button').onclick=()=>{
  menu.hidden=true
  play(document.querySelector('canvas'),message=>{
    menu.hidden=false
    document.querySelector('p').textContent=message
  },{mode})
}
</script></html>`

export const gameFiles = [
  'slopstudio-runtime.js',
  'slopstudio-player.js',
  'LICENSE.txt',
  'THREE-LICENSE.txt',
  'FFLATE-LICENSE.txt',
  'GAMEPAD-LICENSES.txt',
]

export async function gameArchive(packet) {
  const hasJS = (owner) => owner?.behaviors?.some((b) => b.js)
  const scripted = [...(packet.defs?.values() ?? [])].some(
    (def) => hasJS(def.modules) || [...def.nodes.values()].some(hasJS),
  )
  const files = {
    'index.html': strToU8(page(scripted)),
    'game.bin': [await encodeGame(packet), { level: 0 }],
  }
  await Promise.all(
    gameFiles.map(async (name) => {
      const response = await fetch('./' + name, { cache: 'no-cache' })
      if (!response.ok) throw Error('Missing game file ' + name)
      files[name] = new Uint8Array(await response.arrayBuffer())
    }),
  )
  return new Blob([zipSync(files, { level: 3 })], { type: 'application/zip' })
}
