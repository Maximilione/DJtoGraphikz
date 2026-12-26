#!/usr/bin/env node
/**
 * Pairing lockout: the pure part (PairGuard in src/main/remote-server.ts).
 * The 6-digit code must not be guessable by spreading the guesses over many
 * source addresses, and one noisy host must not lock pairing for everyone.
 *
 *   node scripts/check-pairing.mjs
 */
import { build } from 'esbuild'
import { mkdtempSync, rmSync, readFileSync } from 'fs'
import { tmpdir } from 'os'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import { createRequire } from 'module'
import assert from 'assert'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = mkdtempSync(join(tmpdir(), 'djg-pairing-'))
const bundle = join(out, 'remote-server.cjs')
// The module imports electron only for the server it sets up: nothing of it
// runs at load, so an empty stub is enough to reach the class.
await build({
  entryPoints: [join(REPO, 'src/main/remote-server.ts')], bundle: true, format: 'cjs', platform: 'node',
  outfile: bundle, logLevel: 'silent',
  plugins: [{ name: 'no-electron', setup(b) {
    // Vite's ?raw (the phone page): the file's text
    b.onResolve({ filter: /\?raw$/ }, a => ({ path: join(a.resolveDir, a.path.slice(0, -4)), namespace: 'raw' }))
    b.onLoad({ filter: /.*/, namespace: 'raw' }, a => ({ contents: readFileSync(a.path, 'utf8'), loader: 'text' }))
    b.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'stub' }))
    b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'module.exports = {}' }))
  } }],
})
const { lanIps, PairGuard, Sessions, pairOriginOk, PAIR_ADDR_MAX, PAIR_GLOBAL_MAX, PAIR_WINDOW_MS, MAX_PAIR_CLIENTS, MAX_SESSIONS, SESSION_TTL_MS } = createRequire(import.meta.url)(bundle)

let failed = 0
const check = (name, fn) => {
  try { fn(); console.log(`  ok   ${name}`) } catch (e) { failed++; console.log(`  FAIL ${name}: ${e.message}`) }
}

/** What the /pair handler does with a wrong code: refused, or evaluated and counted */
const guess = (g, addr, now) => {
  if (g.blockedFor(addr, now) > 0) return false
  g.fail(addr, now)
  return true
}
const ip = n => `10.0.${n >> 8}.${n & 255}`
const T0 = 1_700_000_000_000

console.log('check-pairing')

check('i numeri reggono una notte: tetto globale sotto lo 0,2% in 12 ore', () => {
  const perDay = PAIR_GLOBAL_MAX * 86_400_000 / PAIR_WINDOW_MS
  assert.ok(perDay / 2 / 1e6 < 0.002, `${perDay} tentativi al giorno`)
  assert.ok(PAIR_ADDR_MAX * 2 < PAIR_GLOBAL_MAX, 'un solo indirizzo non arriva al tetto globale, nemmeno a cavallo di due finestre')
})

check('66 indirizzi a rotazione x 7 tentativi: fermati al tetto globale', () => {
  const g = new PairGuard()
  let accepted = 0
  for (let a = 0; a < 66; a++) for (let i = 0; i < 7; i++) if (guess(g, ip(a), T0 + a * 10 + i)) accepted++
  assert.equal(accepted, PAIR_GLOBAL_MAX)
  assert.ok(g.blockedFor(ip(999), T0 + 1000) > 0, 'a tetto raggiunto non si valuta nessun codice')
})

check('100000 tentativi da 500 indirizzi in una finestra: passa solo il budget globale', () => {
  const g = new PairGuard()
  let accepted = 0
  for (let i = 0; i < 100_000; i++) if (guess(g, ip(i % 500), T0 + i)) accepted++
  assert.equal(accepted, PAIR_GLOBAL_MAX)
})

