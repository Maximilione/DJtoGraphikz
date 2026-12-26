#!/usr/bin/env node
/**
 * The copy of the whole preparation and its restore: what goes in the file,
 * what a wrong file can do (nothing), what a restore that fails half way
 * leaves behind (nothing), and the files main writes and rotates.
 *
 *     node scripts/check-backup.mjs
 */
import { build } from 'esbuild'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const REPO = dirname(dirname(fileURLToPath(import.meta.url)))
const T = mkdtempSync(join(tmpdir(), 'djg-backup-'))
process.on('exit', () => rmSync(T, { recursive: true, force: true }))

const stubs = {
  name: 'stubs',
  setup(b) {
    b.onResolve({ filter: /Toasts$|^electron$|debug-log$/ }, a => ({ path: a.path, namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
      contents: 'export function pushToast() {}\nexport function logLine() {}\nexport const app = { getPath: () => { throw new Error("cartella vera") } }, ipcMain = { handle() {} }',
      loader: 'js',
    }))
  },
}
async function load(contents, platform) {
  const out = await build({
    stdin: { contents, resolveDir: join(REPO, 'src'), loader: 'ts' },
    bundle: true, format: 'esm', write: false, platform, plugins: [stubs], alias: { '@engine': join(REPO, 'src/engine') },
  })
  return import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'))
}

/** localStorage, minus the browser. `quota`: characters it holds. */
function fakeStorage(seed = {}, quota = Infinity) {
  const map = new Map(Object.entries(seed))
  const used = () => [...map].reduce((n, [k, v]) => n + k.length + v.length, 0)
  return {
    quota, writes: 0,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem(k, v) {
      this.writes++
      if (used() - (map.get(k)?.length ?? -k.length) + String(v).length > this.quota) throw new Error('QuotaExceededError')
      map.set(k, String(v))
    },
    removeItem: k => map.delete(k),
    get length() { return map.size },
    key: i => [...map.keys()][i] ?? null,
    all: () => Object.fromEntries([...map].sort()),
  }
}

let checks = 0
const check = async (name, fn) => { await fn(); checks++; console.log('  ok', name) }

globalThis.localStorage = fakeStorage()
const R = await load(`export * from './renderer/backup'; export * from './renderer/storage'
export { saveResume } from './renderer/sessionResume'; export { loadLooks } from './renderer/looks'; export { loadUserScenes } from './renderer/userScenes'
export { userPalettes } from './renderer/palettes'; export { midi } from './renderer/midi'; export { gamepad } from './renderer/gamepad'
export { sanitizeOutputs, migrateKeystone } from './shared/outputs'; export { sanitizeVenues, VENUES_KEY } from './renderer/venues'
export { USER_SCENES_KEY } from './renderer/userScenes'; export { STORAGE_KEY_PLAYLISTS } from './renderer/components/PresetPanel/sequences'`, 'neutral')

const K = k => `djtographikz-${k}`
const preset = { name: 'x', effect: 'plasma', post: [], colors: ['#111111', '#222222', '#333333'] }
const MINE = {
  [K('looks')]: JSON.stringify([{ name: 'Mio «è» 🎛', preset, thumb: 'data:image/jpeg;base64,AA' }, null]),
  [R.STORAGE_KEY_PLAYLISTS]: '[ {"name":"Serata", "steps":[]} ]',
  [R.VENUES_KEY]: JSON.stringify([{ name: 'Club' }, { name: 'Bar' }]),
  [R.USER_SCENES_KEY]: '[]',
  [K('midi')]: '{"blackout":{"kind":"note","ch":0,"num":36}}',
  [K('settings')]: '{"activeEffect":"plasma"}',
  [K('ui-mode')]: 'pro',
}
const LOCAL = {
  [K('avviso-lampi')]: '1', [K('schema')]: '1', [K('fx-thumbs')]: '{"plasma":"data:"}',
  [K('looks.rotto')]: '{rotto', [K('posti.scartati')]: '[1]', [K('settings-broken')]: '{', 'altra-app': 'x',
}
const only = (o, keys) => Object.fromEntries(Object.entries(o).filter(([k]) => k in keys))

const copy = seed => R.exportAll(fakeStorage(seed), '1.0.0')
const forged = over => JSON.stringify({ ...JSON.parse(copy(MINE)), ...over })

