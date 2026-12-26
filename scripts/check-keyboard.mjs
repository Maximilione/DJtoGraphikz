#!/usr/bin/env node
/**
 * The evening's path without a mouse, on the built renderer in headless Chrome with a fake
 * window.api: no window, not the app. Real key presses over CDP and nothing but Tab,
 * Shift+Tab, Enter, Space, Escape and the arrows. Every control the focus stops on along
 * the way must have an accessible name and a focus ring.
 *
 *     yarn build && node scripts/check-keyboard.mjs
 */
import { build } from 'esbuild'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, extname, join } from 'node:path'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const OUT = join(REPO, 'out/renderer')
const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync)
if (!CHROME) { console.error('check:keyboard: Chrome non trovato'); process.exit(1) }
if (!existsSync(join(OUT, 'index.html'))) { console.error('check:keyboard: manca out/renderer, lancia prima yarn build'); process.exit(1) }

// the key and the version the app really uses, not a copy of them
const { outputFiles } = await build({ entryPoints: [join(REPO, 'src/renderer/components/Help/noticeRule.ts')], bundle: true, format: 'esm', write: false })
const { FLASH_NOTICE_KEY, FLASH_NOTICE_VERSION } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'))

// on* returns its unsubscribe, everything else answers nothing; lists are empty
function fakeApi() {
  const known = Object.fromEntries(['listPlugins', 'listIsf', 'libraryList', 'listDisplays', 'getDisplays'].map(k => [k, async () => []]))
  known.getAppInfo = async () => ({ version: '9.9.9-prova', platform: 'darwin', arch: 'arm64' })
  window.api = new Proxy(known, {
    get: (t, k) => t[k] ?? (String(k).startsWith('selfTest') ? '' : String(k).startsWith('on') ? () => () => {} : async () => null),
  })
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.wasm': 'application/wasm' }
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  const file = join(OUT, path)
  if (!file.startsWith(OUT) || !extname(file) || !existsSync(file)) { res.statusCode = 404; return res.end() }
  res.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream')
  const body = readFileSync(file)
  res.end(path === '/index.html' ? String(body).replace('<head>', `<head><script>(${fakeApi})()</script>`) : body)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${server.address().port}/index.html`

const T = mkdtempSync(join(tmpdir(), 'djg-keyboard-'))
const chrome = spawn(CHROME, ['--headless=new', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--window-size=1280,800',
  '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--remote-debugging-pipe', `--user-data-dir=${join(T, 'p')}`, 'about:blank'],
{ stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
const waiting = new Map()
let seq = 0, tail = ''
chrome.stdio[4].on('data', d => {
  const parts = (tail + d).split('\0')
  tail = parts.pop()
  for (const p of parts) {
    const m = JSON.parse(p), w = waiting.get(m.id)
    if (!w) continue
    waiting.delete(m.id)
    m.error ? w.no(new Error(m.error.message)) : w.ok(m.result)
  }
})
let sessionId
const cdp = (method, params = {}) => new Promise((ok, no) => {
  waiting.set(++seq, { ok, no })
  chrome.stdio[3].write(JSON.stringify({ id: seq, method, params, sessionId }) + '\0')
})
const sleep = ms => new Promise(r => setTimeout(r, ms))
const js = async expression => {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  return r.result.value
}
const until = async (what, expression) => {
  for (let i = 0; i < 160; i++) { if (await js(expression)) return; await sleep(50) }
  throw new Error(`mai arrivato: ${what}`)
}

const CODES = { Tab: 9, Enter: 13, ' ': 32, Escape: 27, ArrowUp: 38, ArrowDown: 40 }
/** repeats: how many times the key fires again before it is let go, as when it is held down */
const key = async (k, shift = false, repeats = 0) => {
  const o = { key: k, code: k === ' ' ? 'Space' : k, windowsVirtualKeyCode: CODES[k], modifiers: shift ? 8 : 0 }
  const text = { Enter: '\r', ' ': ' ' }[k]
  await cdp('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...o, text })
  if (repeats) await sleep(300)
  for (let i = 0; i < repeats; i++) { await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...o, text, autoRepeat: true }); await sleep(35) }
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...o })
  await sleep(30)
}

const log = []
const ok = (name, cond) => log.push([name, !!cond])
const nameless = new Set(), ringless = new Set()
/** Who has the focus: its accessible name as Chrome computes it. The ring is judged against the same control once the focus has left it. */
async function stop() {
  const here = await js(`(() => {
    const css = el => { const s = getComputedStyle(el), a = getComputedStyle(el, '::after')
      return [s.outlineStyle === 'none' || s.outlineWidth === '0px' ? 'no' : s.outline, s.boxShadow, a.backgroundColor].join() }
    const el = document.activeElement, was = window.__stop
    const dull = was && was.el !== el && was.el.isConnected && css(was.el) === was.css ? was.html : ''
    window.__stop = el === document.body ? null : { el, css: css(el), html: el.outerHTML.slice(0, 120) }
    return { html: el === document.body ? '' : window.__stop.html, dull }
  })()`)
  if (here.dull) ringless.add(here.dull)
  if (!here.html) return ''
  const { result } = await cdp('Runtime.evaluate', { expression: 'document.activeElement' })
  const { nodes } = await cdp('Accessibility.getPartialAXTree', { objectId: result.objectId, fetchRelatives: false })
  const name = nodes[0]?.name?.value?.trim() ?? ''
  if (!name) nameless.add(here.html)
  return name
}
/** Tab until `name` matches and the focus is on `css`; the count is what a person has to press */
async function reach(what, css, name = /./, shift = false) {
  for (let i = 1; i <= 500; i++) {
    await key('Tab', shift)
    const n = await stop()
    if (name.test(n) && await js(`document.activeElement.matches(${JSON.stringify(css)})`)) {
      log.push([`${what}: raggiunto con ${i} Tab, si chiama «${n.slice(0, 40)}»`, true])
      return
    }
  }
  throw new Error(`${what}: non si raggiunge con Tab`)
}
const at = expression => js(`(el => ${expression})(document.activeElement)`)

const timeout = setTimeout(() => { chrome.kill(); console.error('check:keyboard: nessuna fine in 120 s'); process.exit(1) }, 120_000)
try {
  const { targetInfos } = await cdp('Target.getTargets')
  sessionId = (await cdp('Target.attachToTarget', { targetId: targetInfos.find(t => t.type === 'page').targetId, flatten: true })).sessionId
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true })
  await cdp('Page.enable')

  // the notice first: it covers the whole page at the first start
  await cdp('Page.navigate', { url })
  await until('avviso', `!!document.querySelector('[data-emergency-keys]')`)
  await sleep(500)
  await reach('avviso, casella', '[data-emergency-keys] input')
  await key(' ')
  ok('avviso: lo Spazio segna la casella', await at('el.checked'))
  await reach('avviso, Continua', 'button', /^Continua$/)
  await key('Enter')
  ok('avviso: Invio lo chiude e lo salva', await js(`!document.querySelector('[data-emergency-keys]') && localStorage.getItem('${FLASH_NOTICE_KEY}') === '${FLASH_NOTICE_VERSION}'`))

  await js(`localStorage.clear(); localStorage.setItem('${FLASH_NOTICE_KEY}', '${FLASH_NOTICE_VERSION}'); localStorage.setItem('djtographikz-onboarded', '1'); window.__old = 1`)
  await cdp('Page.navigate', { url: url + '?2' })
  await until('console', `!window.__old && !!document.querySelector('.btn-black')`)
  await sleep(800)
  ok('avviso accettato: non torna, niente sopra la console', await js(`!document.querySelector('[aria-modal="true"]')`))

  await reach('modalità Pro', '.mode-switch button', /^Pro/)
  await key('Enter')
  await until('Pro', `!!document.querySelector('.mode-pro')`)

  await reach('ingresso audio, avvio', '.sidebar button', /^Avvia audio/)
  await key('Enter')
  await until('audio in ascolto', `[...document.querySelectorAll('.sidebar button')].some(b => /^Ferma/.test(b.textContent.trim()))`)
  ok('audio: dopo l\'avvio il fuoco resta sul pulsante', await at(`/^Ferma audio/.test(el.textContent)`))
  await reach('ingresso audio, blocco richiuso', 'summary', /^Ingresso/)
  await key('Enter')
  await reach('ingresso audio, menu', '.sidebar select', /^Sorgente audio/)

  await reach('Look Bank, slot vuoto', 'button.look-slot.empty')
  await key('Enter')
  await until('look salvato', `!!document.querySelector('.look-hit')`)
  await sleep(100)
  ok('look: dopo il salvataggio il fuoco è sul look', await at(`el.matches('.look-hit')`))

  await reach('griglia effetti', '.fx-btn:not(.active)')
  await key('Enter')
  ok('effetto: Invio lo mette in onda', await at(`el.matches('.fx-btn.active')`))
  await reach('parametro dell\'effetto', '.fx-params [role=spinbutton]', /^(?!Durata)/, true)
  const value = await at('+el.ariaValueNow')
  await key(value >= await at('+el.ariaValueMax') ? 'ArrowDown' : 'ArrowUp')
  ok('parametro: le frecce lo muovono', await at('+el.ariaValueNow') !== value)
  await key('Enter')
  ok('parametro: Invio apre il campo', await at(`el.matches('.num-edit')`))
  await stop()
  await key('Escape')
  ok('parametro: Esc lo chiude e il fuoco torna lì', await at(`el.matches('[role=spinbutton]')`))

  await reach('look: pulsante che lo elimina', '.look-del', /./, true)
  await key('Enter'); await sleep(100)
  ok('look: eliminato, il fuoco resta sul pad vuoto', await at(`el.matches('button.look-slot.empty')`))
  await key('Enter')
  await until('look risalvato', `!!document.querySelector('.look-hit')`)
  await js('window.__fx = document.querySelector(".fx-btn.active")?.textContent')
  await reach('griglia effetti, un altro', '.fx-btn:not(.active)')
  await key('Enter')
  await reach('richiamo del look', '.look-hit', /./, true)
  await key('Enter'); await sleep(200)
  ok('look: Invio lo richiama', await js(`document.querySelector('.fx-btn.active')?.textContent === window.__fx`))

  await reach('Auto VJ', '.row-item', /Auto VJ/, true)
  await key(' ')
  ok('Auto VJ: lo Spazio lo accende', await at(`el.ariaPressed === 'true'`))
  await reach('Prossima scena', 'button', /^Prossima scena/)
  const scene = () => js(`document.querySelector('.row-item .row-sub').textContent`)
  const before = await scene()
  // the draw is random and may land on the same effect with other colours: three tries
  for (let i = 0; i < 3 && await scene() === before; i++) { await key('Enter'); await sleep(300) }
  ok('Prossima scena: Invio cambia subito', await scene() !== before)
  ok('Prossima scena: il fuoco resta lì', await at(`/Prossima scena/.test(el.textContent)`))

  await reach('BLACK', '.btn-black', /^BLACK/, true)
  await key(' ')
  ok('BLACK: lo Spazio mette il nero', await at(`el.ariaPressed === 'true'`))
  await key(' ')
  ok('BLACK: e lo toglie', await at(`el.ariaPressed === 'false'`))

  await reach('pannello Shader', '.panel-header', /^Shader/, true)
  if (await at(`el.ariaExpanded === 'false'`)) await key('Enter')
  await reach('editor GLSL', 'textarea.code-edit')
  const code = await at('el.value')
  await key('Tab')
  ok('editor: Tab indenta e resta lì', await at(`el.matches('.code-edit')`) && await at('el.value') !== code)
  await stop(); await key('Escape'); await key('Tab')
  ok('editor: Esc e poi Tab va avanti', await at(`el.matches('button') && !!(document.querySelector('.code-edit').compareDocumentPosition(el) & 4)`))
  await stop()
  await reach('editor, di nuovo', 'textarea.code-edit', /./, true)
  await key('Tab', true); await stop()
  ok('editor: Shift+Tab torna indietro', await at(`el.matches('button') && !!(document.querySelector('.code-edit').compareDocumentPosition(el) & 2)`))

  // Enter held a little too long on the Look Bank, with all sixteen pads taken
  const bank = () => js(`JSON.parse(localStorage.getItem('djtographikz-looks')).map(l => l?.name ?? '')`)
  const reload = async (n, edit) => {
    await js(`{ const l = JSON.parse(localStorage.getItem('djtographikz-looks')); (${edit})(l); localStorage.setItem('djtographikz-looks', JSON.stringify(l)); window.__old = 1 }`)
    await cdp('Page.navigate', { url: `${url}?${n}` })
    await until('console', `!window.__old && !!document.querySelector('.look-hit')`)
    await sleep(800)
  }
  await reload(3, `l => { const one = l.find(Boolean); for (let i = 0; i < 16; i++) l[i] = { ...one, name: 'L' + (i + 1) } }`)
  await reach('Look Bank pieno, Elimina', '.look-del')
  await key('Enter', false, 5); await sleep(200)
  ok('Invio tenuto su Elimina: il look va via e niente prende il suo posto', (await bank())[0] === '' && (await bank()).filter(Boolean).length === 15)
  ok('Invio tenuto su Elimina: il fuoco è sul pad vuoto', await at(`el.matches('button.look-slot.empty')`))
  // the toast lives five seconds, less than the Tabs to get there
  await js(`document.querySelector('.toast button').focus()`)
  await key('Enter'); await sleep(200)
  ok('Annulla: il look torna e il fuoco è su di lui', (await bank())[0] === 'L1' && await at(`el.matches('.look-hit') && el.title.startsWith('L1 ')`))

  await reach('look, Rinomina', '.look-edit')
  await key('Enter'); await until('campo del nome', `!!document.querySelector('.look-rename')`)
  await key('Enter'); await sleep(200)
  ok('Rinomina: Invio conferma, il fuoco torna sul look e non lo richiama', await at(`el.matches('.look-hit') && el.title.startsWith('L1 ')`) && await js(`!document.querySelector('.look-slot.last')`))
  await reach('look, di nuovo Rinomina', '.look-edit')
  await key('Enter'); await until('campo del nome', `!!document.querySelector('.look-rename')`)
  await key('Escape'); await sleep(200)
  ok('Rinomina: Esc annulla e il fuoco torna sul look', await at(`el.matches('.look-hit') && el.title.startsWith('L1 ')`))

  // two saves over the same slot in a row share one toast: its Annulla goes back to the first look
  await reload('3b', 'l => { l[0].preset.prova = 1 }')
  const first = () => js(`JSON.parse(localStorage.getItem('djtographikz-looks'))[0].preset.prova === 1`)
  for (let i = 0; i < 2; i++) { await js(`document.querySelector('.look-hit').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true, detail: 1 }))`); await sleep(400) }
  ok('due sovrascritture di fila: un avviso solo', !await first() && await js(`document.querySelectorAll('.toast button').length === 1`))
  await js(`document.querySelector('.toast button').click()`); await sleep(200)
  ok('due sovrascritture di fila: Annulla riporta il look di partenza al suo posto', await first())
  // further apart each save has its own toast: the older Annulla must not erase the look saved last
  await reload('3c', 'l => { l[0].preset.prova = 1; l[5] = null }')
  const slot = i => js(`JSON.stringify(JSON.parse(localStorage.getItem('djtographikz-looks'))[${i}]?.preset ?? null)`)
  for (let i = 0; i < 2; i++) { if (i) await sleep(1700); await js(`document.querySelector('.look-hit').dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true, detail: 1 }))`); await sleep(400) }
  const newest = await slot(0)
  ok('due sovrascritture distanti: due avvisi', !await first() && await js(`document.querySelectorAll('.toast button').length === 2`))
  await js(`document.querySelector('.toast button').click()`); await sleep(200)
  ok('due sovrascritture distanti: il primo Annulla non tocca l\'ultimo look, quello di partenza va nello slot libero', await slot(0) === newest && JSON.parse(await slot(5))?.prova === 1)

  const vjOn = `[...document.querySelectorAll('.row-item')].find(b => /Auto VJ/.test(b.textContent)).ariaPressed === 'true'`
  await reload(4, 'l => { l[0] = null }')
  await js(`${vjOn} || [...document.querySelectorAll('.row-item')].find(b => /Auto VJ/.test(b.textContent)).click()`)
  await until('Auto VJ acceso', vjOn)
  await reach('Auto VJ acceso, pad vuoto', 'button.look-slot.empty')
  await key('Enter', false, 9); await sleep(300)
  ok('Invio tenuto sul pad vuoto: salva e il fuoco è sul look', !!(await bank())[0] && await at(`el.matches('.look-hit')`))
  ok('Invio tenuto sul pad vuoto: l\'Auto VJ resta acceso', await js(vjOn))
  await key('Enter'); await sleep(100)
  ok('un Invio nuovo richiama il look e spegne l\'Auto VJ', !await js(vjOn))

  // Simple draws one empty pad only: the one left by a later look is hidden
  await reload(5, 'l => { l[0] = null }')
  await js(`document.querySelector('.mode-switch button').click()`)
  await until('Simple', `!!document.querySelector('.mode-simple .simple-tabs')`)
  await js(`[...document.querySelectorAll('.simple-tabs button')].find(b => /Look/.test(b.textContent)).click()`)
  await reach('Simple, Elimina di un look più avanti', '.look-slot:nth-of-type(n+4) .look-del')
  await key('Enter'); await sleep(200)
  ok('Simple: il fuoco va sul pad vuoto che si vede', (await bank()).filter(Boolean).length === 14 && await at(`el.matches('button.look-slot.empty') && el.offsetParent !== null`))
} catch (e) { log.push([e.message, false]) }
clearTimeout(timeout)
for (const h of nameless) log.push([`senza nome accessibile: ${h}`, false])
for (const h of ringless) log.push([`il fuoco non si vede: ${h}`, false])

chrome.kill()
await new Promise(r => { if (chrome.exitCode !== null || chrome.signalCode) r(); else chrome.on('exit', r) })
server.closeAllConnections(); server.close()
rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })

const bad = log.filter(([, ok]) => !ok)
for (const [name, ok] of log) console.log(ok ? '  ok' : '  FAIL', name)
console.log(bad.length ? `check:keyboard: ${bad.length} casi su ${log.length} falliti` : `check:keyboard: ${log.length} casi ok`)
process.exit(bad.length ? 1 : 0)