check('12 ore di attacco, un tentativo al secondo da 1000 indirizzi: mai oltre 20 ogni 10 minuti', () => {
  const g = new PairGuard()
  const HOURS = 12
  let accepted = 0
  for (let s = 0; s < HOURS * 3600; s++) if (guess(g, ip(s % 1000), T0 + s * 1000)) accepted++
  const ceiling = PAIR_GLOBAL_MAX * (HOURS * 3_600_000 / PAIR_WINDOW_MS)
  assert.ok(accepted <= ceiling, `${accepted} valutati, tetto ${ceiling}`)
  assert.ok(accepted > 0)
})

check('un indirizzo rumoroso si blocca da solo; un telefono pulito abbina ancora', () => {
  const g = new PairGuard()
  let accepted = 0
  for (let i = 0; i < 1000; i++) if (guess(g, '10.0.0.66', T0 + i)) accepted++
  assert.equal(accepted, PAIR_ADDR_MAX)
  assert.ok(g.blockedFor('10.0.0.66', T0 + 2000) > 0)
  assert.equal(g.blockedFor('10.0.0.7', T0 + 2000), 0, 'il telefono non e\' bloccato')
  // even hammering for an hour, one address never reaches the global ceiling
  for (let s = 0; s < 3600; s++) guess(g, '10.0.0.66', T0 + s * 1000)
  assert.equal(g.blockedFor('10.0.0.7', T0 + 3600_000), 0)
})

check('qualche errore di battitura non blocca', () => {
  const g = new PairGuard()
  for (let i = 0; i < PAIR_ADDR_MAX - 1; i++) assert.ok(guess(g, '10.0.0.7', T0 + i * 1000))
  assert.equal(g.blockedFor('10.0.0.7', T0 + 10_000), 0)
})

check('il blocco scade dopo la finestra, per indirizzo e globale', () => {
  const g = new PairGuard()
  for (let i = 0; i < PAIR_ADDR_MAX; i++) guess(g, '10.0.0.66', T0)
  assert.equal(g.blockedFor('10.0.0.66', T0 + PAIR_WINDOW_MS - 1), 1)
  assert.equal(g.blockedFor('10.0.0.66', T0 + PAIR_WINDOW_MS), 0)
  assert.ok(guess(g, '10.0.0.66', T0 + PAIR_WINDOW_MS))

  const h = new PairGuard()
  for (let a = 0; a < 10; a++) for (let i = 0; i < PAIR_ADDR_MAX; i++) guess(h, ip(a), T0)
  assert.equal(h.blockedFor(ip(500), T0 + PAIR_WINDOW_MS - 1), 1)
  assert.equal(h.blockedFor(ip(500), T0 + PAIR_WINDOW_MS), 0)
})

check('errori vecchi di una finestra non si sommano ai nuovi', () => {
  const g = new PairGuard()
  for (let i = 0; i < PAIR_ADDR_MAX - 1; i++) guess(g, '10.0.0.7', T0)
  for (let i = 0; i < PAIR_ADDR_MAX - 1; i++) assert.ok(guess(g, '10.0.0.7', T0 + PAIR_WINDOW_MS + i))
  assert.equal(g.blockedFor('10.0.0.7', T0 + PAIR_WINDOW_MS + 100), 0)
})

check('la mappa resta limitata e chi arriva a mappa piena condivide un solo budget', () => {
  const g = new PairGuard()
  // fail() direct: past the global lock on purpose, to fill the map
  for (let a = 0; a < 500; a++) g.fail(ip(a), T0 + a)
  assert.equal(g.size, MAX_PAIR_CLIENTS)
  // 436 overflow addresses, one wrong code each, went to the shared bucket: it is locked
  const later = T0 + PAIR_WINDOW_MS + 400   // global lock over, shared one (locked later) not yet
  assert.ok(g.blockedFor(ip(499), later) > 0, 'indirizzo in eccesso gia\' visto')
  assert.ok(g.blockedFor(ip(7777), later) > 0, 'indirizzo mai visto, mappa ancora piena')
})

