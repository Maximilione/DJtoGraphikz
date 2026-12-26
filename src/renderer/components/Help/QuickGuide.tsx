import React from 'react'
import { useModal } from '../../useModal'

interface QuickGuideProps {
  onClose: () => void
}

const h3Style: React.CSSProperties = {
  color: 'var(--accent)',
  fontSize: 13,
  textTransform: 'uppercase',
  letterSpacing: 1,
  margin: '20px 0 6px',
}

const pStyle: React.CSSProperties = {
  color: 'var(--text-secondary)',
  fontSize: 13,
  lineHeight: 1.55,
  margin: '0 0 6px',
}

/** Scrollable quick guide modal. Closes on Escape or backdrop click. */
export function QuickGuide({ onClose }: QuickGuideProps) {
  const dialog = useModal<HTMLDivElement>(onClose)

  return (
    <div className="onboarding-backdrop" onClick={onClose}>
      <div
        ref={dialog}
        tabIndex={-1}
        className="onboarding-card"
        role="dialog"
        aria-modal="true"
        aria-label="Guida rapida"
        onClick={e => e.stopPropagation()}
        style={{ width: 620, maxWidth: '90vw', maxHeight: '80vh', overflowY: 'auto' }}
      >
        <h2>Guida rapida</h2>

        <h3 style={h3Style}>Flusso base</h3>
        <p style={pStyle}>
          1. Scegli l'ingresso audio nel pannello Audio (line-in dal mixer è l'ideale).
          2. Attiva l'AutoVJ con un genere, oppure guida a mano: effetti con i tasti 1-0, post con Q/W/E/R.
          3. Quando qualcosa ti piace, salvalo come look. Da lì in poi il live è richiamare look a tempo.
          Deck, Media, Uscite, Posti e MIDI sono in modalità PRO; LIVE mostra preview, Look Bank e regia (tempo, Auto VJ, scalette).
        </p>
        <p style={pStyle}>
          Attenzione, epilessia fotosensibile: molti effetti, soprattutto Club & Strobo, lampeggiano a tutto schermo,
          e l'Auto VJ li sceglie da solo. Possono scatenare crisi nelle persone fotosensibili: avvisa il pubblico
          all'ingresso. Il limitatore dei lampi, in PRO &gt; Uscite, li riduce ma non elimina il rischio.
        </p>

        <h3 style={h3Style}>Collegare la musica</h3>
        <p style={pStyle}>
          <b>Mixer</b>: dall'uscita REC o BOOTH a un ingresso di linea della scheda audio. Poi scegli quell'ingresso nel pannello Audio.
        </p>
        <p style={pStyle}>
          <b>Controller USB</b>: l'app non sente la sua uscita interna. Collega una sua uscita analogica a un ingresso audio
          del computer. In alternativa usa un cavo audio virtuale, se il software DJ può usarlo come uscita.
        </p>
        <p style={pStyle}>
          <b>Solo portatile</b>: usa il microfono, oppure carica un brano di prova dal pannello Audio.
        </p>
        <p style={pStyle}>
          <b>CDJ con Pro DJ Link o Denon con StagelinQ</b>: dalla rete arrivano solo tempo e titolo del brano. Per far reagire i visual serve comunque il suono, dal mixer.
        </p>

        <h3 style={h3Style}>Look Bank</h3>
        <p style={pStyle}>
          Griglia da 16 slot: click su uno slot vuoto salva lo stato corrente (effetto, post, colori, parametri).
          Click su uno slot pieno lo applica; Shift+click lo sovrascrive; la matita lo rinomina.
          I primi 10 slot si richiamano con Shift+1-0. Alla prima apertura trovi 9 look di fabbrica.
        </p>

        <h3 style={h3Style}>Effetti e parametri</h3>
        <p style={pStyle}>
          Ogni effetto ha 2-3 parametri propri più Velocità e Reazione. Ogni parametro può essere mappato
          all'audio (BASSI, MEDI, ALTI, VOLUME, BATTITO) o a un LFO sincronizzato al BPM: scegli la sorgente
          e regola la Profondità. Se è negativa, inverte il movimento. Rotella sul valore per regolarlo fine;
          doppio clic sul nome riporta al default. Tasto destro su un effetto: lo aggiungi ai preferiti.
        </p>

        <h3 style={h3Style}>Deck A/B</h3>
        <p style={pStyle}>
          Due effetti in parallelo con crossfader e blend mode (mix, add, multiply...). Utile per
          transizioni lunghe: prepara il deck B, poi porta il crossfader a tempo. I look salvano anche
          lo stato del deck B.
        </p>

        <h3 style={h3Style}>Media</h3>
        <p style={pStyle}>
          Immagini, GIF e video si caricano come overlay sopra la grafica generativa, con posizione,
          scala e opacità. Le GIF sono limitate a 720px/240 frame per non saturare la memoria.
        </p>

        <h3 style={h3Style}>Remote: telefono, OSC, MIDI</h3>
        <p style={pStyle}>
          Il pulsante del telefono, in alto, mostra QR e codice: il telefono diventa un telecomando con look, blackout e master.
          OSC (spento di default: si accende nella stessa finestra) riceve su rete locale per integrarsi con altri software. Le superfici MIDI si mappano
          dal pannello MIDI: premi Learn accanto al controllo, poi muovi la manopola o il pad.
        </p>

        <h3 style={h3Style}>ISF</h3>
        <p style={pStyle}>
          Shader ISF personalizzati vanno in ~/.djtographikz/isf e compaiono nella lista effetti
          con i loro parametri. Gli errori di compilazione vengono mostrati senza bloccare il render.
        </p>

        <h3 style={h3Style}>Registrazione</h3>
        <p style={pStyle}>
          Il pulsante rosso in alto registra la preview con la musica (si toglie in PRO &gt; Uscite, «Con la musica»); lo screenshot cattura il frame corrente.
          I file vanno in Download, scritti man mano: se l’app si chiude resta quello registrato fin lì. Il rendering non si ferma durante la registrazione.
        </p>

        <h3 style={h3Style}>Uscite</h3>
        <p style={pStyle}>
          Il pannello Uscite apre una finestra per ogni muro. Un muro LED col suo processore
          (Novastar, Colorlight, Brompton) è un display come gli altri: scegli lo schermo, scrivi
          la risoluzione vera del pannello — anche 1536×256 — e decidi che pezzo della scena
          mostra (tutto, metà, una striscia). Gamma e tetto sono per uscita, perché il LED
          schiaccia i neri e a bianco pieno è inguardabile. Ogni uscita è un render completo:
          se la somma dei pixel è alta il pannello te lo dice.
        </p>

        <h3 style={h3Style}>Posti</h3>
        <p style={pStyle}>
          Il pannello Posti salva il locale, non lo spettacolo: display e risoluzione di uscita,
          i 4 angoli del mapping, scheda audio e gain, nodo ArtNet e master. Dai un nome e salva;
          la seconda serata nello stesso posto si ricarica con un click. Se il display salvato
          non è collegato, il resto si applica lo stesso e te lo dice.
        </p>

        <h3 style={h3Style}>In emergenza</h3>
        <p style={pStyle}>
          B = blackout istantaneo. F = congela il frame. P = panic: torna a uno stato pulito e sicuro.
        </p>

        <div className="onboarding-footer" style={{ marginTop: 20 }}>
          <div style={{ flex: 1 }} />
          <button className="btn btn-primary" onClick={onClose}>Chiudi</button>
        </div>
      </div>
    </div>
  )
}
