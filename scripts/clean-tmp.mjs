import { rmSync } from 'node:fs'

/** Chrome's child processes can still write their profile after it exits: a
 * temporary folder left behind must not fail a suite whose checks all passed. */
export function cleanTmp(dir) {
  try { rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }) }
  catch (e) { console.warn(`cartella temporanea non tolta: ${e.message}`) }
}
