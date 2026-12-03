# Traccia B — Logging strutturato locale + invio remoto opzionale

Tre fasi. **Leggere `plans/00-allowed-apis.md §0.7` prima di ognuna**: contiene
la superficie attuale del logger, i quattro contratti di stringa che il gate di
rilascio legge, e l'elenco di cosa finisce oggi nel log e non può uscire.

Il logger esiste già (`src/main/debug-log.ts`, 109 righe a v0.35, 166 oggi).
Queste fasi lo **estendono**, non lo sostituiscono.

**Stato reale al 2026-12-03 (v0.83.1-beta): traccia aperta, 2 caselle su 16** (8 su 16 dopo l'aggiornamento qui sotto).
Nessuna delle tre fasi è stata fatta come batch, ma una parte di B1 è entrata nel
codice per altre strade. C'è: scritture a lotti ogni 250 ms senza `statSync` per
riga (`appendFile`, non uno stream); errori non gestiti e rejection del renderer
di controllo nel log con lo stack (`src/renderer/main.tsx`, più `PanelBoundary` e
`safeListener`); il renderer di controllo che logga (`App.tsx`, `sweep.ts`); il
doppione degli errori tolto; `log:renderer` che accetta solo stringhe, toglie i
newline dal tag e lo taglia a 64 caratteri, con tetto di 4000 caratteri per riga.
Non c'è: il formato JSON Lines (il file è ancora testo `HH:MM:SS.mmm [tag]
messaggio`, e `check-output.py` lo legge così), la rotazione (a 5 MB il log si
ferma, scrive una riga che lo dice e da lì passano solo i `fatal`), i livelli
`info`/`debug`, l'`Error` nel main (passa ancora da `JSON.stringify`), la lista
consentita dei tag e il `src` deciso dal main, la pulizia dei newline in `msg`.
B2 e B3 non sono iniziate: nessuna redazione, nessun pacchetto diagnostico,
nessun invio remoto; `getLogPath()` e `log:path` restano senza chiamanti, e il
codice di accoppiamento è ancora nel log in chiaro (`remote-server.ts:341`).
I canali IPC sono sempre tre: `log:path`, `log:open`, `log:renderer`.

**Aggiornamento 2026-12-03 (branch `fix/priorita-alta`, `scripts/check-log.mjs`).**
Fatti: rotazione a segmenti (`<sessione>.log`, `-2.log`, … 5 file da 5 MB al
massimo, poi solo i `fatal`; la potatura a 10 sessioni conta le sessioni, non i
file); riga rigorosa `HH:MM:SS.mmm [tag] messaggio` con tag `[A-Za-z0-9_/.-]`,
newline del messaggio resi ` ⏎ `, caratteri di controllo tolti, intestazione
compresa; un renderer non può più scrivere sotto `main/*`, `log`, `displays`,
`window`, `show` né `*/fatal` (diventa `renderer/<tag>`); `Error` nel main con
lo stack; redazione nell'unico punto di scrittura (home → `~`, codice di
accoppiamento, `token=`, `Bearer`); pacchetto diagnostico (`log:bundle`,
preload `saveDiagnostics()`); riga di contesto `[show]` (`log:show`, preload
`logShow()`, una ogni 20 s al massimo). I canali IPC sono ora cinque.
**JSON Lines non fatto, per scelta**: il file lo leggono una persona e tre gate
(`check-output.py`, `check-sweep.py`, `check-dryrun.py`); il formato testuale
reso rigoroso si analizza con una sola espressione regolare e non obbliga a
riscrivere i gate né `Engine.health()`. I tre gate ora leggono tutti i file
della sessione più recente. Restano aperti: livelli `info`/`debug`, `src`
deciso da `event.sender`, mascheramento degli IP, i due livelli di redazione,
l'enumerazione dei `console.warn|error`, il lato renderer (voce di menu per il
pacchetto, chiamata periodica di `logShow`) e tutta B3.

**Secondo aggiornamento 2026-12-03 (dopo l'audit indipendente, stesso branch).**
Un renderer rumoroso non zittisce più il resto della notte. Tre strati in
`debug-log.ts`: (a) una riga identica (stesso tag, stesso messaggio) entro 10 s
è contata e scritta una volta come `… (×N in 10 s)`, `output/health` escluso
perché i gate confrontano battiti consecutivi; (b) 32 KB al minuto per tag
quando il testo lo decide un renderer (`log:renderer` e `console-message`), con
una riga `[log] tag X rate-limited` allo scatto e una `rate-limit finito: N
righe scartate` alla ripresa; (c) al tetto la sessione **non smette**: si
elimina il file più vecchio che non è il primo e si continua, quindi restano
sempre l'inizio e la fine. "Poi solo i `fatal`" qui sopra non vale più. Caso
peggiore su disco invariato: 25 MB a sessione, 250 MB per 10 sessioni.
Redazione: etichette dei dispositivi (`AirPods di •••`, `•••'s iPhone`), nome
della macchina e utente del sistema come parole intere, nome utente Windows con
spazi, cookie `djg-out=`, percorsi dentro URL `http(s)` lasciati stare. Tag: la
validazione legge il tag già tagliato a 64, senza distinguere maiuscole, e un
renderer non scrive mai un `fatal`. I file `*.log` che non hanno il nome di una
sessione non sono contati, potati né messi nello zip, e i tre gate Python li
ignorano. `log:bundle`: una seconda richiesta entro 5 s riceve lo stesso file.
Tutto provato in `scripts/check-log.mjs` (13 controlli), niente su una sessione
vera.

---

## B1 — Logger strutturato locale

### Cosa implementare

Un evento di log diventa un oggetto, non una stringa. Il file di sessione
diventa **JSON Lines**: un oggetto JSON per riga.

Forma dell'evento, da fissare in `src/main/debug-log.ts`:

```ts
interface LogEvent {
  t: string            // ISO 8601 con millisecondi, UTC
  lvl: 'debug' | 'info' | 'warn' | 'error' | 'fatal'
  src: 'main' | 'control' | 'output'
  tag: string          // 'display', 'window', 'output', 'health', 'shader', …
  msg: string
  data?: Record<string, unknown>   // campi strutturati, mai concatenati in msg
  err?: { name: string; message: string; stack?: string }
}
```

Lavoro:

1. **Scritture asincrone con buffer.** Sostituire `appendFileSync` +
   `statSync` per riga (`debug-log.ts:27-28`) con una coda in memoria svuotata
   da un `createWriteStream` in append. Lo `statSync` per riga sparisce: la
   dimensione si tiene in una variabile aggiornata sulle scritture.
2. **Rotazione dentro la sessione.** Oggi superati i 5 MB `dropped = true` e il
   log **smette per sempre** (`debug-log.ts:13`, `:16`, `:27`). Sostituire con
   una rotazione a segmenti: `<sessione>.1.jsonl`, `.2.jsonl`, … con un tetto
   totale per sessione. Nessuno stato terminale silenzioso.
3. **Tracce di stack che sopravvivono.** Nel main, smettere di passare gli
   `Error` da `JSON.stringify` (`debug-log.ts:92-96`, che per un Error dà `{}`):
   riconoscere `instanceof Error` e riempire `err`. Nel renderer, aggiungere
   `window.onerror` e `unhandledrejection` che chiamano `logToFile` con lo stack
   vero — oggi le eccezioni non gestite arrivano solo come messaggi di console
   di livello 3, senza oggetto (`[object DOMException]` nel log reale).
4. **Validare `log:renderer`.** Oggi un renderer può scrivere un tag qualsiasi,
   **falsificare un tag `[main/…]`** e iniettare `\n` per forgiare righe intere
   (`debug-log.ts:104`). Il `src` lo decide il main da `event.sender`, non il
   renderer; `tag` va su una lista consentita; `msg` va privato dei newline.
5. **Far loggare anche il renderer di controllo.** Oggi l'unico chiamante di
   `logToFile` in tutto il repo è `output-main.ts:50`.
6. **Togliere il doppione.** Ogni errore del renderer è scritto due volte
   (`index.ts:147-149`, `:226-228` ri-emettono in `console.error` quello che
   `logWindow` ha già scritto). Tenerne una sola — quella con l'URL sorgente
   completo — e cancellare l'altra.
7. **Un livello per `console.info`/`debug`.** Oggi il main non li cattura
   affatto (`debug-log.ts:88` patcha solo `log`/`warn`/`error`) e il renderer li
   scarta (`:36`). Catturarli a livello `debug`, fuori dal file di default.

### ⛔ Il vincolo che decide il disegno

`scripts/check-output.py:72-85` fa parsing **testuale** del log e
`yarn check:output` è obbligatorio prima di ogni tag. I quattro contratti:
`"output/health"`, `"output/health]"` (come delimitatore di split),
`"NOSIGNAL"`, `"frames="` seguito da un intero.

Due strade, **scegliere e dichiarare nel commit**:

- **(a)** Scrivere **due** file per sessione: `<nome>.jsonl` strutturato e
  `<nome>.log` con il formato di oggi per compatibilità. Costa una scrittura in
  più, non tocca il gate.
- **(b)** Scrivere solo JSON Lines e **aggiornare `check-output.py`** a leggere
  il JSON, cercando `lvl`/`tag`/`data.frames` invece delle sottostringhe. Più
  pulito, ma il gate va modificato e riprovato **nello stesso batch**.

Preferire **(b)**: due formati paralleli divergono. Ma se si sceglie (b), la
riga `frames=` la produce `Engine.health()` (`Engine.ts:2279-2301`), che va
allora affiancata da un `healthData(): Record<string, unknown>` — senza toccare
`health()`, che resta per la retrocompatibilità.

### Riferimenti da copiare
- Formato riga e stampa del tempo: `debug-log.ts:18-28`.
- Ciclo di potatura delle sessioni: `debug-log.ts:72-76` (va conservato).
- Registrazione IPC: `debug-log.ts:102-104`; ponte nel preload `preload/index.ts:33-37`.
- Cosa contiene oggi un log: `00-allowed-apis.md §0.7`, tabella degli eventi.

### Lista di verifica
- [ ] `yarn check:output` verde. Se si è scelta la strada (b), il gate è stato
      modificato **e** riprovato nello stesso batch. *(aperto: nessuna delle due
      strade è stata scelta, il formato del log non è cambiato)*
- [x] ~~Ogni riga è JSON valido~~ → sostituita il 2026-12-03 con: **ogni riga
      rispetta `^\d\d:\d\d:\d\d\.\d{3} \[[\w/.-]{1,64}\] ` e non contiene
      newline né caratteri di controllo**. JSON Lines scartato: tre gate e una
      persona leggono il testo; vedi l'aggiornamento in testa. Provato da
      `scripts/check-log.mjs`, non su una sessione vera.
- [x] Un errore lanciato apposta nel renderer di controllo compare nel log
      **con lo stack**, non come `[object Object]`. — verificato il 2026-12-03
      nel codice: `src/renderer/main.tsx` registra `error` e
      `unhandledrejection` e passa `stack` a `logToFile`. Non provato lanciando
      un errore nell'app.
- [x] Superata la soglia di rotazione, la sessione **continua** a loggare su un
      nuovo segmento. — 2026-12-03: `check-log.mjs` con segmenti da 16 KB,
      nessuna riga persa o fuori ordine tra i file, tetto totale rispettato,
      i `fatal` passano ancora. Non provato su una sessione vera da 5 MB.
      Dal secondo aggiornamento il tetto non ferma la sessione: 6 minuti di un
      avviso per fotogramma, poi `[show]`, `output/health NOSIGNAL` e un avviso
      del main sono nell'ultimo file, e il primo file ha ancora l'intestazione.
- [x] `grep -c "RENDERER ERROR" <log>` = 0: il doppione è sparito. —
      verificato il 2026-12-03: la stringa non compare più in `src/`, `logWindow`
      è l'unico punto che registra la console dei renderer, e l'ultimo log di
      sessione (v0.83.0-beta) dà 0.
- [x] Un renderer che chiama `logToFile('main/log', 'x\ny')` **non** produce due
      righe né una riga `[main/…]`. — 2026-12-03: scrive una riga
      `[renderer/main.log] x ⏎ y` (`check-log.mjs`).

### ⛔ Guardie contro gli anti-pattern
- Non aggiungere una dipendenza di logging. `update-check.ts` mostra che questa
  base di codice fa rete e I/O con quello che Electron e Node già danno.
- Non rendere `logLine` asincrona nella firma: 17 chiamanti la usano come
  fire-and-forget. Il buffer sta dentro, non nel contratto.
- Non toccare `Engine.health()`. Affiancarla, semmai.
- Non spostare la cartella dei log: `README.md:94` la documenta all'utente e il
  gate la trova per glob.

---

## B2 — Redazione e pacchetto diagnostico

### Cosa implementare

1. **Una funzione di redazione, applicata alla scrittura**, non alla lettura.
   Deve coprire almeno i 14 punti di `00-allowed-apis.md §0.7`, e in particolare:
   - **`remote-server.ts:168` mette indirizzo IP LAN, porta e codice di
     accoppiamento vivo sulla stessa riga.** È la riga più grave del log: da
     sola basta a prendere il controllo dello show da dentro la rete. Il codice
     va sostituito con `••••••` **alla sorgente**, non redatto dopo.
   - Percorsi assoluti sotto `homedir()` → `~/…`, così sparisce il nome utente
     (`debug-log.ts:106` lo scrive a ogni sessione).
   - Indirizzi IPv4/IPv6 → forma mascherata.
2. **Due livelli di severità**, perché la redazione utile per un allegato a una
   segnalazione non è quella che serve per uscire dalla macchina:
   - *file locale*: redatto in modo leggero (il codice di accoppiamento sparisce
     comunque; i percorsi restano, servono a diagnosticare).
   - *destinato a uscire*: redazione piena, più l'esclusione dei campi
     `data` che portano contenuto dell'utente — nomi di file multimediali
     (`OverlayPanel.tsx:70`, `:88`, `:114`), sorgente GLSL negli errori del
     compilatore (`Engine.ts:1262`, `:1285`), e il nome scelto dall'utente per
     uno shader custom dentro `effect=` (`Engine.ts:2286`).
3. **Pacchetto diagnostico**: un comando nel menu Aiuto accanto a "Apri log
   della sessione" (`HelpMenu.tsx:69`) che produce **un file zip** con gli
   ultimi N segmenti già redatti al livello "destinato a uscire", più un
   riepilogo di ambiente. È quello che l'utente allega a una segnalazione, al
   posto di frugare in una cartella.
4. **Risuscitare `getLogPath()`**: esiste (`debug-log.ts:109`), è esposto in
   preload (`preload/index.ts:34`) e **non lo chiama nessuno**. Serve al
   pacchetto diagnostico.

### ⛔ Guardia dichiarata, da scrivere nel commit
La scoperta avverte che i punti 12–14 della superficie di privacy sono **una
categoria, non un elenco chiuso**: ogni `console.warn`/`console.error` di
livello ≥ 2 in `src/renderer` e `src/engine` diventa una riga di log. Questa
fase deve **iniziare** con l'enumerazione esaustiva di quelle chiamate, e la
lista va messa nel commit. Senza, la redazione non si può dire completa — e
dirlo lo stesso sarebbe la disonestà che l'audit ha già rilevato altrove.

### Lista di verifica
- [x] `grep -E "pairing code [0-9]{6}" <log>` = 0 righe, su una sessione nuova.
      — 2026-12-03: tolto alla sorgente in `remote-server.ts` e mascherato
      comunque alla scrittura (`redact`). Provato in `check-log.mjs`, non su
      una sessione vera.
- [x] `grep -c "$(whoami)" <log>` = 0 nel file destinato a uscire. —
      2026-12-03: la home diventa `~` alla scrittura e di nuovo sui file messi
      nello zip. ~~Resta fuori il nome dentro un'etichetta scelta dal sistema
      (es. "Microfono di <nome>"), che non è un percorso.~~ Dal secondo
      aggiornamento sono mascherati anche le etichette dei dispositivi Apple
      (italiano e inglese), il nome della macchina e l'utente del sistema.
      Restano fuori: etichette in altre lingue o di altri marchi, un nome
      utente sotto le 4 lettere o che è una parola comune.
- [ ] Enumerazione completa dei `console.warn|error` di renderer ed engine
      allegata al commit, con la decisione presa per ognuno.
- [x] Il pacchetto diagnostico si apre, contiene i segmenti attesi, e nessuno
      dei pattern sopra. — 2026-12-03: `check-log.mjs` lo apre con
      `unzipEntries` e con `unzip -t`. **Manca la voce nel menu Aiuto**: il
      preload espone `saveDiagnostics()`, nessuno la chiama ancora.
- [ ] `yarn check:output` verde.

---

## B3 — Invio remoto, acceso dall'utente

**Non implementata, di proposito (2026-12-03):** fa uscire dati dalla macchina
e richiede una decisione di prodotto. Tutte le caselle restano aperte.

### Cosa implementare

1. **Spento di default. Sempre.** Va acceso in modo esplicito, e l'interfaccia
   deve dire **cosa esce** e **dove va** prima che l'utente accetti — non dopo,
   e non in un tooltip. L'audit ha già trovato un opt-in preselezionato
   (`Onboarding.tsx:22`): non aggiungerne un secondo.
2. **Solo `lvl >= 'error'` e i `fatal`.** Non spedire il battito di salute: sono
   ~2,3 KB/min, e `effect=` ogni 5 secondi è la cronologia di cosa ha suonato
   l'utente e quando (`Engine.ts:2286`).
3. **Coda su disco e invio a lotti.** Un club ha il wifi che cade: la coda
   sopravvive al riavvio, l'invio riprova con backoff, e **quando la rete non
   c'è non succede niente di visibile**. Modello esatto in `update-check.ts:44`:
   `catch {}` con il commento *"offline in a club — retry at the next interval"*.
4. **Endpoint configurabile.** Un URL nelle impostazioni, non compilato dentro.
   Chi self-hosta non deve ricompilare.
5. **Chiamata di rete secondo il modello della casa**: `net.fetch` di Electron
   (non `fetch` di Node, non `https`), header `User-Agent` come
   `update-check.ts:35` — ma **con versione e piattaforma**, che lì mancano e
   qui servono per raggruppare le segnalazioni.
6. **Un interruttore visibile mentre è acceso.** Se qualcosa esce dalla
   macchina, si deve vedere dall'interfaccia senza aprire le impostazioni.

### ⛔ Guardie contro gli anti-pattern
- **Non spedire niente prima che B2 sia in main.** Un invio senza redazione fa
  uscire il codice di accoppiamento. È l'ordine delle fasi, non un suggerimento.
- Non aggiungere un SDK di telemetria che raccoglie da sé: raccoglierebbe anche
  quello che B2 ha deciso di non far uscire.
- Non usare `setInterval` senza conservare l'handle: `update-check.ts:49-50` non
  lo fa e i suoi timer non si fermano mai. Non copiare quel pezzo.
- Nessun identificatore persistente della macchina senza dirlo: l'impronta della
  topologia degli schermi (`debug-log.ts:50-54`) è già abbastanza distintiva.

### Lista di verifica
- [ ] Con l'invio spento — cioè di default — **zero pacchetti** verso l'esterno.
      Verificare con `tcpdump` o un proxy, non leggendo il codice. *(controllo
      manuale; oggi l'invio remoto non esiste affatto)*
- [ ] Con la rete staccata l'app non rallenta e non mostra errori; la coda
      cresce e si svuota al ritorno della rete.
- [ ] Quello che arriva all'endpoint non contiene nessuno dei pattern di B2.
- [ ] I timer si fermano alla chiusura dell'app.
- [ ] `yarn check:output` verde.
