# DJtoGraphikz — TODO

Solo voci aperte, in ordine di priorità; le chiuse sono in ARCHIVIO (dettagli nel CHANGELOG). Aggiornato il 2026-12-26 a v0.100.0-beta.
Taglie: S = ore, M = un giorno o due, L = di più.

## 1. SERATA — quello che si vede mentre si suona

- [ ] **Colori delle palette più scuri sul muro** — three.js converte i colori scelti in lineare e nessuno li riporta indietro, quindi a schermo escono più scuri e un po' diversi. La correzione è una riga (`THREE.ColorManagement.enabled = false` in `Engine.ts`), ma cambia l'aspetto di tutti gli effetti e le scene già tarati: guardare prima un confronto affiancato · **S** più il confronto, decisione tua
- [ ] **S6 Taratura delle fasi sull'impianto vero** — 10 minuti registrati dal mixer, cue a mano (`m:ss drop|break`), `yarn check:phases rec.wav --genre hard-tekno --cues rec.cues`, poi ritocco di `PHASE` in `AutoVJ.ts`. A tavolino: 3 drop su 3, 2 pause su 3, 1 falso drop. Con la stessa registrazione: ritoccare `PHASE_DRIVE` e gli override `drive` dei generi · **S**, serve la registrazione
- [ ] **E1 Disegni intermedi degli eroi** — circa 30 pose per eroe (corsa con sguardo indietro, fermo che respira, giro, scivolata, caduta, rialzata, capriola, pugni, calci, raggio), sugli stessi fogli dei vicini; 15–20 generazioni, 20–25 crediti, più un giro di `scripts/toku/ingest.py`. Insieme: i piedi che scivolano in Kaiju Stomp, la testa dell'eroe 3 piccola dell'8–16% in tre fogli, il casco ridisegnato a ogni posa · **M**
- [ ] **Clip dell'Auto VJ nel genere Ambient** — con «Nelle pause» e senza cassa la pausa dura a lungo, quindi una sola clip può restare in onda finché non riparte il ritmo: decidere se farla cambiare · **S**
- [ ] **Clip dell'Auto VJ non segnalata sul telefono** — quando la clip copre l'effetto lo dice solo la console · **S**
- [ ] **Posto caricato mentre suona un file** — quando il file finisce o viene fermato, l'ingresso audio del Posto non si apre · **S**
- [ ] **Pausa automatica con musica a volume basso** — dopo una scelta a mano nel silenzio resta sospesa finché non suonano 8 s senza un fotogramma a zero, e a volume basso può non succedere mai (`musicSince` in `App.tsx`) · **S**
- [ ] **Loghi SVG e WebP trasparenti** — nascono sotto gli effetti; sopra ci vanno da soli solo PNG e testi · **S**

## 2. CODICE — non si vede, ma costa

- [ ] **Regola per i tag** — aggiungere `yarn check:enginestate` e `yarn check:render` ai controlli obbligatori di `CLAUDE.md`: la CI non può lanciarle · **S**, decisione tua
- [ ] **Durata e indice nei WebM registrati** — solo sui computer che non registrano in MP4: i lettori non mostrano la durata e la ricerca è inaffidabile; vuole la riscrittura dell'intestazione a fine registrazione · **M**
- [ ] **Release in bozza finché le tre build non sono finite** — oggi la release diventa pubblica con la prima build pronta, e un avvio a mano della Action da un branch pubblica lo stesso · **S**, decisione tua
- [ ] **Beat a 150 BPM e 30 fps con uno stab in sincope** — 69% dei kick con un beat e 15% dei beat fuori (soglie 85% e 15%): il battito dura 12 fotogrammi esatti e lo stab cade sul bordo della finestra. A 60 e 100 fps, e a 128 e 170 BPM anche a 30 fps, è sopra il 95%. Due correzioni in `BeatTracker.ts` provate e scartate: peggiorano altri tempi. `check:beat` lo stampa come avviso · **M**
- [ ] **`blinds`, `storm` e `kaleidoscope` al limite in `check:palette-use`** — il terzo colore sta attorno alla soglia del 10%: `blinds` fra l'8 e il 10%, `storm` fra il 5 e il 9% con la macchina carica e al 15% da scarica, `kaleidoscope` al 9%. La suite intera può cadere su questi tre da un giro all'altro; decidere se ravvivare il terzo colore o misurare più a lungo · **S**
- [ ] **Aggiornare Electron, electron-vite ed electron-builder**, obbligatorio prima della vendita — Electron 33 è fuori supporto. Su un ramo a parte, mai unito senza la prova sui tre sistemi. Da riverificare: permesso `midiSysex`, evento `console-message`, `protocol.handle` di `djg-media`, bytecode, fuse in `scripts/afterPack.cjs`, `contextIsolation` e preload, codec di `MediaRecorder`, versioni minime dei sistemi, lingue di Chromium con `en-US` sempre inclusa, AppImage · **L**
- [ ] **Fuoco perso dopo la rinomina di un look** — confermata con Invio, lo Spazio successivo batte il TAP · **S**
- [ ] **Miniatura sbagliata di un look con shader** — salvato senza immagine può mostrare quella di un altro shader con un ingresso dallo stesso nome · **S**
- [ ] **Interfaccia stretta** — in Live gli avvisi coprono di pochi pixel la barra in alto; con la console a 390 px «espandi» e «proiettore non collegato» si sovrappongono al passo 1 · **S**
- [ ] **Shader che leggono un pixel fisso con `texture2D`** — non vengono riconosciuti come memoria: a un passo della scala vengono ricampionati invece di ripartire · **S**
- [ ] **`check:render` instabile di un livello** — «add: il fondo nero cambia il visual» è caduto una volta su due in un giro · **S**
- [ ] **Scatto alla prima comparsa di un effetto** — ora si misura (righe `[FirstDraw]` nel log): valutare `compileAsync` solo se i log di una serata mostrano il problema · **M**
- [ ] **LED dei pad con nomi diversi** — si accendono solo se ingresso e uscita del controller hanno lo stesso nome; altrimenti serve la scelta dell'uscita a mano · **S**

## 3. PROVE — vogliono una persona o un apparecchio, zero codice

- [ ] **Limitatore dei lampi** — registrare `flash` a 185 BPM e `strobegrid` a 155 e 200 BPM con il limitatore acceso, misurarli con IRIS, conservare i rapporti e giudicarli a occhio in sala. Le suite provano solo la regola interna
- [ ] **Registrazione con la musica** — almeno un'ora con la scheda vera, staccandola e riattaccandola: sincronia fra suono e immagine, fps con reel e REC insieme. `node scripts/check-recmedia.mjs` su macOS, Windows e Linux dice se lì si registra in MP4
- [ ] **Copia di sicurezza** — salvataggio e ripristino nell'app installata, con un'uscita aperta in finestra, poi su Windows e Linux
- [ ] **LED dei pad e PAR con canali in più** — controller vero (note e CC, cavo staccato, spegnimento alla chiusura, LED che si spengono da soli al rilascio) e fari veri da 7-8 canali e RGBW
- [ ] **Auto VJ con materiale proprio** — clip vere MP4 e HAP «Nelle pause» e «Ogni 4 scene», logo «Sul drop» e «Nelle pause», grafiche che tornano dopo un crash della console
- [ ] **Immagine di prova** — su un proiettore vero, dritto e capovolto
- [ ] **Brano dimostrativo** — ascoltarlo dalle casse; timbri e volumi in `src/renderer/demoTrack.ts`
- [ ] **Telefono vero per la v0.100** — BLACK tenuto 90 s, scritta e logo mandati sul muro da iPhone e Android, sezione Auto VJ con «SICURO?» e ANNULLA, testata con «LAMPI LIMITATI»
- [ ] **App installata, menu Aiuto** — Licenze, copia per l'assistenza ed Esci con il proiettore a schermo intero
- [ ] **Hardware vero per la v0.99.1** — uscite ritagliate affiancate su due proiettori, OBS con i due indirizzi nuovi, icona nel Dock e Cmd+H, telefono abbinato di nuovo dopo l'aggiornamento, registrazione lunga chiudendo l'app
- [ ] **Sospetti del controllo a cento punti di vista, da confermare su macchine vere** — gamepad muto con la console coperta da un'app a schermo intero (macOS); messaggio giusto con la fotocamera negata (macOS); permesso Rete locale negato, luci spente senza spiegazione (macOS 15+); Win+M o «Mostra desktop» che riducono a icona il proiettore (Windows); porta ALSA «Midi Through» mostrata come controller (Linux); uscita sul monitor sbagliato con Electron su Wayland nativo (Linux)
- [ ] **Effetti nuovi della v0.99 in sala** — con musica vera e post accesi; costo di Bandiera, Elettromagnete, Corona e Saldatori a macchina scarica (media 5–6 ms in Full HD, picchi oltre); resa su Windows
- [ ] **Hardware vero per la v0.98** — proiettore ricollegato da un'altra porta, driver grafico caduto, schermo a 120/144 Hz, clip corta in loop sul deck B, due porte MIDI con clock, controller staccato a pad premuto
- [ ] **Telefono vero (T1–T10, v0.95–0.96.1)** — iOS e Android: schermo che resta acceso, fader relativi, pressione lunga per salvare un look, SSE e puntino del beat, abbinamenti dopo un riavvio dell'app, PANIC → ANNULLA
- [ ] **iPad vero (T11, v0.97.0)** — 100dvh in Safari, margini di sicurezza, scorrimento per colonna, rotazione; in verticale LIVE/MIX forse bassi (alzare a ~60% se serve)
- [ ] **Percorso a tastiera al buio**, senza mouse: audio → effetto → parametro → salva look → richiama → Auto VJ → blackout → uscita dall'editor GLSL (`plans/02-track-a-redesign.md:162`). Il percorso è già provato da `scripts/check-keyboard.mjs`, resta la prova di una persona al buio: dalla griglia al Look Bank sono una sessantina di Tab
- [ ] **I2 Uscita dentro OBS** — fatta in v0.54.0, mai provata in OBS
- [ ] **I6 Pixel mapping su un pannello LED vero** — fatto in v0.52.0
- [ ] **I3 Pro DJ Link su un CDJ vero** — fatto in v0.55.0
- [ ] **Installer Windows** — header e sidebar NSIS fatti in v0.85.0 (`build/make-nsis-art.py`), mai visti su Windows
- [ ] **Clip HAP vere sul deck video** — HapY, HapA, HapM, Hap7, HapH (v0.93.0) provate solo su frame sintetici: aprire clip di un pacchetto VJ, anche su Windows
- [ ] **`/impeccable audit` di nuovo** — l'audit del 2026-12-17 è tutto chiuso: rifarlo per il punteggio nuovo, quando serve