check('un indirizzo bloccato non torna pulito perche\' ne arrivano altri 500', () => {
  const g = new PairGuard()
  for (let i = 0; i < PAIR_ADDR_MAX; i++) g.fail('10.9.9.9', T0)
  for (let a = 0; a < 500; a++) g.fail(ip(a), T0 + 1 + a)
  assert.ok(g.blockedFor('10.9.9.9', T0 + PAIR_WINDOW_MS - 1) > 0)
  assert.ok(g.size <= MAX_PAIR_CLIENTS)
})

check('voci scadute liberate: dopo la finestra un indirizzo nuovo ha il suo budget', () => {
  const g = new PairGuard()
  for (let a = 0; a < MAX_PAIR_CLIENTS; a++) g.fail(ip(a), T0)
  const later = T0 + 3 * PAIR_WINDOW_MS
  assert.equal(g.blockedFor(ip(9000), later), 0)
  g.fail(ip(9000), later)
  assert.equal(g.size, 1)
})

check('il codice cambia a ogni blocco globale, non prima', () => {
  let rotations = 0
  const g = new PairGuard(() => rotations++)
  for (let i = 0; i < PAIR_GLOBAL_MAX - 1; i++) guess(g, ip(i), T0)
  assert.equal(rotations, 0)
  guess(g, ip(100), T0)
  assert.equal(rotations, 1)
  for (let i = 0; i < 1000; i++) guess(g, ip(200 + i), T0 + 1)
  assert.equal(rotations, 1)
  for (let i = 0; i < 1000; i++) guess(g, ip(2000 + i), T0 + PAIR_WINDOW_MS)
  assert.equal(rotations, 2)
})

// Was: 'gli indirizzi ripartono, il conto globale no'. That left the operator
// locked out with everyone else for ten minutes after a guesser tripped the
// global lock. The reset is asked at the computer and changes the code too.
check('nuovo codice dal computer: riparte tutto, anche il blocco globale', () => {
  const g = new PairGuard()
  for (let a = 0; a < 10; a++) for (let i = 0; i < PAIR_ADDR_MAX; i++) guess(g, ip(a), T0)
  assert.ok(g.blockedFor('10.0.0.7', T0 + 1) > 0, 'blocco globale: nemmeno il telefono pulito')
  g.forgive()
  assert.equal(g.blockedFor('10.0.0.7', T0 + 1), 0)
  assert.equal(g.blockedFor(ip(0), T0 + 1), 0)
  // senza reset il tetto globale vale ancora
  let accepted = 0
  for (let i = 0; i < 1000; i++) if (guess(g, ip(i), T0 + 2)) accepted++
  assert.equal(accepted, PAIR_GLOBAL_MAX)
})

check('il token vale solo dall\'indirizzo che ha abbinato', () => {
  const s = new Sessions()
  const t = s.add('192.168.1.20')
  assert.ok(s.has(t, '192.168.1.20'))
  assert.ok(!s.has(t, '192.168.1.66'), 'token copiato su un altro host')
  assert.ok(!s.has('', '192.168.1.20'))
  assert.ok(!s.has(t.slice(0, -1), '192.168.1.20'))
  assert.ok(!s.has(t, ''))
  assert.equal(s.why(t, '192.168.1.66'), 'address', 'il telefono che ha cambiato rete deve sapere perche\'')
  assert.equal(s.why(t, '192.168.1.20'), undefined)
  assert.equal(s.why('sconosciuto', '192.168.1.66'), undefined)
})