await check('andata e ritorno byte per byte', () => {
  const s = fakeStorage({ [K('vecchia')]: '1', [K('looks')]: '[]' })
  R.importAll(s, copy({ ...MINE, ...LOCAL }))
  assert.deepEqual(s.all(), fakeStorage(MINE).all())
})
await check('le chiavi di questo computer non escono, non entrano e non si cancellano', () => {
  assert.deepEqual(Object.keys(JSON.parse(copy({ ...MINE, ...LOCAL })).data).sort(), Object.keys(MINE).sort())
  for (const theirs of [{}, { [K('avviso-lampi')]: '0', [K('looks.rotto')]: 'altro', [K('fx-thumbs')]: '{}', [K('settings-broken')]: 'altro' }]) {
    const s = fakeStorage(LOCAL)
    R.importAll(s, forged({ data: { ...MINE, ...theirs } }))
    assert.deepEqual(only(s.all(), LOCAL), fakeStorage(LOCAL).all())
  }
  const fresh = fakeStorage()
  R.importAll(fresh, forged({ data: { ...MINE, [K('avviso-lampi')]: '1' } }))
  assert.equal(fresh.getItem(K('avviso-lampi')), null, 'avviso accettato altrove')
})
await check('una chiave di domani passa da sola', () => {
  const s = fakeStorage()
  R.importAll(s, copy({ [K('novita')]: 'testo semplice' }))
  assert.equal(s.getItem(K('novita')), 'testo semplice')
})
await check('un valore già rotto resta fuori, e la copia si può ripristinare', () => {
  const text = copy({ ...MINE, [K('gamepad')]: '{rotto' })
  assert.ok(!(K('gamepad') in JSON.parse(text).data))
  R.importAll(fakeStorage(), text)
})
await check('un file sbagliato non scrive niente', () => {
  const data = extra => `{"format":"djtographikz-backup","version":1,"schema":1,"date":"","app":"","data":{${extra}}}`
  const bad = {
    'non JSON': 'ciao', 'null': 'null', 'altro formato': forged({ format: 'altro' }), 'senza versione': forged({ version: undefined }),
    'versione futura': forged({ version: 2 }), 'schema futuro': forged({ schema: R.SCHEMA_VERSION + 1 }),
    'data lista': forged({ data: [] }), 'data assente': forged({ data: undefined }),
    'chiave di altri': data('"altra":"1"'), '__proto__': data('"__proto__":"1"'),
    'valore non testo': data(`"${K('looks')}":[]`), 'JSON rotto': data(`"${K('looks')}":"[1,"`),
    'troppe chiavi': forged({ data: Object.fromEntries(Array.from({ length: 201 }, (_, i) => [K('k' + i), '1'])) }),
    'troppo grande': ' '.repeat(16 * 1024 * 1024) + copy(MINE),
  }
  for (const [name, text] of Object.entries(bad)) {
    const s = fakeStorage({ ...MINE, ...LOCAL })
    assert.throws(() => R.importAll(s, text), Error, name)
    assert.equal(s.writes, 0, name)
    assert.deepEqual(s.all(), fakeStorage({ ...MINE, ...LOCAL }).all(), name)
  }
})
await check('spazio finito a metà: tutto com\'era', () => {
  const s = fakeStorage({ ...MINE, ...LOCAL }, 3000)
  assert.throws(() => R.importAll(s, copy({ [K('looks')]: '[]', [K('settings')]: `"${'x'.repeat(4000)}"` })), /non ho cambiato niente/)
  assert.deepEqual(s.all(), fakeStorage({ ...MINE, ...LOCAL }).all())
})
await check('la vecchia preparazione non ruba lo spazio alla nuova', () => {
  const big = c => ({ [K(c)]: `"${c.repeat(1500)}"` })
  const s = fakeStorage(big('a'), 2000)
  R.importAll(s, copy(big('b')))
  assert.deepEqual(s.all(), big('b'))
})
await check('riassunto della copia', () => {
  const { date, looks, sequences, venues, scenes } = R.readBackup(copy(MINE))
  assert.deepEqual([looks, sequences, venues, scenes], [1, 1, 2, 0])
  assert.ok(Date.now() - Date.parse(date) < 60_000)
  assert.equal(R.readBackup(forged({ date: 'boh' })).date, '')
})
await check('copia automatica solo se c\'è qualcosa di tuo', () => {
  const factory = { [K('looks')]: JSON.stringify([{ name: 'Anyma', preset, thumb: '' }, null]) }
  assert.equal(R.hasOwnWork(fakeStorage()), false)
  assert.equal(R.hasOwnWork(fakeStorage(factory)), false)
  for (const key of [R.STORAGE_KEY_PLAYLISTS, R.VENUES_KEY, R.USER_SCENES_KEY]) {
    assert.equal(R.hasOwnWork(fakeStorage({ ...factory, [key]: '[{"name":"a"}]' })), true, key)
  }
  assert.equal(R.hasOwnWork(fakeStorage({ [K('looks')]: MINE[K('looks')] })), true)
})