## 4. DA COSTRUIRE, SENZA FRETTA

- [ ] **I3b StagelinQ (Denon) e titolo del brano** — nessun codice StagelinQ in `src/`; il titolo vuole la sessione dbserver TCP che `prodjlink.ts` non apre · **L**

## PARCHEGGIO — addon nativi

- [ ] **Ableton Link** — verificato il 2026-10-01: non esiste un'implementazione JS pura; i due pacchetti sono addon nativi da ricompilare a ogni aggiornamento di Electron. La resa equivalente c'è già con il MIDI Clock. Se mai: processo ponte separato (binario Link → OSC/UDP)
- [ ] **Syphon/Spout** — condivisione di texture GPU
- [ ] **NDI** — video via rete (SDK nativo); l'uscita OBS copre lo stesso uso
- Pixel sorting come post: rimandato, costoso e di nicchia.

## ARCHIVIO — fatto

### Chiuse il 2026-12-26 (v0.98 → v0.100)

- [x] **Dal TODO**: BLACK dal telefono oltre 60 s, comandi tenuti uno sopra l'altro, N8 piede di Kaiju Stomp, «Prova» di un passo che spegne l'Auto VJ, shader a più passate che non ripartono, pulizia delle sequenze convertite, `chatter` e gli altri colori del catalogo, C29b, beat a 30 fps sui ritmi sincopati (resta il limite a 150 BPM), percorso a tastiera provato da una suite
- [x] **Sicurezza in sala**: limitatore dei lampi su schermo, pixel map e luci; avviso luci lampeggianti
- [x] **Registrazione**: musica dentro REC e reel, MP4 dove il computer lo permette, serata intera su disco
- [x] **Auto VJ**: prossima scena, «Non mostrarlo più», colori fissi, ritmo dei cambi, genere dell'ultima volta, shader importati e clip proprie nella rotazione
- [x] **Overlay**: fusione luce, logo pulito sopra gli effetti anche in BLACK, logo che entra da solo e torna al riavvio, scritte e loghi dal telefono
- [x] **Uscite e apparecchi**: immagine di prova, specchia e capovolgi, LED dei pad MIDI, PAR con canali in più e bianco
- [x] **Preparazione**: copia di sicurezza e ripristino, brano dimostrativo, assistenza e guida ai collegamenti audio
- [x] **Controllo da cento punti di vista**: 337 difetti confermati, 333 chiusi nella v0.99.1

### Chiuse fra il 2026-12-17 e il 2026-12-18 (v0.94 → v0.97)

- [x] **T1–T11 Telefono e tablet** (audit Fable 2026-12-18) — T1 sicurezza dal vivo v0.95.0 (30c2451); T2 abbinamenti su disco, T3 fader relativi, T4 parità col desktop, T5 salva look, T6 SSE + segnale audio, T7 cataloghi aggiornati, T8 shader ISF, T9 rifiniture in v0.96.0 (3833492, 59d8ea9, e4a44de); T10 pagina in `src/main/remote-page.html` v0.96.1 (c81ebb8); T11 pannello da tablet v0.97.0 (427d242, 79b49cd)
- [x] **C29 Buchi nelle suite** — v0.94.3: `check:render` sui pixel finali di due Engine veri; resta C29b
- [x] **dmg in Finder** — v0.94.4: piastra chiara sotto le etichette delle icone (`scripts/make-dmg-background.py`)
- [x] **Audit interfaccia 2026-12-17** — A1–A24, A29, UI25–UI31 tutte chiuse (report in `.impeccable/audit/2026-12-17T10-29-32Z__project.md`)

### Chiuse il 2026-12-17 (v0.91.0 → v0.93.0)

- [x] **N1 Intensità dei post per scena** — fatto in v0.91.0-beta (a5212d6): `Scene.amounts` fino a `setActivePosts`; mirror kaleido in trance/psy, displace 0,3 in pausa · check:autovj
- [x] **UI25 Icone come glifi Unicode/emoji** — fatto in v0.91.1-beta (02df776): set SVG in `Icons.tsx` per tutte le azioni; glifi per effetto tolti (miniatura + nome). Restano glifi di stato non elencati: ▶ ◀ ⏸ ■ ▾ ⚠ e ✓/!/✕ del Soundcheck
- [x] **UI26 Pro a 900px con cassetto aperto** — fatto in v0.91.2-beta (45228c1). La causa era l'altezza, non la larghezza: l'anteprima compatta aveva 220px fissi e spingeva il deck fuori dal fondo. Ora cede fino a 120px. Il cassetto sopra il centro l'ho provato e scartato: copriva Look Bank e anteprima, e il deck finiva tagliato peggio
- [x] **UI27 reduced-motion** — fatto in v0.91.3-beta (6a872ae): restano le dissolvenze di colore, bordo e opacità, scattano solo transform e lo scivolamento del toast. Verificato con Chrome headless e `--force-prefers-reduced-motion` sul CSS buildato
- [x] **UI28 Nessun titolo nella UI principale** — fatto in v0.91.4-beta (204bda2): h2 attorno al bottone di ogni pannello (`Panel.tsx`, `display: contents`), h1 sul nome dell'app, nascosto solo alla vista sotto i 1500px. Albero di accessibilità via CDP: da 0 a 14 titoli
- [x] **UI31 Glifi di stato rimasti** — fatto in v0.91.5-beta (73d56cd): 9 icone in più in `Icons.tsx` (play, pausa, passo prima/dopo, chevron giù/su/destra, avviso, spunta), e i marcatori CSS fatti con la stessa forma come mask. Restano solo ● ○ disegnati sul canvas dello spettro audio
- [x] **A1 Auto VJ che guida camera master e Intensità** — fatto in v0.92.0-beta (c0b248b), deciso «per fase»: `PHASE_DRIVE` in `AutoVJ.ts` con override per genere (`drive`), niente campi nelle scene. Vince la mano fino alla fase dopo, «Ferma qui» lo sospende, spegnendo tornano i valori di prima · check:autovj
- [x] **Quota di localStorage piena** — verificato il 2026-12-17 su v0.92.0-beta, senza modifiche al codice: interfaccia buildata in Chrome headless via CDP, localStorage riempito (5,2 M caratteri), poi «Salva» su un preset: compare il toast rosso «Spazio di salvataggio esaurito», il preset non entra né in elenco né in storage. Controprova a spazio libero: salvato, in elenco, toast verde
- [x] **UI30 CTA "Grafiche in automatico" in Simple** — fatto in v0.92.1-beta (1d31eef): passi 1–2 in un'area che scorre (`.sf-steps`), passo 3 sotto come piede invece che sticky. Via CDP a 1280×600, colonna a metà scorrimento: tessere coperte da 6 a 0
- [x] **N2 Isocontour: cursore `pace` debole** — fatto in v0.92.2-beta (506f639) senza cambiare l'aspetto di default: clock per parametro di tipo `bass` (integrale su `uBassTime`), `pace` passa a quello. A 1 immagine identica al pixel (`shader-preview`, diff 0,0); velocità del moto spinto dai bassi 0,15–1,35 invece di 0,6–0,9 tra pace 0 e 2 · check:rateclock, check:glsl
- [x] **N6 Pulsar e Lissajous a 4K** — fatto in v0.93.0-beta (025b85a, 0994319): a 4K Pulsar da 14,8–16,7 a 5,4–7,9 ms, Lissajous da 14,4–15,9 a 6,8–7,1 (`scripts/shader-bench.py`, M1 Max); immagine identica, diff media < 0,1/255
- [x] **Q4b Altre varianti HAP** — fatto in v0.93.0-beta (5fe683a, 1f33de2): HapY, HapA, HapM, Hap7, HapH; prove offline, decoder di ffmpeg come riscontro, lettura dei pixel su GPU (ANGLE Metal). ProRes resta fuori (Chromium non lo decodifica); Hap7/HapH senza BPTC danno errore chiaro; mai provato su Windows/Linux
- [x] **N11 Import di una scaletta** — fatto in v0.93.0-beta (d965d3f): lettura e `JSON.parse` in un worker; fermo massimo della finestra da ~75 a 17–25 ms su 126 MB
- [x] **Icone disegnate per i 118 effetti** — chiusa il 2026-12-17 senza codice, per tua decisione: le tessere hanno già miniatura animata e nome, un glifo per effetto sarebbe un doppione (lo stesso motivo per cui UI25 li aveva tolti)
- [x] **C22 Allineamento della lingua** — chiusa il 2026-12-17 per tua decisione: termini tecnici tenuti di proposito (Learn, TAP, mix/add/screen/multiply/diff), elencati in CLAUDE.md › Convenzioni; "Custom" non compare più nell'interfaccia

