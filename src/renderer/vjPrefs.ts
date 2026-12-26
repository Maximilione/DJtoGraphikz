import { useSyncExternalStore } from 'react'
import type { EffectId } from '@engine/Engine'
import type { Genre } from '@engine/AutoVJ'
import { GENRES } from './catalog'
import { cleanIds } from './fxPicks'
import type { VjPace } from './phoneCmd'
import { readJson, writeJson } from './storage'
import { CLIP_MODES, type ClipMode } from './vjClips'

/**
 * How the user wants the Auto VJ to work. Module state with listeners, like
 * fxPicks: App hands it to the Auto VJ, the panels and the phone read it.
 * Only the excluded effects, the last genre and the use of the clips are saved. Fixed colours and
 * the pace last as long as the session (and a crash, see sessionResume): found
 * on a week later, in Simple, they would be colours stuck for no reason.
 */
const KEY = 'djtographikz-vj-prefs'
const CLIP_KEY = 'djtographikz-vj-clip'

export interface VjPrefs {
  excluded: EffectId[]
  lastGenre: Genre | null
  keepColors: boolean
  pace: VjPace
  /** a genre was chosen in this session: the last night's one is not proposed any more */
  genrePicked: boolean
  /** when the user's own clips go on (vjClips.ts) */
  clips: ClipMode
}

/** What is on disk is user data: unknown effects and genres drop out. */
export function cleanPrefs(raw: unknown): Pick<VjPrefs, 'excluded' | 'lastGenre'> {
  const r = raw as { excluded?: unknown; lastGenre?: unknown } | null
  return { excluded: cleanIds(r?.excluded), lastGenre: (GENRES.find(g => g.id === r?.lastGenre)?.id as Genre | undefined) ?? null }
}

const cleanClips = (raw: unknown): ClipMode => CLIP_MODES.find(m => m.mode === raw)?.mode ?? 'off'

let prefs: VjPrefs = { ...cleanPrefs(readJson<unknown>(KEY, null)), keepColors: false, pace: 1, genrePicked: false, clips: cleanClips(readJson<unknown>(CLIP_KEY, 'off')) }

const listeners = new Set<() => void>()
function set(patch: Partial<VjPrefs>) {
  prefs = { ...prefs, ...patch }
  if ('excluded' in patch || 'lastGenre' in patch) writeJson(KEY, { excluded: prefs.excluded, lastGenre: prefs.lastGenre })
  if ('clips' in patch) writeJson(CLIP_KEY, prefs.clips)
  listeners.forEach(fn => fn())
}
export function onVjPrefs(fn: () => void): () => void {
  listeners.add(fn)
  return () => { listeners.delete(fn) }
}

export const getVjPrefs = (): VjPrefs => prefs
export const useVjPrefs = (): VjPrefs => useSyncExternalStore(onVjPrefs, getVjPrefs)

export const setExcluded = (id: EffectId, on: boolean) =>
  set({ excluded: on ? cleanIds([...prefs.excluded, id]) : prefs.excluded.filter(x => x !== id) })
export const setKeepColors = (keepColors: boolean) => set({ keepColors })
export const setPace = (pace: VjPace) => set({ pace })
export const setClips = (clips: ClipMode) => set({ clips })
export const pickGenre = (lastGenre: Genre) => set({ lastGenre, genrePicked: true })

/** The one rule for "come l'ultima volta": the last genre, until one is chosen in this session. */
export const proposedGenre = (p: Pick<VjPrefs, 'lastGenre' | 'genrePicked'> = prefs): Genre | null => p.genrePicked ? null : p.lastGenre

export const PACES: { pace: VjPace; label: string }[] = [
  { pace: 2, label: 'Calmo' }, { pace: 1, label: 'Normale' }, { pace: 0.5, label: 'Veloce' },
]
export const paceLabel = (pace: VjPace) => PACES.find(p => p.pace === pace)!.label

/** What of this session differs from the usual, in words; empty = nothing. */
export const sessionPrefsLabel = (p: VjPrefs): string =>
  [p.keepColors && 'Colori fissi', p.pace !== 1 && `Cambi: ${paceLabel(p.pace).toLowerCase()}`].filter(Boolean).join(' · ')
