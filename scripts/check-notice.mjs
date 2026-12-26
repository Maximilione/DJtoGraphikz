#!/usr/bin/env node
/**
 * The flashing-lights notice, the help menu and the test card's own on the built renderer, in
 * headless Chrome with a fake window.api: no window, not the app.
 *
 *     yarn build && node scripts/check-notice.mjs
 *     DJG_SHOT_DIR=<dir> node scripts/check-notice.mjs   # photographs the notice too
 */
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, extname, join } from 'node:path'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const OUT = join(REPO, 'out/renderer')
const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync)
if (!CHROME) { console.error('check:notice: Chrome non trovato'); process.exit(1) }
if (!existsSync(join(OUT, 'index.html'))) { console.error('check:notice: manca out/renderer, lancia prima yarn build'); process.exit(1) }

// on* returns its unsubscribe, everything else answers nothing; lists are empty
function fakeApi() {
  const calls = window.calls = []
  const known = {
    getAppInfo: async () => ({ version: '9.9.9-prova', platform: 'darwin', arch: 'arm64' }),
    saveDiagnostics: async () => { calls.push('zip'); return '/Users/mario/Downloads/x.zip' },
    openLicenses: async () => { calls.push('licenze'); return true },
    listPlugins: async () => [], listIsf: async () => [], libraryList: async () => [], listDisplays: async () => [], getDisplays: async () => [],
  }
  window.api = new Proxy(known, {
    get: (t, k) => t[k] ?? (String(k).startsWith('selfTest') ? '' : String(k).startsWith('on') ? () => () => {} : async () => null),
  })
  window.close = () => calls.push('close')
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { if (window.noClip) throw new Error('no'); calls.push(t) } } })
}

