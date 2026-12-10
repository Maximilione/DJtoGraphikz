# Audit backend — 2026-12-10

5 revisori (main/IPC, rete, audio, stato motore, caricatori media) + 3 verificatori avversari. Nessuna segnalazione smentita. Verdetti: C = confermata, P = in parte. Repro in `/private/tmp/claude-501/s/382601956581/scratchpad/verify-{a,b,c}/`.

## Critica

- **D1 Deck B nero per ogni clip video (C, riprodotto)** — `djg-media` (`src/main/index.ts:577-584`) fa `net.fetch(file://)` e ignora Range: 200 senza `content-length`. `fileSize()` (`src/engine/hapContainer.ts:35-41`) lancia, `HapPlayer` va in `error`, `tickDeckVideo` (`Engine.ts:2601-2610`) non arriva mai al `<video>`. Rotto da `4a3ab5b` (2026-10-07, v0.77 → v0.85); HAP mai funzionato in app. Nessuna suite lo copre. Fix: l'handler costruisce il 206 da sé (stat, `Content-Range`, `Content-Length`, `Accept-Ranges`, stream); probe fallito → `<video>`; suite che carica una clip vera.

## Alta

- **A1 Tempo sopra ~180 BPM (C/P)** — `realtime-bpm-analyzer` piega in 90–180; `libraryStable` mai azzerato (`AudioAnalyzer.ts:644-660`), `BeatTracker.bpm()` (`:141`) usa `externalBpm` senza condizioni; prior a 126 finché non si cambia genere (`App.tsx:1019`); `BPM_MAX` 190. 185 BPM: 41% dei battiti; 200: fallisce sempre.
- **A2 Passa da solo a un ingresso muto (C, riprodotto)** — `findExternal` (`src/shared/audioInput.ts`) prende BlackHole, Loopback, iPhone, webcam, NDI, Aggregate per scheda esterna; `probe()` controlla solo che si apra.
- **A3 Seconda uscita sopra la prima (C)** — display mancante → fallback sul primo display non in (0,0) per ogni uscita (`index.ts:135-137,359-361`).
- **A4 `effectParams` malformati congelano entrambe le finestre e restano al riavvio (C)** — `effParamValue` (`Engine.ts:2232`) su voce senza `source`; nessun validatore (`okPreset`, `isPreset`, `PluginPanel`). Solo file di terzi o scritti a mano.

## Media

- Tap/manuale fermi a scheda caduta (`AudioAnalyzer.ts:865-881`).
- `running:false` salvato durante il recupero → al riavvio l'audio non riparte (`AudioPanel.tsx:216`).
- Renderer appeso mai recuperato; "Riapri uscita" non fa nulla (`debug-log.ts:310`).
- Auto VJ con beat sync: i parametri della scena finiscono nell'effetto vecchio (`App.tsx:498-512`).
- Auto VJ: dopo il drop la fase torna groove al fotogramma dopo, seconda scena ~5 s dopo (`AutoVJ.ts:1156-1210`).
- Tipo/durata transizione letti dal vivo: tagli Auto VJ e dissolvenza idle persi (`Engine.ts:3764,3784`).
- `library:save-copy` sovrascrive un file omonimo (`ipc-handlers.ts:203-210`).
- Art-Net: hostname non risolto → `dns.lookup` a ogni frame (`artnet.ts:46-55`).
- sACN/Art-Net escono solo dall'interfaccia di default (`artnet.ts:34`).
- Feed OBS da un'altra macchina: kick + riconnessione in loop dopo uno stato > 1 MiB (`remote-server.ts:164,315`).
- Token telefono in chiaro, non legato all'IP (`remote-server.ts:220-228`).
- Pro DJ Link accetta pacchetti da chiunque: tempo dirottabile con 3 UDP (`prodjlink.ts:117-130,177`).
- Codice di abbinamento mai ruotato dopo un pairing; 4 pairing estranei buttano fuori i telefoni (`remote-server.ts:322-350`).
- Blocco globale del pairing non tolto dal reset dell'operatore (`remote-server.ts:75-90`).

## Bassa (file ostili o tempi stretti)

HAP size firmata → loop infinito (`hap.ts:84`); GIF da 98 byte → 1,25 GB (`GifDecoder.ts:25`); zip ISF senza tetto totale (`ipc-handlers.ts:148-171`); bomba tabella campioni MP4 e webm letto intero dal probe (`hapContainer.ts:82-123`); id effetto `constructor` (`Engine.ts:1331,1700,2332`); timer `assertBounds` vecchi (`index.ts:172-188`); percorsi locali al telefono (`remote-server.ts:115-122`); OSC aggira il throttle con indirizzi diversi (`osc-server.ts:202-229`); beat a 30 fps sui ritmi sincopati; MIDI clock mediana su 24 intervalli; sACN universo 0; shader importati solo compilati, non cronometrati; modello 3D e ISF bloccano il thread di render.