### Chiuse fra il 2026-12-03 e il 2026-12-17 (v0.85 → v0.90)

**Subito**
- [x] **R2 Codice di abbinamento in chiaro nel log** — `remote-server.ts:341` scrive il codice a 6 cifre nel log di sessione; chi riceve un log per una diagnosi riceve anche il codice. Toglierlo o mascherarlo · **S** — **fatto in v0.85.0-beta: tolto dalla riga di avvio, e il log maschera comunque `pairing code NNNNNN`**
- [x] **R4 Esito della serata** — ricavato dal log `~/.djtographikz/logs/20261128-223806.log` (v0.83.0-beta, 28 nov 22:38 → 29 nov 04:02, 5 h 25 min, proiettore 1920×1080):
  - **Tenuta:** 60 fps di mediana, 4 campioni su 3895 sotto i 50, mai sotto i 30; nessun buco nei battiti di salute, nessun blackout, ritardo massimo dell'ultimo fotogramma 25 ms.
  - **Scala di rendering:** piena per l'89% del tempo. Sotto il 100% solo Pulsar (34 minuti di fila al 65–70%) e Lissajous (fino al 52%). I tre tokusatsu, Tube Men e Dentiere sempre al 100%.
  - **Audio:** la scheda è caduta tre volte (22:29, 22:58, 23:28); ogni volta `getUserMedia failed: OverconstrainedError` e ripiego sull'ingresso di default. Dopo le 23:28 più niente. Vedi R5.
  - **MIDI:** `access denied/unavailable` all'avvio, in entrambe le sessioni. Il controller era scollegato, ma la causa era un permesso negato dall'app: vedi R6.
  - **Uso:** 78 effetti diversi, 147 cambi (65 fra mezzanotte e l'una, 4 dopo le tre). I più tenuti: Gyroid 71 min, Pulsar 36, Singularity 25, Titan Hand 24, Robo vs Kaiju 22, Isocontour 20.
  - **Non ricavabile dal log:** beat, BPM ×½/×2, fasi e stato dell'Auto VJ, nome dell'ingresso audio, resa a occhio sul proiettore. Il 4K non è stato provato: l'uscita era 1080p. Vedi C27.
- [x] **R5 Scheda audio persa tre volte in serata** — dopo ogni caduta l'app ripiega sull'ingresso di default, e il log non dice quale: se era il microfono del portatile, dalle 23:28 alle 04:02 i visual hanno seguito la sala e non il mixer. Da capire: perché la scheda cade (cavo, hub, risparmio energetico), se al suo ritorno l'app la riprende da sola (`AudioAnalyzer.ts`, `shared/audioInput.ts`), e far comparire un avviso fisso quando l'ingresso non è più quello scelto · **S/M**, la prima parte è tua — **fatto in v0.85.0-beta per la parte di codice: l'app ricorda l'ingresso scelto, lo riprende al ritorno (anche con id nuovo), avviso fisso in ogni modalità, il log scrive l'ingresso in uso. **Resta tuo:** capire perché la scheda cade (cavo, hub, risparmio energetico) e provare staccandola davvero**
- [x] **R6 MIDI negato all'avvio** — non era il controller scollegato: il processo principale rifiutava il permesso `midiSysex`, quindi il MIDI non partiva mai. Corretto in v0.84.1-beta, verificato in una finestra Electron 33 nuda (rifiutato senza il permesso, `OK` con). **Da provare con un controller vero**: learn, clock, pad

**Audit interfaccia 2026-12-17 (v0.90.0-beta)**
- [x] **A1 Top bar a 900px** — camera/registra/telefono finiscono sotto FREEZE e PANIC; "0%" del master sotto il cursore (P1) — **fatto in v0.90.0-beta**
- [x] **A2 PANIC tocca la camera a 1280 in Simple** (P1) — **fatto in v0.90.0-beta**
- [x] **A3 Pro a 900 con cassetto aperto** — 300+320+80px di colonne, il palco viene tagliato (P2) — **fatto in v0.90.0-beta**
- [x] **A4 Splitter con massimi fissi (560/680)** — ignorano la finestra, le misure salvate stringono uno schermo piccolo (P2) — **fatto in v0.90.0-beta**
- [x] **A5 Breakpoint invertito** — sidebar più larga sotto 1100px (300) che sopra (272) (P3) — **fatto in v0.90.0-beta**
- [x] **A6 NumberInput senza nome/ruolo/valore** — `NumberInput.tsx:100`, in ogni SliderRow (P1) — **fatto in v0.90.0-beta**
- [x] **A7 8 controlli senza etichetta** — OutputsPanel 125/142/146/160, MappingPanel 114, DmxPanel 121, Onboarding 76, LookBank 202 (P1) — **fatto in v0.90.0-beta**
- [x] **A8 HelpMenu senza role/aria-modal** — i tasti rapidi globali scattano col menu aperto (P1) — **fatto in v0.90.0-beta**
- [x] **A9 Riordino look e passi solo con drag** — nessuna alternativa da tastiera (LookBank 185, PresetPanel 610) (P2) — **fatto in v0.90.0-beta**
- [x] **A10 Rinomina/elimina sui pad visibili solo in hover** (`global.css:1184`) (P2) — **fatto in v0.90.0-beta**
- [x] **A11 LookBank senza onDragEnd** — drag annullato lascia `dragFrom` vecchio, un drop dopo scambia i look sbagliati (P2) — **fatto in v0.90.0-beta**
- [x] **A12 Splitter senza aria-valuenow/min/max** (P3) — **fatto in v0.90.0-beta**
- [x] **A13 `.media-toggle` 28×14px** — sotto i 24px (P3) — **fatto in v0.90.0-beta**
- [x] **A14 Splitter: scrittura su :root + lettura clientWidth a ogni pointermove** — niente rAF (P2) — **fatto in v0.90.0-beta**
- [x] **A15 Cattura GIF: setState sul percorso di render** (`App.tsx:884`) (P2) — **fatto in v0.90.0-beta**
- [x] **A16 Rampa luminosità "Ripristina": setState in rAF per 400 ms** (`App.tsx:1928`) (P3) — **fatto in v0.90.0-beta**
- [x] **A17 `.toggle::after` anima `left`** invece di transform (P3) — **fatto in v0.90.0-beta**
- [x] **A18 Livelli collassati dal total black** — `--bg0`=`--bg1`, `--text-muted`=`--text-secondary` (P2) — **per scelta, non cambiato: il total black di v0.89 è voluto e il testo ha due livelli di proposito; la separazione passa ai bordi (A19)**
- [x] **A19 `--line` 1.8:1 sul nero** — bordi sotto il 3:1 dei componenti non testuali (P2) — **fatto in v0.90.0-beta**
- [x] **A20 Verde neon `#00ff88` residuo** — spettro AudioPanel 414/431/446, MappingPanel 135 (P2) — **fatto in v0.90.0-beta**
- [x] **A21 Tasto B/F/P nei bottoni d'emergenza a 3.6:1** (P2) — **fatto in v0.90.0-beta**
- [x] **A22 Due rossi** — `--danger` #FF8078 cablato accanto a `--danger-high-em` (P3) — **fatto in v0.90.0-beta**
- [x] **A23 Selettori definiti tre volte** — `.look-slot .look-num` (global 1125/1156, features 374), `.sidebar-right` morto (P3) — **fatto in v0.90.0-beta**
- [x] **A24 Segnaposto "Cerca effetti…" 3.7:1; pallini palette 7px** (P3) — **fatto in v0.90.0-beta**
- [x] **A29 Alt+frecce su/giù nella Look Bank** — salta di 4 slot; in Simple a 900px la griglia ha 2 colonne, su/giù non segue la riga che si vede · **S** (P3) — **fatto in v0.90.0-beta: legge le colonne vere della griglia e salta gli slot nascosti**

**Serata**
- [x] **S10 Post F1–F6 nelle scene Auto VJ** — `feedback` è in 25 scene su 545; `frame-glitch`, `outline`, `displace`, `rgb-delay` e `mirror` in una ciascuno. Distribuirli per fase (warp nel groove ipnotico, glitch e outline al picco). Aspettava una serata a mano: c'è stata · **M** — **fatto in v0.85.0-beta: 276 scene su 545 portano uno dei sei post, con regola per fase e genere. Da giudicare con musica: displace a piena intensità nelle pause, outline che scurisce il picco al 35%**
- [x] **S11 Drop dentro il cooldown del cambio canzone** — i 60 s di `TrackChange.ts` assorbono anche un drop: la scaletta non avanza sul momento più forte del pezzo · **S** — **fatto in v0.85.0-beta: dopo un cambio da tempo o tonalità un drop passa una volta, se la sua pausa è iniziata dopo. Costo noto: un cambio debole seguito da pausa e drop entro un minuto gira due pagine**
- [x] **E2 Cursore Velocità in Pistons e Turbine** — il motore non passa `speed` agli shader, scala solo `uTime`. In Pistons i pistoni stanno sul battito e il cursore muove solo le luci; in Turbine la sfocatura non lo segue. Serve un clock di battito integrato con la velocità, come uniform nuovo · **S/M** — **fatto in v0.85.0-beta con il clock integrato per parametro**
- [x] **N3 Doppia girata con il CDJ collegato** — l'ascolto dall'audio riprende 30 s dopo ogni nuovo brano del Pro DJ Link, quindi il primo drop di quel brano gira una seconda pagina di scaletta (`TrackChange.ts`, `feedProLink`) · **S** — **fatto in v0.85.0-beta: con il CDJ sul link l'ascolto dall'audio resta spento, torna 30 s dopo che il link tace**
- [x] **N9 Titan Hand fuori griglia** — la coreografia gira su `tempoClock`: a valori di **Tempo** diversi da 0,5 / 1 / 2 non cade sul battito, come succedeva a Kaiju Stomp prima della correzione · **S**
- [x] **S12 Grafica di passo esportabile** — `exportSequences` esporta le immagini per percorso: una scaletta portata su un altro computer perde la grafica · **S/M** — **fatto in v0.85.0-beta: export v2 con immagini e GIF dentro (8 MB a file, 96 in tutto)**

**Codice**
- [x] **C25 Clock moltiplicato per un parametro** — la regola del progetto lo vieta (muovere il cursore fa saltare l'immagine di una quantità che cresce col tempo), ma l'audit ne ha contati una quarantina: aegis, agate, armillary, aurora, barcode, beamfield, cage, chainfence, chevrons, escher, fluxlines, glitch, gyroid, halftone, hypercube, inkflow, isocontour, lasers, matrix, medusae, moire, mycelium, ringworld, roll, singularity, spaceghost, static, telemetry, tribal, truchet, tunnel, vortex, waves, android, downpour, datacenter, più `titanhand.frag:535`, `robokaiju.frag:521`, `kaijustomp.frag:512`. Alcuni sono quantizzati di proposito (glitch): vanno guardati uno per uno · **M** — **fatto in v0.85.0-beta: meccanismo `clock` in `EffectParams.ts`, 35 parametri convertiti. Lasciati di proposito perché quantizzati: glitch `fps`, truchet `flip`, robokaiju `pace`**
- [x] **C27 Registro diagnostico** (`plans/03-track-b-logging.md`, 2 caselle su 16) — righe in JSON, newline tolti anche dal messaggio (un renderer può forgiare una riga), redazione di nome utente e percorsi, pacchetto zip da mandare. L'invio remoto facoltativo (B3) viene dopo e solo se serve · **M**, B3 **L** — **fatto in v0.85.0-beta: rotazione, righe non falsificabili, redazione, pacchetto zip (8 caselle su 16 nel piano). Scelta: testo rigido al posto del JSON Lines. **Aperto:** invio remoto (B3), che manda dati fuori dalla macchina: decisione tua**
- [x] **C34 Il log non racconta la serata** — mancano BPM e modo BPM, fase e stato dell'Auto VJ, nome dell'ingresso audio in uso, scaletta in corso: R4 si è potuto ricavare solo per metà. Una riga ogni 30–60 s basta. Insieme: rotazione oltre i 5 MB, oggi il log si ferma e passano solo i `fatal` (5 ore e mezza hanno fatto 0,8 MB, quindi non urgente) · **S** — **fatto in v0.85.0-beta: riga `[show]` ogni 30 s**
- [x] **C26 Controllo "dirty" in `renderFrame()`** — rimandato dal redesign (`plans/02-track-a-redesign.md:322`); il divieto sul motore non vale più · **M** — **chiuso come superato: in un motore dove tempo e audio si muovono a ogni fotogramma un controllo "niente è cambiato" non scatta mai; blackout, freeze, post asciutti e camera neutra saltano già il loro lavoro**
- [x] **C33 Pulsar e Lissajous troppo pesanti a 1080p** — in serata Pulsar è rimasto 34 minuti al 65–70% di scala, Lissajous è sceso al 52%. Pulsar: fino a 96 fette × 3 rumori per pixel (`pulsar.frag:117`); Lissajous: 3 × 160 segmenti (`lissajous.frag:45`). Portarli a scala piena senza cambiare l'immagine · **S/M** — **fatto in v0.85.0-beta: Pulsar da 11,7 a 5,8 ms, Lissajous da 12,5 a 6,2 ms a 1080p. Da confermare in serata che restano al 100% di scala**
- [x] **C32 Costi a 4K non misurati** — il 4K non è mai stato provato dal vivo (la serata era a 1080p); Jackpot mai misurato; Titan Hand e Kaiju Stomp non rimisurati dopo l'anti-sfarfallio; conferma dal log dell'app che la scala di rendering risale (corretta in v0.83.0, mai vista) · **S** — **misurato il 2026-12-03 (default): Jackpot 2,7 ms a 1080p e 4,6 a 4K; Titan Hand 3,7 e 7,9; Kaiju Stomp 2,7 e 7,2. Vedi N6 per il 4K**
- [x] **C23 Palette rimossa ancora nel ciclo colori** — resta nel ciclo in corso fino al prossimo cambio nel selettore · **S** — **fatto in v0.85.0-beta**
- [x] **C24 `pow` a base forse negativa** — non verificati: `imgbeat.frag:136,185`, `kickworks.frag:248`, `static.frag:108`, `lissajous.frag:107` · **S** — **verificato il 2026-12-03: in nessuno dei quattro la base può scendere sotto zero, niente da correggere**
- [x] **N4 "Annulla" sulla rimozione di una palette non la rimette nel ciclo colori** · **S** — **fatto in v0.85.0-beta: Annulla rimette la palette al suo posto e nel ciclo**
- [x] **N10 Il log distingue male chi scrive** — un renderer può ancora scrivere sotto `output/health` passando da `log:renderer`; la sorgente andrebbe decisa da `event.sender`. Redazione: marche non Apple ("Bose di …") e nomi sotto le 4 lettere non mascherati · **S**
- [x] **N12 Il pannello audio salva l'ingresso di ripiego** — dopo una caduta il menu si sposta sul ripiego e ne salva l'id: al prossimo avvio si parte da lì (`AudioPanel.tsx`) · **S**
- [x] **N5 Idle sul silenzio fermo dopo aver spento l'Auto VJ** — `lastFx` non si aggiorna con l'Auto VJ acceso: appena spento, il primo fotogramma vede un effetto cambiato e blocca l'idle finché non passano 8 s di musica (`App.tsx`) · **S**
- [x] **N7 Immagini degli shader custom fuori dall'export delle scalette** (`Preset.customImageInputs`) · **S**
- [x] **C30 OSC senza autenticazione** — chiunque in rete locale può dare blackout o panic su UDP 9700. Chiuderlo rompe i controller già configurati: **decisione tua** (per esempio lista di indirizzi ammessi, spenta di default) · **S** — **fatto in v0.85.0-beta: OSC spento di default, interruttore e lista di indirizzi nella finestra Remote. Chi lo usa deve riaccenderlo una volta**
- [x] **C28 `idleBefore` non azzerato al cambio dell'Auto VJ** — `App.tsx`, variabile chiusa in un effetto; innocuo per costruzione, solo pulizia · **S** — **fatto in v0.85.0-beta; nessun ripristino sbagliato era possibile**
- [x] **C31 Pulizia dell'interfaccia** — 287 stili inline (lo stile dell'etichetta con casella è ricopiato in 8 punti), regole CSS sovrascritte o morte, uniform dichiarati e mai usati in quasi tutti gli shader. Nessun effetto per chi usa l'app · **M**, bassa — **fatto in v0.85.0-beta per la parte utile: classe `.check-row` al posto di 8 stili inline, CSS morto rimosso. Gli altri stili inline e gli uniform inutilizzati restano, senza effetto per chi usa l'app**

**Da costruire**
- [x] **Grafica dell'installer Windows** — `build.nsis` senza header né sidebar · **S** — **fatto in v0.85.0-beta (`build/make-nsis-art.py`), **mai visto su Windows**. Nello stesso giro: `build/icon.png` era lo screenshot di una pagina di errore, rigenerato dal logo**

**Prove**
- [x] **CI su Linux** — le suite offline del job `verify` girano verdi a ogni tag da v0.85.0. Una build Linux di v0.87.0 è caduta su `Unexpected end of JSON input` di electron-builder; v0.89.0 è passata: errore transitorio, da guardare solo se torna

### Audit backend 2026-12-10 (v0.87.0-beta) — fatto

Elenco delle segnalazioni in `plans/audit-backend-2026-12-10.md`, correzioni nel CHANGELOG alla voce 0.87.0-beta. Voci basse dell'audit senza un commit dedicato nel batch, da riverificare: beat a 30 fps sui ritmi sincopati, shader importati compilati ma non cronometrati, modello 3D e ISF che bloccano il thread di render mentre caricano.

### Roadmap 2026-09 → 2026-12 (v0.41 → v0.84) — fatto

Voci spostate qui dal riordino del 2026-12-03. I residui scritti dentro una voce sono ripresi come voci aperte in cima.

- [x] **I1 MIDI Clock in ingresso** — BPM **esatto** e fase della battuta dal mixer/CDJ/Traktor invece che stimati dall'aria. È il grosso del valore di Ableton Link (parcheggiato perché richiede addon nativo) su un canale già aperto dalla v0.11. Nota tecnica: il clock è un messaggio da 1 byte e oggi viene scartato in `midi.ts` dal controllo `data.length < 2` · **S** — **fatto in v0.41.0-beta**
- [x] **Q1 Camera master** — zoom, rotazione, pan, tiling a specchio e push-in sul kick applicati nel master shader **prima** del sampling: agisce su tutti e 35 gli effetti e sui ~3.700 ISF insieme. Nessun'altra modifica ha questa leva sulla varietà · **S/M** — **fatto in v0.45.0-beta**
- [x] **P1 Prova a secco con un file audio** — trascini un mp3/wav (o la registrazione di un tuo set) e l'app lo analizza al posto del line-in, con play/scrub. Sblocca "Test con musica vera" (Ordine di lavoro n.1): tutto il lavoro su beat e BPM oggi è verificabile solo in serata · **S/M** — **fatto in v0.42.0-beta**
- [x] **S1 FX momentanei (tieni premuto)** — tieni il tasto: l'effetto è attivo; molli: torna com'era. Vale per post-FX, look e note MIDI (note-on/note-off) e per il tap sul telefono. Risolve il classico "ho acceso lo strobe e me lo sono dimenticato". Serve distinguere keydown/keyup, il wet è già animabile · **S** — **fatto in v0.43.0-beta**
- [x] **S3 Macro "Intensità"** — un fader unico (tastiera + MIDI + telefono) che alza insieme densità, velocità, reattività della scena e il wet della catena post, con un peso per parametro. Sotto pressione un comando batte cinque slider · **M** — **fatto in v0.44.0-beta**
- [x] **P2 Profili locale** — display di output, risoluzione, i 4 angoli del mapping, device audio, gain, ArtNet e master salvati come "posto". La seconda serata nello stesso locale torna a un click · **S/M** — **fatto in v0.46.0-beta**
- [x] **Test con musica vera** — set techno in line-in: beat, BPM ×½/×2, envelope, AutoVJ, grade sul proiettore, FPS in 4K. Tara tutto il lavoro audio mai sentito davvero. In mano all'utente, ma **P1 lo rende ripetibile in cinque minuti** invece che una volta a serata · zero codice, 1 serata — **fatto in serata dall'utente** (segnato il 2026-12-03; esito e tarature da annotare qui)
- [x] **S9 Scaletta completa con grafica e cambio canzone** — fatto in v0.57.0: passi con immagini/GIF/testo, modi Canzone e Manuale, rilevatore di cambio canzone (Pro DJ Link + audio), `check:sequences`, `check:trackchange`. Aperto: priorita' del drop nel cooldown, grafica di passo esportabile con le immagini dentro · **M** — verificato il 2026-12-03: entrambi ancora aperti (`TrackChange.ts`: il cooldown di 60 s assorbe qualunque evento, drop compreso; `exportSequences` scrive il JSON con le immagini riferite per percorso)
- [x] **S2 Beat-roll (stutter a tempo)** — fatto in v0.53.0: `, . /` = 1/4 1/8 1/16, `Engine.setBeatRoll` fa girare in loop i clock dal frame a schermo; niente buffer, gli shader sono funzioni del tempo · **S**
- [x] **S4 Struttura del pezzo: breakdown / build / drop** — fatto in v0.49.0 dentro l'Auto VJ (`AutoVJ.ts`: fasi pausa/groove/picco dagli inviluppi di basso ed energia, cambio **sul drop** con taglio secco, tenuta nel breakdown). ~~Manca solo la parte visibile: i tre indicatori sopra il BeatTracker e un `onPhaseChange` per I4~~ — superato: spie di fase e `onPhaseChange` fatti con S7 in v0.51.0 (verificato il 2026-12-03: `AutoVJ.ts`, `App.tsx`, `AudioPanel.tsx`) · **S**
- [x] **S6 Taratura delle fasi sull'impianto vero** — fatto in v0.50.0 per quanto si puo' a tavolino: `yarn check:phases` rigioca una registrazione nel rilevatore senza app ne' audio; su un mix hard tekno 3 drop su 3, 2 pause su 3, 1 falso drop. **Da rifare con una registrazione dall'impianto della serata**: 10 minuti dal mixer, cue a mano (`m:ss drop|break`), `yarn check:phases rec.wav --genre hard-tekno --cues rec.cues`, poi ritoccare `PHASE` in `AutoVJ.ts` (controllo manuale sull'impianto: resta aperto, non verificabile dal codice) · **S**
- [x] **S7 Spie di fase** — fatto in v0.51.0: pausa / salita / groove / picco sotto lo spettro, `onPhaseChange` nell'Auto VJ · **S**
- [x] **S8 Build-up come quarta fase** — fatto in v0.51.0: `build` = pausa con energia in salita e niente kick, scene dedicate per genere mappate all'energia; sul mix tekno compare nei 20 s prima di ogni drop · **M**
- [x] **S5 Idle sicuro sul silenzio** — fatto in v0.53.0: `idle.ts`, N s sotto il gate → dissolvenza su un effetto calmo, rientro da solo; solo con Auto VJ spento; `check:idle` · **S**
- [x] **P3 Soundcheck a un tasto** — fatto in v0.54.0: pulsante in toolbar, sonde `output:probe`/`dmx:probe`/`disk:free`, `check:soundcheck` · **S/M**
- [x] **P4 Scene AutoVJ mie** — fatto in v0.52.0: `userScenes.ts`, "+ Look corrente come scena" con fase, lista e rimozione, "solo le mie (dove ne ho)" · **M**
- [x] **F1 Feedback warp** — il post Feedback impara zoom, rotazione, offset per frame e decay: zoom 1.02 + 0.3° è MilkDrop. L'effetto che da solo cambia di più l'impressione "generativo". Parametri: zoom, rotazione, decay, mix. ~1 giorno · **M** — **fatto in v0.59.0**
- [x] **F2 Displace procedurale** — noise/onde/griglia che spostano i pixel del frame, ampiezza sul basso: il "Displace" di Resolume senza mappa (oggi c'è solo l'overlay-come-mappa). Parametri: tipo (noise/onde/griglia), scala, ampiezza, velocità. ~mezza giornata · **S** — **fatto in v0.59.0**
- [x] **F3 Frame glitch** — block shift a righe, tear, color bleed, hold su `uHighHit`/beat: glitch su QUALUNQUE effetto, non solo quello generativo. Parametri: blocchi, intensità, tenuta. ~mezza giornata · **S** — **fatto in v0.59.0**
- [x] **F4 Outline neon** — Sobel sul frame, contorno colorato, originale attenuabile: strobo + outline dei pack rave. Parametri: spessore, soglia, mix originale. ~mezza giornata · **S** — **fatto in v0.59.0**
- [x] **F5 Mirror esteso** — verticale, quad, kaleido-post (N spicchi sul frame), slide/tile, dentro il post Mirror. ~2 ore · **S** — **fatto in v0.59.0**
- [x] **F6 RGB delay** — i tre canali da frame diversi (ring di 3 target piccoli): la scia a colori temporale dei video anni 2000, oltre allo split spaziale. ~2 ore · **S** — **fatto in v0.59.0**
- [x] **Q5 Tonalita' → palette** — fatto in v0.52.0: `KeyDetector.ts` (croma + Krumhansl, 8 s), palette del genere piu' vicina sul cerchio delle quinte, calde/fredde per modo; `check:key` · **M**
- [x] **Q2 Palette da un'immagine** — fatto in v0.53.0: k-means++ su miniatura, dominante + due piu' lontani, slot nella griglia, palette tue in un solo spazio di indici; `check:palette` · **S**
- [x] **Q3 Maschere fra i deck** — fatto in v0.54.0: split/radiale/luma/audio in `deckmix.frag`, crossfader = bordo, SOFT, `check:deckmix` · **M**
- [x] **Q4 Loop video come sorgente di deck** — fatto in v0.56.0: `videoDeck.ts`, deck B = playlist a tempo, `check:videodeck`. Formati Chromium + **HAP (Hap1/Hap5)** da v0.72.0 (`hap.ts`/`hapContainer.ts`, texture compressa diretta in GPU, `check:hap`); restano fuori HapY/HapM/HapA/Hap7/HapH e ProRes (verificato il 2026-12-03: `hapContainer.ts` li rifiuta con un messaggio) · **M/L**
- [x] **I5 Più uscite (muri LED, due proiettori)** — una finestra per uscita, ognuna con schermo, risoluzione libera, ritaglio della scena, gamma e tetto propri. Il muro LED dietro al processore e' un display come gli altri, quindi non serve niente di LED-specifico · **M** — **fatto in v0.47.0-beta**
- [x] **I6 Pixel mapping ArtNet/sACN** — fatto in v0.52.0: render target `cols×rows` + `readRenderTargetPixelsAsync`, 170 pixel per universo, sACN E1.31 multicast o ArtNet, nel pannello Luci DMX e nel profilo del posto; `check:pixelmap`. **Non ancora provato su un pannello vero** (controllo manuale su hardware: resta aperto) · **M**
- [x] **I7 Keystone per uscita** — fatto in v0.54.0: angoli per uscita in `outputs.ts`, selettore nel pannello Mapping, migrazione del keystone globale sull'uscita 1 · **S/M**
- [x] **I2 Uscita per OBS / secondo PC** — fatto in v0.54.0: `/output?token=…` + SSE `/events`, adattatore di trasporto in `output-main.ts`, `check:obs`. Da provare in OBS a mano (controllo manuale: resta aperto) · **M**
- [x] **I3 Pro DJ Link / StagelinQ** — Pioneer fatto in v0.55.0 (`prodjlink.ts`, `ProDjLinkClock.ts`, modo BPM, `check:prodjlink`), **mai provato su CDJ vero** (controllo manuale su hardware); StagelinQ Denon e titolo del brano (dbserver TCP) restano aperti (verificato il 2026-12-03: nessun codice StagelinQ in `src/`, `prodjlink.ts` dichiara che la sessione dbserver non c'è) · **L**
- [x] **I4 Reel automatico** — fatto in v0.54.0: due MediaRecorder sfalsati, tasto `V` o drop, 9:16 in Download, `check:reel` · **M**
- [x] **Installer .dmg con grafica personalizzata** — oggi `electron-builder` (`package.json` > `build.mac`, target `dmg`) produce il dmg di default: sfondo bianco, icona e cartella Applicazioni senza stile. Da fare: immagine di sfondo del dmg col logo e la freccia "trascina in Applicazioni", posizione delle icone, dimensione finestra, icona del volume e del dmg (`build.dmg`: `background`, `contents`, `window`, `icon`), asset in `build/`; stessa identita' visiva anche per l'installer Windows (nsis: header/sidebar) se serve. Va provato su un pacchetto vero, non solo in CI · **S** — fatto: `build.dmg` + `scripts/make-dmg-background.py` (sfondo 1x/@2x in `build/`); verificato dmg locale montato (finestra 660x400, tiff 1x+2x, icona volume). Resta da vedere in Finder (controllo manuale); nsis non toccato (verificato il 2026-12-03: `build.nsis` in `package.json` non ha header né sidebar, l'installer Windows ha la grafica di default)
- [x] **GIF export** — pulsante GIF in toolbar: 3/5/8 s o loop a battuta al BPM corrente, 320/480/640 px, encoder TypeScript puro (`gifEncoder.ts`), `check:gif` · ½g
- [x] **3D geometry scenes** — mesh audio-reattive — fatto in v0.67.0: effetto `mesh` (GLB/OBJ/STL/PLY/FBX, look filo/punti/metallo/ologramma/dissolvenza), piu' `galaxy`, `mandelbulb`, `android`
- [x] **Plugin architecture** — sistema plugin terze parti — fatto: plugin dichiarativi in `~/.djtographikz/plugins/` (effetti shader, palette, preset, scalette, mapping consigliati), **solo contributi dichiarativi, niente codice**. Vedi `docs/PLUGINS.md`
- [x] **Gamepad/HID support** — Web Gamepad API (facile) ma MIDI learn copre l'uso reale

Studio completo con confronto Resolume/Synesthesia/VDMX: artifact "DJtoGraphikz — Studio di sistema v0.5.2".


### Scalette v0.29.0-beta (2026-09-08)

- [x] **P6 Editor di playlist vero** — chiesto 2026-09-08. Oggi il costruttore di playlist funziona una volta sola: `savePlaylist` (`PresetPanel.tsx:187`) aggiunge sempre in coda, quindi una playlist salvata **non si riapre e non si modifica** — per spostare un passo la si rifà da capo. Serve: caricare una playlist esistente nell'editor, salvarla sopra o come copia, riordinare trascinando invece che con ↑↓, e le thumbnail dei preset come già fa il Look Bank.
  Il pezzo che cambia davvero l'uso in serata e' la **durata per passo**: oggi `advanceInterval` sta sulla playlist (`Engine.ts:193`), uno solo per tutti, quindi non puoi dire "questo per 16 battute, il prossimo per 64". Spostarlo sul singolo passo, con la durata della playlist come valore di partenza, e per passo anche il tipo di transizione (i tipi esistono gia').
  Sovrapposizione con **P5 scaletta**: P5 e' la stessa idea un piano sopra (momenti della serata, ognuno con una pagina di Look Bank). P6 e' il pezzo piccolo e concreto, e va fatto prima: se le playlist diventano modificabili con durate per passo, P5 potrebbe non servire piu' · **S/M**
  *(Questi due capoversi erano rimasti orfani sotto S3 in sezione 2; riportati qui il 2026-12-03. Durata e transizione per passo: fatte in v0.29.0-beta, oggi `hold` e `transition` di `SequenceStep` in `src/renderer/components/PresetPanel/sequences.ts`; la scaletta con grafica e modi Canzone/Manuale è v0.57.0.)*
- [x] **P5 Scaletta della serata** *(da rivedere dopo P6: se le playlist diventano modificabili con durata per passo, questa potrebbe non servire)* — momenti ordinati (Apertura / Salita / Peak / Chiusura), ognuno con la sua pagina di Look Bank, genere e intensità. Supera il limite dei 16 slot senza una seconda interfaccia · **M**

P5 e P6 sono state fatte insieme, come una cosa sola: le playlist sono
diventate scalette con durata e transizione per passo, riapribili nell'editor.
La "scaletta della serata" di P5 e' una scaletta lunga — non serviva un secondo
livello. Il Look Bank e le scalette ora leggono lo stesso archivio di look
(`src/renderer/looks.ts`), invece di tenere due copie parallele.

### Ottimizzazioni v0.28.0-beta (2026-09-08)

- [x] **C7 `dispose()` incompleto** — `Engine.ts:2229`: restano fuori le due `PlaneGeometry`, il materiale passthrough iniziale di `postQuad`, `whiteTexture`, le `customTextures` e lo svuotamento di `stateListeners`. Ogni ricreazione dell'Engine perde VRAM · **S**
- [x] **C8 Import media senza try/catch** — `OverlayPanel.tsx:59`: `addOverlay`/`addVideoOverlay` rigettano su file corrotto o disco staccato → unhandled rejection e nessun messaggio. `addFromLibrary` (riga 100) e `importIsfFiles` il try/catch ce l'hanno già · **S**
- [x] **C9 `localStorage.setItem` scoperto sui preset** — `PresetPanel.tsx:19,30`: unici punti del progetto senza try/catch (App, LookBank, DmxPanel e midi.ts ce l'hanno). Superata la quota l'utente vede il preset in lista e non lo ritrova al riavvio · **S**
- [x] **C10 LFO fuori fase fra preview e proiettore** — `beatClock` ed `effectTime` sono accumulatori locali di ogni finestra e non stanno in `stateSnapshot()`: dopo qualche minuto le due finestre mostrano fasi diverse degli stessi parametri modulati. È lo stato duplicato che diverge, quello che il progetto vuole evitare. Metterlo nel payload audio già inviato a 30 Hz · **S**
- [x] **C11 Allocazioni nel render loop** — `Engine.ts:1937` chiama `getParamDefs()` a ogni frame (due array con spread) e `effParamValue` (riga 1129) alloca un `Record` `audio` nuovo per ogni parametro mappato: ~500 oggetti/s di pressione GC gratuita. Memoizzare i def per effetto, `switch` al posto della mappa · **S**
- [x] **C12 Re-render totale del pannello effetti** — `EffectPanel.tsx:186`: il listener ricostruisce `new Set(...)` e `getPostChain()` (identità sempre nuove) e ridisegna 832 righe con 35 bottoni e thumbnail. Un cambio scena AutoVJ emette ~10 stati nello stesso frame → 10 render completi. Un `applyScene` in Engine con un solo `emitState()` finale · **S/M**
- [x] **C13 IPC overlay non throttlato** — `OverlayPanel.tsx:187`: ogni `input` di slider manda subito `sendOverlayUpdate` (60 msg/s), mentre gli stessi slider dal telefono sono throttlati a 90 ms in `remote-server.ts:531`. Allineare le due superfici · **S**
- [x] **C14 `/state` serve lo snapshot integrale** — `remote-server.ts:121`: ogni telefono accoppiato scarica tutto ogni 1,5 s, `customImages` in base64 compresi, fino a 4 sessioni. Filtrare i campi che il remote non usa quando si popola la cache · **S**
- [x] **C15 Doppio invio dello shader custom** — `ShaderEditor.tsx:289,304,337`: `setCustomShader` fa già `emitState()` e lo snapshot contiene `customShader`; `sendCustomShaderToOutput` ricostruisce e rispedisce lo stesso stato. Tre chiamate da cancellare, più la funzione · **S**
- [x] **C16 Spettro: closure stale e doppia lettura** — `AudioPanel.tsx:198`: `drawSpectrum` si ri-schedula da sé con la closure del primo render, quindi `displayBpm` e `confidence` restano congelati e le guardie non servono a niente; e rilegge `getByteFrequencyData` sullo stesso buffer già letto da `update()` nello stesso frame · **S**
- [x] **C17 Codice morto** — verificato a grep (una sola occorrenza = solo la definizione): `Engine.addEffect`/`removeEffect`, `getActiveEffect`, `isTransitioning`, `getPostAmount`, `getCustomImageInputs`/`getCustomImages`; `AudioAnalyzer.getBeatPulse` col suo `beatDecay` aggiornato **ogni frame**, `data.spectrum`, `EMPTY_SPECTRUM`, e `data.lowMid`/`highMid` — due `bandAvg()` calcolate per frame senza un solo lettore. ~40 righe e due scansioni di banda per frame · **S**
- [x] **C18 Contatore effetti sbagliato** — `EffectPanel.tsx:403`: il badge dice `count: 21`, gli effetti sono 35. Derivarlo da `EFFECT_CATEGORIES` · **una riga**
- [x] **C19 Catena no-op a 30 Hz nel DMX** — `DmxPanel.tsx:60`: costruisce tre terne, ne scarta due e applica una `map` identità sulla terza, per usare solo il colore 1 · **una riga**
- [x] **C20 Spiccioli** — `BeatTracker.ts:190` chiama `median()` due volte per frame, e `median` fa `[...a].sort()` → 3 array da 80 e 2 sort a ogni frame; `App.tsx:86` legge il mode da localStorage senza validarlo contro `['simple','pro','live']` e la scrittura alla riga 330 è l'unica del file senza try/catch; `Engine.ts:596` non ha la guardia `> 1` sulle dimensioni che invece il ramo remote ha (riga 580) · **S**

### Correzioni v0.27.3-beta (2026-09-08)

- [x] **C4 Snapshot intero su IPC a ogni emit** — `App.tsx:136`: `sendEngineState` parte a ogni `emitState()`, cioè ~60 volte al secondo mentre trascini uno slider, e lo snapshot porta `paramDefs`, `effectParams`, `keystone`, `cycle.palettes` e i `customImages` in base64. Solo la scrittura su localStorage è debounced, l'IPC no. Throttle a 30 Hz con lo schema già usato da `syncAudioToOutput` · **S**
- [x] **C6 Video overlay caricato tutto in RAM, due volte** — `Engine.ts:1451` legge l'intero file via IPC in un Blob, e `output-main.ts:61` rifà lo stesso nella finestra output. Una clip da 1 GB fa fuori il renderer a metà set. Serve un protocollo custom in main (`protocol.handle('media', …)`) e `video.src = 'media://…'` · **M**

### Correzioni v0.27.2-beta (2026-09-08)

- [x] **C21 Cambiare la risoluzione di uscita zooma la preview** — segnalato dall'utente 2026-09-08. `Engine.ts:606-617`: `setRenderSize` mette in `uResolution` la risoluzione **logica** (es. 3840×2160) ma disegna in un buffer capato (`cap = 1920` in preview) e moltiplicato per `perfScale`. Gli shader calcolano `uv = (gl_FragCoord.xy - uResolution*0.5) / uResolution.y` (`tunnel.frag:31`, stesso schema ovunque): con buffer 1920 e `uResolution` 3840 le coordinate arrivano a metà del range e il centro dichiarato cade sul bordo → si vede il **quadrante in basso a sinistra ingrandito 2×**. A 1440p il fattore è 1,33×, a 720p/1080p `scale = 1` e non si nota: per questo è sfuggito.
- [x] **C1 Watchdog che raddoppia i frame del proiettore** — `Engine.ts:1792`: il timer rende un frame se sono passati ≥14 ms, ma il periodo rAF a 60 Hz è 16,7 ms → scatta **ogni frame**. La finestra output disegna circa il doppio del necessario. Soglia a ~40 ms: interviene solo quando rAF è davvero sospeso, che è il motivo per cui esiste · **una riga**
- [x] **C2 Risoluzione dinamica di fatto spenta** — `Engine.ts:1740` aggiorna `perfLastNow` *prima* del `return` su `!rafDriven` (riga 1745): il frame rAF successivo misura ~0,7 ms invece di 16,7 e l'EMA converge verso il nulla, così il ramo `perfEmaMs > 24` non scatta mai. Un raymarch a 15 fps non viene mai scalato. Spostare l'assegnazione dopo il controllo. Va con C1, **dopo C21**, poi `yarn check:output` · **una riga**
- [x] **C3 Id effetto sconosciuto = proiettore rosso** — `Engine.ts:628`: `EFFECT_SHADERS[id]` con id ignoto passa `undefined` e three ripiega sul `default_fragment`, che è rosso pieno. Raggiungibile da preset importati (`PresetPanel.tsx:153`), comando remote/OSC (`App.tsx:411`) e restore delle impostazioni dopo la rimozione di un effetto. Una guardia in `setEffect` copre tutti e tre · **una riga**
- [x] **C5 `screenshot()` con un solo slot** — `Engine.ts:2196`: `screenshotCb` è una variabile singola, quindi due richieste ravvicinate (salvataggio look + cattura thumbnail) lasciano la prima promise appesa per sempre e il look non viene mai salvato. Lista di callback · **tre righe**

### Funzioni in app

- [x] **21 effetti visivi** — Tunnel, Kaleidoscope, Warp, Plasma, Matrix, Voronoi, Sacred, Fractal, Particles, Starfield, Metaballs, Mandala, Grid, Waves, Lissajous, Fluid, Glitch, Rings, Fire, Hexagons, DNA
- [x] **9 post-processing** — Bloom, RGB Split, Chromatic, Feedback, Film Grain, Scanlines, Pixelate, Mirror, Invert
- [x] **16 palette colori** + custom, smooth transitions, palette cycling (timer/beat)
- [x] **Audio input** — device, gain, sensitivity, spectrum visualizer
- [x] **BPM detection** — auto (realtime-bpm-analyzer), tap, manual, ×½/×2, Space tap hotkey
- [x] **Beat detection** — spectral flux con threshold adattivo
- [x] **Beat phase / bar phase** — uniform continui per anticipare il beat
- [x] **Audio envelope follower** — attack veloce / release lento, noise gate, auto-gain
- [x] **Image/GIF overlay** — import, opacity, scale, position, GIF beat sync
- [x] **Video clip + webcam** — layer o displacement map
- [x] **Preset + playlist system** — save/load/export/import, auto-advance timer/beat
- [x] **Output resolution** 720p-4K, fullscreen, multi-monitor con selettore display
- [x] **Transizioni tra effetti** — crossfade, wipe, radial, dissolve, beat-synced
- [x] **A/B deck mixing** — deck B, crossfader, 5 blend mode
- [x] **Post-FX chain riordinabile** — ordine + wet/dry per effetto
- [x] **Color grading master** — exposure/contrast/saturation/lift/vignette + ACES tone mapping
- [x] **Bloom con threshold** — prefiltro + blur separabile a mezza risoluzione
- [x] **Motion blur temporale**
- [x] **Blackout + Freeze + Master brightness** — con hotkey B / F / [ ]
- [x] **Hotkey performance** — 1-0 effetti, QWER post-FX, Space tap BPM
- [x] **Live shader coding** — editor GLSL con live mode, template, import/export
- [x] **Fine-tuning numerico** — doppio-click, frecce, scroll su ogni valore
- [x] **Onboarding guidato** — device → genere → via, rilanciabile con "?"
- [x] **Modalità Simple / Pro** — vista minimale di default, tutto il resto dietro un toggle
- [x] **AutoVJ** — 8 generi, switch effetti/post/palette a tempo, energia adattiva
- [x] **Persistenza impostazioni** — look completo ripristinato all'avvio (preset a parte)
- [x] **Screenshot PNG** — bottone 📷 in top bar
- [x] **Parametri per effetto** — Speed/Reactivity su tutti gli effetti + uniform custom, ogni param mappabile a bass/mid/high/energy/beat con depth
- [x] **ISF generator import** — header JSON → slider automatici, transpile a convenzioni interne
- [x] **Antialiasing procedurale** — fwidth() sugli shader geometrici
- [x] **Look Bank** — griglia 4×4 con thumbnail, trigger click/Shift+1-0 con transizione (v0.7.0)
- [x] **Vocabolario audio esteso** — hit per banda, clock gated, sub/presence su tutti gli effetti (v0.7.0)
- [x] **Parametri curati** — 50 uniform veri sui 21 effetti, tutti audio-mappabili (v0.7.0)
- [x] **AutoVJ Bag + downbeat** — rotazione senza ripetizioni, switch sul giro di battuta (v0.7.0)
- [x] **Pannello Media unificato** — immagini/GIF/video/webcam stesso flusso, thumbnail live, scelta camera (v0.7.0)
- [x] **Remote mobile a parità completa** — data-driven, sempre allineato alla versione dell'app (v0.7.0)

### Batch 2026-09-04 (v0.13 → v0.22) — tutto fatto

- [x] **Release automatiche multi-OS** — GitHub Action su tag `v*`: .dmg/.exe/.AppImage pubblicati da soli (v0.13.0)
- [x] **README bilingue** — inglese principale + italiano, istruzioni installazione per OS, changelog linkato
- [x] **Telefono: banner disconnessione** — overlay fullscreen quando l'app non risponde (v0.13.1)
- [x] **Libreria ISF online** — browser di ~3.700 generator da editor.isf.video, thumbnail, ricerca, import 1 click; import file .fs/.zip (v0.14.0)
- [x] **Compatibilità ISF estesa** — 97% dei generator del sito carica: hoist init globali (GLSL ES), input color/point2D/long/event/image, macro IMG_*, mouse animato (v0.15-0.16.1)
- [x] **Input image negli ISF** — picker immagine per input, texture sincronizzata sull'output (v0.14.0)
- [x] **Smart map v2** — mappa i parametri all'audio analizzando nome + uso reale nel sorgente GLSL, budget di ruoli, undo (v0.16.0)
- [x] **Motore audio BeatTracker** — SuperFlux, soglia mediana+MAD, fase PLL con anti-fase, downbeat stimato, BPM proprio ad autocorrelazione banda kick con comb+Rayleigh; harness sintetico 90-174 BPM ±2 (v0.18-0.19)
- [x] **Mappatura parametri a chip** — chip colorate per sorgente, editor a bersagli grandi (v0.18.0)
- [x] **Risoluzione dinamica** — gli shader pesanti (raymarcher ISF) scalano i buffer invece di laggare, floor 30%, spike-proof (v0.20-0.21)
- [x] **Pass performance** — depth/clear eliminati, blackout a costo zero, dry-post skip, high-performance GPU (v0.21.0)
- [x] **Fix crash fullscreen macOS** — output decentrato/crash in _NSEnterFullScreenTransition: fullscreen dopo ready-to-show (v0.21.1)
- [x] **Fire rifatto** — domain warping, rampa temperatura, braci, scintille (v0.22.0)
- [x] **Preview riducibile**, nomi ISF completi, errori di link leggibili (v0.17.0)

### Roadmap usabilità (2026-08-28) — obiettivo: intuitivo da usare al buio, sotto pressione, da chiunque

Il software è feature-complete; ora il collo di bottiglia è la UX. Principio guida: durante un live
l'utente ha 2 secondi di attenzione, poca luce e le mani occupate — ogni azione deve essere visibile,
reversibile e trovabile senza manuale.

#### U1 — Sicurezza live & feedback (prima di tutto: fiducia)

- [x] **U1.1 Panic button** — un tasto (P) e un bottone sempre visibile: torna a stato sicuro (effetto pulito, niente post, brightness 1, blackout/freeze off, AutoVJ off). Quando qualcosa va storto sul palco serve UN gesto, non dieci · S
- [x] **U1.2 Indicatore audio globale** — pallino che pulsa col beat in top bar (visibile da ogni vista) + banner giallo "Audio perso — riconnessione…" quando l'analyzer sta ritentando (esporre lo stato di recovery da AudioAnalyzer): oggi il recovery è silenzioso e l'utente non sa se l'app sente la musica · S/M
- [x] **U1.3 Stato output in top bar** — chip "Output · Display 2 · fullscreen" / "Output chiusa" + bottone Riapri (ensureOutputWindow esiste già, manca solo la UI): il proiettore è la cosa più importante e oggi non ha indicatore · S
- [x] **U1.4 Toast azioni esterne** — notifica discreta 2s quando un comando arriva da telefono/OSC/MIDI ("Look 3 · telefono"): con più superfici attive l'operatore al laptop deve capire perché lo schermo è cambiato da solo · M

#### U2 — Scoperta e apprendimento (la feature che non trovi non esiste)

- [x] **U2.1 Cheat-sheet scorciatoie** — overlay col tasto ? : hotkey, Shift+click, gesti del remote; oggi le scorciatoie vivono in una riga di testo nella bottom bar · S
- [x] **U2.2 Menu aiuto unico** — il bottone "?" apre un menu (Scorciatoie / Guida rapida / Rifai configurazione) invece di rilanciare l'onboarding a sorpresa · S
- [x] **U2.3 Onboarding v2 + look di fabbrica** — passo finale guidato "salva il tuo primo look" + 8 look precaricati curati per genere: il Look Bank vuoto al primo avvio è un muro, pieno è un invito · M
- [x] **U2.4 Tooltip sistematici** — passata su OGNI controllo: title in italiano, coerente, con l'hotkey tra parentesi dove esiste · M

#### U3 — Riduzione carico cognitivo

- [x] **U3.1 Lingua unica** — UI tutta in italiano (oggi metà inglese metà italiano: "Effects/Wet/Master" vs "Libreria/Testo overlay") · M
- [x] **U3.2 Sidebar destra ad accordion** — 6 pannelli impilati sono una soup: uno aperto alla volta, stato aperto/chiuso persistito tra i riavvii · S/M
- [x] **U3.3 Look Bank pro** — rinomina con doppio click, riordino drag&drop, hint sullo slot vuoto ("click = salva il look corrente") · M
- [x] **U3.4 Undo leggero** — cancellazioni (look, media, binding) con toast "Annulla" 5s invece di distruzione immediata · M

#### U4 — Modalità performance

- [x] **U4.1 Performance mode** — tasto/toggle: preview grande + Look Bank + master/blackout/freeze e basta; tutto il resto sparisce. La vista da usare QUANDO si suona, Simple/Pro sono viste da preparazione · M/L
- [x] **U4.2 Beat flash sul bordo preview** — conferma visiva del beat anche a pannello audio chiuso (toggle, off di default) · S
- [x] **U4.3 Remote: haptics + landscape** — vibrazione sul tap (navigator.vibrate), layout orizzontale per tablet · S/M

#### U5 — Carta

- [x] **U5.1 README quick-start** — per chi apre l'app la prima volta senza di te: 10 righe, screenshot, dal .dmg alla prima visual · S
- [x] **U5.2 Guida rapida in-app** — pannello scrollabile in italiano raggiungibile dal menu aiuto (U2.2) · M

#### D — Redesign visivo (lo stato attuale è "dev-UI": font 10px, slider nativi, emoji come icone, inline-style ovunque)

- [x] **D1 Design system foundation** — token unici in CSS custom properties: scala spaziature (4/8/12/16/24), scala tipografica (min 12px, oggi si scende a 8px), raggi, elevazioni (bg0/bg1/bg2 stratificati), disciplina dell'accent (#00ff88 SOLO per stati attivi/vivi, non decorazione); eliminare la soup di inline-style dai componenti → classi · M
- [x] **D2 Tipografia** — font vero impacchettato in locale (UI + mono per i dati, niente CDN in Electron), gerarchia label/valori/sezioni, uppercase micro-label con letterspacing coerente, tabular-nums su BPM/valori · S/M
- [x] **D3 Kit controlli custom** — slider con track/fill/thumb disegnati (i range nativi macOS stonano sul dark), select, toggle switch riusabile (quello del Media panel promosso a componente), bottoni con stati hover/active/focus visibili, focus keyboard visibile ovunque · M
- [x] **D4 Layout & densità** — preview come protagonista (cornice, più respiro), top bar riorganizzata in gruppi logici (trasporto · look · output · utility) invece della fila piatta di 12 controlli, ritmo verticale nei pannelli con divisori e intestazioni vere · M
- [x] **D5 Identità dentro l'app** — il logo occhio in top bar con l'iride che pulsa col beat (identità + indicatore audio U1.2 in un colpo solo), micro-texture scanline/grain a bassissima opacità sulle superfici, coerente col mondo tekno senza sporcare la leggibilità · S/M
- [x] **D6 Icone vere** — set SVG inline coerente al posto delle emoji (📷🔴📱?) nei bottoni: stroke uniforme, stesso peso del logo · S/M
- [x] **D7 Micro-motion** — transizioni 120-180ms su hover/apertura pannelli/tab, glow solo sugli stati attivi, rispetto di prefers-reduced-motion; NIENTE animazioni decorative continue (la festa è sul proiettore, non sulla UI) · S
- [x] **D8 Remote allineato** — stessi token/tipografia/controlli sulla pagina mobile, così telefono e desktop sembrano lo stesso software · M

Intreccio consigliato con la UX: U1 (piccolo, subito) → **D1-D3 fondamenta** → U2/U3 costruiti già sul kit nuovo → D4-D6 → U4.1 performance mode (nasce direttamente col design nuovo) → D7-D8.

Ordine consigliato: U1 intero → U2.1+U2.2 → U3.2 → U2.3 → resto. U1+U2 ≈ 2 giorni.

### Ordine di lavoro storico — lista unica riconciliata (storico + studio 2026-08-06)

Ogni voce: [origine] · effort. Riclassificati rispetto al vecchio TODO: LFO e Text overlay
promossi (costo crollato con ParamControls/pipeline overlay), Packaging anticipato (gate
della serata), OSC spostato fuori dal parcheggio (niente native addon), GIF export retrocesso
(coperto dal recording WebM).

1. → spostato in cima: **Test con musica vera** [studio S4]
2. [x] **Packaging verificato** — fatto in v0.7.1: .dmg buildato e avviato (doppia finestra ✓, remote server ✓), entitlement mic+camera nel bundle firmato, author fixato. Manca solo icona custom (opzionale) e notarization (solo per distribuire ad altri Mac)
3. [x] **Look Bank** — fatto in v0.7.0: griglia 4×4 con thumbnail, click/Shift+1-0, transizione inclusa
4. [x] **Vocabolario audio esteso** — fatto in v0.7.0: uBassHit/uMidHit/uHighHit, uBassTime/uHighTime, uSub/uPresence su tutti gli effetti (anche ISF); starfield/glitch/fire li usano già
5. [x] **AutoVJ Bag + downbeat** — fatto in v0.7.0: bag per effetti/post/palette, switch sul giro di battuta
6. [x] **Parametri curati per i 21 effetti** — fatto in v0.7.0: 50 uniform veri, slider + audio mapping automatici
7. [x] **LFO come sorgente parametri** — fatto in v0.8.0: sine/saw/square tempo-sync, rate 1/4…32 battute, anche dal telefono
8. [x] **MIDI learn** — fatto in v0.11.0: pannello MIDI in Pro, learn su master/crossfade/motion blur/wet dei 9 post/grade/trigger (tap, blackout, freeze, autovj) e 16 slot Look Bank; binding persistiti
9. [x] **Video recording WebM** — fatto in v0.8.0: 🔴 in top bar, VP9 12Mbps, salva alla pressione di ⏹
10. [x] **Media library persistente** — fatto in v0.10.0: asset copiati in ~/.djtographikz/assets, sezione Libreria nel pannello Media, ri-aggiunta a un tap
11. [x] **OSC input** — fatto in v0.10.0: UDP :9700, /djg/* per tutti i comandi del remote, throttle 33ms, TouchOSC pronto
12. [x] **Thumbnail effetti** — fatto in v0.10.0: cattura lazy dal vivo (frame pulito), griglie come scene card
13. [x] **Libreria ISF su cartella** — fatto in v0.10.0: categoria ISF nel pannello Effects, errori GLSL inline
14. [x] **Text overlay** — fatto in v0.10.0: testo + colore nel pannello Media, tutti i controlli overlay e i post-FX gratis
15. → spostato in fondo alla roadmap: **GIF export**, coperto dal recording WebM (punto 9)
16. [x] **Web remote control** — fatto in v0.6.0, portato a parità completa in v0.7.0: data-driven (/defs + versione), tab LIVE/FX/MIX/COLORI/SETUP, Look Bank e parametri sul telefono

### Candidati prossimo batch (riclassificati 2026-09-07)

Rilettura del parcheggio: due voci NON richiedono native addon, e manca l'auto-update.

- [x] **Notifica aggiornamenti** — fatto in v0.23.0: check GitHub releases ogni 6h, toast "Scarica" con link (build non firmate = niente auto-install, notifica onesta)
- [x] **DMX via ArtNet** — fatto in v0.23.0: pannello Luci DMX, PAR RGB su palette + energia/bass/beat, UDP :6454, zero native addon
- [x] **Projection mapping** — fatto in v0.23.0: pannello Mapping, 4 angoli trascinabili, omografia su CPU + warp nel master shader, stato persistito

### Rimossi (fatti o coperti da altro)

- ~~AI auto-VJ~~ — AutoVJ rule-based copre il caso; versione ML non vale l'effort
- ~~Layer compositing~~ — overlay stack + deck A/B con blend mode coprono l'uso reale
- ~~Preview/blind mode~~ — il deck B è il blind mode: prepari e porti dentro col crossfader
- ~~Monitor selection~~ / ~~Screenshot~~ / ~~Fine-tuning numerico~~ / ~~Live shader coding~~ — implementati