async function drive() {
  const KEY = 'djtographikz-avviso-lampi'
  const log = []
  const ok = (name, cond) => log.push([name, !!cond])
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const until = async fn => { for (let i = 0; i < 200; i++) { const v = fn(); if (v) return v; await sleep(50) } return null }
  let f, d, w
  const open = async (width = 1280, height = 800) => {
    f?.remove()
    f = document.createElement('iframe')
    f.style.cssText = `border:0;width:${width}px;height:${height}px`
    f.src = '/app/index.html'
    document.body.append(f)
    await until(() => (d = f.contentDocument, w = f.contentWindow, d?.querySelector('.btn-black')))
    await sleep(500)   // the engine starts after the first paint
  }
  const btn = text => [...d.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(text))
  const notice = () => d.querySelector('[data-emergency-keys]')
  const onb = () => d.querySelector('[aria-label="Configurazione iniziale"]')
  const press = async key => {
    const o = { key, code: key.length === 1 ? 'Key' + key.toUpperCase() : key, bubbles: true, cancelable: true }
    const at = d.activeElement ?? d.body
    at.dispatchEvent(new w.KeyboardEvent('keydown', o)); at.dispatchEvent(new w.KeyboardEvent('keyup', o))
    await sleep(120)
  }
  const pressed = s => d.querySelector(s).getAttribute('aria-pressed') === 'true'
  const fits = (box, h) => { const r = box.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= w.innerWidth && r.bottom <= h && box.scrollWidth <= box.clientWidth }
  const click = async b => { b.click(); await sleep(150) }

  await open()
  ok('compare al primo avvio', notice())
  ok('Continua spento senza casella', btn('Continua')?.disabled)
  ok('sta nella finestra', fits(notice(), 800))
  await press('Escape')
  ok('Esc non lo chiude', notice())
  notice().parentElement.click(); await sleep(100)
  ok('un clic fuori non lo chiude', notice())
  await press('b'); ok('B mette il nero', pressed('.btn-black'))
  await press('b'); ok('B lo toglie', !pressed('.btn-black'))
  await press('f'); ok('F congela', pressed('.btn-freeze'))
  await press('p'); ok('P è il panic', /PANIC ·/.test(d.body.textContent) && !pressed('.btn-freeze'))
  await press('?'); ok('le altre scorciatoie restano mute', d.querySelectorAll('[aria-modal="true"]').length === 1)
  await click(btn('Esci')); ok('Esci chiude la finestra', w.calls.includes('close') && notice())
  ok('niente salvato prima di Continua', localStorage.getItem(KEY) === null)
  ok('la configurazione non c\'è sotto l\'avviso', !onb())
  await click(notice().querySelector('input'))
  ok('Continua acceso con la casella', !btn('Continua').disabled)
  await press('b'); ok('B dal fuoco dopo la casella', pressed('.btn-black')); await press('b')
  await click(btn('Continua'))
  ok('Continua chiude e salva', !notice() && localStorage.getItem(KEY) === '1')

  const help = async () => { await click(d.querySelector('button[aria-label^="Aiuto"]')); return d.querySelector('.help-menu') }
  let menu = await help()
  ok('menu: due gruppi con titolo', [...menu.querySelectorAll('[role=group]')].map(g => d.getElementById(g.getAttribute('aria-labelledby')).textContent).join() === 'Impara,Assistenza')
  ok('menu: versione visibile', await until(() => menu.textContent.includes('DJtoGraphikz 9.9.9-prova')))
  await click(btn('Rifai configurazione')); ok('la configurazione compare dopo Continua', onb())
  await press('Escape')
  await help(); await click(btn('Luci lampeggianti'))
  ok('da Aiuto: stesso testo, solo Chiudi', notice()?.textContent.includes('crisi epilettiche') && btn('Chiudi') && !btn('Continua') && !notice().querySelector('input'))
  await press('b'); ok('da Aiuto: B funziona', pressed('.btn-black')); await press('b')
  await press('Escape'); ok('da Aiuto: Esc lo chiude', !notice())
  await help(); await click(btn('Salva pacchetto')); await sleep(300)
  const text = w.calls.find(c => c.startsWith('DJtoGraphikz 9.9.9-prova')) ?? ''
  ok('assistenza: prima gli appunti, poi lo zip', text && w.calls.indexOf(text) < w.calls.indexOf('zip'))
  ok('assistenza: uscite e ingresso nel testo', /Uscite: 1920x1080/.test(text) && /Ingresso audio: fermo/.test(text))
  ok('assistenza: messaggio', d.body.textContent.includes('Pacchetto salvato in Download, dati copiati: incollali nella richiesta'))
  w.noClip = true
  await help(); await click(btn('Salva pacchetto')); await sleep(300)
  ok('assistenza: appunti negati, messaggio di prima', d.body.textContent.includes('Pacchetto diagnostico salvato in Download'))
  await help(); await click(btn('Licenze')); ok('licenze', w.calls.includes('licenze'))

  await open(); ok('accettato: non torna', !notice())
  localStorage.setItem(KEY, '0')
  await open(900, 600); ok('testo vecchio: torna, e sta a 900x600', notice() && fits(notice(), 600))
  await open(853, 461); ok('sta a 853x461 e il menu pure', fits(notice(), 461))
  await click(notice().querySelector('input')); await click(btn('Continua'))
  ok('menu a 853x461', fits(await help(), 461))
  localStorage.removeItem(KEY)
  sessionStorage.setItem('djtographikz-resume', JSON.stringify({ blackout: true, overlays: [] }))
  await open(); ok('ripresa da un crash: non compare, il nero torna', !notice() && pressed('.btn-black'))
  // test card: from the Mapping panel, a standing notice in every mode, off with PANIC and before the soundcheck
  sessionStorage.clear(); localStorage.setItem(KEY, '1'); localStorage.setItem('djtographikz-ui-mode', 'pro')
  await open()
  const sent = [], real = w.api
  w.api = new Proxy(real, { get: (t, k) => k === 'setTestCard' ? v => sent.push(v) : t[k] })
  const last = () => sent.at(-1), banner = () => [...d.querySelectorAll('.audio-banner')].find(b => b.textContent.includes('Immagine di prova in onda'))
  await click([...d.querySelectorAll('.panel-header')].find(h => h.textContent.trim().startsWith('Mapping')))
  await click(btn('Immagine di prova'))
  ok('immagine di prova: accesa con un tocco, con avviso', last() === true && banner() && btn('Togli immagine di prova'))
  await press('b'); ok('immagine di prova: niente «PROIETTORE NERO» con BLACK', !d.querySelector('.black-banner')); await press('b')
  await click(btn('Simple')); ok('immagine di prova: avviso anche a pannello chiuso', banner())
  await click(banner().querySelector('button')); ok('immagine di prova: Togli', last() === false && !banner())
  await click(btn('Pro')); await click(btn('Immagine di prova')); await press('p')
  ok('immagine di prova: PANIC la toglie', last() === false && !banner())
  await click(btn('Immagine di prova')); await click(d.querySelector('button[title^="Strumenti"]')); await click(btn('Soundcheck'))
  ok('immagine di prova: via prima del soundcheck', last() === false && !banner() && d.querySelector('.soundcheck'))
  await press('Escape')
  await click([...d.querySelectorAll('.row-item')].find(b => b.textContent.trim().startsWith('Auto VJ'))); const n = sent.length
  await click(btn('Immagine di prova')); ok('con Auto VJ: il primo tocco chiede', sent.length === n && btn('Sostituisce lo show su tutte le uscite: tocca ancora'))
  await sleep(450); await click(btn('Sostituisce')); ok('con Auto VJ: il secondo la mette', last() === true && banner())
  await click(btn('Togli immagine di prova'))
  await click(btn('Specchia')); await click(btn('Capovolgi'))
  ok('specchia e capovolgi: premuti e detti', btn('Specchia').getAttribute('aria-pressed') === 'true' && d.body.textContent.includes('Immagine specchiata e capovolta'))
  await click(btn('Azzera mapping')); ok('Azzera mapping li toglie', btn('Specchia').getAttribute('aria-pressed') === 'false' && btn('Capovolgi').getAttribute('aria-pressed') === 'false')
  return log
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.wasm': 'application/wasm' }
let finish
const result = new Promise(r => { finish = r })
const server = createServer((req, res) => {
  const path = new URL(req.url, 'http://x').pathname
  if (path === '/result') { let b = ''; req.on('data', c => { b += c }); req.on('end', () => { res.end(); finish(JSON.parse(b)) }); return }
  if (path === '/') {
    res.setHeader('content-type', 'text/html; charset=utf-8')
    return res.end(`<!doctype html><meta charset="utf-8"><body><script>(${drive})().catch(e => [['errore: ' + (e.stack || e), false]]).then(r => fetch('/result', { method: 'POST', body: JSON.stringify(r) }))</script>`)
  }
  const file = join(OUT, path.replace(/^\/app/, ''))
  if (!file.startsWith(OUT) || !existsSync(file)) { res.statusCode = 404; return res.end() }
  res.setHeader('content-type', MIME[extname(file)] ?? 'application/octet-stream')
  const body = readFileSync(file)
  res.end(path === '/app/index.html' ? String(body).replace('<head>', `<head><script>(${fakeApi})()</script>`) : body)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const url = `http://127.0.0.1:${server.address().port}`
const T = mkdtempSync(join(tmpdir(), 'djg-notice-'))
const flags = ['--headless=new', '--no-first-run', '--no-default-browser-check', '--mute-audio', '--window-size=1280,800']
const chrome = spawn(CHROME, [...flags, `--user-data-dir=${join(T, 'p')}`, url], { stdio: 'ignore' })
const log = await Promise.race([result, new Promise(r => setTimeout(r, 90_000, [['Chrome non ha risposto in 90 s', false]]))])
chrome.kill()
await new Promise(r => { if (chrome.exitCode !== null || chrome.signalCode) r(); else chrome.on('exit', r) })
if (process.env.DJG_SHOT_DIR) {
  await new Promise(r => spawn(CHROME, [...flags, `--user-data-dir=${join(T, 's')}`, '--timeout=6000', `--screenshot=${join(process.env.DJG_SHOT_DIR, 'notice.png')}`, `${url}/app/index.html`], { stdio: 'ignore', timeout: 30_000 }).on('exit', r))
}
server.closeAllConnections(); server.close()
rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })

const bad = log.filter(([, ok]) => !ok)
for (const [name, ok] of log) console.log(ok ? '  ok' : '  FAIL', name)
console.log(bad.length ? `check:notice: ${bad.length} casi su ${log.length} falliti` : `check:notice: ${log.length} casi ok`)
process.exit(bad.length ? 1 : 0)
