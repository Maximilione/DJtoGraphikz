import React, { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { BACKUP_MAX_BYTES } from '../../../shared/backupFormat'
import { exportAll, readBackup, restore, type BackupInfo } from '../../backup'
import { useModal } from '../../useModal'

const say = (e: unknown) => (e instanceof Error ? e.message : String(e))
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** "Copia di sicurezza" in the help menu. `showOn`: something is driving or filming the wall, a restore would cut it. */
export function BackupItems({ showOn }: { showOn: boolean }) {
  const [said, setSaid] = useState<{ text: string; err?: boolean } | null>(null)
  const [picked, setPicked] = useState<{ text: string; info: BackupInfo } | null>(null)
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)

  const save = async () => {
    setBusy(true)
    try {
      await window.api.saveBackup('manual', exportAll(localStorage, (await window.api.getAppInfo()).version))
      setSaid({ text: 'Copia salvata in Download. Non include immagini, video e sequenze convertite: sono in ~/.djtographikz/assets e ~/.djtographikz/sequences. Restano fuori anche shader ISF e plugin.' })
    } catch {
      setSaid({ text: 'Copia non riuscita: controlla lo spazio libero e la cartella Download', err: true })
    }
    setBusy(false)
  }

  const pick = async (f: File | undefined) => {
    if (!f) return
    setSaid(null)
    try {
      if (f.size > BACKUP_MAX_BYTES) throw new Error('Il file è troppo grande')
      const text = await f.text()
      setPicked({ text, info: readBackup(text) })
    } catch (e) { setSaid({ text: say(e), err: true }) }
  }

  return (
    <div className="help-group" role="group" aria-labelledby="help-backup">
      <div className="help-title" id="help-backup">Copia di sicurezza</div>
      <button className="btn btn-sm" disabled={busy} onClick={save}
        title="Salva in Download un file con look, scalette, posti, scene, palette, assegnazioni e impostazioni">
        Salva copia di tutto
      </button>
      {said && <div className={said.err ? 'u-error' : 'help-note'} role={said.err ? 'alert' : 'status'}>{said.text}</div>}
      <button className="btn btn-sm btn-danger help-apart" disabled={showOn}
        aria-describedby={showOn ? 'help-backup-off' : undefined}
        onClick={() => file.current?.click()}>
        Ripristina una copia…
      </button>
      {showOn && <div className="help-note" id="help-backup-off">Ferma lo show prima di ripristinare</div>}
      <input ref={file} type="file" accept=".json,application/json" hidden aria-label="File della copia"
        onChange={e => { void pick(e.target.files?.[0]); e.target.value = '' }} />
      {picked && createPortal(<ConfirmRestore {...picked} showOn={showOn} onClose={() => setPicked(null)} />, document.body)}
    </div>
  )
}

function ConfirmRestore({ text, info, showOn, onClose }: { text: string; info: BackupInfo; showOn: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const free = useRef(!showOn)
  free.current = !showOn
  const close = () => { if (!busy) onClose() }
  const dialog = useModal<HTMLDivElement>(close)

  const go = async () => {
    setBusy(true)
    setError('')
    try {
      await restore(localStorage, text, () => free.current)
      location.reload()   // stays busy: nothing to press until the new page is up
    } catch (e) { setError(say(e)); setBusy(false) }
  }

  return (
    <div className="onboarding-backdrop help-over" onClick={close}>
      <div ref={dialog} tabIndex={-1} className="onboarding-card" role="alertdialog" aria-modal="true"
        aria-labelledby="restore-title" aria-describedby="restore-text" onClick={e => e.stopPropagation()}>
        <h2 id="restore-title">Ripristinare questa copia?</h2>
        <div id="restore-text" className="onboarding-hint u-col" style={{ gap: 'var(--s4)' }}>
          <p style={{ margin: 0, color: 'var(--text-primary)' }}>
            Copia del {info.date ? new Date(info.date).toLocaleString('it-IT', { dateStyle: 'long', timeStyle: 'short' }) : 'giorno non indicato'}:{' '}
            {info.looks} look, {plural(info.sequences, 'scaletta', 'scalette')}, {plural(info.venues, 'posto', 'posti')}, {plural(info.scenes, 'scena', 'scene')}.
          </p>
          <p style={{ margin: 0, color: 'var(--text-primary)' }}>
            Sostituisce tutta la preparazione di questo computer. Prima salvo una copia di quella attuale.
          </p>
          <p style={{ margin: 0 }}>
            Le copie automatiche, una al giorno e una prima di ogni ripristino, sono in ~/.djtographikz/backup.
          </p>
        </div>
        {error && <div className="u-error" role="alert">{error}</div>}
        {showOn && !error && <div className="u-error" role="alert">Ferma lo show prima di ripristinare</div>}
        <div className="u-row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <button className="btn btn-secondary" autoFocus disabled={busy} onClick={onClose}>Annulla</button>
          <button className="btn btn-danger" disabled={busy || showOn} onClick={go}>{busy ? 'Ripristino…' : 'Ripristina'}</button>
        </div>
      </div>
    </div>
  )
}