check('oltre il massimo esce il telefono piu\' vecchio; clear li toglie tutti', () => {
  let rotations = 0
  const s = new Sessions(() => rotations++)
  const tokens = []
  for (let i = 0; i <= MAX_SESSIONS; i++) tokens.push(s.add(ip(i)))
  assert.equal(rotations, tokens.length, 'un codice, un telefono: cambia a ogni abbinamento')
  assert.equal(new Set(tokens).size, tokens.length)
  assert.ok(!s.has(tokens[0], ip(0)))
  for (let i = 1; i <= MAX_SESSIONS; i++) assert.ok(s.has(tokens[i], ip(i)))
  assert.equal(s.count, MAX_SESSIONS)
  assert.equal(s.why(tokens[0]), 'replaced', 'il telefono espulso deve sapere perche\'')
  assert.equal(s.why(tokens[1]), undefined, 'un telefono valido non ha un motivo')
  assert.equal(s.why('sconosciuto'), undefined)
  s.clear()
  assert.ok(!s.has(tokens[MAX_SESSIONS], ip(MAX_SESSIONS)))
  assert.equal(s.why(tokens[MAX_SESSIONS]), 'reset')
  assert.equal(s.count, 0)
})

check('lo stesso telefono riabbinato riusa il suo posto e non scollega gli altri', () => {
  const s = new Sessions()
  const tablet = s.add('10.0.0.2'), other = s.add('10.0.0.3')
  const mine = Array.from({ length: 6 }, () => s.add('10.0.0.9'))
  assert.ok(s.has(tablet, '10.0.0.2') && s.has(other, '10.0.0.3'), 'tablet e secondo telefono restano')
  assert.deepEqual(mine.map(t => s.has(t, '10.0.0.9')), [false, false, false, false, true, true])
  assert.equal(s.count, MAX_SESSIONS)
  const fifth = s.add('10.0.0.4')
  assert.ok(s.has(fifth, '10.0.0.4') && !s.has(tablet, '10.0.0.2'), 'un telefono nuovo toglie il piu\' vecchio, come prima')
})

check('abbinamenti salvati su disco: sopravvivono al riavvio, senza mai scrivere un token', () => {
  let saves = 0
  const a = new Sessions(() => {}, () => saves++)
  const t1 = a.add('192.168.1.20'), t2 = a.add('192.168.1.21')
  assert.equal(saves, 2, 'ogni abbinamento si salva')
  const disk = JSON.parse(JSON.stringify(a.saved()))
  const text = JSON.stringify(disk)
  assert.ok(!text.includes(t1) && !text.includes(t2), 'sul disco solo hash')
  const b = new Sessions()
  b.restore(disk)
  assert.ok(b.has(t1, '192.168.1.20') && b.has(t2, '192.168.1.21'), 'dopo il riavvio il telefono resta abbinato')
  assert.ok(!b.has(t1, '192.168.1.66'), 'e sempre solo dal suo indirizzo')
  assert.ok(b.sid(t1, '192.168.1.20') && b.sid(t1, '192.168.1.20') !== b.sid(t2, '192.168.1.21'), 'dopo il riavvio ogni telefono ha ancora il suo id di sessione')
  assert.ok(!b.has(disk[0].hash, '192.168.1.20'), 'l\'hash letto dal file non vale come token')
  a.clear()
  assert.equal(saves, 3, 'Nuovo codice svuota anche il file')
  assert.deepEqual(a.saved(), [])
  const c = new Sessions()
  c.restore([null, { hash: 'zz', ip: '1.2.3.4' }, { hash: disk[0].hash }, 'x', disk[0]])
  assert.equal(c.count, 1, 'le voci rovinate si scartano')
  c.restore({ not: 'a list' })
  assert.equal(c.count, 1)
  const many = Array.from({ length: MAX_SESSIONS + 3 }, (_, i) => ({ hash: String(i % 10).repeat(64), ip: ip(i), at: Date.now() }))
  c.restore(many)
  assert.equal(c.count, MAX_SESSIONS, 'mai piu\' di MAX_SESSIONS dal file')
})

