# DJtoGraphikz

[![Ultima release](https://img.shields.io/github/v/release/Maximilione/DJtoGraphikz?label=ultima%20versione&color=00cc6a)](https://github.com/Maximilione/DJtoGraphikz/releases/latest)

[English](README.md) · **Italiano**

Visual generativi in tempo reale per serate techno: ascolta il mixer e segue la musica da solo, su un secondo schermo o un proiettore. App desktop Electron, offline, macOS/Windows/Linux.

<!-- screenshot -->

## Download

**[⬇ Scarica l'ultima versione](https://github.com/Maximilione/DJtoGraphikz/releases/latest)** — gli installer vengono generati automaticamente a ogni release. Prendi solo il file per il tuo sistema (`.blockmap` e `.yml` servono all'auto-update, ignorali).

| Sistema | File | Installazione |
| --- | --- | --- |
| macOS 13 o successivo (Apple Silicon) | `DJtoGraphikz-X.Y.Z-arm64.dmg` | Apri il `.dmg`, trascina l'app in **Applicazioni** |
| Windows | `DJtoGraphikz-Setup-X.Y.Z.exe` | Avvia l'installer |
| Linux | `DJtoGraphikz-X.Y.Z.AppImage` | `chmod +x` e avvialo, nessuna installazione |

Le build non sono firmate, quindi al primo avvio il sistema avvisa:

- **macOS** — "app danneggiata" o "sviluppatore non verificato": da macOS 15 prova ad aprire l'app una volta, poi **Impostazioni di Sistema → Privacy e sicurezza → Apri comunque**; fino a macOS 14 tasto destro sull'app → **Apri** → **Apri** di nuovo. Se non basta: `xattr -cr /Applications/DJtoGraphikz.app` nel Terminale.
- **Windows** — SmartScreen: **Ulteriori informazioni** → **Esegui comunque**.
- **Linux** — se il doppio click non fa niente, avvialo da terminale: l'errore si legge lì. Su Ubuntu 24.04 e successivi di solito servono `sudo apt install libfuse2t64` (su 22.04 `libfuse2`) e l'avvio con `./DJtoGraphikz-X.Y.Z.AppImage --no-sandbox`, che spegne la sandbox di Chromium; per tenerla accesa serve un profilo AppArmor con `userns`. Indicazioni non ancora provate su un Ubuntu vero.

**Attenzione: luci lampeggianti.** L'app produce lampi, strobo e motivi ad alto contrasto, che possono provocare crisi epilettiche in persone fotosensibili, anche se non ne hanno mai avute. Leggi l'avviso al primo avvio e avvisa il pubblico all'ingresso.

Al primo avvio l'app chiede accesso a **microfono/ingresso audio** (per ascoltare il mixer) e, solo se usi la webcam come sorgente, alla **camera**.

## Prima serata in 5 passi

1. **Ingresso audio** — la modalità Simple è un percorso in tre passi: **1 Musica** chiede da dove arriva la musica (line-in dal mixer, o il microfono) e dice quando la sente davvero; **2 Stile** sceglie il genere da tessere colorate; **3 Grafiche in automatico** accende l'Auto VJ. Niente cavo? "Niente mixer? Prova con un brano" prova su un mp3. Senza mixer né brani? In Simple, al passo 1, premi «Prova con un brano demo»: l'app suona 48 secondi di techno creati da lei e l'Auto VJ segue pausa, salita e drop. Dalla seconda volta l'app propone il genere dell'ultima serata: basta premere **Grafiche in automatico**.
2. **Uscita** — scegli il proiettore nel selettore monitor e premi **Fullscreen**. Salva la sala come **posto**: la prossima volta è un click.
3. **Genere** — è il passo 2 del percorso. Da qui l'app manda avanti la serata da sola; la scheda sotto il passo 3 dice cosa sta facendo (fase, effetto in corso) e permette di tenere fermo un effetto.
4. **Soundcheck** — un pulsante nella barra in alto: lista verde/rossa in pochi secondi (ingresso audio, uscita che disegna davvero, fps, ArtNet, telefono, disco).
5. **Tasti di emergenza** — **B** blackout, **F** freeze, **P** panic. B e F tenuti sono momentanei, toccati restano; P si annulla con **Annulla** nel toast. **?** apre le scorciatoie.

Opzionale: **📱** nella barra in alto → inquadra il QR → codice a 6 cifre, e il telefono sulla stessa wifi controlla tutto.

## Cosa fa

### Motore visivo

**141 effetti in 6 categorie, per look** — Club & Strobo (Flash, Strobe, Lasers, Beamfield, Truss, Fireworks, Aegis, Pump, Balls, Tube Men — pupazzi gonfiabili giganti pompati dalla cassa, Jackpot — una slot machine che gioca un giro ogni 16 battute, Muro di casse — il sound system visto dalla pista: i sub escono sulla cassa, i medi sui medi, le trombe sui piatti, Strobosfera — la palla a specchi che semina di punti colorati le pareti e il pavimento, Gatti — maneki-neko al neon che salutano a tempo, Domino, Conto alla rovescia, Cartelli, Omini…), Industriale & Dark (Bunker, Datacenter, Pistons, Chainfence, Cathedral, Reactor, Android, Occhi — un muro di occhi che sulla cassa guardano tutti lo stesso punto, Maschere — una testa monumentale di porcellana, serena e a occhi chiusi, fra i suoi echi in ologramma, con giunture di luce che si aprono sul kick, l'officina: Laminatoio, Crogiolo, Ingranaggi, Saldatori, Catena, Cerniera, Rotativa, Affettatrice, Elettromagnete, e poi Bandiera e Teschio inciso…), Viaggi 3D (Tunnel, Pipes, le torri della PS2, snowboard big-air in notturna, Gyroid, Mandelbulb, Ringworld, Escher, Black Hole, Armillary, Galaxy, Mesh, Cubo magico — un cubo 3×3×3 che gira una fetta a battuta e si apre sul basso, Panottico — un carcere circolare con il faro che fruga le celle, Clessidra…), Psichedelici (Kaleido, Mandala, Sacred, Fractal, Spiral, Plasma, Space Ghost, Phantom — illusioni ottiche: tavole ferme che sembrano muoversi, Pendoli — un'onda di pendoli che si scompone e torna in riga ogni 64 battute, per le pause, Chladni — la sabbia che disegna una figura diversa a ogni battuta…), Organici & Natura (Fire, Smoke, Reaction, Caustics, Aurora, Medusae, Mycelium, Agate, Swarm, Ferrofluido, Serpente, Falena, Corona…) e Digitali & Glitch (Glitch, Matrix, ASCII, Macroblock Mosh, Pixel Sort, Telemetry, Titan Hand, Kaiju Stomp, Robo vs Kaiju, Dentiere — un esercito di dentiere a molla, Voronoi, Grid — una corsa outrun al tramonto: coupé a cuneo, sole a fessure, griglia neon, montagne wireframe, Tabellone…). In cima alla griglia tre righe rapide: **Adatti ora** (gli effetti che le scene Auto VJ del genere scelto usano nella fase in corso: pausa, salita, groove o picco), **★ Preferiti** (tasto destro su un effetto, o `S` con l'effetto a fuoco; compaiono anche sul telefono) e **Recenti** (gli ultimi 8 scelti). Modelli 3D (GLB, OBJ, STL, PLY, FBX) caricabili nell'effetto Mesh (look cromo, ologramma, dissolvenza in particelle); c'è anche un busto androide cromato in stile Anyma. Ognuno ha da 2 a 5 parametri veri, mappabili all'audio (bass/mid/high/energy/beat) o a un LFO a tempo; **✨ Magic Mapping** collega i parametri alla musica con un click — il preset scritto a mano dell'effetto, o un'euristica sull'uso del parametro negli shader custom — e ogni effetto ha anche un mapping consigliato applicato quando lo scegli (annulla in un click su entrambi). Una **camera master** (zoom, rotazione, pan, mosaico a specchio, spinta sulla cassa) e la macro **Intensità** agiscono su tutta la scena; un controllo globale dello **spessore delle linee** le tiene leggibili con fumo e luci di sala; il layer **Impatto** aggiunge scossa sulla cassa, punch-zoom elastico sul beat e flash sul drop.

**Attenzione, epilessia fotosensibile** — molti effetti, soprattutto Club & Strobo, lampeggiano a tutto schermo, e l'Auto VJ li sceglie da solo: possono scatenare crisi nelle persone fotosensibili. Avvisa il pubblico all'ingresso. Il limitatore dei lampi, acceso di fabbrica, li riduce ma non elimina il rischio. L'avviso completo è in Aiuto, Luci lampeggianti.

**Post sul frame** — 18 post-FX riordinabili con wet/dry per effetto: Bloom, Chromatic, RGB Split, RGB Delay, Invert, Feedback (scia in basso, MilkDrop al massimo), Mirror (da orizzontale a kaleido), Pixelate, Displace, Film Grain, Scanlines, Frame Glitch, Outline, più il set Cinema (flare anamorfico, halation, god rays, cine grade, tilt-shift). Più color grade master, tone mapping ACES e motion blur. **16 palette**, un editor, e una palette da qualunque immagine: trascina il flyer del locale sull'ultimo slot. Gli effetti che mostrano solo uno o due dei tre colori della palette hanno un badge a puntini (● / ●●) nella griglia.

**Shader** — editor GLSL live con validazione e buffer multi-pass; import da **Shadertoy** (incolla il codice, o il JSON dell'API con i Buffer A-D) e **ISF** (file locali o ~3.700 generator sfogliabili online con le thumbnail). Gli shader importati hanno slider mappabili all'audio e input immagine come ogni altro effetto.

### Auto VJ

**11 generi** — Acid Techno, Hard Tekno, Dark Industrial, Minimal, Trance, Drum & Bass, Ambient, Gabber, Tech House, Psytrance, Bounce Techno — **689 scene curate** in tutto (effetto, parametri accordati, mapping audio e i post-FX che ci stanno, ognuno alla sua dose — mirror a caleidoscopio in trance e psytrance, displace morbido nelle pause). Segue il pezzo, non un timer: sente **pausa / salita / groove / picco**, sul primo kick del **drop** taglia su una scena di picco, nel groove tiene una scena per una frase. La **tonalità sceglie la palette** (calda per le maggiori, fredda per le minori), così lo stesso pezzo ha gli stessi colori ogni sera. Salva i tuoi look come scene di un genere e di una fase: entrano in rotazione, o la sostituiscono. Guida anche la macro **Intensità** e la **spinta sul kick** della camera master in base alla fase — calma in pausa, in crescita nella salita, piena con la spinta al picco, a seconda del genere; se le muovi tu vince la tua mano fino alla fase dopo, e spegnendo l'Auto VJ tornano come le avevi lasciate. Il bottone **"Ferma qui"** tiene fermo il look attuale senza spegnere l'automazione — fase e palette continuano a seguire la musica sotto. **«Prossima scena»** cambia subito, **«Non mostrarlo più»** toglie un effetto dalla rotazione (si rimette dal pannello Auto VJ), **«Tieni questi colori»** lascia ferma la palette mentre gli effetti cambiano, e **Cambi: Calmo / Normale / Veloce** decide quanto dura una scena senza toccare il drop. Gli stessi comandi sono sul telefono. Colori e ritmo valgono per la serata, gli effetti esclusi restano. Anche gli **shader importati** (ISF, Shadertoy) si salvano come scene, e le **tue clip** del deck B possono entrare da sole: nelle pause, con uscita netta sul drop, oppure ogni 4 scene. Se tocchi il deck, comandi tu.

### Tempo e audio

Un beat tracker fatto per la musica da club (spectral flux, aggancio di fase, prior di tempo dal genere, fino a 225 BPM con un genere hard scelto) con tap, manuale, ×½/×2, **MIDI Clock**, **Pro DJ Link** (tempo, battito, lettore master e titolo del brano dai CDJ Pioneer sulla rete del booth) e **StagelinQ** (le stesse cose dai lettori Denon; mai provato su un lettore vero) come alternative. Auto-gain, noise gate, ripresa se il device audio cade: la scheda scelta viene ripresa appena ricompare, e finché l'app ascolta da un ripiego (per esempio il microfono del computer) un avviso fisso lo dice in ogni modalità. L'app non passa mai da sola a un ingresso che non porta musica: driver virtuali (BlackHole, Loopback, OBS, NDI), webcam e iPhone restano una scelta a mano — Dante, i canali loopback di un'interfaccia e i grabber HDMI contano come schede vere — e una scheda solo indovinata viene prima ascoltata. Un cambio verso un ingresso che non si apre torna a quello che stava suonando; tap e tempo manuale girano anche senza ingresso; dopo 15 s di silenzio su un ingresso aperto un avviso **nessun segnale** ne dice il nome, in ogni modalità. Dal menu Aiuto, **Salva pacchetto diagnostico** mette in Download uno zip con i log della sessione, senza nomi utente né codici, e copia versione, sistema, uscite e tipo di ingresso da incollare nella richiesta. Il **rilevamento del cambio canzone**, dal CDJ o dall'audio stesso, fa avanzare le scalette. Con l'Auto VJ spento, il **silenzio** sfuma il muro su un effetto calmo e la musica riporta il look.

### Controllo dal vivo

Tutto è sulla tastiera (tabella sotto) e **tieni premuto = momentaneo**: un tocco resta, tenere e mollare torna com'era — blackout, freeze, post-FX, effetti, look, pad MIDI, il dito sul telefono. Il **beat-roll** (`,` `.` `/`) fa girare il visual in loop su un quarto, un ottavo o un sedicesimo di battuta. **Export GIF** (3–8 s o N battute, in loop), cartella **plugin** dichiarativa (shader ISF, palette, look, scalette, senza codice), **gamepad** con learn e installer dmg con grafica. **Look Bank**: 16 slot con thumbnail, Shift+1-0 per richiamarli, trascina o Alt+frecce per riordinarli (i passi delle scalette hanno le frecce su/giù). In Pro ogni sezione si **ridimensiona**: trascina il bordo tra colonna sinistra, preview, Look Bank, effetti, parametri e pannello di destra (doppio clic per ripristinare); le misure restano tra un avvio e l'altro e non schiacciano mai una finestra più piccola. Con la finestra stretta la top bar mette foto, registrazione e telefono in Strumenti e porta i fader su una seconda riga: niente copre mai BLACK · FREEZE · PANIC. **PANIC** (`P`, un pad MIDI o il telefono) azzera post-FX, crossfade, intensità, beat-roll, blackout e freeze, ferma scaletta e Auto VJ, con Annulla nel toast; l'**Auto VJ** si riaccende dal blocco Regia anche in Live. Screenshot, registrazioni e GIF vanno dritti in Download, e chiudere la console con il proiettore a schermo intero chiede conferma. **MIDI learn** per qualsiasi controller, **telefono** (fino a 4 dispositivi, pairing via QR — la sessione è legata all'indirizzo del telefono: se cambia IP si abbina di nuovo, e il codice cambia dopo ogni abbinamento — testata di sola lettura che dice cosa c'è sul muro, dock fisso con BLACK · TAP · FREEZE · PANIC nell'arco del pollice — PANIC sul telefono vuole due tocchi, poi per 5 s il tasto diventa ANNULLA — e il gesto principale di ogni tab appoggiato sopra, anteprima degli effetti dietro i pulsanti, un tocco per togliere tutti i post-FX), **OSC** su UDP `:9700` (`/djg/*`, pronto per TouchOSC): spento di default, si accende dalla finestra Remote, con una lista facoltativa di indirizzi ammessi. Finché è acceso, chiunque sulla stessa rete può inviare comandi, senza codice di abbinamento. Da pad MIDI e gamepad si comandano anche Tieni scena, Prossima scena, scalette, beat-roll, palette, colpo di intensità e reel; a richiesta si accendono i LED dei pad collegati a blackout, freeze, Auto VJ, Tieni scena, beat-roll e look, scegliendo a mano l'uscita se il controller la chiama in un altro modo (da provare con un controller vero). Dal telefono scrivi una frase sul muro o metti un logo o una GIF della libreria, e li togli con due tocchi (al massimo 6 insieme).

### Scalette e media

**Scalette**: una sequenza di look, ognuno con la sua durata (secondi, battute, a ogni canzone, o a mano con `N` / `Shift+N`) e la sua transizione, e la sua grafica per passo: immagini, GIF e testi che compaiono con il passo e spariscono col successivo. Tre scalette pronte da 80 minuti (hard tekno, bounce techno, techno) in `docs/scalette/live-4h.json` (Scalette > Importa). **Esporta** mette le immagini e le GIF dei passi dentro il file: una scaletta portata su un altro computer arriva con la sua grafica. Pannello **Media**: immagini (PNG, JPEG, GIF/APNG, WebP, AVIF, SVG, BMP, ICO; su macOS anche HEIC, TIFF, PSD, RAW, JPEG 2000), video (mp4, mov, webm, mkv, ogv, 3gp), webcam, sequenze di immagini (una cartella di frame numerati, es. un render di TouchDesigner) e testo come overlay con tutta la catena post. **Deck B** con crossfader: un secondo effetto (5 blend, **maschere** split/radiale/luma/audio) o un **deck video**, una playlist di clip mp4/webm/**HAP** (tutte le varianti: Hap1, Hap5, HapY, HapA, HapM, Hap7, HapH — il codec dei pacchetti VJ professionali, i frame compressi vanno direttamente in GPU, senza conversione) agganciate al BPM. Ogni overlay ha la sua fusione (mix, add, screen: il fondo nero sparisce), può stare sopra gli effetti senza esserne deformato e, se vuoi, restare visibile anche con BLACK. **Loghi e grafiche che entrano da soli**: nelle pause, sul drop per 8 battute oppure ogni 5, 10 o 20 minuti, anche con l'Auto VJ spento. **Ricarica all'avvio**: il nome o il logo del DJ torna quando riapri l'app, dov'era e com'era; dopo un errore della console tornano anche le altre grafiche.

### Uscite

Finestra di controllo + uscita fullscreen su qualsiasi display, 720p-4K. **Più uscite**, una finestra per muro, ognuna con la sua risoluzione, la sua fetta di scena, gamma/tetto e **keystone** a 4 angoli. Ogni uscita prende un display suo: se lo schermo è scollegato aspetta e si apre quando torna, anche se è un altro o su un'altra porta, e un'uscita che non risponde più viene riavviata da sola (se si blocca ancora sullo stesso look, un toast propone **Riapri uscita**). La pagina di uscita è servita anche a **OBS** o a un secondo PC in rete (`:9666/output`; la finestra Remote dà un indirizzo per questo computer, che resta valido cambiando rete, e uno per un altro computer). **Registrazione** con la musica dell'ingresso (si toglie in PRO > Uscite, «Con la musica»), scritta su disco man mano e senza limite di dimensione: si ferma da sola e salva se restano meno di 2 GB. Screenshot PNG e un **reel**: `V` salva gli ultimi 15-30 s in 9:16, con la musica, pronti da postare (da attivare prima in PRO > Uscite). **Immagine di prova** su tutte le uscite, con griglia, cerchio, nome e risoluzione di ognuna, per allineare i proiettori senza toccare lo show. **Specchia** e **Capovolgi** per ogni uscita: proiettore dietro al telo, appeso a testa in giù, o tutti e due. **Limitatore dei lampi**, acceso a ogni avvio: oltre 3 lampi al secondo ne lascia passare solo alcuni e smorza gli altri, su schermi, pixel map e luci DMX. Riduce il rischio per chi è fotosensibile, non lo elimina. Si spegne in cima al pannello Uscite, con una conferma; la barra in basso e il telefono dicono quando agisce o è spento.

### Luci

**DMX via ArtNet**: PAR RGB che seguono la palette e pulsano con energia/basso/beat. **Pixel mapping**: il frame campionato alla risoluzione di un pannello o di una striscia LED (qualunque L×A, cablaggio a serpentina) via sACN (E1.31, universi da 1) o ArtNet, 1-60 fps. Il menu **Interfaccia** nel pannello DMX sceglie la scheda di rete da cui escono ArtNet e sACN — per un nodo su ethernet mentre il portatile è sul wifi del locale. **Canali per faro** distanzia i PAR che occupano più canali (7, 8 o più) e **RGBW** usa anche il LED bianco.

### Posti e soundcheck

Un **profilo del posto** salva la sala per nome: display e risoluzioni di uscita, angoli del keystone, pixel mapping, scheda audio e gain, nodo ArtNet. Il **soundcheck** verifica in pochi secondi che tutto funzioni davvero, compreso un frame riletto dal proiettore. Ogni avvio scrive un **log di sessione** (`?` → apri log) da allegare a una segnalazione, e l'app avvisa quando esce una release nuova. **Copia di sicurezza**: dal menu Aiuto salvi tutta la preparazione (look, scalette, posti, scene, palette, assegnazioni e impostazioni) in un file e la ripristini, anche su un altro computer. Una copia automatica al giorno resta in `~/.djtographikz/backup`, le ultime sette. Immagini, video, sequenze convertite, shader ISF e plugin non sono nel file: stanno in `~/.djtographikz` o dove li hai scelti.

## Tasti

| Tasto | Fa |
| --- | --- |
| `B` / `F` / `P` | blackout / freeze / panic |
| `[` `]` | master giù / su |
| `Space` | tap BPM |
| `1-0` | effetti |
| `Q` `W` `E` `R` | post-FX |
| `I` | macro intensità |
| `,` `.` `/` | beat-roll 1/4 · 1/8 · 1/16 |
| `Shift+1-0` | look (Shift+click o Shift+Invio su uno slot lo sovrascrive) |
| `V` | reel: salva gli ultimi 15-30 s (da attivare prima in PRO > Uscite) |
| `N` / `Shift+N` | scaletta: passo avanti / indietro |
| `?` | scorciatoie |

`B`, `F`, `1-0`, `Q` `W` `E` `R`, `I`, beat-roll e look tenuti sono momentanei: molli e torna com'era. `P` si annulla con **Annulla** nel toast.

## Sviluppo

```bash
yarn                 # dipendenze
yarn dev             # Electron + Vite
yarn build           # build di produzione
yarn check:offline   # tutte le suite che non avviano l'app, in un comando (le stesse della CI)
yarn check:output    # gate di release: il proiettore disegna davvero? (avvia l'app)
yarn check:dryrun    # il beat tracker segue un brano sintetico a 128 BPM
yarn check:sweep     # sweep in-app di ogni effetto e post: fallisce su frame bianco, nero o piatto (avvia l'app)
yarn check:phases    # rigioca una registrazione nel rilevatore di fasi dell'Auto VJ
yarn check:ui        # fotografa la finestra di controllo
yarn check:media     # caricatori media offline: risposte Range, limiti HAP/GIF/zip su file ostili
yarn check:net       # tetti OSC, cache DNS e numeri di sequenza DMX, senza socket
yarn package:mac     # .dmg (anche package:win / package:linux)
```

Verifica minima prima di un commit: `npx tsc -p tsconfig.web.json --noEmit && npx tsc -p tsconfig.node.json --noEmit && yarn build`. Regole di progetto (versioning, flusso git, gate di release): [CLAUDE.md](CLAUDE.md). Interni del motore: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Changelog

[CHANGELOG.md](CHANGELOG.md) (Keep a Changelog) e le note di ogni [release](https://github.com/Maximilione/DJtoGraphikz/releases).

## Licenza

Proprietario — tutti i diritti riservati. Dalla v0.53.0 il sorgente è chiuso; le release precedenti sono uscite con licenza MIT e tali restano.