// ---- readers: a copy can carry valid JSON of the wrong shape ----
await check('i lettori reggono le forme sbagliate', async () => {
  const wrong = ['null', '7', '"x"', '{}', '[null,1,"a",{},[]]', '{"blackout":null,"tap":3,"look:0":{}}']
  for (const [i, v] of wrong.entries()) {
    globalThis.localStorage = fakeStorage(Object.fromEntries(['looks', 'user-scenes', 'user-palettes', 'midi', 'gamepad', 'uscite', 'posti'].map(k => [K(k), v])))
    // read at import: a throw there is a blank window
    const m = await load(`// ${i}
export { loadLooks } from './renderer/looks'; export { loadUserScenes } from './renderer/userScenes'; export { userPalettes } from './renderer/palettes'
export { midi } from './renderer/midi'; export { gamepad } from './renderer/gamepad'; export { migrateKeystone } from './shared/outputs'; export { sanitizeVenues } from './renderer/venues'`, 'neutral')
    assert.ok(m.loadLooks().every(l => l === null), v)
    assert.deepEqual([m.loadUserScenes(), m.userPalettes(), m.sanitizeVenues(JSON.parse(v))], [[], [], []], v)
    assert.equal(m.migrateKeystone(JSON.parse(v)).every(o => o.width === 1920 && o.keystone.length === 8), true, v)
    for (const e of [m.midi, m.gamepad]) { assert.equal(e.getBinding('blackout'), undefined, v); e.setBinding('tap', { kind: 'note', ch: 0, num: 1 }); assert.ok(e.getBinding('tap')) }
  }
  const scene = { id: 'a', genre: 'techno', name: 'n', phase: 'peak', effect: 'plasma', posts: [], params: { speed: { value: 1 } } }
  globalThis.localStorage = fakeStorage({
    [K('user-scenes')]: JSON.stringify([scene, { ...scene, params: { speed: null } }, { ...scene, genre: '__proto__' }, { ...scene, name: {} }]),
    [K('looks')]: JSON.stringify([{ name: 'a', preset, thumb: 'http://altrove/x.png' }]),
  })
  assert.deepEqual(R.loadUserScenes(), [scene])
  assert.equal(R.loadLooks()[0].thumb, '')
})

// ---- the whole restore; last, because it closes the storage for good ----
const session = fakeStorage({ [K('resume')]: '{}' })
globalThis.sessionStorage = session
let sent = [], flushes = 0, answer = async () => '/copia.json'
globalThis.window = { api: {
  saveBackup: (kind, text) => { sent.push([kind, text]); return answer() },
  getAppInfo: async () => ({ version: '1.0.0' }), flushStorage: () => { flushes++ },
} }
const theirs = copy({ [K('looks')]: '[]' })
await check('senza la copia di prima, o con lo show ripartito, nessuna chiave è toccata', async () => {
  const s = fakeStorage(MINE)
  for (const no of [async () => { throw new Error('disco pieno') }, async () => null]) {
    answer = no
    await assert.rejects(R.restore(s, theirs, () => true), /Copia di quella attuale non riuscita: non ho cambiato niente/)
  }
  answer = async () => '/copia.json'
  await assert.rejects(R.restore(s, theirs, () => false), /Ferma lo show/)
  sent = []
  await assert.rejects(R.restore(s, 'ciao', () => true))
  assert.equal(sent.length, 0)
  assert.equal(s.writes, 0)
  assert.deepEqual(s.all(), fakeStorage(MINE).all())
  globalThis.localStorage = s
  assert.equal(R.writeString(K('ui-mode'), 'pro'), true)
  assert.equal(s.writes, 1, 'le scritture non sono sospese')
})
await check('ripristino: prima la copia, poi niente scrive più', async () => {
  const s = globalThis.localStorage = fakeStorage({ ...MINE, ...LOCAL })
  sent = []
  await R.restore(s, theirs, () => true)
  assert.equal(sent[0][0], 'before')
  assert.deepEqual(JSON.parse(sent[0][1]).data, MINE)
  assert.equal(flushes, 1)
  const now = s.all()
  assert.equal(R.writeJson(K('looks'), [1]), true)
  assert.equal(R.writeJsonText(K('settings'), '{}'), true)
  assert.equal(R.writeString(K('ui-mode'), 'live'), true)
  assert.deepEqual(s.all(), now)
  assert.equal(s.getItem(K('settings')), null)
  R.saveResume({ vj: null, seq: null, blackout: true, overlays: [] })
  assert.equal(session.getItem(K('resume')), null)
})

