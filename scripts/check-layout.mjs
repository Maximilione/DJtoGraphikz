#!/usr/bin/env node
/**
 * Do the bar, the rails and the deck row still fit at the sizes people use?
 *
 * The real stylesheets on a copy of the Pro markup (App.tsx, DeckPanel,
 * EffectPanel, Panel), measured in headless Chrome: no window, not the app.
 * A control counts as reachable when the point at its centre is its own.
 *
 *     node scripts/check-layout.mjs      # VERBOSE=1 prints every rectangle
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const CHROME = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync)
if (!CHROME) { console.error('check:layout: Chrome non trovato'); process.exit(1) }

const read = f => readFileSync(join(REPO, f), 'utf8')
const font = (name, d) => `@font-face{font-family:'${name}';font-weight:100 900;src:url(data:font/woff2;base64,${readFileSync(join(REPO, `node_modules/@fontsource-variable/${d}/files/${d}-latin-wght-normal.woff2`)).toString('base64')})}`
const css = font('Geist Variable', 'geist') + font('Geist Mono Variable', 'geist-mono') + read('src/renderer/styles/global.css') + read('src/renderer/styles/features.css')

// ---- markup ----
const KEYS = read('src/renderer/App.tsx').match(/className="bb-keys tb-extra"[^>]*>([^<]+)</)[1]
const ic = '<svg width="16" height="16"></svg>'
const fader = n => `<label class="fader"><span class="deck-label">${n}</span><input class="tb-master ${n}" type="range"><span class="fader-value">100%</span></label>`
const emg = (c, n) => `<button class="btn btn-emg btn-${c}">${n}<kbd class="emg-key">X</kbd></button>`
const icon = (c = '') => `<button class="btn btn-sm btn-icon ${c}">${ic}</button>`
const bar = o => `<div class="top-bar">
  <div class="tb-group"><span class="tb-eye">${ic}</span><h1 class="title">DJtoGraphikz</h1><span class="tb-tempo"><span class="beat-dot"></span><span class="tb-bpm"><b>128</b> BPM</span></span></div>
  <div class="tb-group"><div class="mode-switch"><button>Simple</button><button class="active">Pro</button><button>Live</button></div></div>
  <div class="tb-group tb-faders">${fader('Intensità')}${fader('Master')}</div>
  <div class="tb-group tb-safety">${emg('black', 'BLACK')}${emg('freeze', 'FREEZE')}${emg('panic', 'PANIC')}</div>
  ${o.seq ? '<button class="btn btn-sm" style="max-width:180px"><svg width="12" height="12"></svg><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Serata principale lunga 3/12</span></button>' : ''}
  <div class="spacer"></div>
  <div class="tb-group tb-right"><span class="tb-quick">${icon()}${o.rec ? '' : icon()}${icon()}</span>
  ${o.rec ? `<button class="btn btn-sm btn-danger">${ic} REC <span class="rec-time">00:00</span></button>` : ''}
  ${o.lost ? '<button class="btn btn-sm output-reopen">Riapri uscite</button>' : '<span class="chip output-chip"><svg width="14" height="14"></svg><span class="output-chip-name">Output · EPSON PJ · FS</span></span>'}
  <span class="tb-tools"><button class="btn btn-sm">Strumenti <svg width="12" height="12"></svg></button></span>${icon('help')}</div></div>`

const tab = (t, o) => o.err === t
  ? `<div class="panel panel-error"><div class="panel-header">${t}</div><div class="panel-error-body"><span class="panel-error-msg">Errore</span><button class="btn btn-secondary btn-sm retry">Riprova</button></div></div>`
  : `<div class="panel"><h2 class="panel-heading" style="display:contents"><button class="panel-header t-${t}" aria-expanded="${o.open === t}"><span>${t}</span></button></h2>${o.open === t ? '<div class="panel-body"><button class="btn cmd" style="width:100%;height:60px;margin-top:200px">comando</button></div>' : ''}</div>`
const rail = o => `<div class="sidebar-right">${[['Scena', 'Overlay', 'Scalette', 'Shader'], ['Reazione', 'Impatto', 'Camera'], ['Impianto', 'Uscite', 'Mapping', 'DMX', 'MIDI', 'Posti']]
  .map(([g, ...ts]) => `<div class="rail-label">${g}</div>${ts.map(t => tab(t, o)).join('')}`).join('')}</div>`
const deck = o => `<div class="deck-bar"><span class="deck-label deck-ab">A</span><input class="deck-xfade" type="range" style="flex:1"><span class="deck-label deck-ab">B</span><span class="deck-sep"></span><span class="deck-label">Deck B</span><button class="pill active">Effetto</button><button class="pill">Video</button>
  <select class="fxb"><option>Tunnel di plasma</option></select><select class="mix"><option>split verticale</option></select>
  ${o.mask ? '<span class="deck-label">SOFT</span><input type="range" style="width:70px">' : ''}<span class="deck-sep"></span><span class="deck-label">BLUR</span><input type="range" class="blur" style="width:70px"><div class="num-input"><span class="num-value">0.35</span></div></div>`
const fx = '<div class="center-fx"><div class="fx-panel panel"><div class="fx-sticky-tabs"><button class="tab">Effetti</button></div><div class="fx-body"><div class="u-col fx-cols"><div class="splitter splitter-x splitter-params"></div><div class="fx-params u-col">p</div><div class="fx-lib u-col"><button class="fx-btn">x</button></div></div></div></div></div>'
const foot = o => `<div class="bottom-bar"><span>60 fps</span><span>|</span><span>1920x1080</span>${(o.notes ?? []).map(n => `<span>|</span><span>${n}</span>`).join('')}<div class="spacer"></div><label class="beatflash-toggle tb-extra"><input type="checkbox">flash beat</label><span class="bb-keys tb-extra">${KEYS}</span></div>`
// Simple, with the preview's own labels; Live, with a banner up
const simple = o => `<div class="app-layout mode-simple">${bar(o)}<div class="banner-stack"></div><div class="main-area"><div class="sidebar sidebar-wide"><div class="simple-panel"><div class="sf-steps"><div class="sf-step current" style="height:380px"><div class="sf-head"><span class="sf-num">1</span>Musica</div><button class="btn go" style="width:100%">Ascolta la musica</button></div></div></div></div>
  <div class="center-area"><div class="stage-row" style="display:contents"><div class="preview-container compact"><button class="btn preview-toggle">espandi</button><span class="preview-note">Audio fermo: premi Ascolta la musica</span><span class="preview-label"><span class="air-tag off">ANTEPRIMA</span>proiettore non collegato</span></div></div></div></div>${foot(o)}</div>`
const live = o => `<div class="app-layout mode-live">${bar(o)}<div class="banner-stack"><div class="black-banner"><span>PROIETTORE NERO</span><button class="btn btn-sm">Ripristina</button></div></div><div class="main-area live-layout"><div class="center-area"></div></div><div class="toast-stack"><div class="toast">Look 1 eliminato</div></div>${foot(o)}</div>`
const looks = () => `<div class="app-layout mode-simple"><div class="live-lookbank"><div class="look-bank-grid compact-empty"><p class="look-empty-hint">${read('src/renderer/components/LookBank/LookBank.tsx').match(/look-empty-hint">([^<]+)</)[1]}</p>${'<button class="btn look-slot empty"><span class="look-num">1</span></button>'.repeat(16)}</div></div></div>`
const page = o => o.page?.(o) ?? `<div class="app-layout mode-${o.mode ?? 'pro'}">${bar(o)}<div class="main-area"><div class="sidebar">s</div><div class="center-area${o.w >= 1100 ? ' center-fx-on' : ''}"><div class="stage-row"><div class="preview-container${o.big ? '' : ' compact'}"></div></div><div class="splitter splitter-y"></div>${deck(o)}${o.w >= 1100 ? fx : ''}</div>${rail(o)}</div>${foot(o)}</div>`

// ---- cases: `see` must be reachable and inside the window (1 px of rounding), `ok` gets the rectangles ----
const cases = []
const add = (name, o, see, ok = () => []) => cases.push({ name, o: { h: 800, ...o }, see, ok })
const wide = (sel, min) => r => r[sel].w >= min ? [] : [`${sel} largo ${r[sel].w}, minimo ${min}`]

const BAR = ['.Intensità', '.Master', '.btn-black', '.btn-panic', '.help']
for (const w of [1000, 1100, 1130, 1160, 1200, 1239, 1280, 1366, 1440, 1512, 1920]) for (const seq of [0, 1]) for (const rec of [0, 1]) for (const lost of [0, 1])
  add(`barra ${w}${seq ? ' scaletta' : ''}${rec ? ' REC' : ''}${lost ? ' uscita caduta' : ''}`, { w, seq, rec, lost }, lost ? [...BAR, '.output-reopen'] : [...BAR, '.output-chip'],
    r => [...wide('.Master', 40)(r), ...(r['.Master'].r <= r['.btn-black'].x || r['.Master'].y >= r['.btn-black'].b ? [] : ['Master sotto BLACK']),
      ...(!seq && !rec && !lost && w >= 1100 && r['.top-bar'].h > 60 ? [`barra alta ${r['.top-bar'].h}: a capo senza motivo`] : [])])
for (const mode of ['pro', 'simple']) add(`nome dell'uscita 1920 ${mode}`, { w: 1920, mode }, ['.output-chip-name'])

for (const [w, h, px, big] of [[1280, 752, 1000], [1280, 752, 1000, 1], [1280, 640, 675], [1100, 600, 1000]])
  add(`altezza salvata ${px} su ${w}x${h}${big ? ' espansa' : ''}`, { w, h, big, vars: `--h-stage:${px}px` }, ['.deck-xfade', '.splitter-y', '.fx-lib'])
for (const [w, px] of [[1280, 600], [1280, 500], [1440, 680]])
  add(`parametri ${px} su ${w}, cassetto aperto`, { w, open: 'Overlay', vars: `--w-params:${px}px` }, ['.splitter-params'], wide('.fx-lib', 180))

for (const [w, open] of [[1440, 'Overlay'], [1130], [1280], [1512, 'Overlay'], [1920]]) for (const mask of [0, 1])
  add(`deck ${w}${open ? ' cassetto' : ''}${mask ? ' maschera' : ''}`, { w, open, mask }, ['.blur', '.num-input'], r => [...wide('.fxb', 80)(r), ...wide('.mix', 80)(r)])

for (const [w, h] of [[853, 461], [720, 480], [900, 600]]) add(`binario ${w}x${h}`, { w, h }, ['.t-Overlay', '.t-MIDI', '.t-Posti'])
for (const open of ['Overlay', 'Camera']) add(`Impatto in errore, ${open} aperto`, { w: 1280, err: 'Impatto', open }, ['.retry', '.cmd'])

for (const w of [853, 900, 950, 1000, 1100, 1440]) for (const mode of ['pro', 'live'])
  add(`barra in basso ${w} ${mode} con gli avvisi`, { w, mode, notes: ['Lampi limitati', 'FREEZE'] }, ['.beatflash-toggle'], r => r['.bottom-bar'].h > 32 ? [`alta ${r['.bottom-bar'].h}: a capo`] : [])
add('barra in basso 1440, scorciatoie intere', { w: 1440 }, ['.bb-keys'], wide('.bb-keys', 700))

const meet = (r, a, b) => r[a].x < r[b].r && r[b].x < r[a].r && r[a].y < r[b].b && r[b].y < r[a].b ? [`${a} e ${b} sovrapposti`] : []
for (const w of [390, 560, 699, 900, 1280]) add(`Simple ${w}: preview e passo 1`, { w, h: 844, page: simple }, ['.go'],
  r => [...['.preview-toggle', '.preview-label', '.preview-note'].flatMap(q => meet(r, '.sf-step', q)), ...meet(r, '.preview-note', '.preview-label'), ...meet(r, '.preview-note', '.preview-toggle'), ...wide('.preview-container', 300)(r)])
for (const w of [900, 1280, 1920]) add(`Live ${w}: avviso sotto la barra, conferme sotto l'avviso`, { w, page: live }, ['.black-banner button'],
  r => [...meet(r, '.black-banner', '.top-bar'), ...meet(r, '.black-banner', '.toast')])
for (const w of [300, 390, 690, 1280]) add(`Simple, Look Bank vuoto largo ${w}`, { w, page: looks }, ['.look-slot'], r => meet(r, '.look-slot', '.look-empty-hint'))

// ---- measure ----
const MORE = ['.look-empty-hint', '.sf-step', '.preview-toggle', '.preview-label', '.preview-note', '.preview-container', '.black-banner', '.toast', '.top-bar', '.bottom-bar', '.fx-lib', '.fxb', '.mix']
const data = cases.map(c => ({ w: c.o.w, h: c.o.h, vars: c.o.vars ?? '', html: page(c.o), q: [...new Set([...c.see, ...MORE])] }))
const json = v => JSON.stringify(v).replace(/</g, '\\u003c')
const probe = `(async () => { const css = ${json(css)}, out = []
for (const c of ${json(data)}) {
  const f = document.createElement('iframe'); f.style.cssText = 'border:0;width:' + c.w + 'px;height:' + c.h + 'px'; document.body.append(f)
  const d = f.contentDocument; d.open(); d.write('<!doctype html><html style="' + c.vars + '"><style>' + css + '</style><div id=root>' + c.html + '</div></html>'); d.close(); await d.fonts.ready
  const r = {}
  for (const q of c.q) { const e = d.querySelector(q); if (!e) continue; const b = e.getBoundingClientRect(), t = d.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)
    r[q] = { x: Math.round(b.x), y: Math.round(b.y), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height), hit: !!t && (t === e || e.contains(t)), top: t ? t.className || t.tagName : 'fuori' } }
  out.push(r); f.remove() }
document.body.innerHTML = '<pre id=o></pre>'; document.getElementById('o').textContent = '@@' + JSON.stringify(out) + '@@' })()`
const T = mkdtempSync(join(tmpdir(), 'djg-layout-'))
let res
try {
  writeFileSync(join(T, 't.html'), `<!doctype html><meta charset="utf-8"><body><script>${probe}</script>`)
  const dom = execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-sandbox', `--user-data-dir=${join(T, 'p')}`, '--window-size=2000,1200', '--virtual-time-budget=60000', '--dump-dom', join(T, 't.html')],
    { encoding: 'utf8', timeout: 90000, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] })
  const found = dom.match(/<pre id="o">@@(.*)@@<\/pre>/s)
  if (!found) throw new Error('nessuna misura da Chrome')
  res = JSON.parse(found[1].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'))
} finally { rmSync(T, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) }

let bad = 0
cases.forEach((c, i) => {
  const r = res[i], why = []
  for (const q of c.see) {
    const e = r[q]
    if (!e || !e.w || !e.h) why.push(`${q} non si vede`)
    else if (e.x < -1 || e.y < -1 || e.r > c.o.w + 1 || e.b > c.o.h + 1) why.push(`${q} esce dalla finestra (x${e.x}-${e.r} y${e.y}-${e.b})`)
    else if (!e.hit) why.push(`${q} coperto da ${e.top}`)
  }
  why.push(...c.ok(r))
  if (why.length) { bad++; console.log(`  FAIL ${c.name}: ${why.join('; ')}`) }
  if (process.env.VERBOSE) console.log(`  ${c.name}: ` + Object.entries(r).map(([q, e]) => `${q} x${e.x}-${e.r} y${e.y}-${e.b}`).join(' '))
})
// the chip clips its content: a button inside it is not a button
const app = read('src/renderer/App.tsx'), at = app.indexOf('className="chip output-chip"')
if (at < 0 || app.slice(at, app.indexOf(') : (', at)).includes('<button')) { bad++; console.log('  FAIL App.tsx: pulsante dentro .output-chip, che taglia il contenuto') }
console.log(bad ? `check:layout: ${bad} casi su ${cases.length + 1} falliti` : `check:layout: ${cases.length + 1} casi ok`)
process.exit(bad ? 1 : 0)