check('un abbinamento salvato scade dopo SESSION_TTL_MS, contate dall\'abbinamento e non dal riavvio; senza data si scarta', () => {
  const a = new Sessions()
  const t = a.add('192.168.1.20')
  const disk = JSON.parse(JSON.stringify(a.saved())), { at } = disk[0]
  const after = (raw, now) => { const s = new Sessions(); s.restore(raw, now); return s }
  const b = after(disk, at + SESSION_TTL_MS - 1000)
  assert.ok(b.has(t, '192.168.1.20'), 'crash durante la serata: resta abbinato')
  assert.deepEqual(b.saved(), disk, 'il riavvio non allunga la scadenza')
  assert.equal(after(b.saved(), at + SESSION_TTL_MS).count, 0, 'la serata dopo no')
  assert.equal(after(disk, at - 5000).count, 1, 'orologio corretto indietro di poco')
  assert.equal(after([{ ...disk[0], at: at + 2 * SESSION_TTL_MS }], at).count, 0, 'data nel futuro')
  const { hash, ip } = disk[0]
  assert.equal(after([{ hash, ip }, { hash, ip, at: 'ieri' }], at).count, 0, 'file di una versione precedente')
})

check('ogni telefono ha il suo id di sessione, solo dal suo indirizzo', () => {
  const s = new Sessions()
  const a = s.add('10.0.0.2'), b = s.add('10.0.0.3')
  const ia = s.sid(a, '10.0.0.2'), ib = s.sid(b, '10.0.0.3')
  assert.ok(ia && ib && ia !== ib, `${ia} ${ib}`)
  assert.equal(s.sid(a, '10.0.0.9'), '', 'token sniffato da un altro host: nessuna sessione')
  assert.equal(s.sid('', '10.0.0.2'), '')
  assert.ok(ia.length <= 16, 'phoneCmd scarta session oltre 16 caratteri')
})

check('/pair: Origin estraneo rifiutato, assente o stesso host ammesso', () => {
  assert.equal(pairOriginOk(undefined, '192.168.1.5:9666'), true)
  assert.equal(pairOriginOk('', '192.168.1.5:9666'), true)
  assert.equal(pairOriginOk('http://192.168.1.5:9666', '192.168.1.5:9666'), true)
  assert.equal(pairOriginOk('http://evil.example', '192.168.1.5:9666'), false)
  assert.equal(pairOriginOk('http://192.168.1.5:9667', '192.168.1.5:9666'), false)
  assert.equal(pairOriginOk('null', '192.168.1.5:9666'), false, 'iframe sandbox / file://')
  assert.equal(pairOriginOk('http://192.168.1.5:9666', undefined), false)
})

check('indirizzi: normali, poi virtuali, poi 169.254; nessuno nascosto', () => {
  const v4 = address => [{ family: 'IPv6', address: 'fe80::1', internal: false }, { family: 'IPv4', address, internal: false }]
  assert.deepEqual(lanIps({ 'vEthernet (Default Switch)': v4('172.28.16.1'), 'Wi-Fi': v4('192.168.1.5') }), ['192.168.1.5', '172.28.16.1'])
  assert.deepEqual(lanIps({ 'VirtualBox Host-Only Network': v4('192.168.56.1'), Ethernet: v4('10.0.0.5'), 'Wi-Fi': v4('192.168.1.5') }), ['10.0.0.5', '192.168.1.5', '192.168.56.1'])
  assert.deepEqual(lanIps({ en7: v4('169.254.3.4'), bridge100: v4('192.168.2.1') }), ['192.168.2.1', '169.254.3.4'], 'la condivisione internet del Mac resta')
  assert.deepEqual(lanIps({ en0: v4('192.168.1.5') }), ['192.168.1.5'])
  assert.deepEqual(lanIps({ en7: v4('169.254.3.4') }), ['169.254.3.4'])
  assert.deepEqual(lanIps({ lo0: [{ family: 'IPv4', address: '127.0.0.1', internal: true }] }), ['127.0.0.1'])
})

rmSync(out, { recursive: true, force: true })
if (failed) { console.log(`\n${failed} fallite`); process.exit(1) }
console.log('\ncheck-pairing: tutto ok')
