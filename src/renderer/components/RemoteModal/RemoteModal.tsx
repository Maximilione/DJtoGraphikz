import React, { useEffect, useRef, useState } from 'react'
import { pushToast } from '../Toasts/Toasts'
import { NO_NETWORK_HINT, noPhoneNetwork } from '../../soundcheck'
import { useModal } from '../../useModal'

interface RemoteModalProps {
  onClose: () => void
}

/** QR + pairing code for the phone remote. Server runs in the main process. */
export function RemoteModal({ onClose }: RemoteModalProps) {
  type Info = { url: string; urls?: string[]; code: string; obsUrl: string; phones?: number }
  const [info, setInfo] = useState<Info | null>(null)
  const [qr, setQr] = useState('')
  const [copied, setCopied] = useState('')
  // More than one network up: the address picked by hand, kept across the 3 s
  // refresh and a new code, dropped only while that network is gone
  const [picked, setPicked] = useState('')
  const url = info?.urls?.includes(picked) ? picked : info?.url ?? ''
  const obsUrl = info?.obsUrl.replace(info.url, url) ?? ''
  // OBS on this machine: an address that survives a change of network
  const obsLocal = obsUrl.replace(/\/\/[^:/]+/, '//127.0.0.1')

  const shown = useRef<Info | null>(null)
  const load = async (i?: Info) => {
    const data = i ?? await window.api.getRemoteInfo()
    shown.current = data
    setInfo(data)
  }
  const drawQr = async (to: string) => {
    // the encoder is loaded here and not with the app: a modal opened once a
    // night does not belong in the chunk every start parses
    const QRCode = (await import('qrcode')).default
    // dark on light with the standard 4-module quiet zone: inverted QRs with
    // a 1-module margin are what the picky phone cameras refuse
    return QRCode.toDataURL(to, {
      width: 260, margin: 4,
      color: { dark: '#000000', light: '#ffffff' },
    })
  }

  const [err, setErr] = useState('')
  useEffect(() => { load().catch(e => setErr((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''))) }, [])
  useEffect(() => {
    if (!url) return
    let stale = false
    drawQr(url).then(d => { if (!stale) setQr(d) }).catch(e => setErr((e as Error).message))
    return () => { stale = true }
  }, [url])
  // Main changes the code by itself after too many wrong ones: a code read
  // once at mount would be a stale one on screen.
  useEffect(() => {
    const t = setInterval(() => {
      window.api.getRemoteInfo().then(d => {
        const s = shown.current
        if (JSON.stringify(s) !== JSON.stringify(d)) { shown.current = d; setInfo(d) }
      }).catch(() => { /* next tick */ })
    }, 3000)
    return () => clearInterval(t)
  }, [])

  type Osc = { enabled: boolean; allow: string; port: number }
  const [osc, setOscState] = useState<Osc | null>(null)
  const [allow, setAllow] = useState('')
  const gotOsc = (o: Osc) => { setOscState(o); setAllow(o.allow) }
  useEffect(() => { window.api.getOsc().then(gotOsc).catch(console.error) }, [])
  const saveOsc = (next: { enabled?: boolean; allow?: string }) => {
    window.api.setOsc(next).then(gotOsc).catch(e => {
      console.error('[OSC] impostazione non salvata:', e)
      // Electron's own prefix is English and names the channel
      pushToast(`OSC non impostato: ${(e as Error).message.replace(/^Error invoking remote method '[^']*': (Error: )?/, '')}`, 'osc-set', undefined, 'err')
    })
  }
  const noNetwork = !!info?.url && noPhoneNetwork(info.url)

  const dialog = useModal<HTMLDivElement>(onClose)

  return (
    <div className="onboarding-backdrop" onClick={onClose}>
      <div ref={dialog} tabIndex={-1} className="onboarding-card" role="dialog" aria-modal="true" aria-label="Remote dal telefono" style={{ width: '340px', alignItems: 'center', textAlign: 'center' }} onClick={e => e.stopPropagation()}>
        <h2>Remote dal telefono</h2>
        <p className="onboarding-hint">
          Telefono sulla <b>stessa rete wifi</b>: inquadra il QR, poi inserisci il codice di abbinamento.
        </p>
        <p className="onboarding-hint">Imposta il blocco automatico del telefono su Mai per la durata del set: lo schermo spento ferma il remote.</p>
        {noNetwork && <div className="u-error">{NO_NETWORK_HINT}</div>}
        {err && <div className="u-error">Remote non disponibile: {err}</div>}
        {qr && <img src={qr} alt="QR" style={{ borderRadius: '8px', width: '260px', height: '260px' }} />}
        {info && (
          <>
            <div style={{ fontFamily: 'var(--font-mono)', fontSize: '12px', color: 'var(--text-secondary)' }}>
              {url}
            </div>
            {info.urls && info.urls.length > 1 && (
              <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
                Il telefono non apre la pagina? Questo computer è su più reti, prova un altro indirizzo:
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', justifyContent: 'center', marginTop: '6px' }}>
                  {info.urls.filter(u => u !== url).map(u => (
                    <button key={u} className="btn btn-secondary btn-sm" style={{ fontFamily: 'var(--font-mono)' }}
                      title="Rifà il QR e l'indirizzo per OBS su questa rete" onClick={() => setPicked(u)}>
                      {new URL(u).hostname}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div style={{
              fontFamily: 'var(--font-mono)', fontSize: '34px', fontWeight: 700,
              letterSpacing: '8px', color: 'var(--accent)',
            }}>
              {info.code}
            </div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)' }}>
              Telefoni collegati: {info.phones ?? 0} di 4 · il quinto scollega il più vecchio
            </div>
            {/* I2: the same output page for OBS (Browser Source) or a browser on
                another computer. Second render: it costs GPU to whoever opens it. */}
            {[
              { to: obsLocal, label: 'OBS su questo computer:', title: "Copia l'indirizzo da incollare in OBS come Browser Source: resta valido anche cambiando rete" },
              ...(obsUrl === obsLocal ? [] : [{ to: obsUrl, label: 'Altro computer:', title: "Copia l'indirizzo per OBS o un browser su un altro computer di questa rete" }]),
            ].map(({ to, label, title }) => (
              <div key={label} style={{ fontSize: '12px', color: 'var(--text-secondary)', display: 'flex', gap: '6px', alignItems: 'center', maxWidth: '100%' }}>
                <span style={{ whiteSpace: 'nowrap' }}>{label}</span>
                <span
                  title={to}
                  style={{ fontFamily: 'var(--font-mono)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {to}
                </span>
                <button
                  className="btn btn-secondary btn-sm"
                  title={title}
                  onClick={() => {
                    navigator.clipboard.writeText(to).then(() => {
                      setCopied(to)
                      setTimeout(() => setCopied(''), 1500)
                    }).catch(e => {
                      console.error('[Remote] copia fallita:', e)
                      pushToast(`Indirizzo non copiato: ${(e as Error).message}`, 'obs-copy', undefined, 'err')
                    })
                  }}
                >
                  {copied === to ? 'Copiato' : 'Copia'}
                </button>
              </div>
            ))}
          </>
        )}
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            className="btn btn-secondary btn-sm"
            title="Scollega telefoni e browser OBS collegati, genera codice e indirizzo nuovi"
            onClick={async () => {
              try {
                const { code, obsUrl } = await window.api.resetRemote()
                if (info) await load({ ...info, code, obsUrl })
              } catch (e) {
                console.error('[Remote] nuovo codice fallito:', e)
                pushToast(`Nuovo codice non riuscito: ${(e as Error).message}`, 'remote-reset', undefined, 'err')
              }
            }}
          >
            Scollega tutti e nuovo codice
          </button>
          <button className="btn btn-primary btn-sm" title="Chiudi la finestra" onClick={onClose}>Chiudi</button>
        </div>
        {osc && (
          <div style={{ width: '100%', borderTop: '1px solid var(--line)', paddingTop: 'var(--s4)', display: 'flex', flexDirection: 'column', gap: 'var(--s2)', textAlign: 'left' }}>
            <button type="button" role="switch" aria-checked={osc.enabled}
              className={`row-item${osc.enabled ? ' active' : ''}`}
              title="Accendi o spegni la ricezione OSC, senza riavviare"
              onClick={() => saveOsc({ enabled: !osc.enabled })}
            >
              <div className={`toggle${osc.enabled ? ' active' : ''}`} />
              <span style={{ color: 'var(--text-primary)' }}>Ricevi comandi OSC</span>
            </button>
            <p className="onboarding-hint">
              OSC è il protocollo di TouchOSC e dei controller di rete.{' '}
              {!osc.enabled ? 'Spento: da acceso ascolta sulla porta UDP 9700.'
                : osc.port ? <>In ascolto sulla porta UDP <b>{osc.port}</b>.</>
                : 'Nessuna porta libera tra 9700 e 9710: non sta ascoltando.'}{' '}
              Finché è acceso, chiunque sulla stessa rete può inviare comandi, senza codice di abbinamento.
            </p>
            {osc.enabled && (
              <input type="text" value={allow} aria-label="Indirizzi ammessi per OSC"
                placeholder="Indirizzi IP ammessi, separati da virgola (vuoto = tutti)"
                title="Solo questi indirizzi possono inviare comandi OSC. Vuoto: qualsiasi dispositivo sulla rete"
                onChange={e => setAllow(e.target.value)}
                onBlur={() => { if (allow !== osc.allow) saveOsc({ allow }) }}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }}
                style={{ width: '100%', fontSize: 'var(--fs-xs)' }} />
            )}
          </div>
        )}
      </div>
    </div>
  )
}