// ---- main ----
const M = await load("export * from './main/backupStore'", 'node')
const text = copy(MINE), d = join(T, 'copie')
const now = new Date(), p = n => String(n).padStart(2, '0')
const today = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}.json`
await check('file: nome, contenuto, nessun temporaneo', async () => {
  const a = await M.saveManual(text, d), b = await M.saveBefore(text, d)
  assert.match(a, /djtographikz-copia-\d{4}-\d\d-\d\d-\d{6}\.json$/)
  assert.match(b, /prima-del-ripristino-\d{4}-\d\d-\d\d-\d{6}\.json$/)
  assert.equal(readFileSync(a, 'utf8'), text)
  assert.equal(readdirSync(d).length, 2)
})
await check('copie del giorno: una sola, le ultime sette, il resto non si tocca', async () => {
  const others = ['note.json', '2020-01-01.json.bak', 'x2020-01-01.json', '2020-1-1.json']
  for (const f of others) writeFileSync(join(d, f), 'mio')
  for (let i = 1; i <= 9; i++) writeFileSync(join(d, `2020-01-0${i}.json`), 'vecchia')
  const keep = readdirSync(d).filter(f => !/^\d{4}-\d\d-\d\d\.json$/.test(f))
  const path = await M.saveDaily(text, d)
  assert.equal(path, join(d, today))
  assert.deepEqual(readdirSync(d).filter(f => /^\d{4}-\d\d-\d\d\.json$/.test(f)).sort(),
    [4, 5, 6, 7, 8, 9].map(i => `2020-01-0${i}.json`).concat(today))
  assert.ok(keep.every(f => readdirSync(d).includes(f)))
  await M.saveDaily(copy({}), d)
  assert.equal(readFileSync(path, 'utf8'), text, 'riscritta')
})
await check('testo estraneo o troppo grande: rifiutato', async () => {
  const n = readdirSync(d).length
  for (const t of ['ciao', null, 7, '{}', text + ' '.repeat(16 * 1024 * 1024)]) await assert.rejects(M.saveManual(t, d))
  assert.equal(readdirSync(d).length, n)
})
await check('scrittura fallita: errore, niente a metà', async () => {
  const file = join(T, 'file')
  writeFileSync(file, '')
  await assert.rejects(M.saveBefore(text, join(file, 'sotto')))
  // a folder where the copy should go: the rename fails after the write
  const busy = join(T, 'occupata')
  for (let s = 0; s < 5; s++) {
    const t = new Date(Date.now() + s * 1000)
    mkdirSync(join(busy, `prima-del-ripristino-${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}-${p(t.getHours())}${p(t.getMinutes())}${p(t.getSeconds())}.json`), { recursive: true })
  }
  await assert.rejects(M.saveBefore(text, busy))
  assert.ok(readdirSync(busy).every(f => !f.endsWith('.tmp')))
  if (process.platform !== 'win32' && process.getuid() !== 0) {
    const shut = join(T, 'chiusa')
    mkdirSync(shut); chmodSync(shut, 0o500)
    await assert.rejects(M.saveDaily(text, shut))
    chmodSync(shut, 0o700)
  }
})

console.log(`check:backup: ${checks} controlli ok`)
process.exit(0)
