# Changelog

Formato: [Keep a Changelog](https://keepachangelog.com/) · versioni [SemVer](https://semver.org/) con suffisso `-beta`.

## [Unreleased]

## [0.101.1-beta] — 2026-12-27

### Changed
- Solo pubblicazione, l'app è identica alla 0.101.0: la release esce quando ci sono gli installer di macOS, Windows e Linux, non più con il primo pronto. Avviare la Action a mano da un branch non pubblica niente
- Prima di ogni tag sono obbligatorie anche `yarn check:enginestate` e `yarn check:render`

## [0.101.0-beta] — 2026-12-26

### Added
- Modo BPM «StagelinQ»: tempo, battuta, titolo e cambio brano dai lettori Denon (Engine OS) in rete. Spento finché non lo scegli; mai provato su un lettore vero (7fd252c)
- Pro DJ Link: titolo e artista del brano accanto allo stato nel pannello Audio. Con un solo CDJ precedente al 3000 il titolo non arriva; mai provato su un lettore vero (3fc3938)
- MIDI, «LED di …»: se il controller chiama ingresso e uscita con nomi diversi, l'uscita dei LED si sceglie a mano (5198213)

### Fixed
- Registrazioni e reel in WebM, sui computer che non scrivono MP4: i lettori mostrano la durata e la ricerca funziona. Un file interrotto da un crash si apre come prima, senza durata (660b4f4)
- Un Posto caricato con un file in riproduzione, seguito dal brano demo: a fine demo si apre l'ingresso del Posto (efd2e92)
- Shader importati che usano un pixel fisso come memoria con `texture2D`: al cambio di scala ripartono invece di leggere un valore mescolato con i vicini (229cc81)
- Simple in finestra stretta: la nota «Audio fermo» non finisce più contro l'etichetta della preview (79ca98d)

## [0.100.1-beta] — 2026-12-26

### Fixed
- Solo prove automatiche, l'app è identica alla 0.100.0: una suite che passa non fallisce più perché Chrome tiene ancora occupata la sua cartella temporanea.

## [0.100.0-beta] — 2026-12-26

Le funzioni che mancavano rispetto agli altri programmi per VJ e quasi tutto il TODO. Da sapere prima di una serata: il limitatore dei lampi è acceso a ogni avvio e da circa 185 BPM cambia l'aspetto delle scene a strobo; con un microfono come ingresso la registrazione contiene anche le voci; la pagina del telefono già aperta va ricaricata.

### Added
- Limitatore dei lampi, acceso a ogni avvio. Oltre 3 lampi al secondo ne lascia passare solo alcuni e smorza gli altri, su anteprima, uscite, pixel map e luci DMX. Riduce il rischio, non lo elimina (5e3b2cc, 48e31bc)
- Uscite, casella «Limitatore dei lampi» con conferma per spegnerlo. La barra in basso e la testata del telefono mostrano «Lampi limitati» o «Limitatore spento» (b4e11fc)
- La registrazione e il reel hanno dentro la musica dell'ingresso che l'app sta ascoltando; se la scheda cade c'è silenzio e la musica riprende quando torna. Si spegne in PRO > Uscite, «Con la musica» (ddec38e, b7e212f)
- Tempo della registrazione in minuti e secondi nel pulsante REC (b7e212f)
- Avviso «Attenzione: luci lampeggianti» all'avvio, una volta sola e anche per chi aggiorna; si rilegge da Aiuto. I visual continuano sotto l'avviso e B, F e P funzionano (556c393, 525d7d7)
- Menu Aiuto diviso in «Impara» e «Assistenza», con la versione dell'app e le licenze (525d7d7)
- Guida rapida, sezione «Collegare la musica» per mixer, controller USB, solo portatile e CDJ (f8d9d57)
- Overlay con Fusione mix, add o screen: con screen o add il fondo nero di un logo o di un video sparisce (d986256, e817f04)
- «Sopra gli effetti»: logo e testo restano nitidi, senza essere deformati da camera, post-FX e motion blur, e restano vivi anche con FREEZE (d986256, e817f04)
- «Resta con BLACK»: il muro va a nero ma il logo resta visibile; il master a zero spegne tutto. La console scrive «BLACK + logo» (d986256, e817f04)
- Le grafiche dei passi di una scaletta ricordano fusione, «Sopra gli effetti» e «Resta con BLACK» se il media era già a schermo così; le scalette vecchie restano identiche (787b403)
- Il file di log segna quando la prima comparsa di un effetto è lenta (oltre 50 ms), con i millisecondi e se è successo in console o in uscita (e05a108)
- DMX, «Canali per faro» nel pannello DMX: i PAR a 7, 8 o più canali messi in fila leggono ognuno i propri valori, non più solo il primo. 0 = automatico, come prima (b002610, 3113bf1)
- DMX, casella «RGBW»: la parte comune ai tre colori va al LED bianco del faro (b002610, 3113bf1)
- Pulsante «Prossima scena» in Simple, Pro, Live e sul telefono: l'Auto VJ cambia subito, senza aspettare la fine della frase (a4776fc, 7c39cd7, f0512bf)
- «Non mostrarlo più» toglie un effetto dalle scelte dell'Auto VJ, con Annulla; in Pro l'elenco «Esclusi dall'Auto VJ» per rimetterlo. Griglia, look, scalette e le tue scene continuano a usarlo (a4776fc, 7c39cd7, f0512bf)
- «Tieni questi colori»: l'Auto VJ cambia effetti ma non la palette, fino alla chiusura dell'app (7c39cd7, f0512bf)
- Ritmo dei cambi Calmo, Normale o Veloce; drop e pausa arrivano sempre al momento giusto. Simple dice quando colori o ritmo non sono quelli normali, con «Togli» (a4776fc, 7c39cd7, f0512bf)
- All'avvio l'app propone il genere dell'ultima volta: basta accendere l'Auto VJ per ripartire da lì (7c39cd7)
- «Salva copia di tutto» nel menu Aiuto mette in un file in Download look, scalette, posti, scene, palette, assegnazioni MIDI e gamepad e impostazioni. Immagini, video, sequenze convertite, shader ISF e plugin restano fuori (113a619, afa36bf)
- «Ripristina una copia…» nel menu Aiuto mostra data e contenuto, salva prima la preparazione attuale e poi la sostituisce. Se qualcosa non riesce non cambia niente. È spento con lo show in corso o con una qualsiasi uscita a schermo intero, anche a proiettore chiuso (113a619, afa36bf, bab38cb, 51f7041)
- Copia automatica della preparazione una volta al giorno all'avvio, in ~/.djtographikz/backup, con le ultime sette (113a619, afa36bf, e2f0bae, 51f7041)
- Gli shader importati (ISF e Shadertoy) entrano nella rotazione dell'Auto VJ: con uno shader in onda, «+ Look corrente come scena» e il telefono salvano la scena con shader, parametri e immagini. Entrano con un taglio netto; sul drop solo se già andati in onda da quando l'app è aperta (d418544, dad87bd)
- «Usa le mie clip» nel pannello Auto VJ, quando il deck B ha almeno una clip: mai, nelle pause, oppure ogni 4 scene. Una mano su crossfader, fusione o deck B la toglie subito, e il drop la taglia via; se spegni l'Auto VJ o scegli un effetto, esce con la durata delle tue transizioni. Mentre la clip copre l'effetto, i pannelli lo dicono (5bb2d4e, 99432dc, 708e9d4, 21e4429)
- Dal telefono si scrive una frase sul muro (fino a 60 caratteri, INVIA con due tocchi) e si mettono i loghi e le GIF della libreria, sopra gli effetti; al massimo 6 insieme (51aa0e3)
- Ogni overlay ha TOGLI nella pagina del telefono, con due tocchi (51aa0e3)
- Con BLACK acceso e un logo che resta visibile il telefono dice «BLACK + logo», come la console (51aa0e3)
- Immagine di prova su tutte le uscite dal pannello Mapping: griglia, cerchio, cornice, nome e risoluzione di ogni uscita, un colore per ciascuna. Si vede anche in BLACK, FREEZE e con il master a zero; anteprima, registrazione e OBS continuano a mostrare lo show. Si toglie con il pulsante, dall'avviso, con PANIC, prima del soundcheck o da sola dopo 15 minuti senza modifiche alle uscite (9ec071c, ea7bf90)
- «Specchia» (proiettore dietro al telo) e «Capovolgi» (proiettore appeso a testa in giù) per ogni uscita nel pannello Mapping; si usano anche insieme e si salvano con il posto (ea7bf90)
- «Prova con un brano demo (suona dalle casse)» accanto alla prova con un file, in Simple e in Pro: 48 secondi di techno a 150 BPM creati dall'app, con groove, pausa, salita e drop e l'Auto VJ che cambia scena da solo. Un giro solo, poi l'app torna all'ingresso di prima, o a quello del Posto caricato nel frattempo, e l'Auto VJ si spegne, se nessuno l'ha toccato. Compare finché non è arrivata musica vera da un ingresso (otto secondi, anche a volume basso: un colpo nel microfono non conta), e mai con Auto VJ acceso, scaletta in corso o uscita a schermo intero (e0b0d48, 3ba8582, ef70d58, b153917, 9787fa8)
- Durante il brano demo un messaggio con «Ferma» in tutte le modalità; in Simple il passo 1 resta aperto con «Brano demo, ingresso non ancora provato» (e0b0d48, 3ba8582)
- Menu «Quando» su ogni grafica del pannello Media: sempre, nelle pause, sul drop per 8 battute, ogni 5, 10 o 20 minuti. Funziona anche con l'Auto VJ spento; interruttore e opacità restano all'utente (ae167ba)
- Loghi con lo stesso intervallo entrano a turno, a 25 secondi l'uno dall'altro; «in attesa» dice quando una grafica è nascosta dalla sua regola (ae167ba)
- Casella «Ricarica all'avvio» in «Altro» per immagini, GIF e testi (al massimo 8): tornano con posizione, dimensioni e regola, e un tasto «Togli» le leva subito (5e3aa1a)
- Da MIDI e gamepad si collegano anche Tieni scena, Prossima scena, Scaletta avanti e indietro, Beat-roll 1/4, 1/8 e 1/16, Palette dopo e prima, Colpo di intensità e Salva reel. Tieni scena, Beat-roll e Colpo tenuti premuti tornano com'erano al rilascio (b30eab3)
- LED accesi sui pad del controller MIDI collegati a BLACKOUT, FREEZE, Auto VJ, Tieni scena, Beat-roll e Look (acceso = slot pieno). Si attiva nel pannello MIDI con «Accendi i LED del controller», spento di fabbrica. Da provare con un controller vero (9b1a181)
- Check:keyboard, il percorso della serata con la sola tastiera sulla console costruita, con nome e fuoco visibile a ogni tappa, e Invio tenuto premuto sul Look Bank (7cb4589, 92dcf71, 7688df1)

### Changed
- Da circa 185 BPM in su le scene a lampi (gabber, flash, strobegrid) cambiano aspetto: circa un colpo ogni quattro è smorzato. Fra 178 e 186 BPM può succedere o no (5e3b2cc)
- Registrazione e reel sono in MP4 quando il computer lo permette, altrimenti in WebM; se l'MP4 non parte l'app passa da sola al WebM (877fb42, b7e212f, c63fd9f)
- La registrazione non parte con meno di 2 GB liberi per Download e, se lo spazio scende sotto o il disco è troppo lento, si ferma e salva il file (877fb42, b7e212f)
- «Salva pacchetto diagnostico» copia anche versione, sistema, uscite, tipo di ingresso ed esito dell'ultimo soundcheck, pronti da incollare nella richiesta, senza nomi né indirizzi (525d7d7)
- Il soundcheck senza segnale rimanda alla guida «Collegare la musica» (525d7d7)
- I testi, i PNG e gli SVG aggiunti a mano nascono sopra gli effetti; per riportarli nella scena si toglie la spunta in «Altro». Video, webcam, GIF, JPEG e sequenze restano nella scena (e817f04, 00d38dc)
- In Kaiju Stomp il cursore Andatura si sente dal colpo successivo, al massimo quattro battiti dopo (e9ff20e)
- DMX, il pannello avvisa se i canali per faro sono meno di quelli che servono e se nessun faro entra nell'universo (3113bf1)
- Dopo un errore della console tornano anche i colori fissi e il ritmo scelti nella serata (7c39cd7)
- Se una scena dell'Auto VJ non può andare in onda (shader cancellato o che non funziona) se ne prova un'altra, e se non va nemmeno quella resta l'immagine di prima (d418544)
- La sezione Overlay del telefono, nella scheda MIX, è sempre visibile, anche senza overlay caricati (51aa0e3)
- Le scritte molto lunghe sono disegnate su 4096 px al massimo, meno memoria della scheda video a parità di grandezza sul muro (5baff0f)
- Check:phases legge senza ffmpeg i WAV mono a 16 bit e 44100 Hz e accetta --tempoPrior (d71710b, 73727a2)
- Dopo un errore della console tornano sul muro anche immagini, GIF, scritte e video, con i loro valori; webcam, sequenze e immagini fuori dalla libreria vengono ancora solo elencate (5e3aa1a)
- Una grafica che torna nasce già con i suoi valori, senza lampi sulle uscite (f1e5b25)
- I fotogrammi EXR/TIFF convertiti dall'app non restano più per sempre sul disco. All'avvio l'app toglie le sequenze che nessuno usa da 90 giorni; restano quelle delle clip salvate e quelle citate dalle copie di sicurezza automatiche. Al primo avvio non cancella nulla: i 90 giorni partono da lì (eea4966)
- Check:palette-use misura gli effetti a sprite con i loro fogli caricati (7b5e4f9)
- Check:beat prova i ritmi sincopati a 100, 60 e 30 fps, a 128, 150 e 170 BPM (4596112, 6500b14)
- Nelle pause lunghe la clip dell'Auto VJ cambia ogni 4 scene, se ce n'è più di una (bb8a8e8)
- Check:palette-use misura gli stessi fotogrammi a ogni giro (b5dfd7f)

### Fixed
- La barra in basso non va più a capo quando compare un avviso come FREEZE: si accorcia la frase delle scorciatoie (99aca97)
- BLACK, FREEZE, MAX, beat-roll, post e look tenuti dal telefono durano finché il dito resta giù; prima dopo 60 secondi l'app li lasciava da sola e il muro si riaccendeva. Se il telefono si spegne o perde la rete, l'immagine torna comunque entro un minuto (649e03b)
- Post e look tenuti uno sopra l'altro tornano com'erano in qualunque ordine si lascino, da tastiera, telefono, MIDI e gamepad; prima un post poteva restare acceso senza dita giù (7b61613)
- Se il registratore si ferma da solo la barra non resta su REC, e il file viene salvato (b7e212f)
- In Kaiju Stomp il piede appoggiato non scivola più sulla strada quando Andatura si muove, da cursore, Intensità o audio, anche sul proiettore (e9ff20e)
- Gli shader importati a più passate non ripartono da zero quando l'app abbassa o rialza la risoluzione per tenere la fluidità; ripartono ancora se cambia l'uscita o se lo shader usa singoli pixel come memoria (6e95d54)
- Un secondo comando di accensione da OSC o telefono non cancella più il nome della scena in onda (7c39cd7)
- Un valore salvato di forma sbagliata (look, scene, MIDI, gamepad e altri) non blocca più l'avvio: viene messo da parte e l'app riparte (967883b)
- «Prova» su un passo dell'editor delle scalette spegne l'Auto VJ, come ogni scelta manuale. Prima la scena successiva poteva sostituire il look in prova. Il messaggio ha «Riattiva» per riaccenderlo (c673679)
- Salvando o eliminando un look da tastiera, o annullando, il fuoco resta sul suo pad, e in Simple va al pad vuoto visibile; prima si perdeva e lo Spazio dopo batteva il TAP (b7816bf, cea677d, 803a05c)
- Tenendo premuto Invio sul Look Bank il comando parte una volta sola: un look richiamato non riparte a raffica (803a05c)
- Dall'editor GLSL, dopo una modifica, Esc e poi Tab va al comando seguente invece di tornare all'inizio della pagina (b7816bf)
- Il campo numerico aperto con Invio ha un nome per i lettori di schermo (b7816bf)
- L'effetto Ink non è più segnato come «due colori», li mostra tutti e tre (ef6b7ce)
- Sul telefono la testata dice «clip su …» quando una clip dell'Auto VJ copre l'effetto, e «NON MOSTRARLO PIÙ» nomina l'effetto che toglie (c1115f5)
- Un Posto caricato mentre suona un file apre il suo ingresso audio alla fine del file, allo stop o se al suo posto arriva un file illeggibile (8241c2f, d607813)
- A volume basso una scelta fatta nel silenzio non sospende più la pausa automatica per sempre (78cfbe4)
- Dopo la rinomina di un look il fuoco torna sul pad (c527013)
- Due sovrascritture di fila dello stesso look si annullano fino al look di partenza, senza perdere l'ultimo salvato quando gli avvisi sono due (c527013, 0a10636)
- Un look con shader salvato senza immagine non mostra più quella di un altro shader; i look già salvati vanno risalvati (953128c)
- In Live gli avvisi non coprono più la barra in alto; in Simple a finestra stretta l'anteprima va sotto i passi (48e84fa)
- In Simple, con il Look Bank vuoto, «Nessun look salvato…» non copre più «Salva quello che vedi» (e8bf95b)
- Check:render non cade più di un livello su una macchina carica (ca48586)

## [0.99.1-beta] — 2026-12-26

Correzioni dal controllo del codice da cento punti di vista: 337 difetti confermati, quasi tutti chiusi qui. Le voci in Changed cambiano qualcosa che si vede o si usa: conviene leggerle prima della prossima serata.

### Changed
- «Luminosità massima» di un'uscita è ora un tetto vero, che esposizione, contrasto e gamma non superano. Chi ha tarato un'uscita con il tetto sotto il 100% e la gamma diversa da 1 la vedrà più scura (gamma sopra 1) o più chiara (gamma sotto 1): conviene ricontrollarla (b7f93d0)
- Velocità e Reazione del deck A non toccano più il deck B, che va alla velocità predefinita del suo effetto; gli show che usavano la Velocità di A sul B cambiano andatura (dbd174c)
- L'Auto VJ riporta al default i parametri che la scena non nomina, quindi il picco non eredita più la velocità della salita; i ritocchi a mano sull'effetto che manda in onda vengono azzerati (c36f36a)
- L'elenco dei fotogrammi delle sequenze viene inviato alle uscite e a OBS solo quando cambia (439213e)
- I fotogrammi HAP si decodificano in background, per evitare gli scatti con le clip 4K (d562872)
- I modelli 3D molto densi si caricano in circa metà tempo, con un po' di dettaglio in meno (393bafb)
- L'opacità di un media sfuma anche il Displace; i look salvati con opacità sotto 1 e Displace attivo deformano meno (281d254)
- La ✕ di un media in onda chiede un secondo tocco prima di toglierlo dal muro (9ef48f0)
- La pixel map su pannelli molto grandi copia molti meno dati a ogni frame (92704e4)
- ×½ e ×2 non arrotondano più il BPM e, se il risultato esce da 60-300, lasciano il tempo com'è con un avviso (2e37c25)
- In modo Pro DJ Link i battiti del mixer DJM non vengono più seguiti: la battuta resta quella dei lettori e, se nessun lettore suona, il cambio canzone torna all'audio (e893d5e)
- In Tribal il cursore della rotazione si chiama Rotazione, non più Velocità come quello comune (b0f8d28)
- Il cursore Velocità non compare più negli undici effetti che seguono solo il beat (Spiral, Pump, Roll, Ghost e altri), dove non muoveva nulla (0301ee1)
- In Gyroid, Datacenter, Warehouse e Lattice la velocità di avanzamento segue la grandezza delle celle: ai valori predefiniti non cambia, con celle più fitte è più lenta e con celle più larghe più veloce, anche nelle scene Auto VJ (7d1f5ba)
- A 4K le righe di Scanlines e i blocchi di Macromosh sono grandi il doppio di prima, come a 1080p (3cf1145)
- Invert a valori intermedi ora solarizza l'immagine: i look salvati con Invert parziale cambiano aspetto, a 0 e al massimo restano uguali (870e622)
- Il tasto I e MAX dal telefono portano l'Intensità al pieno da qualsiasi valore e la azzerano solo se è già al pieno; con l'Auto VJ acceso prima la azzeravano (af406b0)
- La registrazione non si ferma più da sola a 1,5 GB; se il disco si riempie si ferma con un errore e il file resta fino a quel punto (643c79c)
- Fermando la scaletta dalla console compare "Scaletta fermata" con "Riprendi", che riparte dal passo in cui si era (6759548)
- Esportando o importando i preset, un avviso dice quanti usano immagini che il file non contiene (d4482bc)
- La console si apre sempre sullo schermo del portatile, o su quello principale se il portatile è chiuso, e non più dove si trova il puntatore: chi la tiene su un monitor esterno deve trascinarla (01e7c17)
- Nell'app installata non c'è più il menu predefinito in inglese: Cmd/Ctrl+R non ricarica più la console a metà serata e Cmd+W non chiude più il proiettore. Su macOS resta un menu essenziale in italiano; spariscono zoom, F11 e strumenti di sviluppo (4260225)
- Le cartelle di soli DPX vengono rifiutate subito, con l'indicazione di convertirle in PNG: macOS non li legge (b2d30fd)
- Sul telefono le fasi dell'Auto VJ, le battute per clip e i generi hanno gli stessi nomi del computer (bcb4c24)
- I telefoni abbinati si ricordano per 24 ore dopo l'abbinamento, anche riavviando l'app, poi serve un nuovo codice; dopo questo aggiornamento ogni telefono va abbinato di nuovo una volta (428a878)
- La finestra Remote dà due indirizzi per OBS, uno per questo computer, valido anche cambiando rete, e uno per un altro computer, anche collegato con un cavo diretto (342c4a6, 9ea03b9)
- La build degli installer non salva più una cache di Electron che nessuna release riusava (f1ef1cf)
- Il README spiega come avviare l'AppImage su Ubuntu 22.04 e 24.04; indicazioni non ancora provate su un Ubuntu vero (99cd9ca)
- Avviso sull'epilessia fotosensibile nel README e nella guida rapida (3cee6ac)

### Fixed
- Le uscite che mostrano solo una parte della scena (Metà, Terzo, Striscia) non stirano più l'immagine: cerchi, testi e loghi tengono le proporzioni e le parti affiancate combaciano. Anteprima e pagina OBS mostrano la scena intera nella forma giusta; con l'uscita 1 ritagliata, una sorgente OBS 16:9 mostra la scena intera con le bande nere (c9b5528)
- I muri larghi, come 5760x1080 su un'unica uscita, escono a piena definizione; con un muro verticale l'anteprima non pesa più tre volte tanto (c9b5528)
- Nastri LED e totem si possono impostare con la misura vera, da 64 pixel in su: 1920x128 non torna più a 1920x240 (2dbb929)
- Con schermi a 30, 48 o 50 Hz, o con OBS a 30 fps, l'immagine non diventa più sfocata quando la GPU è libera (d2907e4)
- Il soundcheck non segna più in giallo o rosso un proiettore a 30 o 50 Hz che funziona bene (d2907e4)
- Tolto un deck B o un post pesante, l'immagine torna nitida da sola, senza dover cambiare effetto (f265a82)
- Due uscite affiancate non hanno più una fascia scura sulla giunta (b7f93d0)
- Il reel 9:16 parte dalla scena fino a 1080p e non dall'anteprima ingrandita, quindi è molto più nitido (79018b1)
- Il movimento sul proiettore è regolare anche quando il suo refresh è diverso da quello della console (813452d)
- Sull'uscita gli effetti legati alla fase del beat e della battuta scorrono a ogni fotogramma invece di avanzare a gradini (4541c3c)
- Se la console si blocca per un momento (fino a 2 secondi), il muro non salta più indietro nel tempo quando riparte (ba3ab69)
- Sui proiettori a 24-30 Hz le scie di Feedback e Motion blur, il ritardo RGB e gli effetti Smoke, Reaction e Swarm vanno quasi alla stessa velocità dell'anteprima (49ebc27)
- Con Phantom in onda il beat-roll non ripete più lo scambio di chiaro e scuro più volte al secondo, né in console né sul muro (5ca8a24, cc5cebc)
- Una GIF in modo libero tiene la sua velocità anche quando l'uscita disegna meno fotogrammi della GIF (4634f50)
- Con Feedback seguito da Bloom un fotogramma chiaro non lascia più il muro bianco; le catene con altri post dopo Feedback hanno scie meno accumulate (1b40b99)
- Il pacchetto diagnostico riporta il punto esatto degli errori di disegno e di quelli della finestra di uscita (3ac3814)
- Scegliendo uno shader importato (griglia ISF, telefono, plugin, editor) i cursori partono dai suoi valori e non da quelli dello shader precedente, che potevano essere anche fuori scala o ancora modulati (9671867)
- Alternando look di serie e uno shader importato, questo conserva i propri cursori e non prende più valori e modulazione di un altro shader salvati nel look (fc6f35d)
- Gli shader ISF con un ingresso `speed` vanno alla velocità indicata dal cursore, invece di correre troppo o sembrare fermi; anche un ingresso `reactivity` ora arriva allo shader. I look già salvati con questi shader possono cambiare velocità (6dac973)
- Si importano anche gli shader ISF e Shadertoy che definiscono `luminance`, `viewMatrix`, `cameraPosition` o `isOrthographic`, prima rifiutati con un errore di ridefinizione (70e13e5, b924183)
- Cambiando solo minimo, massimo o default di un ingresso di un plugin, i nuovi limiti arrivano anche al proiettore e ai look (445fc3c)
- Un'uscita la cui scheda grafica rifiuta uno shader importato non va più a scatti: resta sull'immagine precedente senza ricompilarlo di continuo (2a7b65e)
- Passando in fretta da un look all'altro, o scegliendo due immagini di fila per uno shader, resta l'ultima scelta e non l'ultima caricata (567ac98)
- Un comando di modulazione anomalo inviato da un telefono abbinato non può più bloccare la camera e gli shader della console (57a80ec)
- I look salvati quando un parametro aveva un intervallo più ampio restano nei limiti attuali; Reazione non diventa più nera (a8c2e88)
- Gli interruttori (input bool) degli shader ISF ora si accendono davvero con il battito e con Magic Mapping; gli shader già salvati vanno reimportati (a169ea5, 6f3e458)
- Gli shader ISF con un input a scelta (long) usato anche come nome di parametro di una funzione non vengono più rifiutati (a169ea5, 6f3e458)
- I mapping consigliati dei plugin e gli indirizzi OSC /djg/param/<nome> funzionano anche sugli interruttori e sugli input a scelta degli shader ISF, con il nome scritto nello shader (fa833ee)
- Le simulazioni ISF a più passate importate a serata avviata partono dal loro stato iniziale invece di restare nere (187a1fa)
- Gli ISF con righe decorative come //****** o con interruttori //* non perdono più pezzi di codice all'importazione (2ffd72c)
- Gli ISF salvati con fine riga Windows si importano come gli altri (a123c3d)
- Uno shader ISF con minimo uguale al massimo non manda più in errore il pannello Effetti, nemmeno al riavvio (1a105fa)
- Un file importato con un'etichetta di parametro non testuale non fa più cadere il pannello Effetti (663046c)
- I Buffer A-D degli shader Shadertoy conservano il canale alfa, quindi particelle e fluidi si comportano come sul sito; gli shader già salvati vanno reimportati (b1a2bfc)
- Negli shader Shadertoy le immagini non escono più deformate o tagliate quando lo shader ne legge la misura (b1a2bfc)
- Le scie degli shader Shadertoy importati non rientrano più dal bordo opposto quando l'originale si ferma al bordo (b1a2bfc)
- Due immagini diverse sullo stesso canale di uno shader Shadertoy si scelgono ora separatamente (b1a2bfc)
- L'importazione riconosce anche i JSON Shadertoy racchiusi in una lista (3e9c087)
- Magic Mapping fa muovere anche i parametri degli shader importati che partono da un valore alto (ba7e5ca)
- Scegliendo un altro effetto all'inizio di una transizione, quello appena scartato non lampeggia più a tutto schermo; nei cambi molto fitti la protezione vale per la prima interruzione e la scaletta continua a scorrere (d5110d4, 2ab0749)
- Uscendo da uno shader custom valgono «Attendi il beat» e la durata della transizione, anche tornando all'effetto di prima (2a21c87)
- Durante una transizione l'effetto che esce mantiene la propria Reazione invece di prendere quella dell'effetto che entra (abc2428)
- Al rientro della console il proiettore riceve subito lo stato completo, senza il lampo con master al 100% e colori di default (f46ad5a)
- La durata della transizione non torna a 0 se si apre e si chiude l'app senza toccare nulla (f46ad5a)
- La velocità del cambio colore e le palette del ciclo vengono salvate subito, e il cursore sul telefono non torna indietro (f46ad5a)
- Un'uscita aperta o ricreata durante FREEZE parte con i colori dello show e aspetta 2 secondi prima di congelare, invece di fermarsi sul primo fotogramma incompleto (d3eaec6)
- Le miniature degli effetti non mostrano più due effetti mescolati quando la transizione è lunga (df5a48d)
- La transizione scelta per un passo della scaletta vale solo per quel passo e non cambia più l'impostazione dell'utente (bae15c6)
- Al rilascio di FREEZE o BLACK con il deck B in Video la clip corrente è già caricata; dopo un FREEZE resta l'ultimo fotogramma invece del nero (b5bc733)
- Con il crossfader tutto su B, passare da Effetto a Video non fa più un lampo nero (b5bc733)
- I look ricordano se il deck B era su Effetto o su Video; un look salvato in Effetto spegne quindi il deck Video, quelli vecchi non cambiano (403df76)
- Le clip del deck B mantengono le proporzioni su uscite verticali e ultralarghe: riempiono il quadro e la parte che eccede viene ritagliata al centro (f59479e)
- Le clip HAP con trasparenza sul deck B lasciano vedere il deck A (f37e0b9)
- Una clip pesante sul deck B non resta più ferma perché il salto al punto giusto ripartiva di continuo (44b24e6)
- I video del deck B e degli overlay continuano a muoversi anche quando macOS sospende il disegno della finestra (44b24e6)
- Reimportare la stessa cartella EXR, TIFF o DPX ripara la clip del deck B senza riavviare (c407808)
- Una clip HAP su un disco scollegato per un attimo torna a funzionare quando viene riselezionata, anche sul proiettore (0ca5102)
- Le clip HAP con una traccia audio non compressa più lunga di circa 10 secondi non vengono più rifiutate (ceb503b)
- Un file HAP costruito ad arte non blocca più la finestra (9b17cc2)
- Una sequenza di immagini tolta durante il caricamento smette di leggere dal disco (ecc838e)
- Se il disco di una sequenza si scollega compare un avviso, e al ritorno del disco la sequenza riparte da sola (ba3fdf8)
- Su Windows l'avviso «Clip non leggibile» mostra solo il nome del file (1900ddf)
- Un modello 3D o un'immagine di imgbeat che non si può leggere ora dà un avviso e non resta indicato come caricato; lo stesso file si può riprovare e il modello già in onda resta sul muro senza essere ricaricato (f40e8e4, 1ff44e3)
- Nella pagina OBS, con un modello 3D caricato, blackout, freeze, luminosità e colore arrivano già con il primo stato (f40e8e4)
- Le GIF con ritardo di 1 centesimo vanno a 10 fotogrammi al secondo come nei browser, non a 60 (d915ded)
- Una scansione 3D con punti non validi non lascia più vuoto l'effetto Mesh; i modelli con facce doppie non sono più a chiazze (393bafb)
- Loghi rimpiccioliti senza bordi seghettati, testi e PNG trasparenti senza contorno scuro, SVG nitidi anche a tutto schermo (281d254, b96b556)
- Dopo una caduta della GPU loghi, testi, sequenze e foto di imgbeat tornano da soli sul muro (281d254)
- La webcam chiede il formato 1080p invece di aprirsi a 640x480 (6c4ef0b)
- Quando un'uscita si apre o si riapre, video e webcam non coprono più logo e testi (b504cb5)
- Il pulsante Webcam mostra «Apro…» e resta disattivato finché la camera si apre, così un secondo clic non crea un doppione (9ef48f0)
- Il pannello LED (pixel map) riparte da solo dopo un blocco momentaneo della scheda grafica, senza riavviare l'app (6b17379)
- La pixel map trasmette agli fps scelti: a 30 fps su uno schermo a 60 Hz ne uscivano circa 23-25, con movimento a scatti (c33405b)
- Ogni LED della pixel map mostra la media della sua zona di immagine: linee sottili, stelle e particelle non fanno più sfarfallare il pannello (3c9c97e)
- La correzione keystone del proiettore non deforma più il pannello LED e non ne spegne i bordi (3c9c97e)
- Reel, registrazioni e screenshot non hanno più i cunei neri del keystone, che ora si vede nell'anteprima solo mentre il pannello Mapping è aperto (9d0173e)
- Spegnere i PAR azzera tutti i canali usati, non solo i primi 64, e spegnere la pixel map lascia il pannello nero invece che fermo sull'ultima immagine (98d0e6f)
- Cambiando universo, nodo, interfaccia o posto, o riducendo il numero di fixture o di LED, le luci di prima si spengono invece di restare accese (98d0e6f)
- Alla chiusura dell'app PAR e pannello LED ricevono un ultimo frame a zero e si spengono (b49aedd)
- Il Soundcheck prova la rete dall'interfaccia scelta nel pannello DMX, segnala se non è collegata e controlla anche la destinazione della pixel map (32c1da9)
- Con il filtro passa-basso chiuso o un sub da solo la musica non viene più scambiata per silenzio: i visual continuano a reagire (5a08b00)
- Una scheda con un DC offset non tiene più vivi i visual a musica ferma quando il guadagno è alto (5a08b00)
- Gli effetti ricevono molti più colpi di cassa anche quando sotto c'è un basso tenuto, soprattutto a 96 kHz (44be3f8)
- Senza segnale audio il TAP porta i battiti sui tocchi, non solo il tempo, e ne conserva i decimali (2e37c25)
- Con un accento sull'uno la battuta riparte sull'uno e non un quarto fuori: cambi scena e clip cadono sul battere (5907ac2)
- Una pausa senza cassa, fino a circa 40 secondi, non fa più perdere il tempo: al drop i visual ripartono subito al BPM giusto (e71e66a)
- «Rileva di nuovo» fa ripartire davvero il rilevamento del BPM, tenendo il tempo attuale finché il nuovo non è sicuro (477f836)
- Con una scheda a 96 kHz la tonalità non è più quasi sempre Fa diesis o La diesis minore: ora è precisa quanto a 48 kHz (6b43f49)
- Due cambi rapidi di ingresso con una scheda che non si apre, o un file illeggibile lasciato sul pannello Audio, non spengono più l'audio: si torna all'ingresso che suonava (373c165)
- Check:phases segnala i cambi canzone con la stessa confidenza BPM che usa l'app (279c9b1)
- Correggere il tempo con TAP o a mano, o scegliere un clock che non arriva, non fa più avanzare la scaletta in modo Canzone (3504fcb)
- Se da Pro DJ Link arrivano i battiti ma mai il nome della traccia, il cambio canzone viene di nuovo riconosciuto dall'audio (6ebfc19)
- Il silenzio prima della prima canzone non conta più come pausa: il look di apertura resta a schermo quando parte la musica (c84dd8f)
- Due letture isolate della stessa tonalità o dello stesso tempo, lontane fra loro, non fanno più scattare un cambio canzone a metà brano (1c870b8)
- Avviando una scaletta in modo Canzone durante una pausa, il primo passo non viene più saltato al drop (9083209)
- Collegare Pro DJ Link, o passargli il BPM, a brano già in corso non fa più avanzare la scaletta di un passo (9081238, b9b7984)
- L'annuncio dell'app sulla rete Pro DJ Link segue il formato dei CDJ-3000, per non rischiare di far uscire dalla rete i lettori impostati su 5 o 6 (b55c34c)
- Un'altra copia dell'app o un dispositivo sulla wifi non impedisce più di sentire i CDJ collegati via cavo (e893d5e)
- Caricare un brano su un lettore fermo non fa più avanzare la scaletta: conta quando parte (a724734)
- Con il MIDI clock, dopo Stop e Continue la battuta riparte dal punto giusto anche se il clock è rimasto acceso da fermo (be53856)
- Il MIDI clock inviato a blocchi da un software dà il tempo vero, invece di un valore fisso sbagliato come 215 o 108 BPM (30c823f)
- L'ingresso audio scelto al primo avvio in Simple viene salvato; al riavvio, o dopo un crash, l'app riparte in ascolto (9827fc5)
- In Live ingresso, sensibilità, modo BPM e BPM battuto a mano o impostato dal telefono vengono salvati e tornano al riavvio (9827fc5)
- Se all'avvio la scheda audio è spenta, scollegata o occupata, l'app continua a riprovare e la riprende appena è disponibile (42b2a64)
- Caricare un Posto con la stessa scheda fa ripartire l'audio fermo e, se quella scheda era un ripiego, chiude l'avviso di ingresso perso (1b53f83)
- La scheda audio collegata a un'altra porta USB fra due avvii viene riconosciuta dal nome, senza avviso di ingresso non disponibile (ea1e6b2)
- Con il permesso microfono negato, anche Live e la configurazione guidata spiegano in italiano dove riattivarlo (5385d87)
- Il campo «Se silenzio per» lasciato vuoto tiene il valore di prima invece di passare a 3 secondi (bd92345)
- Un BPM manuale non valido non resta più scritto nel campo: torna il valore in uso (bd92345)
- L'errore «Pro DJ Link non parte» compare in ogni modalità, anche in Live (3b29a56)
- Sui portatili Linux recenti il microfono interno non viene più scambiato per una scheda esterna (5648523)
- Con musica senza cassa partita dal silenzio (Ambient, warm-up) l'Auto VJ non resta più bloccato in salita: torna in pausa e usa tutte le sue scene (55a5c07)
- In un set senza cassa arrivano anche le palette del genere; una pausa sotto i due minuti tiene i suoi colori (b5cf78f)
- Con la tonalità riconosciuta l'Auto VJ non alterna più sempre le stesse due palette (fc678cd)
- L'Auto VJ distribuisce meglio gli effetti: quelli soli nella loro famiglia non tornano molto più spesso degli altri (78d517a)
- Riaccendere l'Auto VJ durante il picco (tasto o look rilasciato, Riattiva, Annulla del PANIC) lo lascia nel picco, con la sua Intensità e le sue scene (ce5a4c8)
- Cambiare genere durante una pausa porta una scena del genere nuovo entro due battute (0ed0ac5)
- Le scene waves in Ambient, starfield in Trance ed eclipse in Gabber tornano a reagire all'audio (721db6a)
- Il lampo e il colpo di camera del drop escono a piena forza, non più al livello della pausa (6fda5d4)
- In Fireworks l'Intensità non cambia più il tipo di fuoco scelto (1e0ab82)
- Nelle salite di Acid Techno e Psytrance la scena Spiral segue l'energia stringendo la torsione (0301ee1)
- Il cursore Flusso di Pulsar agisce su tutta la corsa; mappature, look e scene già salvati restano validi (485e46f, 56dd203)
- Crystals mostra interi anche i cristalli dietro i primi e il tunnel non resta più vuoto in fondo (f89ea25)
- Lissajous resta una curva morbida anche con Freq A e Freq B al massimo (9c46e93)
- Lattice arriva alle pareti lontane, con meno fessure nere e bordi scheggiati lungo il tunnel (3c309d5)
- Lattice, Orbits, Moiré e Inkflow non scattano più indietro alla fine di ogni battuta: la rotazione continua (9545e17)
- In Ringworld l'onda di colore attraversa la città una volta per battuta, senza tornare al colore precedente (6d819f8)
- Le scintille sugli hi-hat di Strobe Grid (e il cursore Caos) e i luccichii di Ripples non si spengono più dopo ore di musica (a7e3803)
- Con l'app accesa da ore, muovere Intensità, Celle, Densità o Pilastri non fa più saltare la camera in Gyroid, Datacenter, Warehouse e Lattice (7d1f5ba)
- Le facce dei cubi di Lattice non diventano più nere quando l'app resta accesa per molte ore (2cf5793)
- Macromosh e Scanlines hanno lo stesso disegno in anteprima, a 1080p e a 4K; Macromosh lo mantiene anche quando la risoluzione dinamica scende (3cf1145)
- Invert a metà corsa non cancella più l'immagine con un grigio uniforme (870e622)
- La griglia degli effetti avverte che Xerox usa due colori della palette (c085363)
- Al drop e a ogni cambio di scena dell'Auto VJ il proiettore riceve effetto, post, colori e Intensità insieme, non più in due pezzi (13bc7e5)
- Tenere premuto I o MAX nella salita e mollarlo dopo il drop non riporta più il picco all'Intensità della salita (af406b0)
- Chiudendo l'app con l'Auto VJ acceso, al riavvio tornano l'Intensità e la spinta della camera scelte da te, non quelle dell'automazione (efeab84)
- Dopo un errore della console, se avevi scelto Hard Tekno, la ricerca del BPM riparte centrata su quel genere (7ddb33c)
- Se la console riparte senza riprendere l'Auto VJ, il telefono lo mostra spento invece che ancora acceso (66dfe56)
- Ripristina, dopo un master sceso a zero un po' alla volta, torna al livello di prima e non al 5-10%; un doppio clic non fa più tornare nero il proiettore (7decba6)
- L'avviso e il suggerimento di PANIC dicono che il master va al 100% (6ae41db)
- Dopo una pausa di silenzio torna in onda lo shader importato che c'era prima, non l'effetto di serie che stava sotto; uno shader scelto durante il silenzio resta sul muro (c2d2953)
- Un effetto scelto nel silenzio e in attesa del beat non viene più cancellato dal look calmo (c2d2953)
- Se si chiude l'app durante il silenzio, o se la console va in crash in quel momento, al riavvio torna il proprio look, shader e immagini compresi, e non l'effetto calmo (85575df)
- Scegliere dalla griglia o dal telefono uno shader che non compila non spegne più l'Auto VJ (bc6cd6c)
- Con uno shader importato in onda, il salvataggio come scena viene rifiutato con un messaggio, invece di salvare un altro effetto con i parametri a zero (bbbc1fe)
- Quando la console riparte dopo un errore, un avviso nomina gli overlay tolti dal muro e da rimettere (82da578)
- Passando da uno shader importato all'effetto che gli stava sotto, a mano o per il silenzio, il muro segue la transizione invece di cambiare con un taglio netto (d7519eb)
- Chiudere o ricaricare l'app con la registrazione accesa, o un crash, non butta più via la ripresa: il WebM si scrive in Download mentre si registra e si perde al più l'ultimo secondo (643c79c)
- «salvato» compare solo quando il file è davvero su disco, per foto, registrazione, GIF, reel e scalette; se il salvataggio non riesce compare un errore, e annullando la finestra di salvataggio non si legge più «Scalette esportate» (247fc9d)
- I nomi dei file salvati portano data e ora locali: dopo mezzanotte non risultano più del giorno prima (f02129c)
- Il reel non codifica più un canale di trasparenza inutile: meno lavoro per il processore quando è armato (56294a5)
- Le GIF esportate durano quanto la cattura e il loop a battute resta a BPM; prima andavano circa il 5% più lente (0ac2978)
- Se all'avvio manca la rete, il controllo della nuova versione si ripete dopo 10 minuti invece che dopo 6 ore (2876454)
- La nuova versione disponibile resta nel menu Strumenti anche dopo che l'avviso è sparito (1149b99)
- Tenere due comandi sovrapposti sulla stessa cosa (beat-roll, effetti 1-0, look, da tastiera, pad o telefono) e mollarli in qualunque ordine riporta il muro com'era; prima restava acceso il primo senza nessun tasto premuto (841d94c)
- BLACK, FREEZE e Auto VJ tenuti su un pad MIDI o un gamepad tornano allo stato di prima della pressione, anche se intanto un'altra superficie li ha cambiati; prima il muro poteva restare nero (2884df6)
- Tenere e mollare un pad o un tasto del telefono assegnato a uno slot vuoto del Look Bank non annulla più le modifiche fatte intanto (5633af1)
- Un look, un effetto o un post tenuto mentre la scaletta cambia passo non riporta più in onda il passo precedente al rilascio; blackout, freeze, intensità e beat-roll tornano indietro come sempre (62ab2a8)
- 1-0 tenuto sopra uno shader ISF riporta lo shader al rilascio e conserva post, colori e crossfade cambiati intanto (df74a49)
- Un post acceso, tenuto e mollato da tastiera o telefono, torna alla sua quantità e al suo posto nella catena, non più al 100% e in fondo (e00ba0e)
- Con TIENI attivo, un effetto o un look tenuto e mollato, l'Annulla del PANIC e la ripresa dopo un errore non cambiano più l'intensità e la spinta della camera regolate a mano (ba693ff)
- Spazio su una sezione ripiegabile raggiunta da tastiera la apre o la chiude, invece di battere il BPM (9ae031f)
- Dopo aver chiuso un menu a tendina col mouse senza cambiare scelta, P, B e le altre scorciatoie funzionano subito, invece di cambiare la voce del menu (9ae031f)
- Chiudendo da tastiera il menu Strumenti, o Soundcheck e Telefono aperti da lì, il fuoco torna al pulsante Strumenti (4875728)
- Dopo un doppio clic su un'azione con «Annulla» si torna alla situazione originale, non alla copia intermedia (55c7427)
- Un avviso con «Annulla» non sparisce più mentre ha sopra il puntatore o il fuoco della tastiera (55c7427)
- In modalità Live gli avvisi compaiono sopra l'anteprima e non coprono più PANIC (9f07c2e)
- Nei campi numerici la virgola vale come separatore decimale: 0,8 non diventa più 0 (0557f46)
- Shift+rotella su un valore segue il verso della rotella e lo scorrimento orizzontale non lo abbassa più (0557f46)
- Dopo Invio o Esc in un campo numerico aperto da tastiera le frecce continuano a regolare il valore (0557f46)
- Un valore scritto a mano non finisce più su un altro effetto se la scena cambia durante la digitazione (0557f46)
- La riga «Adatti ora» non perde più il fuoco della tastiera quando cambia la fase del brano (e6ab852)
- Nell'editor GLSL Esc e poi Tab portano ad «Applica shader» (f485896)
- «Importa ISF» e «Importa Shadertoy» offrono «Annulla» quando sostituiscono codice scritto a mano (f485896)
- Il nome dei look si legge anche sulle miniature chiare e l'anello di fuoco si distingue dal segno dell'ultimo look richiamato (233b832)
- Il lettore di schermo annuncia la scelta attiva fra effetti, schede, transizioni, modo BPM, deck B, scalette, mapping e genere iniziale (29f2a39)
- Con una scaletta in corso, o scaletta e registrazione insieme, il cursore Master non finisce più sotto BLACK e il pulsante Aiuto non esce dalla finestra: quando non c'è posto la barra va a capo (564447a)
- Il nome del proiettore torna visibile nella barra quando c'è spazio, altrimenti si legge passando il mouse sull'icona; «Riapri uscite» non è più tagliato (564447a)
- L'altezza di preview e Look Bank e la larghezza dei parametri, salvate su uno schermo grande, non spingono più deck ed effetti fuori da una finestra piccola (7fa9e16)
- Con un pannello di destra aperto o una maschera attiva, i menu del deck B e del mix restano leggibili e il valore del BLUR non finisce più sotto il cassetto (88a8193)
- Con l'interfaccia ingrandita al 125-150% le schede MIDI e Posti del binario destro restano raggiungibili (43e19c9)
- Un pannello in errore occupa solo una striscia in fondo al cassetto e non blocca più il pannello aperto (43e19c9)
- In Pro «Ferma qui», la prova di un passo e la scelta della grafica di una scaletta mostrano quando sono attivi (41608ad)
- Il pannello Effetti dice che il deck A è nascosto solo quando non si vede davvero, non con add, screen, multiply e difference (a282ad3)
- Le palette scelte per il ciclo colori restano anche se il ciclo è spento e si cambia modalità, e valgono quando lo si accende dal telefono (651fef0)
- Il suggerimento della playlist del deck B non chiede più di convertire le varianti HAP che l'app riproduce già (099e8ff)
- «Giro ogni» arriva a 64 beat, sul desktop e sul telefono, come i mapping consigliati (f99a207)
- Il suggerimento dei giri sotto il beat dice «1/4 di beat» e «1/2 di beat» (ec2b48e)
- In Posti, «Annulla» rimette solo il posto eliminato o aggiornato e non cancella più quelli salvati o ripristinati nel frattempo (b95959c)
- Rimuovere un'uscita ora si può annullare: torna al suo posto con schermo, ritaglio, gamma e angoli (10c8ab8)
- «Annulla» dopo «Azzera mapping» non riporta più indietro le modifiche fatte intanto alle altre uscite (10c8ab8)
- Se lo schermo salvato di un'uscita non c'è, i menu mostrano «Schermo non collegato» e Automatico si può scegliere (cdc7ac5)
- Dopo aver rimosso un'uscita, l'anteprima mostra gli angoli della stessa uscita scelta in Mapping (83ab45b)
- Nel Look Bank la cornice «Ultimo richiamato» segue anche MIDI, gamepad, telefono e OSC, e si sposta con il look quando lo riordini (82d5a21)
- Dopo «Rifai configurazione» con il Look Bank vuoto i look di fabbrica compaiono subito e il primo salvataggio non li cancella (93de375)
- «Annulla» su un look sovrascritto lo ritrova anche se nel frattempo è stato spostato, senza cancellarne un altro (bd07ef8)
- Un doppio clic su «Elimina look» non salva più per sbaglio il look corrente nello slot appena svuotato (3bc7158)
- Salvare dall'editor la scaletta in onda ora la aggiorna davvero: il look del passo corrente resta com'è e la sua durata riparte con il valore nuovo, mostrato anche nel riquadro "In riproduzione"; dal cambio successivo valgono tutte le modifiche. La riga resta evidenziata, il menu in Live mostra il nome giusto ed eliminarla la ferma (5b66eb9, 91d1d54)
- Le grafiche di un passo compaiono sul proiettore già al loro posto, senza il lampo al centro a piena opacità (973d78e)
- Tolta la prova di un passo, o passati a un altro, la GIF ancora in caricamento non compare più sul muro (22a2381)
- L'Annulla del PANIC con una scaletta in corso conserva post-FX e colori ritoccati a mano sul passo (dd52360)
- Nell'editor delle scalette, spostando, duplicando o togliendo un passo si chiudono il riquadro delle grafiche e la prova, che prima restavano sul passo sbagliato (b3c4002)
- L'Annulla di "Editor sostituito" ritrova la scaletta giusta anche se nel frattempo ne è stata eliminata un'altra, e compare anche ripremendo la matita sulla scaletta già aperta (17238a2)
- L'avviso "Audio fermo: la scaletta non avanzerà" tiene conto del modo BPM scelto: compare quando il MIDI Clock arriva ma non è seguito, non compare più a torto con BPM manuale o TAP (55875f9)
- Una scaletta, un preset o un plugin con valori fuori scala non blocca più BLACK e PANIC, non brucia l'immagine e non torna rotto al riavvio (e2d81cb)
- I plugin con file JSON salvati in UTF-8 con BOM non vengono più rifiutati (b9dc7ed)
- Il file creato da Esporta nella scheda Preset si può usare in un plugin; se contiene più preset vale il primo (b9dc7ed)
- Una copia non valida di un plugin non impedisce più di usare quella corretta con lo stesso id (b9dc7ed)
- Un preset con un effetto inesistente o uno shader che non compila mostra un avviso; se l'effetto non esiste l'Auto VJ resta acceso (f53f68c)
- I mapping consigliati da un plugin funzionano anche sugli ingressi ISF di tipo "long" e sui parametri comuni; quelli su parametri inesistenti vengono segnalati (f53f68c)
- Importando una scaletta, una grafica rimasta fuori dal file non prende più l'immagine di un'altra con lo stesso nome (d269ba4)
- Il file dei preset scelto per sbaglio in Scalette non crea più scalette vuote, e i passi non validi scartati vengono indicati nel messaggio (d269ba4)
- Se il proiettore cambia risoluzione o scala, la proiezione si adatta subito e copre di nuovo tutto lo schermo (71c89b6)
- Due proiettori invertiti si scambiano dal pannello Uscite o caricando un Posto, senza riavviare l'app (71c89b6)
- Una seconda uscita su Automatico torna a proiettare anche se lo schermo viene ricollegato da un'altra porta, e Tutto schermo non viene più rifiutato quando c'è uno schermo libero (71c89b6)
- Una finestra di uscita spostata su un altro schermo ci resta anche quando si ritoccano gamma, luminosità o keystone (71c89b6)
- Rimuovere un'uscita intermedia spegne il suo muro e non l'ultimo della lista (a92b7c6)
- Se un'uscita a tutto schermo copre la console, Esc la riporta in finestra; quando il proiettore viene ricollegato, anche da un'altra porta, la proiezione ci torna da sola (50caa68)
- Aggiungere un'uscita, o la sua ripartenza dopo un errore, non toglie più la tastiera alla console: B, F e PANIC continuano a rispondere (c7b03eb)
- Su macOS l'app resta nel Dock, in Cmd+Tab e nella barra dei menu anche con un'uscita aperta (c7b03eb)
- Un'uscita rimossa mentre stava ripartendo dopo un errore non si riapre più da sola (e695b0f)
- Un'uscita ripartita senza scheda grafica disponibile viene riconosciuta e ricreata, e Riapri uscita funziona anche in questo caso (1a5ee24)
- Le sequenze EXR e TIFF pesanti non arrivano più a pezzi: la conversione procede a gruppi di 10 frame e, se qualcuno manca, l'avviso dice quanti (9a1577f)
- L'avviso dopo la conversione di una sequenza non dichiara più PNG a 8 bit quando non lo sono (9a1577f)
- Durante il caricamento di una sequenza il pulsante del deck B mostra «Carico…» e un secondo clic non avvia un'altra conversione (86d83ac)
- Le sequenze copiate dal Mac su una chiavetta exFAT si caricano: i file nascosti ._ vengono ignorati (c7ffd57)
- Gli ZIP di shader creati sul Mac non importano più copie rotte dei file (c7ffd57)
- Shader e immagini che non si possono importare vengono elencati con il motivo, invece di sparire in silenzio (d6d27bc, 3fad33e)
- A disco pieno la libreria e la cartella degli shader non conservano più file troncati (1e63d8d)
- Se la copia in libreria non riesce compare un avviso; se fallisce l'Annulla di una cancellazione si può riprovare (214cac6)
- Con la rete lenta la libreria ISF online mostra l'ultimo indice scaricato invece di un errore (62ea2fa)
- Una cartella dati non raggiungibile, per esempio su un disco scollegato, non lascia più il proiettore scollegato dalla console (7744d99)
- Una lista di indirizzi OSC scritta male viene rifiutata con un avviso e il filtro resta com'era, invece di aprire i comandi a tutta la rete; si possono separare gli indirizzi anche con punto e virgola o spazio (3ee0bf0)
- Più comandi /djg/post nello stesso cue OSC accendono tutti i post FX, non solo il primo e l'ultimo (921d901)
- Panic, scalette, look, palette, effetti e BPM via OSC funzionano anche dai pulsanti che non mandano argomenti (c176dc9)
- I comandi OSC e i nodi Art-Net indicati per nome non si bloccano più se l'ora del computer torna indietro (e3a995e)
- Gli avvisi dei comandi da telefono e OSC non confermano più look vuoti o shader che non partono, dicono quando il beat-roll si spegne e usano i nomi dell'app (0e74fd0)
- Sul telefono e sul tablet la profondità di un parametro con LFO si regola di nuovo, e i nomi di file lunghi non allargano più la pagina (baa55a1, 6d97736)
- Con il telefono in orizzontale e una scaletta in corso i comandi stanno su una riga e lasciano spazio a LIVE (baa55a1, 3e36aa8)
- Il telefono non resta più su una pagina vuota o su uno stato vecchio se il wifi si ferma a metà di una risposta (8cce978)
- Dopo un cambio di palette o cataloghi il telefono mostra subito genere, effetto, Deck B e l'elenco dei post FX giusti (34aad0d)
- AUTO VJ sul telefono torna com'era se il comando non arriva, e il secondo tocco ripete l'intenzione (829dcef)
- TAP dal telefono misura il momento del tocco, quindi i ritardi del wifi non falsano più i BPM (dd910c0)
- Un telefono che cambia rete legge perché deve inserire un codice nuovo (bf76019)
- OBS o un browser su una rete lenta non viene più scollegato mentre scarica un overlay grande (fceef4f)
- Un BLACK o un cambio di look premuto mentre OBS sta scaricando un overlay arriva sempre anche allo stream (fceef4f)
- Con più di 32 MB di overlay la pagina per OBS non si ricollega più in ciclo e li mostra tutti (fceef4f)
- La pagina per OBS non riceve più i percorsi dei file del computer (c08bcee)
- Una raffica di richieste da un altro dispositivo sulla rete non ferma più musica, look e BLACK sul muro (7926f5d)
- Con il solo cavo dei CDJ e niente wifi, la finestra Remote e il Soundcheck avvisano che il telefono non può collegarsi (3127287)
- Se il server del telefono non parte, la finestra Remote e il Soundcheck lo dicono; le porte riservate da Windows vengono saltate (3127287, aac4163)
- Il pulsante Copia dell'indirizzo OBS copia l'indirizzo, e se non riesce lo dice (61dafec, 342c4a6)
- Il collaudo prima della release prova lo stesso programma che viene pubblicato, non una copia ricompilata senza protezione (13cdb07)
- L'app per macOS contiene anche le licenze di Chromium e ffmpeg (b759b27)
- Rilanciare la build fallita di un sistema a distanza di ore pubblica davvero il suo installer, invece di risultare riuscita senza caricarlo (0c79a25)
- Due copie di lavoro che lanciano insieme il controllo dell'ingresso audio non si scambiano più il codice (09e4981)
- Con più uscite il log di sessione dice a quale proiettore si riferisce ogni riga, dalla seconda uscita in poi (0a50007)
- I collaudi leggono il log dell'app avviata da loro, anche con un'altra DJtoGraphikz aperta, e controllano effetto e post che il proiettore ha davvero in onda (7782e53)
- README e Scorciatoie dicono quali tasti sono momentanei, che P si annulla dal toast e che il reel va attivato prima in PRO > Uscite; il README spiega anche che sul telefono PANIC diventa ANNULLA per 5 secondi (ea34390)
- La guida rapida dà le istruzioni MIDI nell'ordine giusto (prima Learn, poi la manopola), descrive la regia in Live e usa i nomi dei parametri che si vedono a schermo (6ade9cd)
- La guida e il primo avvio dicono che i look di fabbrica sono 9, negli slot 1-9 (a059a21)
- Accenti corretti nei messaggi di Soundcheck, ingresso audio, Look Bank, plugin, shader importati e telecomando (e1beab4)
- Con due controller MIDI diversi sullo stesso canale ognuno muove solo i comandi imparati su di lui; le assegnazioni già salvate continuano a valere su qualsiasi porta, e su Windows quelle nuove restano valide anche se il controller, cambiando presa USB, compare come «2- Nome» (49c1891, d63afe1)
- Staccare un dispositivo MIDI non rilascia più i pad tenuti premuti su un altro (48d31de)
- Il Learn di un fader a 14 bit che parte da zero assegna il controllo giusto, e il comando non salta più avanti e indietro lungo la corsa (d3d9159)
- Una manopola MIDI al centro dà il valore neutro esatto: la camera torna dritta a 0° (1db6ffd)
- Cambiando sorgente del MIDI clock e riprendendo a metà brano, la posizione nella battuta non va più persa (56cfc22, d388fe7)
- L'avviso «MIDI scollegato» compare anche se resta collegata un'altra porta, e dice quale dispositivo manca (e9f544c)
- Il grilletto analogico del gamepad arriva a fondo corsa e torna a zero: l'effetto non resta più acceso su un residuo (8a4f4f7)
- Un asse del gamepad assegnato a un trigger o a un look ora lo fa scattare, oltre tre quarti di corsa in verso positivo (f823ffb)
- Il Learn di un pulsante del gamepad già usato lo sposta sul nuovo comando e lo segnala, invece di lasciarne uno muto (bf79fd2)
- Il Learn del gamepad riconosce anche una levetta che a riposo non sta esattamente al centro (ec15ac3)
- L'avviso «MIDI scollegato» si spegne quando il controller torna su un'altra presa USB di Windows (f8303ea)
- Il telefono resta collegato anche se l'ora di sistema torna indietro (0f29f24)

## [0.99.0-beta] — 2026-12-26

### Added
- **23 effetti nuovi** (da 118 a 141), tutti disegnati in GLSL per questa app, con parametri, mappature consigliate e fino a 6 ms di media in Full HD:
  - Club & Strobo: Domino, Conto alla rovescia, Cartelli, Omini.
  - Industriale & Dark: Laminatoio, Crogiolo, Ingranaggi, Saldatori, Catena, Cerniera, Rotativa, Affettatrice, Elettromagnete, Bandiera, Teschio inciso.
  - Viaggi 3D: Panottico, Clessidra. Psichedelici: Chladni. Digitali & Glitch: Tabellone.
  - Organici & Natura: Ferrofluido, Serpente, Falena, Corona.
  (867f2c4, 09235a6, 84831a8, 2bd1456, 37fa010, 5b1c30b, 401f7c4)
- **122 scene Auto VJ** con gli effetti nuovi per hard tekno, gabber, dark industrial, minimal e bounce techno: 689 in tutto. Nessuna scena tolta (6542711, fd596ec).

### Fixed
- README: il numero delle scene era rimasto indietro, ora è contato dal codice.

## [0.98.1-beta] — 2026-12-26

### Fixed
- La CI non fallisce più quando Chrome sta ancora scrivendo il suo profilo temporaneo a prove finite (bf42994).

## [0.98.0-beta] — 2026-12-26

Revisione completa del codice, con controlli indipendenti su ogni pacchetto di modifiche.

### Added
- `check:render` confronta campo per campo lo stato di console e uscita, con effetto di serie e shader custom, più crossfader e shader custom sui pixel (a8421b3).
- Dopo un crash della console Auto VJ (genere e Tieni compresi), scaletta e BLACK riprendono da soli, con un avviso (0e7ae08).
- Avviso quando la grafica di un passo della scaletta non si trova; cancellando un file dalla libreria il messaggio dice in quante scalette era usato (9615227).
- Avviso quando una webcam o un video overlay si perde (231926b).
- Con più reti attive la finestra Remote propone gli altri indirizzi del computer; toccandone uno si rifanno QR e indirizzo per OBS. Le schede virtuali vanno in fondo all'elenco (518f998).
- Avviso CONSOLE FERMA sul telefono quando la finestra di controllo non risponde da oltre 5 s; i comandi continuano a partire (98be386).
- `check:offline` lancia in un comando tutte le suite che non avviano l'app, anche in CI: una suite nuova entra da sola (e51f55c).
- `check:gates` prova con log finti che i controlli di release riconoscano un effetto sbagliato, il contesto GPU perso e gli 0 fps (b456052, c9fb735).
- Le licenze delle librerie di terzi e del font Geist sono incluse nell'app, in `THIRD_PARTY_LICENSES.txt` (a7585c5).

### Changed
- Su schermi a 120 e 144 Hz l'anteprima si disegna a 60 e 72 fotogrammi al secondo, lasciando più GPU al proiettore (262f8d7).
- Particles calcola le particelle una volta per fotogramma invece che a ogni pixel, molto più leggero in 4K (5e5756b).
- Con il crossfader tutto su B in mix, il deck A con Particles, Pulsar o Mandelbulb non viene più disegnato a vuoto (24f4f9c).
- Con il crossfader su A la clip HAP del deck B si aggiorna 4 volte al secondo invece che a ogni fotogramma (c975b0a).
- Il timer di sicurezza non aggiunge fotogrammi inutili sui proiettori a 24/25 Hz o con la GPU in affanno (3153003).
- Blackout e freeze non fanno più salire la scala di rendering a vuoto (f992383).
- Spento il deck video, la clip smette di decodificare anche con il crossfader su A (9ee1697).
- Le GIF nella Libreria e nelle schede overlay sono miniature ferme; con dieci GIF pesanti il consumo passa da oltre un core a zero (273ee26).
- Le foto degli shader si salvano nella sessione per percorso e non più in base64, così non esauriscono lo spazio di salvataggio; le sessioni vecchie restano valide (f430970).
- Preset, plugin, editor shader e modello 3D spengono l'Auto VJ come le altre scelte a mano, con Riattiva (053e8e4).
- L'avviso di contesto grafico perso invita a controllare anche il proiettore (08bab2d).
- Caricare una GIF non blocca più il proiettore: pausa massima da 1245 a 93 ms con una 800x600 da 120 frame, con ordine e parametri degli overlay conservati in uscita (58ccb22).
- Il tempo interno conserva i decimali, l'interfaccia mostra ancora il numero intero (d4ca35a, check:dryrun adeguato in 37f9266).
- Clip HapA e HapM, la preparazione dell'alpha scende sotto il millisecondo per fotogramma in Full HD, prima oltre 12 ms (c94618d).
- Aurora: striature e ampiezza calcolate una volta per tenda, stessa immagine con meno lavoro per la GPU (86d9f3f).
- Crystals riusa i valori di ogni cristallo durante il calcolo: a 4K circa un terzo di tempo GPU in meno, immagine invariata (7f74d84).
- Pistons calcola pistone e scintilla una volta per pressa: circa 10-15% di tempo GPU in meno (903b3fe).
- Escher salta le letture dei blocchi vicini che non possono cambiare il pixel: piccolo risparmio GPU (8793969).
- Il telefono scarica le miniature degli effetti al massimo ogni 30 s e aspetta fino a 20 s su rete lenta (7e54f6f).
- La scheda INFO del telefono non promette più lo schermo sempre acceso e consiglia il blocco automatico su Mai (883f8b6).
- App più leggera, le librerie non sono più copiate due volte: app.asar da 30,4 a 6,2 MB (a7585c5).
- Il codice eseguito a ogni frame non paga più l'offuscamento: analisi del beat da circa 95 a 60 us per frame; la build fallisce se gli shader restano in chiaro (0080839).
- La CI controlla tipi, suite e shader a ogni push su main, senza costruire installer (9bcee8c, be83042).
- `check:output` fallisce se in onda c'è un effetto diverso da quello richiesto o se il contesto GPU è perso (b456052).
- `check:sweep` fallisce se l'effetto in onda non è quello chiesto o a 0 fps, e avvisa sotto i 30 fps (c9fb735).
- `check:glsl` compila tutti e sei i look del modello 3D e fallisce se manca glslangValidator (f92570b, be83042).

### Fixed
- Gli effetti sul battito restano agganciati al kick per tutta la serata, anche con BPM non interi (5ef5ad3).
- Le clip HAP non escono più capovolte, e quelle con lati non multipli di 4 (es. 1366x768) non lasciano il deck nero (66dbc95).
- RGB delay non lampeggia più rosso quando cambia la scala di rendering (02b97bd).
- L'effetto scelto sotto BLACK è già in onda al rilascio, senza dissolvenza dal vecchio (5731c85).
- Il look richiamato arriva al proiettore tutto insieme, non più post nuovi sull'effetto vecchio (95f2b92).
- Un effetto in coda sul beat non scavalca più il look richiamato subito dopo (c5ba6b9).
- Reaction e Smoke non ripartono da zero quando cambia la scala di rendering (74fa274).
- Un secondo freeze non resta più a bassa risoluzione (21fbc42).
- GIF Sync in modo BPM tiene il tempo e il modo libero rispetta la velocità della GIF (2a5aad9).
- Webcam scollegata o video non più leggibile, l'overlay si spegne invece di restare congelato (95e046e).
- Le immagini overlay enormi vengono ridotte a 4096 px di lato, meno memoria e mai più vuote (b849b85).
- BLACK, FREEZE, Intensità e beat-roll tenuti dal telefono tornano indietro al rilascio (d3e9307).
- Dopo un PANIC il rilascio di un tasto tenuto non rimette più i post né riaccende l'Auto VJ (c865e49).
- Annulla del PANIC conserva l'Intensità scelta prima dell'Auto VJ (0ddf46b).
- Dopo un contesto grafico perso il pulsante FREEZE mostra lo stato vero (16261df).
- Un tasto 1-0 tenuto sopra uno shader personalizzato lo rimette al rilascio (4c383a1).
- Riaccendendo l'Auto VJ si mostra la fase vera, non sempre groove (b123b67).
- In Live la scaletta scelta resta avviabile dopo averne eliminate in Pro (096b767).
- Dopo elimina e Annulla di una scaletta, Salva non sovrascrive più quella vicina (2ada716).
- Due eliminazioni di fila di preset, scalette o clip hanno ciascuna il suo Annulla (20d6c2f).
- Dal telefono la conferma di scena o look salvato compare solo se il salvataggio è avvenuto (4a52e5e).
- L'Annulla di un look eliminato non copre un look salvato nel frattempo nello stesso slot (8c72bf4).
- Il pannello Media segue gli overlay modificati dal telefono (dd51a94).
- Il controllo sui tempi in check:sequences non fallisce più con la macchina carica (e6f67e9).
- Look, preset, scalette, posti e mappature vengono scritti su disco entro mezzo secondo dal salvataggio; prima un'uscita brusca poteva perderli anche dopo il messaggio di conferma (b7733c8).
- Un avviso segnala quando dei dati salvati sono illeggibili e se ne è stata tenuta una copia, invece di mostrare solo un pannello vuoto (77190de).
- Le sequenze EXR/TIFF/DPX del Deck B non spariscono più dopo 7 giorni: i frame convertiti stanno in ~/.djtographikz/sequences. Le clip già rotte vanno reimportate (4571b8f).
- «Importa file…» non sovrascrive più uno shader ISF diverso con lo stesso nome: il nuovo diventa nome-2 (7064847).
- Chi usa una beta viene avvisato quando esce la versione definitiva con lo stesso numero (17a9ddb).
- I valori scritti a mano nei parametri arrivano al motore come digitati (1 resta 1, non 0.99); confermare senza modificare non cambia nulla (8f76299).
- I pulsanti di salto e la ricerca riaprono una categoria di effetti chiusa a mano (bafd06c).
- Dopo due cadute del driver video il proiettore e la console non restano più senza immagine fino al riavvio dell'app; il log riporta quale processo è caduto e perché (333aee4).
- Un'uscita che perde il contesto grafico si riavvia da sola, senza mai entrare in un ciclo di riavvii; «Riapri uscita» ora la ricrea (5afc0b8).
- Il proiettore ricollegato da un'altra porta o sostituito, oppure collegato dopo l'avvio, torna a schermo intero da solo dopo 3 secondi (19298b0).
- Una GIF troncata o senza frame leggibili dà un errore invece di un rettangolo nero sul proiettore (b13f986).
- BPM Manuale e Tap continuano a girare anche con l'ingresso audio aperto ma muto (24fc16e).
- Un clock MIDI senza Start, o ripreso dopo un buco nel cavo, dà il tempo ma non sposta più il battere trovato dall'analisi audio (8624669).
- Con due porte MIDI che mandano il clock il tempo non raddoppia più: se ne segue una sola, e l'altra subentra quando la prima tace o si scollega (4b5f773).
- Il TAP ripreso dopo una pausa riparte da capo invece di fare la media con la pausa (0e60e13).
- In Auto il tempo stimato resta dopo la caduta e la riconnessione della scheda audio, invece di passare al BPM manuale per circa 5 secondi (ae09fc3).
- Con il clock MIDI la fase di battuta non torna più indietro per un fotogramma quando il tick del battere è in ritardo (e99093f).
- Un look tenuto da pad MIDI o gamepad restituisce al rilascio anche l'Auto VJ (fb3b59d, 8699bb5).
- Staccare il cavo MIDI con un pad premuto rilascia FREEZE, BLACK e look (d9f4b38).
- Auto VJ, sul drop non parte più una seconda scena subito dopo il taglio quando la frase scadeva in quel momento (a832bc8).
- Auto VJ, con una o due scene proprie nessun effetto torna entro tre cambi; con una sola scena la sua quota scende da circa 30% a circa 17% dei cambi, 'solo le mie' non cambia (24147ed).
- Auto VJ acceso prima della musica, dopo oltre tre minuti di sala vuota la media del volume riparte e l'inizio del set non resta più in 'picco' per minuti (acde1b0).
- Auto VJ riacceso durante una pausa la riconosce, mette la scena di pausa entro due battute e taglia sul primo kick del drop (058a35b).
- Impatto, sotto gli 11 fps lo zoom non sbatte più al limite e non si rompe fino allo spegnimento (a86342f).
- Sequenze di immagini 4K, se la decodifica non regge gli fps il quadro salta fotogrammi invece di congelarsi (b1971bf).
- Immagini a tempo, stile Glitch: l'effetto non si spegne più dopo circa 39 minuti di app accesa (842b50a).
- Gyroid: superficie pulita anche dopo ore, senza grana né righe sulle pareti (4025075).
- Chrome: riflessi lisci a fine serata, non più seghettati (7a69ee9).
- Aurora: niente più righe orizzontali nelle tende e nel lago quando la vista corre lungo le tende (36a909f).
- Fire: fiamme senza blocchetti dopo ore a Velocità alta (edbf2cf).
- Android: le scintille restano sparse, non diventano una griglia dopo ore (c4c82b7).
- Grid: linee della strada continue e sottili dopo ore a Velocità alta (f777f4e).
- Dettaglio casuale (Nastro VHS, LED, sfarfallii) che si fermava dopo ore in kaijustomp, titanhand, robokaiju, datacenter, fluxlines, chainfence, soundwall e luckycats (40849d0).
- Su uscite più larghe del 16:9 (32:9, tre proiettori, strisce LED) Snowride, Sacred, Truchet, Moire e Mandala non diventano più neri ai lati (44fa058).
- Con motion blur alto le scie arrivano a nero invece di lasciare una sagoma ferma sullo sfondo (61a5e73).
- Niente più pixel scuro al centro di Mandala, Neonpoly, Vortex e Tunnel quando la risoluzione dinamica porta a dimensioni dispari (f15f21b).
- L'indirizzo per OBS resta lo stesso dopo un riavvio dell'app; cambia solo con Scollega tutti e nuovo codice (bec5b73).
- Al rilascio di un fader sul telefono un valore vecchio non arriva più dopo quello finale (637cfd0).
- COLLEGAMENTO PERSO compare dopo circa 6 s invece di 9 quando il wifi cade in silenzio (1abc0cb).
- Lo stesso telefono abbinato più volte non scollega più gli altri (d581e50).
- Un telefono con wifi instabile non chiude più lo stream degli altri (8e73357).
- Tornando sulla schermata del codice la pagina non si ricarica più e restano cifre e motivo dello scollegamento (07406a1).
- Su macOS l'app non chiede più la chiave dei cookie al Portachiavi a ogni avvio (81cdb65).
- La richiesta di accesso al microfono su macOS è in italiano (6fe962d).
- `check:net` era rotta dalla 0.96.1 e non controllava più OSC, ArtNet e sACN (db91777).
- Due anteprime dello stesso shader lanciate insieme non si scambiano più l'immagine (429b7a5).
- Le clip video (mp4/webm/mov) del deck B seguono l'orologio dei battiti ritoccando la velocità, senza salti (0275427).
- La foto di uno shader in onda torna al riavvio anche se il suo file è stato cancellato dalla libreria (9a3cb74).

## [0.97.0-beta] — 2026-12-18

### Added
- **Pannello da tablet (T11)**: da 768 px di larghezza e 600 di altezza la pagina del telefono non è più il telefono stirato. LIVE (Look Bank, beat-roll, Auto VJ, scalette, intensità) e MIX (deck B, blend, video, overlay, catena post, crossfader) restano sempre aperti, affiancati; il terzo pannello mostra EFFETTI, COLORI o INFO. In orizzontale tre colonne, in verticale LIVE e MIX sopra e il terzo pannello sotto; ogni colonna scorre da sola, testata e fila BLACK/FREEZE/PANIC sempre a vista, TAP lontano da BLACK. Solo CSS più una decina di righe di JS, nessun endpoint nuovo; telefono identico al pixel (0 differenze su 41 schermate) (427d242).

### Fixed
- **Pagina del telefono**: BLACK acceso senza alone colorato (resta il rosso pieno col bordo); margine interno di 12 px ai selettori AUTO/TAP/MANUALE ed EFFETTO/VIDEO (79b49cd).

## [0.96.1-beta] — 2026-12-18

### Changed
- **Pagina del telefono in un file suo (T10)**: esce dal template literal di `remote-server.ts` e vive in `src/main/remote-page.html`, importata `?raw`; spariscono i divieti su backtick, `${` e backslash. Il CSS passa da due strati sovrapposti a uno (394 → 302 righe, regole morte e `!important` tolti). Resa identica al pixel su 59 schermate su 61 (verticale, orizzontale, tablet, tutte le schede e gli stati); le due diverse sono la colonna orizzontale con l'invio fallito, che prima perdeva sfondo e bordo per un incidente di cascata (c81ebb8).

## [0.96.0-beta] — 2026-12-18

### Added
- **Telefono alla pari col computer (T4)**: beat-roll 1/4·1/8·1/16, "tieni scena" dell'Auto VJ, blackout e freeze anche tenuti premuti, Intensità in LIVE con tasto MAX, velocità degli LFO, Magic Mapping, transizione a tempo, velocità del cambio colore, pan della camera e Impatto, sensibilità audio (3833492).
- **Salvare un look dal telefono (T5)**: tieni premuto un pad vuoto del Look Bank; non sovrascrive mai un look esistente (3833492).
- **Stato in diretta (T6)**: il telefono riceve lo stato appena cambia (SSE, fino a 10 volte al secondo) invece di chiederlo ogni 1,5 s; il poll resta di riserva. In testata un puntino batte col beat e una barra mostra l'energia. Nuova suite `yarn check:phonelive` (59d8ea9).
- **Shader ISF dal telefono (T8)**: griglia degli shader caricati nella scheda EFFETTI (e4a44de).
- **Aggiungi a Home**: la pagina si apre a tutto schermo (e4a44de).

### Changed
- **Gli abbinamenti sopravvivono al riavvio (T2)**: su disco solo l'impronta dei token, legata all'indirizzo; «Scollega tutti» svuota anche il file (3833492).
- **Master e crossfader si muovono solo trascinando (T3)**: un tocco sul binario non li fa più saltare (3833492).
- **Cataloghi aggiornati (T7)**: palette e plugin aggiunti a serata in corso arrivano al telefono; un cambio del Look Bank riscarica solo i look (`/looks`) (59d8ea9).
- **Rifiniture (T9)**: ±1 BPM conta i tocchi rapidi; la ✕ dei post è staccata e vuole due tocchi; bersagli ≥44 px e testo ≥12 px; lampo sul tasto premuto (iOS non vibra); lo stesso look tenuto da due telefoni non si annulla più a vicenda; `/pair` rifiuta pagine di altri siti; `/state` manda solo i parametri dell'effetto in onda (da 24 kB a 4 kB a fine serata); `check:phone` controlla anche la sintassi dello script della pagina (e4a44de).

## [0.95.0-beta] — 2026-12-18

### Changed
- **Telefono più sicuro dal vivo (T1)** (30c2451):
  - **TAP fuori dalla fila di sicurezza**: si batte 4-8 volte di fila e stava tra BLACK e FREEZE. Ora è in fondo alla barra delle schede, dove un pollice che scivola cambia solo scheda.
  - **PANIC si annulla dal telefono**: dopo la conferma il tasto diventa ANNULLA per 5 s e rimette tutto com'era, come l'Annulla del toast sul computer.
  - **Il telefono scollegato dice perché**: "si è collegato un altro telefono (al massimo 4)" oppure "hanno generato un codice nuovo", invece di tornare in silenzio alla schermata del codice. La finestra Remote mostra quanti telefoni sono collegati.
  - **Lo schermo resta acceso** finché la pagina è aperta (un video muto in loop; il blocco schermo standard dei browser vuole HTTPS e il remote è HTTP).
  - **Un effetto tenuto premuto non resta acceso**: se il rilascio non arriva il telefono lo rimanda fino a tre volte, e in ogni caso l'app lo lascia dopo 60 s.
### Fixed
- Pagina del telefono: nessun errore se uno stato arriva senza colori (30c2451).

## [0.94.4-beta] — 2026-12-18

### Fixed
- **dmg: nomi delle icone leggibili.** Aperto in Finder, il dmg mostrava "DJtoGraphikz" e "Applications" in nero sul fondo quasi nero: Finder scrive le etichette sempre in nero sopra uno sfondo immagine, anche in modalità scura, e il colore non si imposta. Ora ciascun nome ha sotto una piastra chiara. Verificato in Finder sul dmg della 0.94.2 con il solo sfondo sostituito (cbbab3c).

### Changed
- TODO: aggiunte due voci, completare il pannello da telefono e fare un pannello da tablet.

## [0.94.3-beta] — 2026-12-17

### Added
- **`yarn check:render` (C29)**: la prima suite che guarda i pixel finali della pipeline di rendering invece dello stato. Gira l'Engine vero in due istanze, controllo e uscita (`remote`), collegate come la finestra di output: stato con `applyRemoteState`, audio con `setAudioData`. Su entrambe controlla che ci sia un'immagine, che il blackout sia nero, che il master a 0,5 dimezzi la luce, che `invert` ribalti la luminanza, che saturazione 0 lasci solo grigi, e che con una transizione colori lenta l'uscita arrivi alla palette nuova. Provata rompendo apposta cinque punti della catena: li trova tutti. Circa 17 s, in locale; come `check:enginestate` non gira in CI perché avvia Electron (12c7e43).

## [0.94.2-beta] — 2026-12-17

Esce al posto della 0.94.1, la cui release si è fermata nei test prima di produrre gli installer: contiene il logo corretto della 0.94.1.

### Fixed
- **Release bloccata da `check:hap`**: sul server di compilazione Linux, senza scheda grafica, Chrome headless a volte non apriva WebGL2 e il test dei video HAP falliva prima degli installer. Ora su Linux chiede esplicitamente la grafica software (SwiftShader); su Mac il test usa sempre la GPU vera (31956e0).

## [0.94.1-beta] — 2026-12-17

### Fixed
- **Logo**: la 0.94.0 usava il marchio sbagliato (la G-freccia del primo giro di proposte). Ora è quello scelto: il DJG a stencil giallo su nero con la freccia nella G, e sotto la fascia di nastro nero e giallo che chiude il fondo. Sotto i 32 px il nastro non c'è e il taglio dello stencil è più largo. Cambiano l'icona dell'app (macOS, Windows, Linux), la grafica dell'installer Windows, il logo nella barra in alto e l'icona della pagina telefono (19d0a7d, ff8a42b).

## [0.94.0-beta] — 2026-12-17

### Changed
- **Nuovo logo**: la G ottagonale con la freccia, su un nastro da cantiere nero e giallo attaccato di sbieco. Sostituisce l'occhio con le cuffie nell'icona dell'app (macOS, Windows, Linux), nella grafica dell'installer Windows, nella barra in alto e nell'icona della pagina telefono. Sotto i 64 px l'icona usa un taglio semplificato con G più spessa e strisce più larghe (de2f26a, fff62de).

### Fixed
- **Icona su Windows e Linux**: `build/icon.png`, da cui electron-builder ricava le icone per Windows e Linux, era la schermata di un errore del browser invece del logo. Ora è generata insieme a `icon.icns` da `scripts/make-icon.py` (fff62de).

## [0.93.0-beta] — 2026-12-17

### Added
- **Tutte le varianti HAP sul deck video (Q4b)**: oltre a Hap1/Hap5 ora girano HapY (YCoCg), HapA (solo alpha), HapM (YCoCg + alpha), Hap7 (BC7) e HapH (BC6H). I frame compressi vanno direttamente in GPU; se la GPU non ha BPTC, Hap7/HapH danno un errore chiaro invece del nero. Frame che non coprono l'immagine o oltre 8192×8192 vengono rifiutati (5fe683a, 1f33de2). ProRes resta fuori: Chromium non lo decodifica.

### Fixed
- **Pulsar e Lissajous a 4K (N6)** tengono i 60 Hz: da 15–17 a 5–7 ms a fotogramma. Pulsar calcola il terreno una volta per colonna invece che per pixel, Lissajous misura la distanza esatta solo dove il bagliore si vede; immagine identica (differenza media sotto 0,1/255). Le passate dell'effetto uscente in una transizione usano i suoi parametri invece dei default (025b85a, 0994319, 5dca0f5).
- **Import di una scaletta grande (N11)**: il file viene letto e analizzato in un worker, la finestra non si ferma più (da ~75 ms a 17–25 ms di fermo massimo su 126 MB) (d965d3f).

### Changed
- `scripts/shader-bench.py`: misura i ms a fotogramma di uno shader in Chrome headless (d391ead).

## [0.92.2-beta] — 2026-12-17

### Fixed
- **Isocontour, cursore Andatura (N2)**: dopo il passaggio ai clock per parametro, Andatura muoveva solo la piccola deriva libera, non il moto spinto dai bassi. Ora governa anche quello: a valore 1 l'effetto è identico a prima, sotto rallenta e sopra accelera, senza salti mentre lo muovi. Sotto c'è un tipo di clock nuovo, «bass», che avanza solo quando suonano i bassi (506f639).

## [0.92.1-beta] — 2026-12-17

### Fixed
- **Bottone «Grafiche in automatico» in Simple (UI30)**: restava fisso in fondo alla colonna e, quando la colonna scorreva, copriva metà delle tessere di «2 Stile». Ora i passi 1 e 2 scorrono da soli e il bottone sta sotto di loro: sempre a portata, senza coprire niente (1d31eef).

## [0.92.0-beta] — 2026-12-17

### Added
- **L'Auto VJ guida Intensità e spinta della camera (A1)**: a ogni fase imposta la macro Intensità e la spinta sul kick della camera master. In pausa è calma, nella salita cresce, al picco è piena con la spinta; hard tekno e gabber spingono di più, minimal e ambient di meno. Se muovi tu il fader o la camera vince la tua mano fino alla fase dopo, con «Ferma qui» non cambia niente, e spegnendo l'Auto VJ tornano i valori che avevi. PANIC azzera comunque l'intensità (c0b248b).

## [0.91.5-beta] — 2026-12-17

### Fixed
- **Ultimi glifi Unicode (UI31)**: ▶ ◀ ⏸ ❚❚ ■ ▾ ▴ ▸ ⚠ ✓ diventano icone dello stesso set disegnato: banner di audio e anteprima, trasporto del brano e delle scalette, «Ferma qui» dell'Auto VJ, frecce dei pannelli e delle categorie di effetti, menu Strumenti, Soundcheck, primo avvio, passi di Simple. Restano solo i segni disegnati dentro lo spettro audio (73d56cd).

## [0.91.4-beta] — 2026-12-17

### Fixed
- **Titoli per lo screen reader (UI28)**: la finestra di controllo non aveva nessun titolo, solo bottoni. Ora il nome dell'app è il titolo principale (sotto i 1500px resta nascosto solo alla vista) e ogni pannello ha il suo titolo di secondo livello attorno al bottone che lo apre: con lo screen reader si salta da un pannello all'altro. L'aspetto non cambia (204bda2).

## [0.91.3-beta] — 2026-12-17

### Fixed
- **Movimento ridotto (UI27)**: con «riduci movimento» del sistema ogni transizione veniva tagliata a 0,01ms, comprese le dissolvenze che dicono che qualcosa è cambiato (look richiamato, stato acceso). Ora colore, bordo e opacità sfumano ancora; scattano subito solo pressione dei tasti e cursori dei toggle, e i toast entrano in dissolvenza invece di scivolare (6a872ae).

## [0.91.2-beta] — 2026-12-17

### Fixed
- **Deck tagliato su finestre basse (UI26)**: sotto i 1100px l'anteprima teneva 220px fissi e, su una finestra bassa (900×520, cassetto aperto o chiuso), la riga del deck con crossfader, mix e BLUR spariva dal fondo. Ora l'anteprima si stringe fino a 120px prima del deck (45228c1).

## [0.91.1-beta] — 2026-12-17

### Fixed
- **Icone (UI25)**: i glifi Unicode ed emoji (✎ ✕ ⧉ ↑ ↓ 🖼 🎬 🎞 📷 🧊 ✨ ★ ⬛) diventano un set SVG disegnato, stesso tratto e peso delle icone della barra in alto: Look Bank, scalette, catena post, MIDI, deck, Media, Magic Mapping, banner del proiettore nero. Le tessere degli effetti e le righe dei post perdono il glifo per effetto (Ψ, ✦…): restano miniatura e nome (02df776).

## [0.91.0-beta] — 2026-12-17

### Added
- **Intensità dei post per scena (N1)**: ogni scena dell'Auto VJ può dire a che dose va ciascun post, e la dose arriva davvero all'engine (prima ogni post partiva a 1). Trance e psytrance ora hanno il caleidoscopio dal mirror (6 e 8 spicchi), e nelle pause il displace è a onde morbide invece che a rumore pieno. Le scene salvate dall'utente tengono anche le intensità (a5212d6).

## [0.90.0-beta] — 2026-12-17

Dall'audit dell'interfaccia del 2026-12-17 (`/impeccable audit`, 14/20; report in `.impeccable/audit/`), lavorato con adapt, harden, optimize, colorize e polish.

### Added
- **Riordino da tastiera**: Alt+frecce sposta un look nella Look Bank (il fuoco lo segue); frecce su/giù sui passi delle scalette. Prima si poteva solo trascinare; segue le colonne vere della griglia e salta gli slot nascosti (cd047b0, 0fbc810).

### Changed
- **Top bar nella finestra stretta**: sotto i 1360px foto, registrazione e telefono passano in Strumenti; sotto i 1100px i fader scendono su una seconda riga, interi. A 900px finivano sotto FREEZE e PANIC (b2e1be5, 192354e).
- **Colonne Pro dentro la finestra**: colonna sinistra e pannello di destra limitati al 30% della larghezza, anche con misure salvate su uno schermo più grande; sotto i 1100px la colonna sinistra si stringe invece di allargarsi (b2e1be5).
- **Colori dai token**: spettro audio e mappatura seguono il verde dell'interfaccia invece del neon del tema vecchio; bordi dei pannelli più visibili sul total black, campi con bordo da 3:1, segnaposto e tasti B/F/P sopra 4.5:1, pallini della palette disegnati e più grandi (39859e1, 192354e).
- **Menu Aiuto** con lo stesso aspetto di Strumenti (cd047b0).
- Via le righe colorate di lato su barra di destra, passo corrente e pannello attivo: tinta, contorno o pallino (192354e).

### Fixed
- **Lettori di schermo**: il campo numerico di ogni cursore ha nome e valore (spinbutton); otto menu e campi senza etichetta ora l'hanno (cd047b0).
- **Tasti rapidi col menu Aiuto aperto**: scattavano lo stesso; ora il menu è modale (cd047b0).
- **Look Bank**: un drag annullato lasciava un indice vecchio e il drop successivo scambiava i look sbagliati; rinomina ed elimina visibili anche senza mouse (touch, penna); in Pro numero e nome del pad si sovrapponevano (cd047b0, 192354e).
- **Scatti durante il trascinamento dei bordi**: una scrittura di stile per frame invece di una per evento, senza leggere il layout a ogni movimento; un trascinamento interrotto dal cambio di modalità non lascia più il cursore bloccato (b2e1be5, 0fbc810).
- **Cattura GIF e Ripristina master** non ridisegnano più tutta la finestra a ogni frame (cc3fc05).

## [0.89.0-beta] — 2026-12-15

### Added
- **Sezioni ridimensionabili in Pro**: si trascina il bordo tra colonna sinistra, preview, Look Bank, effetti, parametri e pannello di destra. Le misure restano tra un avvio e l'altro, doppio clic ripristina, frecce da tastiera a passi di 16 px (e76539a).

### Changed
- **Tema total black**: pagina e pannelli neri, separati dai bordi; il grigio resta solo nei controlli (e76539a).
- **Top bar su una riga**: tutti i controlli alti uguali (36 Pro, 40 Simple), testo 13, pallino del beat e BPM in una pillola, icone tonde; quando lo spazio manca si stringono prima i fader e il nome dell'uscita (e76539a).
- **Barra di destra**: Scena, Reazione e Impianto sono titoli di gruppo, distinti dalle voci rientrate (e76539a).

### Fixed
- **Look Bank**: in hover una pillola grigia copriva la miniatura (e76539a).

## [0.88.0-beta] — 2026-12-14

### Changed
- **Finestra di controllo sul Clean Design System**, tema scuro: superfici nero/grafite, testo in due livelli leggibili (tutti sopra 4.5:1, `check:contrast` verde), font Geist e Geist Mono inclusi nell'app (funzionano offline), bottoni a pillola, azione primaria in blu, il verde resta solo per cio' che e' in onda, congelato in teal. Selettore Semplice/Pro/Live come segmented control, interruttori 38x24, campi e menu con raggio 8 e bordo blu al fuoco, spazi e raggi sulla serie del design system. La finestra output non cambia (dfc3fe9).

## [0.87.0-beta] — 2026-12-10

Dall'audit del backend del 2026-12-10 (`plans/audit-backend-2026-12-10.md`): 5 revisori e 3 verificatori, una voce critica, quattro alte, il resto media e bassa.

### Added
- **Interfaccia di rete per ArtNet e sACN**: menu **Interfaccia** nel pannello DMX (default Automatica). Con il wifi del locale acceso il nodo sulla scheda ethernet non riceveva niente (c7d4e32).
- **Avviso "Nessun segnale" in Pro e Live**: dopo 15 s di silenzio con l'ingresso aperto un banner ne dice il nome e sparisce al primo suono; prima solo in Semplice (f8c049b).
- **Suite nuove**: `check:media` (04e7f2d), `check:net` (bda11c2, 91ecc59), `check:effectparams` (f5373f3), `check:enginestate` sul motore vero (5f5b4f2).

### Changed
- **Tempo fino a 225 BPM**: con un genere hard scelto gabber e frenchcore non escono piu' dimezzati (185 BPM batteva sul 41% dei kick, 200 sempre la meta'). Il controllo d'ottava gira solo con un genere hard; senza, un brano lento con il basso in levare non viene raddoppiato. Il BPM della libreria, che piega tutto in 90-180, non e' piu' creduto alla cieca (8185b85, a7a1032).
- **Ingresso audio scelto da solo**: driver virtuali (BlackHole, Loopback, VB-Cable, OBS, NDI, aggregati), webcam, iPhone e microfoni dei monitor non vengono piu' presi in automatico, restano scelta a mano; Dante, i canali loopback/monitor di un'interfaccia (Focusrite, MOTU, Audient) e i grabber HDMI si'. Una scheda solo indovinata viene ascoltata mezzo secondo e presa solo se porta segnale (3922889, 28fa38c).
- **Telefono**: il token vale solo dall'indirizzo che ha fatto l'abbinamento, **un telefono che cambia IP si abbina di nuovo**; il codice cambia dopo ogni abbinamento riuscito; "Nuovo codice" dal computer toglie anche il blocco globale (b5f7df2). Al telefono non arrivano piu' percorsi locali ne' il sorgente dello shader custom (37feece).
- **sACN parte dall'universo 1**: una configurazione salvata sull'universo 0 viene spostata e detta con un toast, una volta sola (91ecc59, 0595891).
- **Pro DJ Link**: battiti e stato solo da lettori annunciati sulla sottorete locale (tre UDP da un host qualunque bastavano a prendersi il tempo); una porta che non si apre viene detta nel pannello Audio (a671f14).
- **OSC**: 300 comandi al secondo in tutto, 2000 datagrammi al secondo, 256 messaggi per bundle, look fino a 16 e sequenze fino a 64 (bda11c2).
- **Limiti sui file**: GIF e HAP con dimensioni fuori misura rifiutati prima di allocare, tabelle campioni MP4 oltre 500.000 voci, zip ISF entro 256 file e 16 MB, import online entro 4 MB e 20 s, asset oltre 128 MB saltati (70e21d0, 6f10775, aaf6ba7, a7f41cc).

### Fixed
- **Deck B nero su ogni clip video, da v0.77**: `djg-media` ignorava le richieste Range e il deck non arrivava mai al `<video>`. Ora risponde 206 da se' (f25bb1b). **HAP funziona**: larghezza e altezza erano lette dal punto sbagliato e ogni clip veniva rifiutata; un probe fallito su un file non HAP passa a `<video>` (aaf6ba7, 6f10775).
- **Audio**: un cambio verso un ingresso che non si apre torna a quello che stava suonando (3f09607); `getUserMedia` che non risponde scade dopo 8 s (04eb4ef); tap e tempo manuale girano anche senza ingresso (bb0e929); noise gate sul livello prima del Guadagno, con isteresi, e non resta chiuso su un ingresso basso (7736595, cedb385); `running` salvato giusto, dopo una caduta l'audio riparte al riavvio (77d0d1c); Stop → Avvia su un ripiego non lo rende l'ingresso scelto (ebb5f7b). MIDI Clock stabile con timestamp al millisecondo (19c71df).
- **Uscite**: una seconda uscita non si apre piu' sopra un'altra e, se il suo schermo manca, aspetta che torni (67ef910); un'uscita bloccata viene riavviata dopo 30 s, una volta sola per stato, poi toast d'errore con **Riapri uscita**, che ora la ricrea davvero (304fe51, e552184); un'uscita in finestra trascinata su un altro display ci resta (6ce74f6); `outputs:set` validato anche nel main (89a4029).
- **ArtNet/sACN**: un nome del nodo che non risolve non fa piu' una ricerca DNS a ogni frame; numero di sequenza per universo (91ecc59).
- **Feed OBS**: un client lento su un'altra macchina non viene piu' buttato fuori in loop mentre scarica il primo stato (a40477c).
- **Auto VJ**: dopo il drop il picco tiene 8 s invece di tornare groove al fotogramma dopo (f890d3c); con il beat sync i parametri della scena arrivano sull'effetto nuovo (57b4666); il taglio del drop e la dissolvenza dell'idle non vanno piu' persi (5eb0914).
- **File malformati**: preset, look e scalette di terzi vengono ripuliti invece di congelare le due finestre anche dopo il riavvio (f5373f3, 886d0d6, 7882df0); id effetto come `constructor` rifiutati (408a022); ISF e Shadertoy malformati danno un errore, non un'eccezione (bbebbe1); un look con lo shader custom rotto arriva comunque all'uscita (d3acf31).
- **Contesto WebGL perso**: al ritorno le simulazioni ripartono e il cartello "nessun segnale" si accende anche a contesto perso (d735a73).
- **Copia in libreria**: un file omonimo con altro contenuto non viene sovrascritto, diventa `nome-2.ext` (a7f41cc).
- Aggiornamenti: timeout sulla richiesta e `openExternal` protetto (e740ac9); il salvataggio di ripiego dei 5 s non scrive piu' dentro il fotogramma (c84c004); import non usati tolti dal main (7bf01ba).

## [0.86.0-beta] — 2026-12-10

### Added
- **5 effetti nuovi** (113 → 118): Pendoli, Muro di casse, Gatti, Strobosfera, Cubo magico, con parametri, mapping consigliato e scene Auto VJ (d0b3468).

## [0.85.2-beta] — 2026-12-10

Cinque voci di codice dal TODO (N5, N7, N9, N10, N12).

### Fixed
- **Idle dopo l'Auto VJ**: spento l'Auto VJ in silenzio, l'idle riparte subito invece di aspettare 8 s di musica (df1cf73).
- **Ingresso audio**: dopo una caduta il ripiego non diventa piu' l'ingresso salvato; al riavvio si riprova la scheda scelta e ci si torna appena ricollegata (2ca24f0).
- **Immagini degli shader custom**: il look le ricorda e l'export delle scalette le porta dentro; il percorso locale non arriva al telefono (5bf40eb).
- **Log**: la finestra che scrive la decide `event.sender`, un renderer non puo' piu' scrivere sotto `output/health`; mascherati anche "<marca> di <Nome>" per ogni marca e i nomi sotto le 4 lettere (ccdf4d1).
- **Titan Hand sul battito a qualunque Ritmo**: la coreografia dura 8 battiti di `uBeatClock` come Kaiju Stomp; Ritmo ora regola solo il brancolare della mano (fc75ccc).

## [0.85.1-beta] — 2026-12-04

Dalla critica di design della finestra di controllo, verificata sull'app in uso.

### Changed
- **Niente piu' scritta IN ONDA** (anteprima, pannello effetti, telefono): il proiettore sano non porta etichette, restano solo BLACK, FREEZE e ANTEPRIMA. Il pannello effetti diceva In onda anche col proiettore nero (4e5235d).
- **Il verde e' solo del proiettore**: bottoni principali, fase e sottotitolo dell'Auto VJ in Simple ora sono neutri (4e5235d).
- **Toast**: bordo pieno e tinta per gli errori al posto della barra laterale, cosi' un errore non si distingue solo per il colore (4e5235d).

### Fixed
- **Ripristina** dopo il master a 0 torna all'ultimo master con una rampa di 0,4 s, invece di accendere la sala al 100% (bd185b9).
- Schermo senza segnale: niente spaziatura larga sul testo (4e5235d).

## [0.85.0-beta] — 2026-12-03

Nato dal log della serata del 28 novembre (5 ore e mezza a 1080p) e dalle voci di codice del TODO.

### Added
- **Clock integrato per parametro**: un parametro che fa da velocità riceve dal motore il suo clock (`<chiave>Clock`). Muovere il cursore, la macro Intensità o cambiare scena non fa più saltare l'immagine di una quantità che cresceva col tempo. 35 parametri convertiti in 37 effetti; suite `check:rateclock`.
- **Post di manipolazione del fotogramma nelle scene Auto VJ**: feedback da 25 a 38 scene, rgb-delay da 1 a 32, displace e mirror da 1 a 39, frame-glitch da 1 a 38, outline da 1 a 25, con una regola per fase e per genere e tenuti lontani dagli effetti che rovinano (rgb-delay sugli effetti a lampo, feedback sulle trame fitte).
- **Scalette portabili**: l'export porta dentro le immagini e le GIF dei passi; i vecchi file si importano ancora.
- **Pacchetto diagnostico** (menu Aiuto): zip in Download con i log della sessione e della precedente, senza nomi utente, codici o token.
- **Riga di contesto nel log** ogni 30 s: BPM, Auto VJ, fase, ingresso audio, passo della scaletta.
- **Grafica dell'installer Windows** nella stessa identità del dmg.

### Changed
- **Pulsar e Lissajous** costano la metà a 1080p (da 11,7 a 5,8 ms e da 12,5 a 6,2 ms): in serata giravano al 65–70% e al 52% di scala.
- **Pistons**: il cursore Velocità sceglie fra 1/4, 1/2, 3/4, 1 e 3/2 colpi a battuta, sempre agganciati al tempo. **Turbine**: la sfocatura segue il cursore.
- **Kaiju Stomp**: il piede batte ogni 4 battute a qualunque valore; **Andatura** regola la falcata. **Robo vs Kaiju**: **Ritmo** regola la velocità dello scontro in modo continuo, senza salti. **Tunnel**: **Anelli** regola solo la distanza fra gli anelli. **Static**: la banda di sincronismo sta a un'altra altezza e non salta più.
- **Aegis, Aurora, Isocontour, Matrix, Ringworld, Singularity, Tribal**: il cursore non scala più la parte di moto spinta dai bassi; a zero l'immagine non si ferma del tutto.
- **Cambio canzone**: un cambio che matura dentro una pausa viene trattenuto e la scaletta avanza sul drop (o dopo 45 s). Una pausa oltre i 2 minuti è silenzio fra due set, non un breakdown. Con un CDJ collegato l'ascolto dall'audio resta spento.
- **Log**: oltre i 5 MB la sessione continua su un secondo file; righe non falsificabili da un renderer.
- **Lingua**: `lang="it"`, 15 accenti corretti nelle stringhe a schermo.

### Sicurezza
- **OSC spento di default.** Prima ascoltava sempre su UDP 9700 senza autenticazione: un pacchetto da chiunque in rete dava blackout o panic. Ora si accende dalla finestra Remote (interruttore **Ricevi comandi OSC**), con una lista facoltativa di indirizzi ammessi. **Chi usa già un controller OSC deve riaccenderlo una volta dopo l'aggiornamento.**
- **Abbinamento del telefono.** Il blocco per indirizzo introdotto in v0.84.0 si aggirava ruotando gli indirizzi. Ora: 5 codici errati per indirizzo e 20 in tutto ogni 10 minuti; al tetto globale l'abbinamento si ferma e il codice cambia. Circa 240 giorni di tentativi continui per il 50% di riuscita.
- **Import di scalette altrui.** Un percorso scritto nel file non viene più creduto: una grafica o sta dentro il file, o punta alla libreria locale, o viene scartata. Il processo principale legge solo file regolari con estensione nota; niente più sovrascritture nella libreria (stesso nome, contenuto diverso: `nome-2.ext`).
- **Log.** Un renderer rumoroso non zittisce più la serata (righe ripetute raccolte, tetto per etichetta, al limite si scarta il file più vecchio e non la fine); nomi di persona nelle etichette dei dispositivi, nome del computer e nome utente mascherati.

### Fixed
- **Scheda audio persa**: in serata è caduta tre volte e l'app è rimasta sull'ingresso di default senza dirlo. Ora ricorda l'ingresso scelto, lo riprende al ritorno anche con un id nuovo, e mostra un avviso fisso con il nome dell'ingresso in uso. La scheda che ricompare viene aperta accanto al ripiego e si passa solo quando suona: nessun silenzio, BPM e livelli non si azzerano. Due schede con lo stesso nome non vengono confuse.
- **Fantasma di una scena vecchia** per un secondo e mezzo quando feedback o motion blur si riaccendevano, o al ritorno da blackout e freeze.
- **Palette**: Annulla la rimette al suo posto e nel ciclo colori; in modalità Semplice l'evidenziazione segue la rimozione; `Backspace` non cancella più.
- **Lissajous** senza puntini quando la curva si ripercorre.
- **Icona di Windows e Linux**: `build/icon.png` era, da v0.13.0, lo screenshot di una pagina di errore di Chrome.
- **Codice di abbinamento** del telefono non più scritto nel log di sessione.
- **Palette rimossa** tolta subito dal ciclo colori, anche a pannello chiuso.

## [0.84.1-beta] — 2026-12-03

### Fixed
- **MIDI mai funzionante**: il processo principale rifiutava il permesso `midiSysex`, che è quello che Electron 33 chiede a ogni `requestMIDIAccess()`. Ogni avvio scriveva `[MIDI] access denied/unavailable` e MIDI learn, MIDI Clock e i pad non partivano, con o senza controller collegato. Trovato nel log della serata del 28 novembre.

## [0.84.0-beta] — 2026-12-03

### Added
- **Strade da tastiera** (f9d0495): `S` su un effetto a fuoco lo mette fra i preferiti, `Canc` rimuove una tua palette, `Shift+Invio` su un look lo sovrascrive. Sono nel promemoria tasti.
- **Suite `check:hotkeys`** (f9d0495) e 28 suite offline in più nel job `verify` della CI (1b1fa12).

### Changed
- **Finestre modali** (f9d0495): il fuoco entra nella finestra, Tab resta dentro, Esc chiude e il fuoco torna al pulsante di partenza. Un solo hook (`useModal`) per tutte e sette.
- **Adatti ora** (f9d0495): le fasi sono in italiano (pausa, salita, groove, picco), come nel resto dell'app.
- **Datacenter** (1655f88): bassi ed energia non spingono più la camera all'istante, solo tramite il clock dei bassi.
- **Abbinamento del telefono** (4c6b21e): il blocco dopo 8 codici errati vale per indirizzo, non per tutti.
- **MIDI e gamepad** (4c6b21e): godrays, cinegrade e tiltshift sono mappabili; le righe Post FX seguono l'ordine del catalogo.
- **Documenti** (cc173eb, 915a3f6): README, ARCHITECTURE, PLUGINS, TODO e plans allineati al codice.

### Fixed
- **Eroi senza sfarfallio** (0ecaac5) in Titan Hand e Kaiju Stomp: corsa a 12,8 disegni al secondo, casco fermo fra una posa e l'altra, scala uguale fra i fogli.
- **Tasti rapidi a modale aperta** (f9d0495): `B`, `F`, `P`, cifre e Spazio arrivavano al motore con una finestra di aiuto o di abbinamento davanti.
- **Shader** (1655f88): `pow` a base negativa in sei effetti, scintille 0/0 in Robo vs Kaiju, salti di scena dopo molti minuti in Medusae, Agate e Galaxy.
- **Motore** (b3e2ea8): una transizione in coda non parte più dopo aver riscelto l'effetto corrente; uno shader custom non eredita il tetto di scala dell'effetto prima; `uBassTime` e `uHighTime` uguali fra anteprima e proiettore; i preset salvano i colori di destinazione; il modello 3D non buca più i passaggi post.
- **Interfaccia** (4c6b21e): niente più "Errore audio: [object Object]", pallino audio visibile da fermo, palette giusta dopo aggiunta o rimozione, campo numerico entro i limiti.
- **Script di verifica** (1b1fa12): `check:shaders` e l'anteprima falliscono davvero su un render mancante o un errore di compilazione.

## [0.83.1-beta] — 2026-11-30

### Changed
- **Sorgenti degli sprite nel repo**: `yarn gen:sprites` non ha piu' bisogno degli 83 MB di fogli generati. Le pose gia' ridotte stanno in `scripts/toku/poses/` (0,8 MB) e i nove fogli escono identici byte per byte; `yarn gen:poses` rifa' la riduzione per chi ha i fogli originali (cartella `DJtoGraphikz-toku-art` accanto al repo, o `DJG_TOKU_ART`).

## [0.83.0-beta] — 2026-11-27

### Added
- **Tre effetti tokusatsu in pixel art** (9996c17 … 7a39ca5): Titan Hand, Kaiju Stomp e Robo vs Kaiju. Tre eroi in tuta, una mano gigante, un piede di kaiju, un robot componibile e un rettile si muovono a fotogrammi tenuti sul battito, su una griglia di pixel a scala intera. Gli sprite nascono da fogli di pose generati e ridotti a pixel veri dagli script `scripts/toku/ingest*.py`; tuta, armatura e pinne prendono la palette dell'app.
- **5 effetti nuovi** (025914d, 7a39ca5): Occhi (un muro di occhi che guarda la pista), Tube Men (pupazzi gonfiabili pompati dalla cassa), Dentiere (un esercito di dentiere a molla, con la gigante ogni 16 battute), Phantom (tavole di illusioni ottiche), Jackpot (una slot che gioca un giro ogni 16 battute). Tube Men e Dentiere sono in pixel art come i tokusatsu. Totale 113 effetti.
- **Anteprima shader** (d62b378): `DJG_PARAMS` per provare un effetto con parametri diversi dal default.

### Changed
- **Magic Mapping** (dbe9a59): sugli effetti interni applica solo il preset dedicato, non piu' un mapping su ogni parametro.
- **Preset consigliati** (d62b378): ritarati sugli shader attuali per 102 effetti; non mappano piu' parametri che moltiplicano un orologio, causa dei salti d'immagine.
- **Nastro VHS** (e34b83d): spento di default nei tre tokusatsu e nelle loro scene Auto VJ; resta sul parametro.

### Fixed
- **Scala di rendering** (c5336f8): risale sotto vsync (prima un effetto restava al 40% per sempre) e non crolla piu' dopo una dissolvenza per i fotogrammi con due shader insieme.
- **Prestazioni a 4K** (a9bf1cc, 7a39ca5): Titan Hand da 16 a 6 ms, Kaiju Stomp da 8 a 5 ms, Tube Men senza scheletro risolto per pixel.
- **Revisione effetti** (11bf916, 09f648a, 63e6b93, 1dabd60): 27 effetti storici corretti in due passate dopo confronto dei render; fire e raymarch non saltano piu' col basso, conteggi fermi in matrix e mandala, palette a tre colori in kaleidoscope e cracks.

## [0.82.0-beta] — 2026-11-16

### Changed
- **Revisione effetti** (31c666b, d6c52f5, 2a29515, 1d9a848, e4b8a90, ff9db08, 134368e): 109 shader rivisti per resa sul proiettore e performance in 4K — raymarch con meno passi e uscite anticipate, calcoli spostati fuori dai cicli, neri piu' profondi, spalla morbida sui picchi al posto dei tagli, palette distribuita meglio, dither contro il banding.
- **Spessore linee globale** (1ba5c96): ora agisce anche su Telemetry e Fluxlines (al default il look non cambia).
- **Banding** (9030f8a, 811d887, 77b3fca): dither nel master e nel composito bloom; buffer del bloom in half-float.

### Fixed
- **Proiettore staccato** (1ec876e): l'uscita esce dalla proiezione e non copre piu' la console e il dialog di chiusura; ricollegando lo stesso schermo la proiezione torna da sola.
- **Tunnel** non salta piu' a ogni battuta; **Voronoi** non sfarfalla piu' nei colori; **Galaxy** non disegna piu' sprite giganti dietro la camera; **Feedback** decade fino al nero vero.

## [0.81.1-beta] — 2026-11-16

### Changed
- **Esposizione** ora funziona davvero (guadagno nel master pass; prima il controllo non aveva effetto). Gli show salvati al default 1.1 restano identici; i look a 1.0 risultano circa il 9% piu' scuri, quelli a 1.15 circa il 5% piu' luminosi; uno show salvato con lo slider spostato cambiera' luminosita'.

### Fixed
- **Proiettore** (664c346, b90c990, 8871958): transizioni non piu' troncate dagli snapshot, canvas di uscita nitido su schermi HiDPI, risoluzione dinamica tarata sulla frequenza reale del display di uscita.
- **Motore** (55a81ab, f5b8613, 81dc074): inviluppi audio, beat pulse e dissolvenza palette uguali a qualsiasi frame rate; i parametri del deck A non toccano piu' il deck B; watchdog rAF anche nella finestra di controllo.
- **Audio e AutoVJ** (f4041bb, 43fdd27, 3835fed, 4ad81a5): confidenza BPM corretta, livelli a zero con analisi ferma, Pro DJ Link riparte dal modo BPM salvato, etichetta genere dell'AutoVJ giusta all'avvio.
- **Tasti e controlli** (1f25ec5, a9a4780): nessun tasto resta premuto con Shift o perdendo il fuoco; il blur non rilascia piu' telefono, MIDI e gamepad.
- **Uscite** (1c85359, e9bbd9d, 6365687, bdd5106): risoluzione vuota non azzera il valore, il cambio display sposta davvero la finestra, overlay obsoleti scartati e cache svuotata al ricaricamento della console.
- **Interfaccia** (c89972e, 7c18bc8, 75135d1): la scaletta selezionata segue quella in riproduzione solo mentre suona, l'editor shader conserva codice e meta ISF uscendo dal modo Pro, dialog e avvisi leggibili dagli screen reader.
- **Sicurezza e stabilita'** (acd2efa, c509d54): bloccata la navigazione verso altri documenti e `window.open`; dopo crash ripetuti della console un dialogo offre di ricaricarla.
- **Palette** (a1239be): avviso quando la saturazione a zero rende la palette in bianco e nero.

## [0.81.0-beta] — 2026-11-14

### Added
- **5 nuove visual da palco** (fc96a2b): Black Hole, Aurora, Armillary, Telemetry, Aegis.

### Changed
- **Grid** (4a41f95): vero vaporwave, coupé a cuneo verso il sole a fessure, griglia neon, montagne wireframe.
- **Snowride** (b592aab): discesa arcade big-air per drum and bass.
- **PS2 towers** (919c84d, f8b74dc): vista dall'alto, blocchi opachi, luce blu al centro; camera che non salta piu' con l'audio, kick/rullante/hat visibili.
- **Pulsecity** (14cca17): megacitta' monumentale, viale tra torri brutaliste verso una megastruttura tagliata da una fessura di luce.
- **Maschere** (e7304e3, efdb40e): giostra di teste in porcellana su vuoto nero, serene e astratte.
- **Truss** (fcbe177): show luci da festival, americane box, teste mobili, fasci in forma chiusa.

### Fixed
- **Idle** (4e6ab0c): un effetto scelto a mano non viene piu' sostituito da Caustics.
- **Prestazioni** (42b38ec): risoluzione dinamica che oscillava, pulsar e lissajous che laggavano.
- **Mesh** (9d9cc2a): il modello 3D restava sullo schermo dopo il cambio effetto.
- **Audio** (b18a06f): mai aprire da soli il microfono virtuale di Teams/Zoom.
- **Pulsar, Lissajous, Grid, Snow** (ebc9b45, 101ecf0, 888145a): niente scatti con energia, kick e hat, ne' all'avvio.
- **Parametri** (26e4d06): niente riga doppia quando un effetto ridefinisce `speed`.
- **Pipes** (860a194): mostra tutti e tre i colori, tolto il badge 2 colori.

## [0.80.0-beta] — 2026-11-06

### Added
- **Selezione effetti per look** (958bb07): sei categorie per aspetto e, in cima alla griglia, le righe Adatti ora, Preferiti (anche sul telefono) e Recenti.
- **Auto VJ e scaletta in Live, fuoco restituito dopo il clic** (68d8051): si riaccendono dal blocco Regia, e le hotkey restano attive dopo aver toccato un controllo.
- **Banner su contesto WebGL perso, look che ricordano gli input immagine dello shader** (330d95d).

### Changed
- **Redesign "regia al buio"** (bd9ab7b): token di stato comuni, pannelli a binario, trio BLACK/FREEZE/PANIC, tag IN ONDA.
- **Live: palco a tre colonne** (715ea74): monitor, 16 pad e rail fissa con fader verticali.
- **Simple: percorso in tre passi** (7642a7c, 35249e9): Musica, Stile, Via, con riscontro quando l'ingresso sente davvero la musica e tab sotto l'anteprima. Il wizard non parte piu' al primo avvio, resta nel menu Aiuto.
- **Pro: banco fisso** (c9b7215): anteprima e Look Bank affiancati, effetti a tutta altezza, rail a destra con un solo cassetto.
- **Telefono: banco del pollice** (de4c58b): testata IN ONDA, dock fisso BLACK/TAP/FREEZE/PANIC, gesto principale della scheda sul dock. PANIC vuole due tocchi sul telefono, dove non c'e' Annulla.
- **PANIC completo con Annulla** (68d8051, 0a565f3): azzera anche beat-roll, blackout, freeze, scaletta e Auto VJ; Annulla ripristina tutto, scaletta compresa.
- **Pannello Effetti onesto** (45cf429): shader, transizioni, crossfader e ciclo palette dicono cosa fanno davvero.
- **Scalette** (60b397b): lista salvata in cima, prova pulita, Annulla su editor e scene, trasporto grande.
- **Audio** (cd0c8a7): Riprova riprova davvero, cambio ingresso a caldo, spettro che non mente, soundcheck leggibile.
- **Media** (1fa71a7): deck, shader editor e libreria senza clic persi.
- **Uscite e mapping** (8e366c7): Annulla su Posti e uscite, MIDI learn che non resta armato, mapping da tastiera.
- **Telefono: tap e hold misurati sul dispositivo** (7de8494, 0a565f3): riscontro immediato, BLACK sempre raggiungibile, hold che reggono a schermo bloccato e wifi lento.

### Fixed
- **Chiusura con proiettore live** (944eeec, 0a565f3): la finestra chiede conferma, e Cmd+Q non spegne il proiettore prima della risposta. Catture in Download, hotplug display, chip fullscreen.
- **Hotkey** (b08282d, 0a565f3): i range non le bloccano, checkbox solo Space/Invio, Cmd/Ctrl filtrati anche con fuoco su SVG.
- **Tap tempo** (d564e33): da Space, telefono e MIDI calcola davvero il BPM.
- **DMX** (89d3ac7): campi applicati a Invio/blur, avviso fixture oltre il canale 512, pallino anche per il pixel map.
- **Top bar sotto finestre strette** (35249e9): va a capo, una riga sola resta solo in Live.

## [0.79.1-beta] — 2026-11-05

### Fixed
- **Pipes: tubi che comparivano dal nulla per un istante** (2f10bd8): il numero di tubi veniva ricalcolato ogni frame da `density`, e un mapping su quel parametro (il vecchio LFO rimasto nelle impostazioni salvate, o una banda audio) faceva apparire e sparire tubi gia' cresciuti. Ora e' fissato una volta per schermata. Nuovo `check:pipes`.

## [0.79.0-beta] — 2026-11-05

### Added
- **Anteprime effetti sul telefono** (5ed583b): i pulsanti effetto del telecomando mostrano dietro l'etichetta la stessa thumbnail della griglia desktop, aggiornata quando il desktop ne cattura una nuova.
- **Tasto "Rimuovi tutti i post FX" sul telefono** (5ed583b): sotto la catena Post FX, svuota la catena in un colpo (comando `postClear`).

### Changed
- **Pipes rifatto come il vero screensaver 3D Pipes** (ab93760, c880d24): camera fissa su nero, tubi lucidi che crescono cella per cella con giunti sferici, reset a schermo pieno. Il cammino e' calcolato una volta per frame su CPU (`pipesWalk.ts`) e lo shader scarta i blocchi con test AABB: 85 -> 7.5 ms/frame a 1080p, niente piu' downscale adattivo.
- **Mandelbulb 2-3x piu' veloce** (9574c91): buffer al 50% con nitidezza nell'upscale, marcia limitata alla sfera del frattale, 48 passi, AO a 2 campioni (4K: 37 -> 13 ms).

## [0.78.0-beta] — 2026-11-04

### Added
- **Badge palette sugli effetti** (e5cfc7f): gli effetti che usano solo 1 o 2 colori della palette invece di tutti e 3 sono marcati in lista, cosi' si vede a colpo d'occhio quali seguono la palette per intero.

### Fixed
- **14 effetti non usavano tutti e tre i colori della palette** (a64028d): negli shader mancava il riferimento al terzo colore, corretto.

## [0.77.0-beta] — 2026-10-20

### Added
- **14 nuove visual** (eae2ae8, 3f0b3e2): Ringworld, Escher Stairs, Mycelium, Medusae, Agate, Iso Blocks, Vega Bulge, Isocontour, Macroblock Mosh, Pixel Sort, Type Slam, Plasma Globe, Kickworks, Flux Lines. Concept trovati con una ricerca online (Shadertoy, teamLab, demoscene, palchi dei festival, motion design) e riscritti da zero dalla matematica, nessun codice di terzi. Ognuna con parametri, mapping consigliato, famiglia e scene AutoVJ per genere. Lamp Forest scartata al test.

### Changed
- **Mandelbulb disegnato al 75% della risoluzione e scalato** (6e114b2): da solo costava ~22 ms a frame a 1080p, oltre il budget dei 60 fps. Stessa inquadratura, meta' del lavoro GPU, un po' piu' morbido.
- **Ottimizzazioni shader e pipeline** (6e114b2): tenute solo quelle con look identico al confronto pixel con la versione precedente (render headless di ogni effetto e post-FX). Pipeline: ping-pong dei buffer, cache dello spettro, uniform di camera calcolati una volta per frame, solo il look attivo della mesh disegnato, deck B diretto quando il fader e' tutto su B e il deck A non ha simulazioni.
- **Ottimizzazioni del software** (d1cdb56, c6bf7c4): allocazioni tolte dai percorsi caldi dell'analisi audio, listener e timer con cleanup, meno re-render dell'interfaccia, error boundary per pannello (un pannello che va in errore non porta giu' l'app), QR del telecomando caricato a richiesta, controlli in learn del gamepad che non guidano piu' lo show.
- **CI di release** (d1cdb56): un job di verifica (tipi + suite offline + tag uguale alla version) gira prima delle tre build; cache del binario Electron.

### Fixed
- **Clock MIDI** (d1cdb56): il secondo battito scattava un tick in anticipo; un battito passato subito prima di Stop non scatta piu' al Continue; un singolo intervallo anomalo non azzera piu' il tempo.
- **Cambio traccia con Pro DJ Link** (d1cdb56): un candidato audio maturato dopo un cambio gia' segnalato dal CDJ non lo riporta una seconda volta.
- **Ripristino audio all'avvio, uscite con storage pieno, feed OBS con immagini, miniature degli effetti, seconda istanza** (c6bf7c4): difetti emersi nella revisione delle ottimizzazioni, corretti prima del rilascio.
- **Mesh** (6e114b2): i programmi di tutti i look compilati al primo uso, niente scatto al cambio look dal vivo. **HAP**: un frame non letto viene riprovato. **GIF**: disposal secondo lo standard.

## [0.76.0-beta] — 2026-10-15

### Added
- **AutoVJ — controllo "Ferma qui"**: tiene fermo il look attuale senza spegnere l'Auto VJ — fase e palette continuano a seguire la musica sotto, pronte a ripartire da dove il live le ha lasciate invece che da un reset. Prima l'unico modo di fissare un look era il toggle acceso/spento intero.
- **AutoVJ — 9 effetti ora raggiungibili**: truss, hypercube, vaultdoor, pistons, datacenter, chainfence, turbine, reactor, pipes erano classificati ma assenti da ogni genere — il 100% degli ultimi due batch di effetti spediti. Cablati in 2-3 generi ciascuno.
- **AutoVJ — 12 post-FX ora usati**: displace, frame-glitch, outline, mirror, rgb-delay, pixelate, invert, anamorphic, tiltshift, cinegrade, godrays, halation non comparivano mai in nessuna scena.

### Fixed
- **AutoVJ — varietà per famiglia**: due effetti della stessa famiglia potevano tornare dopo un solo cambio invece che tre, come già vale per l'effetto singolo.
- **AutoVJ — peso delle scene utente**: non più proporzionale alla dimensione della fase (una fase piccola faceva "pesare" di più le scene salvate dall'utente) ma una quota fissa.
- **AutoVJ — cambio genere**: non azzera più fase e rilevamento kick/inviluppo a metà di un picco; resetta solo ciò che è davvero specifico del genere (memoria recente, palette).
- **check:autovj**: l'elenco dei post-FX validi nello script era fermo a 10 valori su 18 — non avrebbe mai potuto accorgersi dei 12 mai usati sopra.

## [0.75.2-beta] — 2026-10-15

### Fixed
- **"Torna al vivo"**: il pulsante nel pannello Audio tornava a mostrare l'ingresso in diretta solo nell'etichetta — in realtà si limitava a fermare l'ascolto, lasciando l'utente a premere "Avvia audio" a parte. Ora riprende davvero l'ascolto dal device selezionato.
- **Salvataggi non verificati**: due punti del codice (importazione scalette, salvataggio uscite) mostravano "salvato" senza controllare se la scrittura su disco fosse davvero riuscita — stesso tipo di difetto gia' corretto altrove a settembre, ripresentatosi in codice nuovo. Aggiunto un helper `saveAndToast()` condiviso per chiudere il buco alla radice.
- **Poll a intervallo fisso**: i controlli periodici di stato audio (ogni 1s/10s/500ms) giravano anche a finestra di controllo minimizzata o in background. Ora si fermano quando la finestra non e' visibile e ripartono al suo ritorno; il poll del telecomando da telefono resta volutamente sempre attivo.
- **Hexagons**: il riempimento a pallini mostrava striature diagonali da interferenza in alcune celle — sostituita la formula (prodotto di due onde) con una SDF di pallini isolati, che non puo' produrre quell'artefatto.
- **Tooltip su "Tetto"**: ultimo dei tre termini gergali segnalati senza spiegazione sul controllo stesso.

### Changed
- **Pattern "chip"**: `pm-chip`, `seq-chip` e `output-chip` condividono ora una base CSS unica invece di ridefinire la stessa forma (pillola etichettata) tre volte.

### Tooling
- `check:glsl` valida ora anche i file `.vert` (prima solo `.frag`) — ha scoperto due vertex shader mai validati automaticamente (`galaxy.vert`, `swarm.vert`) oltre a `mesh.vert`.

## [0.75.1-beta] — 2026-10-14

### Fixed
- **Pipes**: la prima versione renderizzava un groviglio di palloncini invece di tubi — il giunto sferico era 1.6x il raggio del tubo, troppo grande. Il parametro `density` ridimensionava anche il lato della cella del reticolo, quindi un LFO su `density` ri-hashava l'orientamento di ogni cella in blocco (l'intero labirinto "bolliva" ad ogni variazione continua); ora `density` sceglie solo se una cella è piena o vuota, lasciando fisso il reticolo. Il passo della marcia non era limitato: una cella con geometria solo locale può restituire una distanza maggiore di quella reale verso il tubo del vicino, e lo step poteva saltare dritto attraverso una parete sottile (si vedeva come un pulviscolo scuro sullo sfondo) — ora il passo è limitato a una costante (come già fanno truss/reactor), non più proporzionale alla distanza stimata.

## [0.75.0-beta] — 2026-10-14

### Added
- **Pipes**: nuovo effetto raymarch ispirato al classico screensaver "3D Pipes" — tubature a gomito in un reticolo 3D (domain repeat per cella, nessun percorso memorizzato), camera che vola dentro il labirinto, banda di luce che scorre lungo i tubi a tempo col beat. Una cella su ~14 nasconde una valvola panciuta al posto del giunto, l'omaggio alla teiera dello screensaver originale. Catalogo portato a 86 effetti.

## [0.74.0-beta] — 2026-10-08

### Added
- **✨ Magic Mapping**: i due pulsanti "Auto" (mapping consigliato) e "⚡ Collega all'audio" (euristica smart map) diventano un solo pulsante — applica il preset dedicato dove esiste per l'effetto e l'euristica sull'uso del parametro per tutto il resto, invece di far scegliere all'utente quale lanciare.

### Fixed
- **Scale di rendering globale**: `perfScale` e' condiviso da tutti gli effetti; un effetto pesante lo schiantava e il recupero lento (fino a un minuto) lasciava l'effetto successivo — anche uno leggero come Maschere o Android — bloccato a bassa risoluzione per gran parte del suo turno. Ora ogni cambio effetto riparte vicino alla risoluzione piena; il rilevatore di sovraccarico la riabbassa in pochi frame se serve ancora.
- **Reactor/Hypercube/Datacenter/Maschere**: costo per-pixel ridotto nei punti piu' pesanti — shock del reattore e bagliore dei nodi dell'hypercube non piu' ricalcolati ad ogni passo della marcia, shading della riflessione a pavimento di Datacenter senza il pattern LED, sfondo di Maschere saltato quando comunque invisibile dietro la lanterna.
- **Mapping consigliato fuori range**: `turbine.blades` e `reactor.rings` avevano un valore iniziale (1) fuori dal range del parametro (3-8), bloccava `check:mappings`.

## [0.73.0-beta] — 2026-10-07

### Added
- **8 nuovi effetti raymarch**, stesso registro cinematico del batch "render spettacolari" (stanza nera, bianco/rosso/acciaio, strobo al picco), fatti via subagent paralleli:
  - **Vaultdoor**: portellone blindato raymarch, iride a diaframma con foro reale nell'SDF — scatta aperta sul kick rivelando il bagliore dietro, poi si richiude; cuciture degli anelli in cascata sincronizzate al beat.
  - **Pistons**: corridoio di presse idrauliche raymarch, onda sfasata lungo la fila a tempo col beat — scintilla al piede del pistone sul kick, nebbia bassa e luci di emergenza indipendenti.
  - **Datacenter**: corridoio infinito di server rack in prospettiva centrale, soffitto con canaline e tubi fluorescenti sempre accesi, pavimento a specchio sporco. LED bianco/verde freddo che lampeggiano per rack/riga; sul kick un'onda rossa corre lungo la fila con un beacon lampeggiante al soffitto.
  - **Chainfence**: tunnel di rete metallica che ruota lentamente, fasci di torcia che lo attraversano a sprazzi con polvere in sospensione; sul kick i fasci si intensificano e se ne accende uno nuovo.
  - **Truss**: traliccio da palco raymarch visto da sotto, fari PAR/moving-head con coni volumetrici; sul kick flashano bianco/rosso (insieme o in chase).
  - **Hypercube**: tesseratto wireframe raymarch (cubo dentro cubo), rotazione multi-asse per l'illusione 4D, spigoli con bagliore volumetrico, nodi che pulsano sul beat.
  - **Turbine**: pala di rotore raymarch in un hangar buio; lo strobo sul kick congela un fotogramma delle pale, nel resto del tempo resta una sagoma scura con blur circolare.
  - **Reactor**: camera lungo l'asse di uno shaft reattore raymarch, anelli concentrici e condotti radiali pulsano di luce; sul kick un'onda d'urto luminosa nasce al centro e corre verso l'esterno.
  - Catalogo portato da 77 a 85 effetti.

## [0.72.0-beta] — 2026-10-07

### Added
- **Deck video: supporto HAP (Hap1/Hap5)**: il formato dei pacchetti VJ professionali (Resolume, TouchDesigner, Millumin) ora si riproduce senza conversione — bypassa `<video>`, decodifica i blocchi DXT1/DXT5 (con decode-instructions multi-chunk, Snappy via `snappyjs`) e li carica direttamente in GPU con `compressedTexImage2D`, zero decode CPU. Il fourcc viene letto dal file (non dall'estensione): `.mov` H.264 e `.mov` HAP convivono nello stesso deck. Demux via `mp4box`, Range request per frame (nessun file intero in RAM). Le altre varianti HAP (HapY/HapM/HapA/Hap7/HapH) e ProRes restano non supportate, con errore esplicito invece di un frame nero o corrotto. Richiede `WEBGL_compressed_texture_s3tc` sulla GPU (errore chiaro se assente). `check:hap` (decoder puro, fixture costruite a mano: sezione raw, Snappy, decode-instructions multi-chunk, varianti fuori scope, type byte corrotto).

## [0.71.1-beta] — 2026-10-07

### Fixed
- **Sezione Media**: lo slider di scala delle immagini/video/sequenze/testo deformava le sorgenti non quadrate (uOverlayScale uguale su entrambi gli assi, ignorando l'aspect ratio reale e quello dello schermo). Ora la larghezza segue l'aspect ratio della sorgente. (`659f516`)
- **imgbeat**: il picker immagini accettava solo i formati nativi Chromium; ora converte HEIC/TIFF/PSD/RAW con `sips` su macOS come il resto della libreria. (`bb9de0a`)

## [0.71.0-beta] — 2026-10-06

### Added
- **Maschere** (`faces`): lanterna di volti di porcellana fusi attorno a un asse, su un pavimento di lamelle radiali di rame e una parete di teste di vetro con occhi incandescenti (raymarch con ripetizione polare). Kick = la struttura pulsa e le lamelle si illuminano a onda dal mozzo; parametri `faces`, `spin`, `glow`.
- **Presenza proiettore**: macro 0–1 (pannello Camera, telefono, OSC `/djg/presence`) che alza i dettagli scuri, la saturazione e il bloom morbido sulle alte luci, con tetto a 0.96, per fumo e luci di sala. A 0 l'output e' identico. `check:presence`.
- **GIF export**: pulsante «GIF» accanto alla registrazione WebM; 3/5/8 secondi o loop a N battute esatte, larghezza 320/480/640. Encoder in TypeScript puro, senza dipendenze. `check:gif` (round-trip col decoder dell'app).
- **Plugin dichiarativi**: cartelle in `~/.djtographikz/plugins/` con `plugin.json` che portano shader ISF, palette, look, scalette e mapping, mai codice. Manifest validato (path traversal, symlink, id duplicati, dimensioni). Tab «Plugin» in Preset & Scalette, `docs/PLUGINS.md`, esempio in `docs/plugin-example/`. `check:plugins`.
- **Gamepad**: pulsanti e assi di un controller assegnabili con learn agli stessi comandi del MIDI (tap = latch, hold = momentaneo), sezione «Gamepad» nel pannello MIDI. `check:gamepad`.
- **Installer dmg con grafica**: sfondo con titolo e freccia, icone posizionate, titolo del volume (`scripts/make-dmg-background.py`).
- `check:glsl`: compila tutti gli shader con glslang come fa three su WebGL2 (serve `brew install glslang`, altrimenti salta).

### Changed
- **Effetti rifatti su feedback**: `downpour` (Rain: 5 strati di pioggia, lampioni, suolo bagnato, ripple), `snowride` (Snow: discesa stilizzata con pista, abeti, porte da slalom), `ps2towers` (torri di vetro sul blu notte, come lo schermo di avvio), `static` (curvatura CRT, barre SMPTE, volto fantasma, glitch a blocchi), `cage` (reattivita' su kick, medi e alti; raymarch a 64 step), `warehouse` (Bunker: lampade, neon e fasci, piu' contrastato), `android` (forme organiche, normali lisce), `hexagons` (mai scuro in silenzio).
- **Pannello effetti**: tab Effetti/Post FX/Colori sempre visibili in cima mentre si scorre, e nel Pro il pannello passa sotto il Look Bank con griglia a piu' colonne e parametri in una colonna a lato (sotto 1100 px torna nella sidebar). Il Look Bank mostra le due righe da 8 slot.
- **Scalette live** rigenerate con i nuovi effetti (galaxy, cathedral, chrome, crystals, mandelbulb, storm, ribbons, beamfield, android, monolith, mesh) e i post Cinema per fase; l'Anyma pesa soprattutto nel Live 3.
- **Audio piu' robusto**: se l'id del dispositivo sparisce il riavvio riprova con la scheda esterna; il pannello mostra il dispositivo realmente attivo e propone «Usa <scheda>» se si ascolta quello integrato; backoff con log meno rumoroso. Le schede integrate di Windows (Realtek) e le cuffie Bluetooth non vengono piu' scambiate per schede esterne. `check:audiorecovery`.
- Slider INTENS., MASTER e del deck con traccia riempita.

### Fixed
- `camera.frag` non compilava (`c` dichiarata due volte): con la camera o l'Impatto attivi il passaggio falliva e lo schermo andava nero.
- Lo slider «Spessore linee» non aveva effetto sulle `scanlines` (la uniform era sul materiale `filmgrain`).
- Audio: due `start()` sovrapposti lasciavano due `AudioContext`; uno Stop premuto durante l'avvio o un retry veniva annullato; un permesso microfono negato veniva ritentato all'infinito.

## [0.70.0-beta] — 2026-10-06

### Added
- **Immagine a tempo** (`imgbeat`): fino a 8 immagini tue (logo, flyer, foto) che entrano a scatti a ritmo di musica e si alternano a uno sfondo generativo. Ritmo (ogni beat, 2 beat, battuta, 3-3-2, solo kick) e 7 stili (pulso, negativo, duotone, glitch a fette, specchio, tunnel, strobo). Senza immagini mostra un glifo procedurale.
- **Spessore linee**: controllo globale (pannello Camera, telefono, OSC `/djg/lineboost`) che ispessisce le linee di 21 effetti e dei post `outline` e `scanlines`, con un minimo in pixel e alone, per restare leggibili su proiettore con luci e fumo. `check:lineboost`.

### Changed
- **UI di controllo rifatta**: slider a tutta larghezza con traccia riempita, cursore da 18 px e area da 28 px; preview piccola con il rapporto d'aspetto dell'uscita (letterbox, prima veniva stirata); Look Bank sotto la preview, in tutte le modalita'; sidebar piu' larghe; font minimi 11-13 px; bottoni da 28 px; focus, scrollbar e toggle piu' visibili; griglia effetti a 2 colonne con categorie comprimibili; barra superiore responsiva con BPM sempre visibile, BLACK e PANIC distinguibili; Live con controlli grandi; messaggi d'errore audio con istruzioni e «Riprova». La finestra di controllo si apre quasi a schermo intero.
- **Test headless**: sotto self-test le finestre sono trasparenti, click-through e senza focus (`DJG_VISIBLE=1` per vederle). Sweep: tempo massimo 20 minuti.

### Fixed
- `galaxy` (590k punti) quasi nera in silenzio: l'hash dell'indice in float32 collassava la nuvola a circa 10k stelle. `storm`: ora un fulmine ogni ~2 s anche senza bassi.
- `strobegrid` e `outline` non vanno piu' a nero in silenzio.

## [0.69.0-beta] — 2026-10-06

### Changed
- **Piu' cazzima su 19 effetti non aggiornati di recente**, ognuno riscritto da un agente e controllato da un secondo agente indipendente: mandala, sacred, tunnel, moire, voronoi, neonpoly, orbits, pulsecity, caustics, quasicrystal, reaction, truchet, pulsar, particles, dna, terrain, grid, cracks, spaceghost. Piu' livelli e profondita', aloni per il bloom, kick come evento fisico (onde d'urto, flash, zoom), tone-map morbido e fondo sempre vivo. Id, parametri e uniform invariati: preset e scalette salvate restano validi.
- `check-sweep.py`: tempo massimo portato a 20 minuti (lo sweep ora ha oltre 150 misure).

### Fixed
- `caustics`: usava `uBassHit` e `uBeatClock` senza dichiararle (errore di compilazione), e il nucleo caldo spingeva troppi pixel oltre 0.95.
- `spaceghost`: il vignette diventava negativo sugli schermi molto larghi (striscia LED, ultrawide) e restava solo il pavimento scuro.

### Added
- Test headless: sotto `DJG_SELFTEST` le finestre sono trasparenti, click-through e senza focus (`DJG_VISIBLE=1` per vederle).

## [0.68.0-beta] — 2026-10-05

### Added
- **Stile Anyma**: effetto `android` (busto umanoide cromato procedurale con pannelli biomeccanici, visiera luminosa, dissolvenza in particelle sul kick), effetto `monolith` (portale monumentale con fessura di luce, nebbia volumetrica, pavimento a specchio), look `hologram` e `dissolve` per `mesh` (caricando un modello umanoide ottieni lo stesso stile), Look di fabbrica "Anyma" (si semina solo a Look Bank vuoto) e palette dedicata nell'Auto VJ.

## [0.67.0-beta] — 2026-10-05

### Added
- **Mesh 3D**: effetto `mesh` che carica modelli GLB/GLTF, OBJ, STL, PLY, FBX (dialog dal pannello parametri o dalla libreria Media). Tre look (filo neon, punti, metallo con riflessi), kick = esplosione dei vertici, bassi = scala, alti = scintillio. Senza modello mostra un toro-nodo procedurale. Il modello viaggia nello snapshot, la finestra output lo rilegge. I `.gltf` funzionano solo con buffer incorporati.
- **Sequenze di immagini**: cartella di frame numerati (PNG, JPG, WebP, AVIF; EXR/DPX/TIFF convertiti in PNG a 8 bit con `sips` su macOS) come overlay animato (fps o loop da 1–32 battute) e come clip del Deck B agganciata al BPM. Finestra scorrevole con tetto di RAM per le sequenze 4K. `check:sequenza`.
- **4 effetti**: `mandelbulb` (frattale 3D con dive ciclico), `storm` (fulmini ramificati su cielo di nuvole), `ribbons` (nastri tipo aurora), `beamfield` (rig laser da palco nella nebbia). Inseriti nelle scene dell'Auto VJ.

## [0.66.0-beta] — 2026-10-05

### Added
- **4 effetti 3D**: `galaxy` (590k particelle GPU a bracci di spirale, onda d'urto sul kick), `cathedral` (navata gotica raymarched con god rays veri), `chrome` (goccia di mercurio liquido con riflessi e iridescenza), `crystals` (tunnel di cristalli con rifrazione e dispersione). Inseriti nelle scene dell'Auto VJ.
- **5 post cinema** (categoria Cinema): `anamorphic` (streak orizzontale), `halation`, `godrays`, `cinegrade` (curva S, split-toning dalla palette, vignette), `tiltshift` (bokeh). Tre catene pronte C1–C3 per le scalette.
- **Strato Impatto** (pannello sotto Camera): shake sul kick, punch-zoom elastico sul beat, flash su colpi alti e sul drop, risposta per banda (bassi shake/zoom, medi distorsione, alti chromatic/scintillio), inseguitore d'energia per fase. Logica pura in `src/engine/impact.ts`, `check:reactivity`.

### Fixed
- `camera.frag`: `mirrorFold` ribaltava l'immagine di 180 gradi (mancava `1.0 -`).

## [0.65.0-beta] — 2026-10-05

### Added
- **Molti piu' formati nel pannello Media**: immagini PNG, APNG, JPEG, GIF, WebP, AVIF, SVG, BMP, ICO; su macOS anche HEIC/HEIF, TIFF, PSD, JPEG 2000, TGA, ICNS e RAW (DNG, CR2, NEF, ARW), convertiti in PNG all'import con `sips`. Video mp4, m4v, mov, webm, mkv, ogv, 3gp. Un solo elenco in `src/shared/mediaFormats.ts` per dialoghi, libreria e protocollo `djg-media`.

## [0.64.2-beta] — 2026-10-05

### Fixed
- **Audio fermo dopo lo scollegamento della scheda**: se l'id del dispositivo salvato spariva (scheda ricollegata, id nuovo), il riavvio automatico riprovava all'infinito con `OverconstrainedError`. Ora `AudioAnalyzer` ricade sull'ingresso predefinito e dimentica l'id; il pannello poi riporta la scheda esterna.

## [0.64.1-beta] — 2026-10-02

### Fixed
- **L'audio arrivava dal microfono invece che dalla scheda esterna della console**: l'app sceglieva il primo dispositivo della lista, cioe' il predefinito di sistema (il microfono del portatile), e all'avvio ripartiva dal dispositivo salvato, che dopo le prove era il microfono. Ora la scheda esterna ha la precedenza sul microfono integrato (all'avvio, nell'onboarding, e quando la scheda viene collegata ad app aperta, anche mentre l'audio gira); una scelta salvata che non c'e' piu' ricade sul migliore disponibile. `check:audiodevice`

## [0.64.0-beta] — 2026-10-02

### Changed
- **Scalette dei live piu' pesanti**: 100 passi da 30-60 secondi per live (80 minuti), piu' picchi, catene di post pesanti per fase (`livePostSets.ts`, misurate anche da `check:sweep`), velocita' e reattivita' alzate nei picchi, 36 effetti, palette ogni due passi
- **Sette effetti potenziati** (erano "tristini"), ognuno riscritto a piu' livelli, con parametri invariati: **Impact** (onde d'urto spesse con fronte luminoso e scintille), **Flash** (raggi di luce e griglia di led, resta scuro tra i colpi), **Spiral** (piu' strati di spirali con parallasse e inversione ogni 4 battute), **Static** (segnale perso con immagine fantasma sul kick, aberrazione cromatica, colori dalle palette), **Rain** (tempesta su una citta' con riflessi, pioggia su 4 profondita', raffiche a battuta, cerchi sul kick), **Pump** (anelli e geometrie in controtempo) e **Roll** (corsie in prospettiva con blocchi di luce sull'offbeat). Mai bianco o nero, reattivi all'audio, a posto su striscia LED e verticale

## [0.63.0-beta] — 2026-10-02

**Il telefono conduce la serata.** Senza tag.

### Added
- **Scalette in qualsiasi modalita'** (Live e Pro): lo stato di riproduzione vive in un hook a livello App (`useSequencePlayer`), il pannello Scalette e' solo l'editor
- **Telefono**: PANIC sempre visibile; modo BPM (auto/tap/manuale), meta'/doppio/±1; palette avanti/indietro e ciclo palette (a tempo o a secondi); Auto VJ con scena utente (SCENA, SOLO LE MIE), fase e conteggio scene; video deck (effetto/video, clip); overlay gia' caricati on/off e opacita'
- **OSC**: `/djg/panic`, `/djg/bpm/half|double|set`, `/djg/palette/next|prev`, `/djg/cycle`
- **Validazione dei comandi esterni** (`phoneCmd.ts`) per telefono, OSC e MIDI: numeri clampati, NaN e id ignoti scartati (prima un master NaN dal telefono poteva dare proiettore nero); `check:phone`

### Fixed
- **Pannello sinistro che usciva dal riquadro** (modalita' Pro): la riga "Silenzio dopo N s", l'intestazione Parametri (al cambio / Auto / Collega all'audio) e la riga delle transizioni ora vanno a capo

### Noto
- Resta sul computer cio' che richiede file o hardware: caricare immagini/GIF/video, editor di scalette e shader, import ISF/Shadertoy, MIDI learn, DMX, uscite, audio device. Non provato con un telefono vero

## [0.62.0-beta] — 2026-10-02

### Added
- **Scalette dal telefono**: tab LIVE > Scalette. Elenco, avvio, passo corrente (N/TOT e nome), AVANTI / INDIETRO a bottoni grandi, STOP a doppio tocco; comandi OSC `/djg/seq/next|prev|stop|start/N`. Anti doppio avvio e indici validati. Per ora solo con il pannello Scalette montato (modalita' Pro)

### Fixed
- **Colori diversi tra anteprima e output**: lo snapshot di stato mandava i colori a meta' lerp invece della palette di destinazione, quindi dopo un cambio palette (preset, ciclo, Auto VJ) l'output restava sulla palette vecchia fino al prossimo evento. Ora manda la destinazione; `check:colorsync`

## [0.61.2-beta] — 2026-10-02

### Changed
- **Radar rimosso** dall'app, dall'Auto VJ (scene e famiglie) e dal mapping consigliato: 64 effetti. I preset salvati che lo citano restano caricabili. Scalette dei live rigenerate senza Radar

## [0.61.1-beta] — 2026-10-02

### Changed
- **Counter (sevenseg) rimosso** dall'app, dall'Auto VJ (scene e famiglie) e dal mapping consigliato: 65 effetti. Gabber riprende una scena di build con Blinds. I preset salvati che lo citano restano caricabili: l'engine ignora l'id
- **Scalette dei live**: transizioni varie e ben visibili (wipe, radiale, dissolve) invece di quasi tutte dissolvenze; senza Counter

## [0.61.0-beta] — 2026-10-02

**Tre scalette per i live: 4 ore in tutto.** Senza tag.

### Added
- `docs/scalette/live-4h.json`: tre scalette da ~80 minuti (Hard Tekno, Bounce Techno, Techno), da importare da Scalette > Importa. 49 passi a tempo ciascuna, composti con le scene dell'Auto VJ del genere: apertura calma, tre ondate build > groove > picco > pausa, chiusura. Mai lo stesso effetto ne' la stessa famiglia due volte di fila, palette che cambia ogni quattro passi, transizioni dissolve/radiale sui picchi
- `scripts/gen-scalette.mjs`: rigenera il file (durate, genere e arco sono in testa allo script)

### Noto
- Il tempo scorre da solo e non segue la musica: se un brano si allunga, `N` / `Shift+N` avanza o torna indietro di un passo. Senza CDJ il cambio brano non e' esatto, per questo i passi sono a tempo

## [0.60.0-beta] — 2026-10-02

**Niente schermo bianco o nero, e una revisione di tutti gli effetti.** Sweep in-app, pavimenti di luce, quattro riscritture chieste a voce, mapping consigliato per ogni effetto. Senza tag.

### Added
- **Space Ghost** (Organici): nebulosa frattale raymarch scritta da zero (kali-fold, parametri Pieghe/Bagliore/Deriva)
- **Mapping consigliato** per ognuno dei 66 effetti (`recommendedMappings.ts`): applicato al cambio effetto se non ci sono mapping tuoi, pulsante "Auto" con annulla, impostazione on/off; `check:mappings`
- **`check:sweep`**: percorre in-app tutti gli effetti, ogni post e ogni set di post dell'Auto VJ, con tre sonde per misura sul frame dell'output; segnala BIANCO, NERO, PIATTO; `--audio` con un 128 BPM sintetico

### Changed
- **Vortex riscritto** (era rotto: cucitura radiale con `arms` non interi, scatto di 90 gradi ogni quattro battiti): spirale logaritmica, foro nero al centro, calcio che tira verso l'interno
- **Spiral riscritta**: tunnel a spirale logaritmica con bracci sottili antialias, direzione senza salti; `twist` minimo 3
- **Tribal e' ora un occhio stile Sharingan**: pupilla, iride, tomoe orbitanti, contrazione sul calcio
- **Counter (sevenseg) riscritto**: segmenti a 45°, cifre grandi, bagliore, scorrimento sui colpi di hat
- Revisione di tutti gli effetti, Geometrici compresi (kaleidoscope non va piu' al bianco, rings e hexagons con pavimento di luce): orologi del basso senza teletrasporto a t grande, vignette in unita' del quadro (striscia LED e verticale), niente guadagni che portano al bianco, antialiasing, valori che crescono senza limite avvolti. Reaction: range feed/kill ristretti alla zona viva
- Pavimento di luce in silenzio su undici effetti, static e starfield; Outline non e' piu' nero a amount 1

### Noto
- Radar, particles e stringart sulla striscia LED restano scuri in silenzio ma con struttura visibile. Sweep e anteprime usano audio sintetico: non ancora provato con musica vera in sala

## [0.59.0-beta] — 2026-10-02

**F1–F6: la manipolazione del frame che mancava** (dallo studio sui preset altrui). Due branch in parallelo. Senza tag.

### Added
- **Feedback warp** (F1): il frame precedente campionato zoomato (1.003–1.02 per frame, piu' basso e beat), ruotato (0.11–0.3°), traslato in orbita lenta, con decay 0.80–0.97 e curl noise, tutto derivato dall'amount; sotto 0.25 e' la scia di prima, a 1 e' MilkDrop. I post non hanno sotto-parametri: l'amount e' la manopola
- **RGB Delay** (F6, Luce & Colore): rosso dal frame corrente, verde e blu da un ring di tre target a meta' risoluzione, ritardo 1–8 frame dall'amount; all'accensione i tre slot si riempiono col frame corrente, niente flash di scene vecchie
- **Displace** (F2, Distorsione): onde morbide a amount basso, value-noise a due assi sopra 0.8, ampiezza = amount × (0.5 + basso) × 6 % del frame, bordi ripiegati
- **Frame Glitch** (F3, riga "Frame"): block shift su 24 righe a 15 fps, tear sopra una linea mobile, color bleed proporzionale, righe tenute solo sui colpi alti; identita' esatta ad amount 0 senza colpi
- **Outline** (F4, "Frame"): Sobel sul frame, contorni nel colore 1 con glow sul beat, originale × (1 − amount)
- **Mirror esteso** (F5): l'amount sceglie il modo a scaglioni — (0.8,1] orizzontale (default, com'era), (0.6,0.8] verticale, (0.4,0.6] quad, (0.2,0.4] kaleido 6, [0,0.2] kaleido 8 — tramite `uLevel`, l'amount grezzo senza la macro Intensita', cosi' il fader non cambia modo
- I quattro post nuovi sono nelle liste del MIDI learn (`wet:<id>`) e dei post del telefono

### Noto
- Mirror non ha piu' il mix parziale: sotto 0.01 viene saltato, sopra e' pieno nel modo scelto. Frame Glitch ad amount 1 su un colpo alto forte e' molto aggressivo: e' un picco, si dosa. Nessuno dei sei e' ancora nei `postSets` delle scene Auto VJ: prima una serata a mano

## [0.58.1-beta] — 2026-10-02

**Bounce e' techno.** La 0.58.0 l'aveva letta come Melbourne bounce: coriandoli e palette da festa. Corretto prima della serata; questo e' il tag che va in sala.

### Changed
- Genere **Bounce Techno**: groove rotolante e scuro, basso che pompa sull'offbeat. Scene riscritte: pausa eclipse/bunker/radar/smoke/static, salita eclipse/pump/blinds/impact, groove **Roll**, **Pump**, Balls, tunnel, spiral, tribal, chevrons, cage, rings, cracks, barcode, lattice, city; picco flash, impact, strobo, lasers, shatter, vortex, glitch, pump a tutta, neon. Palette mono / sangue / acciaio / ambra, crossfade 0.25 s, 145 BPM
- **Roll** al posto di Confetti (rimosso): corsie di blocchi grigi che rotolano una contro l'altra, ogni blocco gonfia sull'offbeat e si ritira sul kick (il sidechain al contrario), una corsia d'accento scende di una corsia per battuta, un blocco caldo per corsia cambia ogni 4 battute. Grigio su nero, un colore solo di palette
- Balls nel groove va con la grana, non col bloom: palle bianche su nero, non neon

## [0.58.0-beta] — 2026-10-02

**Bounce, per la serata di stasera.** Tag di release: comprende 0.57 e 0.58.

### Added
- Categoria **Bounce** con tre effetti: **Balls** (fino a 8 palle, una parabola per beat sul beat clock sfalsata per palla, squash a terra e stretch in aria, ombra e pavimento che lampeggia sul kick), **Pump** (quadrati arrotondati annidati con l'inviluppo sidechain: si abbassano sul beat e gonfiano sull'offbeat, dove la bounce ha il basso), **Confetti** (cannone ogni due battute, pezzi con velocita' e rotazione proprie, gravita' misurata in battute cosi' l'arco e' uguale a ogni tempo, due spari in aria insieme). Tre parametri ciascuno
- Genere Auto VJ **Bounce**: 32 scene nelle quattro fasi (pausa caustics/orbits/fluid/eclipse/radar, salita eclipse/spiral/blinds/pump, groove palle/pump/kaleido/neon/hex/rings/truchet/meta/chevron/cage/tribal/city, picco confetti/impact/strobe/lasers/tunnel/shatter/vortex/stars/flash), palette Neon/Cyber/Fuoco/Aurora/Vapore, frase 8 battute, dissolvenza 0.3 s, 140 BPM

## [0.57.0-beta] — 2026-10-01

**La playlist completa: scalette con grafica per passo, che avanzano al cambio canzone.** Due branch in parallelo (`feat/scaletta-grafica`, `feat/track-change`), interfaccia fissata prima: `Engine.onTrackChange`.

### Added
- **Scalette con grafica.** Ogni passo porta `overlays`: immagini, GIF e testi dalla libreria media, da file (copiato in libreria, il passo punta al percorso) o digitati, con opacita'/scala/posizione/gifSync ("usa come e' ora" se quell'overlay e' gia' a schermo). Il player, all'ingresso del passo, toglie tutte le grafiche di scaletta (id `seq:*`) e mette quelle del passo; gli overlay dell'utente non si toccano; Stop pulisce. Pulsante **Prova** per passo. Modi: Secondi, Beat, **Canzone** (un passo per traccia), **Manuale** (Succ/Prec, tasti `N` / `Shift+N`). `sequencePlayer.ts` puro; `readLibraryImage` estratto da `OverlayPanel` (era duplicato); `check:sequences` esteso
- **Rilevatore di cambio canzone** (`TrackChange.ts`, puro). Da Pro DJ Link: `prolink:track` quando cambia l'id rekordbox del lettore seguito (master, o il primo sentito battere). Dall'audio senza CDJ: tempo che si sposta di piu' dell'1,5 % e resta 20 s dopo essere stato stabile 30 s (salti di ottava ignorati), tonalita' con confidenza ≥ 0,5 che cambia e resta 20 s, pausa di almeno 20 s seguita dal drop; cooldown 60 s, e dopo un evento Pro DJ Link l'audio tace 30 s. `Engine.onTrackChange(fn)`, `getLastTrackChange()`; pannello Audio: "Ultimo cambio canzone: N min fa (motivo)". `check:trackchange` 11 controlli; `check-phases` stampa i cambi trovati e accetta `--keyHoldMs` ecc.
- Taratura sul mix hard tekno di 15 minuti: con le soglie da 8/10 s uscivano 8 eventi (tre erano lo stimatore di tempo che oscillava fra due lag); a 20 s ne restano 5, uno ogni 3 minuti, e i tre drop dopo pausa lunga (1:38, 7:23, 14:29) ci sono tutti. Su tekno a tempo fisso il segnale affidabile e' la pausa + drop

### Changed
- L'Auto VJ segue la fase (pausa/salita/groove/picco) anche da spento, cosi' il rilevatore ha il drop con la Scaletta al posto dell'Auto VJ; scene e palette si muovono solo da acceso

### Noto
- Le immagini di passo sono riferite per percorso nella libreria locale: una scaletta portata su un'altra macchina perde le immagini, non i testi. Il primo id Pro DJ Link visto ad app aperta a set in corso conta come cambio. Il cooldown non ha priorita': un evento tonalita' puo' assorbire un drop vero pochi secondi dopo

## [0.56.0-beta] — 2026-10-01

**Q4 — loop video come sorgente di deck.** Chiude la sezione 4 del TODO. Ultima versione prima del tag di fine giornata.

### Added
- **Deck B come playlist di clip video.** Pill "Effetto / Video" nella deck-bar; ＋ sceglie mp4 (H.264), webm, mov-H.264; ogni clip entra con BPM nativo = BPM che suona ora (rate 1), correggibile per clip; `playbackRate` = BPM live / BPM nativo (clamp 0.0625–16, i limiti di Chromium); cambio clip sul giro di battuta ogni N battute (1–16, default 4), loop. `src/engine/videoDeck.ts` e' la logica pura (`playbackRate`, `barWrapped`, `onBar`, `clipTime` dal solo `beatClock` cosi' le due finestre concordano); nell'Engine un `<video>` + `VideoTexture` per finestra, la texture viene blittata in `rtDeckB` e blend/maschere restano com'erano: nessun pass in piu'. Playlist in `stateSnapshot()`, l'uscita carica la stessa clip e fa seek a `clipTime()`; deriva di qualche frame fra controllo e proiettore, riallineo automatico sopra 0.25 s. `yarn check:videodeck`
- Limiti dichiarati: solo i formati che Chromium decodifica (niente HAP/ProRes dei pack VJ: `ffmpeg -c:v libx264` a monte); al cambio clip 100–300 ms con l'ultimo frame fermo; la clip viene stirata all'aspetto del deck

## [0.55.0-beta] — 2026-10-01

**I3 — Pro DJ Link** (solo Pioneer; StagelinQ Denon rimandato). Senza tag: esce con la release di fine giornata.

### Added
- Modalita' BPM **Pro DJ Link**: tempo, battito nella battuta e lettore master dai CDJ Pioneer sulla rete del booth, esatti come il MIDI clock. `src/main/prodjlink-packets.ts` (parser puro: beat 0x28, keep-alive 0x06, status 0x0a, ogni offset commentato con la fonte Beat Link / dysentery), `src/main/prodjlink.ts` (tre socket UDP 50000–50002 aperti **solo** quando il modo e' scelto, keep-alive come lettore virtuale #7 che sale fino a 15 se il numero e' occupato: i numeri 1–6 dei lettori veri non si toccano mai; inoltra `prolink:beat` e `prolink:devices`), `ProDjLinkClock.ts` (puro, modellato su `MidiClock`: segue il master, senza flag il primo lettore sentito finche' non tace 2,5 s; scarta BPM fuori 40–300). `AudioAnalyzer`: `applyMidiClock` generalizzato in `applyClock`. Pannello Audio: pill "Pro DJ Link" e stato (agganciato a / lettori in rete / nessun lettore visto). `prolink-connect` scartato: trascina `better-sqlite3` nativo e Sentry; zero dipendenze
- `yarn check:prodjlink`: 15 controlli su fixture esadecimali del parser e sul clock

### Noto
- **Mai provato su un CDJ vero**: le fixture sono costruite dagli offset documentati, non catture. Il primo test si fa guardando i log `[ProDJLink]`. Se i lettori ignorano il nostro annuncio il flag master non arriva e il clock segue il primo deck sentito. Titolo del brano non disponibile (serve la sessione dbserver TCP)

## [0.54.0-beta] — 2026-10-01

**Cinque voci del TODO in parallelo** (P3, I7, I2, I4, Q3), ognuna sul suo branch, integrate in `feat/integrazione-2026-10-01`. Prima versione senza tag: la release esce a fine giornata.

### Added
- **P3 — Soundcheck a un tasto.** Pulsante nella barra in alto: in 6–7 s una lista verde/gialla/rossa di ingresso audio (≥3 s di segnale su 6), finestra di output che disegna davvero (sonda `output:probe`: 1 s di frame + luma di un frame ridotto, le stesse soglie di `check-output.py`: nera < 0.008, uniforme std < 0.01), fps alla risoluzione scelta per entrambe le finestre (≥50 ok, ≥30 attenzione), pacchetto ArtNet (`dmx:probe`, un ArtPoll: prova rete e socket senza far lampeggiare i fari), URL del telefono, spazio disco (`disk:free`, soglia 2 GB). Logica pura in `soundcheck.ts`, `yarn check:soundcheck`
- **I7 — Keystone per uscita.** Ogni finestra di uscita ha i suoi 4 angoli in `outputs.ts`; il pannello Mapping ha il selettore "Uscita" quando ce n'e' piu' di una e "Azzera" agisce sulla scelta; i profili dei posti li salvano con le uscite. Il keystone globale delle versioni precedenti migra una volta sola come mapping dell'uscita 1, cosi' la taratura della serata prima non si perde; lo snapshot non porta piu' `keystone`, viaggia con `output:slice`. `check:outputs` 10, `check:venues` 6
- **I2 — Uscita per OBS / secondo PC.** La pagina di output e' servita dal server del remote su `/output?token=…` e riceve lo stesso stato+audio della finestra Electron via **SSE** (`/events`; spettro in base64, codec puro in `src/shared/obsWire.ts`); `output-main.ts` ha un adattatore di trasporto (`window.api` oppure `EventSource`) sugli stessi canali: una pipeline. Il browser che si collega a serata iniziata riceve lo stesso handshake della finestra (`replayShow`). Indirizzo con pulsante Copia nel pannello Remote; "Nuovo codice" lo rigenera e scollega i browser. Limiti: secondo render, overlay video da file e webcam non arrivano nel browser, risoluzione replayata solo alla connessione. `yarn check:obs`
- **I4 — Reel automatico.** Gli ultimi 15–30 s della preview, ritagliati 9:16, in WebM pronti da postare: tasto `V`, chip "Reel" in toolbar, o il drop dell'Auto VJ (a scelta, 8 s dopo il colpo cosi' la clip contiene salita e drop). Due `MediaRecorder` sfalsati di 15 s che ripartono ogni 30 s, perche' i chunk WebM dopo il primo non sono decodificabili da soli; `Engine.onFrameRendered` copia il frame nello stesso task del render. Default spento, 720×1280 (due encoder VP9 software: 10–20% di un core ciascuno); i file `djtographikz-reel-*` vanno dritti in Download senza dialog. `yarn check:reel`
- **Q3 — Maschere fra i deck.** Oltre ai 5 blend: split verticale/orizzontale, radiale, luma-key e maschera audio (il raggio respira col basso e scatta sul beat), tutto in `deckmix.frag` con `uMaskMode`/`uMaskSoft`, nessun pass in piu'. Con una maschera il crossfader e' la posizione del bordo (0 = tutto A, 1 = tutto B) e SOFT la morbidezza; `maskSoft` in stato, preset e telefono (slider "Bordo"). `yarn check:deckmix`: contact sheet e probe pixel senza aprire l'app, ha trovato un bordo invertito nella prima versione

### Changed
- Regola di rilascio (CLAUDE.md): tag e installer ogni 5 versioni o a fine giornata, non a ogni batch; il gate `check:output` gira sul pacchetto costruito/impacchettato prima del tag

## [0.53.0-beta] — 2026-10-01

**Sorgente chiuso, e tre cose per la serata: beat-roll, idle sul silenzio, palette dal flyer.**

### Changed
- **Il pacchetto non espone piu' il sorgente.** Il main compila in **bytecode V8** (`bytecodePlugin` di electron-vite: `.jsc`, non JavaScript leggibile); il preload no, perche' i renderer sono sandboxed e un preload sandboxed non puo' caricare il bytecode (provato: `module not found: ./bytecode-loader.cjs`, finestre mute) — e' il ponte IPC, quaranta righe di nomi di canale. Il renderer, che non puo' essere bytecode senza node integration, passa da `scripts/obfuscate.mjs` dopo la build: identificatori rinominati, stringhe (GLSL compreso) in un array codificato; **niente control-flow flattening ne' dead code**, costano frame time e il motore va a 60 fps. Solo i nostri chunk: `three` e `vendor` (React) sono in chunk propri e restano com'erano. `scripts/afterPack.cjs` gira i **fuse di Electron** sul binario impacchettato: `RunAsNode` spento (niente `ELECTRON_RUN_AS_NODE=1` per usare l'app come Node con il nostro asar), `--inspect` e `NODE_OPTIONS` spenti, `OnlyLoadAppFromAsar`, e su macOS la validazione d'integrita' dell'asar (su Windows e Linux electron-builder 25 non scrive l'hash, e il fuse rifiuterebbe il nostro stesso asar). `package.json`: `private`, `license: UNLICENSED`; README: proprietario dalla 0.53, le release precedenti restano MIT
- `yarn build` include l'offuscamento; `DJG_GATE_PREVIEW=1 yarn check:output` fa il gate sull'output **costruito** (bytecode + offuscato) e `DJG_GATE_CMD=<binario> yarn check:output` sull'**app impacchettata** (fuse e integrita' dell'asar compresi). Il gate ha trovato subito che un `await import('fs')` nel main non gira in bytecode (`ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING`): ora e' un import statico, e nel main non ce ne sono altri
- Il tasto `I` e gli altri momentanei non cambiano; la cheat sheet elenca i tasti del beat-roll

### Added
- **S2 — beat-roll.** `,` `.` `/` = un quarto, un ottavo, un sedicesimo di battuta: `Engine.setBeatRoll` fa girare in loop `effectTime` e `beatClock` dal frame che era a schermo. Tenuto e' momentaneo, toccato si blocca, lo stesso tasto lo sblocca. Nessun buffer di frame: gli shader sono funzioni del tempo, le simulazioni (reaction, smoke, swarm) continuano a correre. La finestra di uscita lo riceve con i clock gia' sincronizzati via IPC
- **S5 — idle sul silenzio.** `idle.ts` (puro, `check:idle`): con l'Auto VJ spento, dopo N secondi sotto il noise gate (default 12) l'uscita sfuma in 3 s su un effetto calmo (default Caustics), e quando la musica torna per piu' di 0.6 s rientra in 1.5 s sul look di prima — solo se nessuno l'ha cambiato nel frattempo. Impostazioni nel pannello audio (attivo, secondi, effetto). Con l'Auto VJ acceso non interviene: li' il silenzio e' gia' una pausa
- **Q2 — palette da un'immagine.** `paletteFromImage.ts` (puro, `check:palette`): k-means++ su una miniatura 64×64, sei cluster, il dominante poi i due piu' lontani, scartando neri e bianchi quando c'e' tinta. `palettes.ts`: le tue palette dopo le sedici di fabbrica, **un solo spazio di indici** per griglia, ciclo e telefono (prima il campione "custom" del pannello Effetti occupava l'indice 16: ora e' −1). L'ultimo slot della griglia prende il drop o apre il file; tasto destro rimuove

## [0.52.0-beta] — 2026-10-01

**Il resto della roadmap dello studio: Q5, P4, I6.** I8 verificato e parcheggiato.

### Added
- **Q5 — tonalita' → palette.** `KeyDetector.ts` (puro): croma a 12 classi dallo spettro in byte (55 Hz–4.2 kHz, peso per vicinanza al semitono e per risoluzione del bin), finestra di 8 s, correlazione di Pearson con i profili di Krumhansl-Kessler nelle 24 rotazioni; confidenza = distacco dal secondo. `AudioData.key`, inoltrato dall'Engine all'Auto VJ. Quando la palette cambia (blocco o drop) e la confidenza e' almeno 0.35, e' la palette del genere **piu' vicina alla tonalita' sul cerchio delle quinte** (Do rosso, Sol arancio, Re giallo…; la minore prende la tinta della relativa maggiore), mai quella corrente, con una spinta verso le palette calde per le maggiori e fredde per le minori; le palette grigie non vengono mai scelte dalla tonalita'. Il pannello audio mostra `Key: Am 72%`. `yarn check:key`: scale e triadi sintetiche, silenzio, scelta della palette
- **P4 — scene mie.** `userScenes.ts`: il look corrente (effetto, tutti i parametri curati con i mapping audio/LFO, catena post) salvato come scena di un genere e di una fase, in `localStorage`. Nel pannello Auto VJ: "+ Look corrente come scena" con la fase (default: quella che la macchina sente adesso), la lista delle scene del genere con rimozione, e **"Solo le mie (dove ne ho)"**: per le fasi in cui hai scritto almeno una scena la rotazione e' solo tua, le altre restano di fabbrica. `check:autovj` lo verifica
- **I6 — pixel mapping ArtNet/sACN.** L'Engine ripete il pass master in un render target di `cols×rows` (filtro lineare: ogni LED e' la media della sua pezza di frame, non un texel) e lo legge con `readRenderTargetPixelsAsync` (three 0.170, nessuno stallo), a 1–60 fps. `pixelmap.ts` (puro) taglia in universi da **170 pixel** (510 canali, mai un pixel a cavallo), in alto a sinistra per primo, serpentina opzionale. `sacn.ts` (puro) costruisce il pacchetto **E1.31**: root/framing/DMP, CID fisso, nome sorgente, priorita' 100, sequenza, multicast `239.255.hi.lo:5568`; ArtNet resta per chi lo vuole. Configurazione nel pannello Luci DMX, nello stesso store del DMX cosi' il profilo del posto la porta con se'. `yarn check:pixelmap`: taglio, serpentina, byte del pacchetto, sanitizzazione
- Il TODO per **I8 Ableton Link** riporta la verifica: nessuna implementazione JS pura, i due pacchetti npm sono addon nativi da ricompilare per l'ABI di Electron; resta parcheggiato, I1 MIDI Clock copre la resa

### Changed
- `Engine.onAudioFrame` passa anche la tonalita'; `AutoVJ.update` la legge dal frame

## [0.51.0-beta] — 2026-10-01

**Il beat tracker su musica vera, e le fasi complete.** Chiude S7 e S8 del TODO.

### Fixed
- **Il beat tracker correva a 4/3 del tempo.** Su una demo house a 128 BPM dichiarava 128 e sparava 158 beat al minuto: il 71% degli intervalli era 3/4 di battuta. Causa: il ramo "hard resync" (`onset > 3× mediana` → fase a zero) scattava su ogni stab in sincope, 341 beat su 443. Ora riancora solo a **griglia persa** (nessun beat accettato da 4 battute: una pausa, un cambio traccia), e il prossimo onset forte e' l'ancora — cioe' il drop
- **La griglia resta sul kick.** L'evidenza di controfase e' in banda kick, non a banda piena (uno stab piu' forte del kick la girava); il ribaltamento richiede una serie di tre colpi fuori griglia, non uno; e ogni 16 onset un istogramma di fase in ottavi (`phaseBins`, banda kick) sposta la griglia dove i kick ricorrono davvero — l'anti-fase sapeva solo di mezza battuta, una griglia ancorata su uno stab a un quarto di battuta non vedeva piu' un kick nella finestra di accettazione
- **Il tempo sopravvive alla pausa**: quando la confidenza ACF cala il PLL tiene l'ultimo tempo fidato (`heldBpm`) invece di tornare al rilevamento libero, che sparava su ogni hat (23% dei beat a mezza battuta su un mix tekno)
- Misurato con `check:phases` (istogramma degli intervalli fra beat, in periodi del tempo stimato, dopo l'aggancio): demo house 128 BPM da 21% a **98%** sulla griglia; mix hard tekno da 48% a **87%**; demo 2 da 55% a 76%

### Added
- **S8 — la salita** (`build`), quarta fase dell'Auto VJ: in pausa, energia di almeno 1.6 dB sopra quella d'inizio pausa e ancora niente kick. Scene dedicate per ogni genere, parametri mappati all'energia cosi' crescono con il build (eclipse che si allarga, radar che accelera, veneziana che si apre); il drop dalla salita taglia come dalla pausa. Sul mix tekno la salita compare esattamente nei 20 s prima di ogni drop
- **S7 — spie di fase**: pausa / salita / groove / picco sotto lo spettro del pannello audio, accese dall'`onPhaseChange` dell'Auto VJ (che I4 potra' usare per il reel sul drop)
- `check:beat` misura dopo l'aggancio del tempo, con lo spettro in scala 0..1 come lo passa l'app (la vecchia scala 0..40 metteva il rumore nel tratto ripido di `log1p` e la soglia inseguiva il rumore), e con un test di **sincope**: stab a ogni 3/16, il 100% dei kick deve avere il suo beat e nessun beat fuori dal kick
- `check:phases`: istogramma degli intervalli fra beat, log del tempo ACF ogni 10 s, conteggio dei beat per ramo di accettazione (`anchor / grid / flip / resync / free / recentre`), `--bpm` per simulare il tempo esterno, `--debug <s>` per 8 s di kick, beat e fase

## [0.50.0-beta] — 2026-10-01

**S6 — le fasi tarate su musica vera.** Il rilevatore di v0.49.0 era tarato su una traccia sintetica e su musica vera non funzionava: dieci minuti di mix hard tekno leggevano "picco" dall'inizio alla fine, zero pause, zero drop.

### Fixed
- **Il basso normalizzato e' inchiodato a 1.0 su qualunque traccia masterizzata.** L'analizzatore scala ogni banda contro un unico picco lento dell'intero spettro, e la banda dei bassi sta ben sopra quel picco: `bass` satura e un breakdown e' invisibile. Lo stesso vale per `energy`. Nessuno se n'era accorto perche' gli shader usano `uBass` in somma, non in soglia
- Il rilevatore di fasi ora legge i livelli **grezzi** (`bassRaw`, `energyRaw`: byte/255 dello spettro in dB, mai tagliati), nuovi campi di `AudioData` che `Engine.onAudioFrame` inoltra. Nessun uniform degli shader cambia
- **Il kick e' un'escursione, non un livello**: una pausa spesso tiene il basso e perde solo il transiente. Presenza del kick = escursione (max−min) del basso grezzo lisciato in mezzo secondo: 15–25 dB con il kick, meno di 5 senza. La prima versione usava la rugosita' frame per frame, dominata dal jitter a 60 fps
- Il drop e' un salto del basso grezzo di almeno 0.18 (circa 14 dB) in 50 ms durante una pausa di almeno 4 s; una pausa e' 3.2 s senza kick (un fill dura 1–2 s, un break 8 battute). Picco = energia grezza sopra la sua media lunga di 0.03 (2.4 dB)

### Added
- `yarn check:phases <audio> [--genre] [--cues] [--from] [--to] [--breakKick x] …`: rigioca una registrazione nel rilevatore **senza avviare l'app e senza audio in sala** — ffmpeg, FFT come l'AnalyserNode (Blackman, 2048, smoothing 0.4, −90…−10 dB), stesse bande, `BeatTracker` e `AutoVJ` veri. Stampa le fasi a strisce (2 s per carattere), l'escursione del basso, l'energia sopra la media, e con un file di cue a mano (`1:36 drop`) dice quali ha colto e con quanto ritardo
- Soglie in un oggetto `PHASE` esportato e mutabile, cosi' il tool le spazza da riga di comando
- `BandHits.ts`: la logica degli impulsi per banda (`bassHit`…) estratta da `AudioAnalyzer`, invariata, per riusarla nel tool

### Taratura
- Mix hard tekno di 10 minuti, cue segnate a occhio sull'inviluppo del basso: **3 drop su 3 colti** (+0.8, +1.9, +1.2 s), 2 pause su 3 (la terza con 30 s di ritardo: in quel punto l'escursione e' uguale a quella delle sezioni con kick debole), 1 falso drop. Due demo house: nessuna falsa pausa. Resta da rifare con una registrazione dell'impianto vero, e' il motivo per cui il tool esiste

## [0.49.0-beta] — 2026-09-29

**Auto VJ rifatto: un set, non una slot machine.** Chiude S4 (struttura del pezzo) del TODO.

Prima: tre sacchetti indipendenti (scene, post-FX, palette) pescati a caso ogni N beat, quindi una mezzatinta fotocopiata poteva finire sotto una palette pastello con l'RGB split; `transitionStyle` non era letto da nessuno; e nel breakdown — niente kick, niente beat — scattava un cambio a caso ogni cinque secondi, cioe' proprio quando un VJ sta fermo.

### Added
- **Fasi del pezzo** in `AutoVJ.ts`: l'inviluppo del basso (60–250 Hz, lento) dice se c'e' il kick, quello dell'energia quanto spinge — `break` / `groove` / `peak`, con isteresi e tempo di tenuta. Ogni scena e' scritta per una fase
- **Il drop**: il kick che rientra dopo una pausa taglia la scena **su quel primo kick**, senza dissolvenza (`DROP_CUT`), verso una scena di picco, con una palette nuova. Unico cambio che non aspetta il battere
- **La pausa**: dissolvenza lenta di 2.5 s su una scena di pausa (`BREAK_CUT`) e poi si tiene; la rotazione fra le scene di pausa e' a frase doppia. Il silenzio totale e' una pausa: niente piu' cambi ogni cinque secondi
- **Frasi**: nel groove una scena dura `phraseBars` battute (8 techno, 16 minimal/ambient, 4 DnB/gabber), la meta' al picco, il doppio in pausa; il cambio cade sul battere. Senza beat rilevati la frase avanza al BPM del genere
- **Palette a blocchi**: cambia ogni quattro scene di groove/picco, mai in pausa, sempre sul drop
- **Famiglie visive** (`FAMILY`, una per effetto, `Record<EffectId, Family>` cosi' il compilatore pretende che ogni effetto ne abbia una): due scene della stessa famiglia non si susseguono, un effetto non torna per tre cambi
- **Post-FX per scena**: ogni scena porta i suoi (`flash` senza bloom, `halftone` con la grana, `barcode` con le scanline…); niente piu' combo a caso
- Le dieci tabelle riscritte: 10 generi, 288 scene, ogni scena classificata per fase, con i valori gia' tarati delle vecchie tabelle dove c'erano. Hard Tekno, Gabber e Dark Industrial ora hanno palette bianco/rosso/nero e le sedici scene Tekno distribuite per fase
- `yarn check:autovj`: simula una traccia sintetica a 60 fps e verifica groove sul battere e a frase, pausa lenta e tenuta, drop entro 250 ms con taglio secco e palette, picco a mezza frase, palette ogni quattro, avanzamento senza beat, silenzio come pausa; e che **ogni parametro di ogni scena esista e stia nel range dello slider** (ha trovato subito `starfield.density=0.8` su un massimo di 0.6)

### Changed
- `onSceneChange(scene, cut, phase)`: l'Auto VJ decide come entrare nella scena; `App` applica il taglio e ripristina subito la transizione dell'utente
- La riga di stato dell'Auto VJ mostra la fase (`pausa · groove · picco`); il pannello Pro elenca le scene per fase, la lunghezza di frase e i tagli
- Rimossi `postSets`, `switchBeats`, `transitionStyle`, `energyThreshold` da `GenreConfig`

## [0.48.0-beta] — 2026-09-29

**Tekno.** Sedici visual scuri per una serata in una stanza nera: 46 → 62 effetti.

### Added
- Categoria **Tekno** nel catalogo, con 16 effetti nuovi, tutti a schermo nero e guidati dal kick (`uBassHit`) e dal beat clock, monocromi con un tocco di palette:
  - **Flash** — strobo a blackout: il frame e' nero, il kick lo dipinge di bianco per un istante e la coda decade; una riga di scansione per battuta tiene vivo lo schermo nel buio
  - **Impact** — onde d'urto: ogni beat lascia cadere un anello al centro che si allarga e muore, gli ultimi beat sono ancora in volo
  - **Spiral** — spirale logaritmica bianco/nero, inverte il verso a ogni battuta, il kick ingrassa i bracci
  - **Tribal** — sole tribale a fasce di lame controrotanti, scatta di una lama per beat come un ingranaggio
  - **Xerox** — mezzatinta da volantino fotocopiato: un campo scuro campionato una volta per punto su un retino a 45°
  - **Barcode** — barre verticali rigenerate a ogni beat, tre bande che si strappano sugli hi-hat
  - **Hazard** — corsie di chevron a strisce, verso alternato, un dente in avanti a ogni beat
  - **Counter** — contatore delle battute suonate a sette segmenti, con i segmenti spenti in fantasma e il punto che lampeggia sul beat
  - **Static** — canale morto: neve TV tenuta scura, scorrimento verticale guidato dal basso, righe che strappano sugli hi-hat
  - **Radar** — un giro per battuta, i contatti si accendono al passaggio del fascio e si spengono fino al prossimo
  - **Cage** — due cubi wireframe annidati e controrotanti, solo i bordi brillano
  - **Cracks** — cemento crepato: rete di bordi Voronoi, un impulso di luce per beat corre lungo le crepe dal centro
  - **Bunker** — corridoio di cemento raymarchato, pilastri e travi ripetuti, una lampada davanti alla camera che sfarfalla come un reattore rotto
  - **Rain** — pioggia su nero in tre strati, il basso la fa cadere, il kick e' il lampo
  - **Eclipse** — un disco nero con la sola corona visibile, i raggi si allungano sul basso
  - **Blinds** — veneziana con un faro dietro: si vede solo la luce nelle fessure, che si aprono sul basso
- Le sedici scene sono in rotazione nell'AutoVJ: Hard Tekno e Dark Industrial ne prendono otto ciascuno, Acid Techno e Gabber tre
- Ogni effetto ha 3 parametri curati in `EffectParams.ts`, mappabili ad audio e LFO come gli altri

## [0.47.0-beta] — 2026-09-15

**I5 — piu' uscite.** Uno spettacolo, molti muri.

### Added
- Pannello **Uscite**: fino a 8 finestre di uscita, ognuna con **schermo, risoluzione libera** (anche 1536×256, quella vera del pannello LED), **ritaglio della scena** (tutto, meta', striscia), **gamma** e **tetto** propri. Un muro LED dietro al suo processore e' un display come gli altri: non serve niente di LED-specifico, serve una seconda finestra
- Il ritaglio, la gamma e il tetto vivono nel pass master (`master.frag`), **dopo** il grade: il voto e' lo spettacolo, questi sono il muro
- **Avviso sui pixel totali**: ogni uscita e' un render completo sulla stessa GPU, e 1080p + 4K non li disegna un portatile
- `yarn check:outputs` — 7 controlli sulle regole che proteggono il muro: ritaglio mai vuoto, risoluzione dentro quello che una GPU disegna, archivio modificato a mano che non apre cinquanta finestre
- Prova visiva del ritaglio sotto il gate (`DJG_SELFTEST_SLICE`): il frame tagliato a meta' coincide con la meta' destra della scena intera (0,4/255) contro 6,07 sulla scena piena

### Changed
- In main la finestra di uscita **non e' piu' una sola**: `outputs` e' una mappa, lo stato del motore, l'audio e gli overlay vanno in broadcast, e il display a cui una finestra appartiene e' **per uscita** (era globale: la seconda ereditava lo schermo della prima e finivano sullo stesso muro)
- L'handshake "sto dipingendo" prima usava `ipcMain.once`, che con due uscite veniva consumato dalla prima: ora si riconosce il mittente
- La lista delle uscite ce l'ha il renderer e main ci si adegua (`outputs:set`), invece di aggiungi/rimuovi/aggiorna separati: una modifica applicata a meta' non puo' lasciare una finestra che nessuno traccia
- Il menu risoluzione e il menu schermo della barra in alto scrivono nella **stessa lista** del pannello, non in uno stato loro
- I **Posti** salvano tutte le uscite, non solo il proiettore; i profili salvati prima continuano a caricarsi (il campo vecchio diventa una lista da uno)

### Note
- **Il keystone e' ancora uno solo** e vale per tutte le uscite: con due proiettori storti ne serve uno per finestra (**I7**, prossimo)
- Sync e tearing fra due uscite non si risolvono in Electron: non c'e' genlock, e dirlo e' piu' onesto che prometterlo

## [0.46.1-beta] — 2026-09-15

### Fixed
- **Caricare un posto non cambiava la scheda audio.** Il pannello Audio riparte solo "se non sta girando" (`AudioPanel.tsx`), e in serata sta sempre girando: il posto portava gain, sensibilita' e modo BPM, ma lasciava l'ingresso del locale precedente. La condizione ora e' **"non su quella scheda"**, non "non in funzione" — cosi' l'unica cosa per cui il profilo esiste, da dove entra la musica, e' anche quella che ripristina. Vale pure per il ritorno di una scheda cambiata da fuori il pannello
- `AudioAnalyzer.currentDeviceId`: da `isRunning` non si poteva sapere **su quale** ingresso stesse girando

### Note
- Se sta analizzando un **file** (prova a secco P1) il posto non tocca l'ingresso: strappare il brano sotto al test non e' quello che si chiede caricando un profilo

## [0.46.0-beta] — 2026-09-15

**P2 — profili locale ("Posti").** La seconda serata nello stesso posto torna a un click.

### Added
- Pannello **Posti**: salva con un nome **display e risoluzione di uscita, i 4 angoli del mapping, scheda audio e gain, nodo ArtNet e universo, master**. Non e' un preset dello spettacolo — e' la stanza, l'altra meta' che lo snapshot di sessione non copriva
- Risalvare con lo stesso nome **sostituisce** il posto invece di accodarne un secondo
- `yarn check:venues` — 5 controlli sulle regole che proteggono il proiettore: una risoluzione che non e' una risoluzione, un mapping con meno di 8 valori o un archivio modificato a mano non arrivano mai al motore

### Changed
- Il menu "Output su…" ora **ricorda il display scelto**: prima era `defaultValue=""` e la scelta si perdeva, quindi non c'era niente da salvare
- Le chiavi di archivio di audio e DMX vivono in `venues.ts`: un posto riscrive proprio quegli archivi, e due stringhe uguali in tre file sono due stringhe che divergono

### Note
- Se il display salvato **non e' collegato** stasera, il resto del posto si applica lo stesso e il toast lo dice: spostare l'uscita su un id che non c'e' piu' vuol dire mandare lo spettacolo sul nulla
- Caricare un posto **rimonta** i pannelli Audio e Luci DMX, che leggono il loro archivio all'avvio: e' il modo piu' corto per farglielo rileggere

## [0.45.0-beta] — 2026-09-15

**Q1 — camera master.** Nessun'altra modifica ha questa leva sulla varieta'.

### Added
- **Zoom, rotazione, pan, mosaico a specchio e spinta sulla cassa**, applicati a tutta la scena **prima** della catena post. Ricampiona quello che l'effetto ha disegnato invece di chiedere all'effetto di muoversi, quindi sei cursori agiscono su tutti i 46 effetti di serie e su ogni ISF importato insieme — e nessuno di loro sa che la camera esiste
- Pannello **Camera** nella colonna di destra, piu' MIDI (sei target + azzera), OSC `/djg/cam/zoom|rotation|panx|pany|tile|push|reset` e i cursori sul telefono
- La **rotazione avviene in spazio quadrato**: su un fotogramma 16:9 ruotare direttamente nello spazio UV inclina l'immagine invece di girarla

### Changed
- Fuori dall'inquadratura la camera **specchia**, invece di aggrapparsi al bordo o andare in nero: un bordo sbavato si legge come un difetto e il nero si legge come proiettore rotto, mentre lo specchio si legge come una scelta — ed e' anche quello che fa funzionare il mosaico senza una riga in piu'
- Il pass **non gira affatto** quando la camera e' ferma sull'identita': a riposo non costa niente
- La camera viaggia nello snapshot di stato e la finestra di uscita la applica sulla **propria** risoluzione

### Note
- La camera **non entra nei look**: e' un comando master dal vivo, come la luminosita', e richiamare un look non ti sposta l'inquadratura sotto le mani

## [0.44.0-beta] — 2026-09-15

**S3 — macro Intensità.** Sotto pressione un comando batte cinque cursori.

### Added
- **Un fader solo** alza insieme **velocità**, **reattività**, la **densità** di ogni effetto che ne ha una e il **wet della catena post**, con un peso per parametro (`INTENSITY_WEIGHTS`, dichiarati in un posto solo). Raggiungibile da **tasto I**, MIDI, OSC `/djg/intensity`, telefono e barra in alto
- **Il tasto I segue la regola di S1**: tenuto e' momentaneo, toccato resta
- `yarn check:intensity` — 10 controlli sull'aritmetica, fra cui che ogni peso dichiarato corrisponde davvero a un parametro esistente, che a zero ogni valore torna identico, e che la macro e' monotona e non sfora mai i limiti

### Changed
- La macro agisce **quando i parametri vengono risolti**, e non riscrive mai i valori salvati: mollare il fader restituisce esatta la scena impostata a mano. Una macro che lascia i parametri qualche punto piu' in la' a ogni passata e' peggio che non averla — riscrive una serata di regolazioni, un poco per volta
- I pesi non sono un'euristica sui nomi: sono una tabella esplicita, e un parametro non elencato **non si muove**. Per la soglia il peso e' negativo, perche' li' "piu' intensita'" vuol dire abbassarla
- L'intensita' viaggia nello snapshot di stato: la finestra di uscita risolve i parametri per conto suo, e senza non mostrerebbe la spinta

## [0.43.0-beta] — 2026-09-15

**S1 — FX momentanei.** "Ho acceso lo strobe e me lo sono dimenticato" e' il
modo classico di rovinare una stanza.

### Added
- **Un tocco breve lascia acceso, tenere premuto e mollare torna com'era.** Sotto i 250 ms e' un tocco e si comporta come prima; oltre, al rilascio si annulla. Vale per **blackout**, **freeze**, i **post-FX** su QWER, gli **effetti** 1-0, i **look** su Shift+1-0, i **pad MIDI** e il **dito sul telefono**
- Niente seconda fila di comandi e nessuna modalita' da ricordare al buio: decide il tasto, in base a quanto lo tieni. Una pressione nervosa non puo' lasciare niente appeso
- `yarn check:momentary` — 7 controlli sulla soglia: tocco, pressione lunga, due tasti insieme, ripetizione automatica, doppio rilascio, perdita di fuoco

### Fixed
- **Il note-off MIDI veniva ignorato del tutto**: tenere un pad e mollarlo lasciava tutto acceso. Adesso rilascia, e anche un CC usato come pulsante rilascia quando riscende sotto meta' corsa
- Un `keyup` che non arriva mai — la finestra perde il fuoco mentre tieni un tasto — lasciava il tasto logicamente premuto per sempre e la pressione successiva veniva scartata come ripetizione

### Changed
- L'annullamento e' **catturato alla pressione**, non dedotto: un look tenuto torna al look che c'era a schermo, che non e' la stessa cosa che richiamarne un altro
- Sul telefono i look e i post-FX rispondono a `pointerdown`/`pointerup` invece che al click
- La ripetizione automatica non rifa' piu' partire una scorciatoia: tenere premuto **B** non fa lampeggiare il blackout

## [0.42.0-beta] — 2026-09-15

**P1 — prova a secco con un file audio.** Tutto il lavoro su beat, BPM ed
envelope era verificabile **solo in serata**, perche' l'analisi apriva il
microfono e basta. Adesso analizza anche un file, e un file si riavvolge.

### Added
- **Trascina un brano sul pannello audio** (o "Prova a secco con un file…") e l'app lo analizza al posto dell'ingresso: play/pausa, scorrimento, ripetizione, durata. Lo senti anche in cuffia — e' una prova, non una misura
- `yarn check:dryrun` — **genera** un brano di 30s a un tempo noto, lo fa analizzare all'app e verifica quello che ne esce: tempo, numero di battiti ed energia. Provato a 128 e a 174 BPM, entrambi letti esatti. Il wav non sta nel repo: due megabyte committati per verificare un numero sono un cattivo scambio, e generarlo tiene il segnale e il tempo atteso nello stesso posto
- `scripts/check-dryrun.py mio.wav` accetta anche un file tuo (riporta e basta, senza attese sul tempo)

### Fixed
- **Chromium sospende un AudioContext creato senza un click**, e un contesto sospeso da all'analisi silenzio mentre l'elemento audio continua a suonare: si legge esattamente come "il rilevamento del beat e' rotto". Ora l'app dichiara `autoplay-policy: no-user-gesture-required` — qui il proiettore *e'* il prodotto, non una pagina web che deve stare zitta finche' non la tocchi
- L'errore del microfono restava a schermo mentre suonava un file: l'analisi sta girando, solo non sull'ingresso

### Changed
- Il grafo audio (gain → analyser → libreria BPM) e' scritto una volta sola e condiviso fra ingresso e file
- Lo scorrimento nel brano **azzera la stima del tempo**: quello che l'analisi ha sentito prima del salto non e' quello che suona dopo
- Una sorgente-file non fa scattare la riconnessione automatica: non c'e' nessun dispositivo che possa tornare

## [0.41.0-beta] — 2026-09-15

**I1 — MIDI Clock in ingresso.** Il tempo che il mixer gia' conosce.

### Added
- **Modalita' BPM `MIDI`**: tempo e posizione nella battuta arrivano dal MIDI clock (24 tick per movimento) invece che da flusso spettrale, autocorrelazione e PLL. Gestiti anche **Start**, **Stop**, **Continue** e il **puntatore di posizione**, che dice in che punto della battuta siamo
- Funziona **senza audio in ingresso**: un cavo MIDI e nessun line-in e' un modo vero di lavorare, e tutto cio' che e' guidato dal beat continua a girare
- Il pannello audio dice cosa sta facendo il clock — agganciato, fermo, mai arrivato — e se un clock arriva mentre sei in un'altra modalita' te lo segnala
- `yarn check:midiclock` — 14 controlli su un transport sintetico: tempo a 92/128/174, fase sul battito e a meta' battito, fase che scorre fra un tick e l'altro, Start come downbeat, battito segnalato una volta sola, quattro movimenti per battuta, puntatore di posizione, Stop/Continue, clock che sparisce, messaggio in ritardo, buco nel cavo

### Fixed
- **Il MIDI clock veniva buttato via prima di essere guardato.** `midi.ts` scartava ogni messaggio con `data.length < 2`, e il clock e' un messaggio da **un byte solo**

### Changed
- Il clock **non** alimenta il PLL di `BeatTracker`: una griglia esatta non va tirata del 35% verso quello che hanno appena fatto gli hi-hat. Quando il clock e' agganciato possiede la fase, e il tracker continua a fare il lavoro che solo lui puo' fare, gli onset per banda
- Un clock che si ferma **tiene l'ultimo tempo ricevuto** invece di far ricadere le visuali su 128

## [0.40.0-beta] — 2026-09-14

Fase V del redesign: **il contro-audit**. Stessa rubrica di
`DESIGN-IS-2026-09-14/02-scorecard.md`, stesse regole (in dubbio il punteggio
piu' basso, si giudica l'istanza peggiore). **Da 11/30 a 21/30**, nessun
principio a 0: il verdetto passa da REDESIGN a REFINE. Il documento sta in
`DESIGN-IS-2026-09-14/05-controaudit.md`, con le misure prima/dopo e le
undici affordance ripetute una per una.

### Changed
- **Un sistema visivo solo.** Zero `font-size` letterali: le tre dimensioni che l'interfaccia rende davvero e che non avevano un nome ora ce l'hanno (`--fs-2xs`, `--fs-xl`, `--fs-2xl`, `--fs-icon`). Due soli colori ad-hoc rimasti (`#000` e `#fff`): tutto il resto e' un token, comprese le sei tinte delle bande audio, che erano un secondo sistema di colore scritto a mano in due selettori ciascuna. Spariti i `var(--bg2, #16161c)` con la scorciatoia gia' scaduta rispetto al token che coprivano
- **Tre implementazioni della riga "etichetta · cursore · numero" diventano una** (`<SliderRow>`, 11 punti d'uso). Erano tre markup con **due larghezze di etichetta diverse**: lo stesso controllo era 74px di etichetta in un pannello e 52px in un altro, sullo stesso schermo
- Il confine fra i **quattro modi di dire qualcosa all'utente** e' scritto in `Toasts.tsx`: non sono duplicati, sono quattro lavori diversi, e un evento passato non e' mai un banner

### Removed
- **La texture a scanline.** Decorazione a `z-index: 2147483647` sopra ogni pixel dell'app, testo compreso. L'audit la citava due volte: come cromo che compete col contenuto e come l'unico marcatore datato in un linguaggio visivo altrimenti senza tempo

### Fixed
- **I numeri dei parametri erano tagliati**: `1.00` si leggeva `1.`. Il campo numerico stava accanto a un cursore `flex: 1` e veniva compresso sotto la sua stessa larghezza. Sistemato quello, il cursore a sua volta non voleva stringersi — un `input[type=range]` ha una larghezza minima intrinseca di ~129px — e spingeva il numero **fuori** dalla colonna da 260px
- `check:ui` rimette a posto la modalita' quando ha finito di contare i controlli: contava cliccando, e cliccare una modalita' la salva

### Added
- `DESIGN-IS-2026-09-14/05-controaudit.md`

## [0.39.1-beta] — 2026-09-14

### Added
- **`yarn check:ui` — una fotografia della finestra di controllo.** Il gate di release guarda il proiettore: dimostra che il motore e' vivo e non dice niente dell'interfaccia, che e' la meta' che un refactor di CSS rompe in silenzio, nell'unica finestra che nessuno fotografa. Riusa lo stesso avvio del gate, quindi costa un avvio solo. `check:ui simple 0.34` apre in una modalita' e rimpicciolisce quanto serve per far stare un'intera colonna nell'inquadratura

### Fixed
- **Le righe di elenco leggevano dal centro.** Il testo di un pulsante il browser lo centra, e `.row-item` non ha mai detto il contrario: ogni riga con interruttore aveva il titolo in mezzo e l'interruttore isolato a sinistra. Trovato fotografando, non leggendo

## [0.39.0-beta] — 2026-09-14

Fase A4 del redesign: **una superficie sola**. Non tre alberi di
componenti, non cinque modi di piegare un pannello, non venticinque modi
di disegnare un pulsante, non tredici porte sul salvataggio.

### Changed
- **Venticinque trattamenti di pulsante diventano quattro.** `.btn` esisteva come sistema e quasi nessuno lo usava: ogni pulsante si portava la sua classe, quasi tutte a ridichiarare le stesse quattro righe che `.btn` e la regola base `button` gia' dicevano. Ora sono `.btn` piu' una variante. Sei regole per un pulsante senza superficie (`.tiny-btn`, `.media-remove`, `.media-device-cancel`, `.look-del`, `.look-edit`, `.toast-undo`) diventano `.btn-ghost`. I quattro che restano sono il vocabolario: `.panel-header`, `.pill`, `.tab`, `.row-item`
- **Tre modi di piegare un pannello diventano uno.** Sei pannelli usavano `usePanelCollapsed`, tre un `useState` locale con un'intestazione identica ma senza persistenza, e due avevano un `<details>` dentro. I tre locali dimenticavano tutto a ogni riavvio e non partecipavano alla fisarmonica: la stessa intestazione, cliccata in due punti, faceva due cose diverse. Ora tutti montano `<Panel>`, e **Ingresso audio, Look Bank e Auto VJ ricordano** se erano aperti
- **Tre griglie di palette diventano una.** Le stesse sedici in tre markup — col nome sotto, piccole e sbiadite nel ciclo, grandi in modalita' Semplice
- **Due Auto VJ diventano uno.** Semplice aveva un pulsante grande e un `<select>` di soli nomi; il pannello aveva un toggle e **dieci** pulsanti di genere con le descrizioni che il select non aveva. Ora e' un controllo solo, e le descrizioni stanno nel select: Pro spende **un** controllo dove ne spendeva dieci
- **Il contatore FPS misurava la finestra sbagliata.** Girava su una seconda catena rAF tutta sua, accanto a quella del motore, quindi contava i frame del renderer e non quelli del motore — che e' esattamente la differenza che conta quando il motore arranca. Ora conta i frame del motore, e la catena e' una sola
- `GENRES` entra nel catalogo accanto a `EFFECT_CATEGORIES`, `COLOR_PRESETS` e `TRANSITIONS`

### Fixed
- **I parametri dello shader personalizzato comparivano due volte.** In Pro i due pannelli sono a schermo insieme e montavano entrambi `ParamControls`, che legge la stessa lista: due cursori per ogni parametro, in due pannelli, sullo stesso valore
- **Un byte sbagliato nel salvataggio cancellava i look per sempre.** L'errore di parsing tornava la lista vuota e il salvataggio successivo **sovrascriveva** il valore corrotto, senza toast e senza log. Ora un valore illeggibile viene spostato in `<chiave>.rotto` prima di rispondere, e resta li' da recuperare
- **`loadLooks()` troncava a 16 slot a ogni lettura**: un banco cresciuto perdeva gli slot in piu' alla prima lettura+salvataggio. Ora riempie, non taglia
- **La quota esaurita era muta.** Tredici chiavi con tredici `catch {}`: chi scriveva non sapeva se aveva scritto. Ora la scrittura risponde, e il primo fallimento lo dice

### Added
- `src/renderer/storage.ts` — una porta sola su `localStorage`, con **una versione di schema**: prima nessuna chiave ne aveva una
- `yarn check:storage` — 10 controlli che fanno girare il modulo vero su un `localStorage` finto caricato con un dump di 0.35: giro completo, quarantena, cache buttata, scritture fallite, slot riempiti, versione

## [0.38.0-beta] — 2026-09-14

Fase A3 del redesign: **una lingua sola, e smettere di dichiarare cose
non vere**.

### Fixed
- **Il salvataggio diceva di essere riuscito prima di provarci.** `setPresets()` girava **prima** della scrittura su disco, dentro un `try/catch`: a quota esaurita il preset compariva nell'elenco come salvato mentre su disco non arrivava niente, e l'utente lo scopriva al lancio successivo. Il commento nel codice lo diceva gia'. Ora si scrive prima e si mostra dopo — preset, scalette e look
- **Un look perso restava perso in silenzio.** `persistLooks()` inghiottiva l'eccezione senza toast, senza log, senza niente, mentre i preset almeno avvisavano
- **"8 look di fabbrica" era una promessa che l'app non poteva mantenere.** `seedFactoryLooks()` aveva un solo chiamante: il pulsante finale INIZIA. Premendo **Salta** il Look Bank restava vuoto per sempre — il wizard non torna piu' — mentre la guida rapida continuava a prometterli. Ora semina ogni uscita dal wizard
- **Smart map riscriveva i valori, non solo le mappature**: ogni parametro sopra il 65% della corsa veniva tirato al 35%. Ora l'etichetta lo dice, e il pulsante si chiama "Collega all'audio"
- **`×½` e `×2` facevano uscire da Auto in silenzio**, fermando il rilevamento del BPM per tutto il resto del set
- **Sovrascrivere un look era l'unico percorso distruttivo senza rete**, mentre *cancellare* un look l'annulla ce l'aveva da sempre. Ora ce l'hanno anche preset, scalette e sovrascrittura
- **La libreria media diceva "Rimosso dalla libreria" con lo stesso identico testo** per le immagini, che si recuperano, e per i video, che vengono cancellati dal disco: non si poteva sapere quale cancellazione fosse reversibile. Ora i due casi dicono cose diverse e quello irreversibile chiede conferma

### Changed
- **Tradotte le 91 etichette di parametro.** Sono il vero problema di comprensione: `Falloff`, `Feed`, `Kill`, `Sheen`, `Shell`, `Piste`, `Stutter` non sono indovinabili, e sono i cursori che si toccano di piu'. Qualche scelta: `Gates` → `Porte` (sono le porte dello slalom), `Table` → `Tabellina` (e' la tavola pitagorica del string art), `Feed`/`Kill` → `Nutrimento`/`Consumo`, che si tengono in coppia come nell'originale
- Tradotte le 16 palette, i termini di correzione colore e le sorgenti audio. **NON tradotti** i 46 nomi di effetto e i 9 post-FX: sono nomi, arrivano con un'icona e una miniatura dal vivo, e tradurre `Matrix` o `PS2` sarebbe peggio
- **Le cinque transizioni avevano due nomi diversi** nei due pannelli che le mostrano, con `crossfade` lasciato inglese pure nel gruppo italiano. Ora stanno nel catalogo, una volta sola
- **Le velocita' LFO erano `1/4 1/2 1 2 4 8 16 32` senza che l'unita' fosse scritta da nessuna parte.** Ora l'etichetta dice "Ogni · battute" e ogni pulsante ha il suo tooltip
- La colonna delle etichette di parametro era larga 56px e tagliava gia' "Turbulence" e "Iterations" prima di qualunque traduzione
- Stato di caricamento sui due import di media, che sono il percorso lento visibile

## [0.37.0-beta] — 2026-09-14

Fase A2 del redesign: **l'app si guida da tastiera**. Trenta elementi
cliccabili erano `<div onClick>` — niente ruolo, niente stato premuto,
niente attivazione da tastiera — e da quella singola scelta strutturale
discendevano tre voti bassi dell'audit insieme.

### Fixed
- **Salvare un look e accendere l'AutoVJ non avevano NESSUNA strada da tastiera.** Erano le due azioni che l'audit ha trovato irraggiungibili sia da hotkey sia da tab. Ora sono pulsanti
- **Un pannello chiuso era chiuso per sempre.** Le 9 intestazioni erano `div`, e un pannello chiuso **smonta i figli**: l'intestazione che lo riaprirebbe non era raggiungibile. Ora sono pulsanti con `aria-expanded`
- **`Space` con un pulsante a fuoco batteva il BPM invece di premerlo.** La guardia sulle hotkey non escludeva `<button>`, e il tap chiama `preventDefault()`. Al buio, tabulare fino a PANIC e premere Spazio non faceva panic. Stesso buco sul `div tabIndex` di `NumberInput`, dove — usandolo nel modo documentato — una cifra cambiava l'effetto in diretta e `B` faceva il blackout. La guardia era scritta due volte con gli stessi tre buchi: ora sta in `src/renderer/hotkeys.ts`
- **L'editor GLSL era una trappola.** Intercettava `Tab` senza controllare `shiftKey`, quindi `Tab` e `Shift+Tab` inserivano entrambi spazi, e non c'era `Escape`: entrato il focus, si usciva solo col mouse. Ora `Shift+Tab` esce
- **Cinque post-FX su nove** non si potevano accendere da tastiera: la riga della lista era un `div`
- **Le azioni sullo slot del Look Bank erano `display: none` fino a `:hover`**, quindi fuori dall'ordine di tabulazione: senza mouse non esistevano. Ora sono nascoste con `opacity` e si rivelano anche su `:focus-within`
- **`RemoteModal`, `HelpMenu` e `Onboarding` non avevano nessun gestore di `Escape`**; la cheat sheet si chiudeva cliccandoci **dentro**, per uno `stopPropagation` mancante
- `textarea` mancava dalla lista del `:focus-visible`; tre `outline: none` non avevano sostituto, fra cui quello inline di `NumberInput` che vinceva sulla regola globale perche' quella non e' `!important`
- **I toast non erano annunciati** (`role="status"`, `aria-live`), pur essendo l'unico riscontro dei comandi che arrivano da telefono, OSC e MIDI

### Changed
- Cliccabili non-`<button>`: **da 30 a 11**. Gli undici che restano sono legittimi: dieci fondali di modale — cliccare fuori e' una comodita' del mouse, non l'unica uscita, ora che tutti e cinque rispondono a `Escape` — e il doppio-click di `NumberInput`, che ha il suo gemello in `Invio`
- **Rinominare un look passa da doppio-click a un pulsante ✎.** Il doppio-click non ha un equivalente da tastiera, e tenerlo *in piu'* sarebbe stata la duplicazione che l'audit penalizza. Guida rapida e scorciatoie aggiornate
- 14 pulsanti di sola icona o solo glifo hanno un nome accessibile: avevano solo `title`, che e' la fonte piu' debole e inesistente al tocco, mentre ogni SVG e' `aria-hidden`. Etichettati **soltanto** quelli senza testo visibile: un `aria-label` diverso dal nome visibile viola WCAG 2.5.3

### Added
- **`yarn check:buttons`**: conta i trattamenti di pulsante distinti. Il numero vero e' **25 autonomi contro 2 costruiti su `.btn`** — il sistema esiste e non lo usa quasi nessuno. Unirli e' una decisione di superficie e passa alla fase A4; intanto il controllo e' una cricca, il numero puo' solo scendere

## [0.36.0-beta] — 2026-09-14

Prima fase del redesign dell'interfaccia (fase A1 di `plans/`), nata
dall'audit sui dieci principi di Dieter Rams in `DESIGN-IS-2026-09-14/`:
11/30, verdetto REDESIGN, zero sul principio "meno design possibile" per
affordance duplicate.

### Added
- **I toast dicono se e' andata bene o male.** `.toast` aveva lo stesso bordo verde per ogni esito e `pushToast()` non accettava nemmeno una severita': un preset salvato e uno **non** salvato per quota esaurita davano lo stesso messaggio verde. Ora il default e' neutro, il verde e' riservato a cio' che e' riuscito, il rosso a cio' che non e' riuscito. Tredici chiamanti etichettati
- **`yarn check:contrast`**: legge i token da `global.css`, segue un livello di alias `var()`, compone i colori traslucidi sul fondo reale e calcola i rapporti WCAG. Riproduce i numeri dell'audit sui valori vecchi, che e' il motivo per cui gli si puo' credere sui nuovi

### Changed
- **Il deck B espone tutti e 46 gli effetti.** Aveva un elenco di 21 scritto a mano che divergeva dal catalogo vero: **25 effetti non si potevano mettere sul deck B**, e non c'era modo di accorgersene se non cercandoli. I tre cataloghi (effetti, post-FX, palette) escono dal pannello che li disegna e vanno in `src/renderer/catalog.ts`, con le ricerche derivate; il telecomando prende le sue etichette dalla stessa fonte invece di riscriverle
- **Niente piu' identificatori interni a schermo**: il banner dell'effetto attivo, le righe della catena post-FX e il selettore del deck B mostravano `rgb-split`, `tunnel`, `filmgrain`. Ora mostrano il nome
- **Una griglia di effetti sola.** Il pannello Pro disegnava i 46 effetti con `.fx-btn`, quello Simple gli stessi 46 con `.simple-fx`: due alberi di markup, due famiglie di classi, e due nomi a una lettera di distanza (`.fx-ico` contro `.fx-icon`). Erano gia' divergenti — solo una mostrava le miniature dal vivo. Ora c'e' `<EffectGrid>` con una prop per la densita'
- **La scala di spaziatura diventa quella che l'app usa davvero.** Era dichiarata 4/8/12/16/24/32 con `--s4` e `--s6` senza un solo riferimento, mentre `6px` compariva 51 volte — piu' di qualunque token. Ribasata su 2px; gli usi esistenti rimappati preservando il pixel reso, quindi a schermo non cambia niente; 86 letterali convertiti, i riferimenti passano da 52 a 138
- Via il codice morto che il tsconfig non segnalava (`noUnusedLocals` non e' attivo): le prop `label` e `width` di `NumberInput`, mai passate da nessuno degli 8 chiamanti; l'icona `IconPanic`, esportata e mai usata; quattro alias di colore senza riferimenti

### Fixed
- **Il testo dei suggerimenti non si leggeva.** `--text-muted` stava a **2,63:1** su `--bg3` e non superava 3,15:1 su nessuna superficie, mentre lo ereditano **32 classi**, tutte testo normale fra 11 e 15px: in questa interfaccia niente e' "testo grande", quindi vale 4,5:1 per tutto. Ora 4,67–5,59
- **L'anello di focus stava a 2,62:1**, sotto la soglia di 3:1 per i bordi dei componenti. E' l'unica cosa che dice dove sei quando navighi da tastiera, in una stanza buia. Ora 5,84–6,45
- Un toast nominava un concetto che nell'interfaccia non esiste: "playlist" dove il pannello dice "scaletta"

## [0.35.0-beta] — 2026-09-14

Otto effetti nuovi: 38 → 46.

### Added
- **Spectrum** (Digitali) — l'analizzatore per quello che e'. Barre logaritmiche da `uSpectrum` con i cappelli di picco, specchiate sulla mediana, e la traccia dell'oscilloscopio sopra. Tutto il resto nell'app reagisce a cinque numeri; questo mostra tutti i 512 bin. A segnale assente le barre restano vive su uno sweep basso: un analizzatore muto e' uno schermo nero onesto e un visual inutile
- **Smoke** (Organici) — pennacchio ad **advezione semi-lagrangiana**: ogni texel chiede dov'era il suo fumo un passo fa e copia da li'. All'indietro, non in avanti — spingere la densita' in avanti vorrebbe scatter, che un fragment shader non sa fare. Velocita' = galleggiamento + due ottave di curl; tre bocchette sul fondo, ognuna alimentata dalla sua banda di spettro, e il kick le spara
- **Caustics** (Organici) — il loop classico delle caustiche: un punto viene spostato di continuo dal campo in cui si trova, e si accumula la distanza reciproca alle linee coordinate piegate. La potenza finale e' l'effetto: senza, e' plasma
- **Gyroid** (Digitali) — la superficie minima `sin(x)cos(y)+sin(y)cos(z)+sin(z)cos(x)` raymarchata e ridotta a parete sottile, con un tunnel scavato lungo il percorso della camera. Senza il tunnel la camera passa la maggior parte del tempo **dentro** la parete e il frame diventa un colore piatto — la stessa trappola gia' vista con Lattice
- **Truchet** (Geometrici) — piastrelle di Truchet: ogni cella tiene uno di due archi e la scelta si ribalta sul beat. Le curve continue escono da un lancio di moneta per cella; nessuno disegna un percorso, i percorsi emergono
- **Quasicrystal** (Geometrici) — N onde piane a angoli equispaziati, sommate: da cinque in su il risultato ha simmetria rotazionale e non si ripete mai. Le frange vengono da un seno applicato alla somma, altrimenti le onde coprono due periodi scarsi e resta una macchia
- **String art** (Geometrici) — tavola pitagorica su un cerchio: il nodo i si unisce al nodo (i·m) mod N. Mentre m deriva le corde spazzano cardioide, nefroide e oltre; la forma e' l'inviluppo, nessuna curva viene mai disegnata
- **ASCII** (Digitali) — un campo procedurale campionato una volta per cella e stampato con il glifo la cui copertura d'inchiostro corrisponde alla luminosita'. I glifi sono bitmap 5x5 impacchettate in float, quindi sembra un terminale invece del solito mosaico a blocchi
- Tutti e otto sono in rotazione nell'AutoVJ, distribuiti per genere

## [0.34.0-beta] — 2026-09-14

Il pezzo che mancava dello sblocco multi-pass: adesso ce l'hanno anche gli
shader che scrivi tu e quelli che importi.

### Added
- **Shader custom multi-pass**. I pass si separano **dentro il sorgente**, con righe marcatore, cosi' uno shader custom resta una stringa sola e preset, snapshot IPC verso il proiettore ed editor continuano a funzionare senza toccare niente:
  ```glsl
  // quello che sta qui sopra e' condiviso da tutti i pass
  //!DJG_BUFFER A
  void main() { /* scrive il buffer A, e con tBufferA rilegge il frame prima */ }
  //!DJG_MAIN
  void main() { /* il pass visibile */ }
  ```
  Se dichiari solo buffer, viene aggiunto un blit dell'ultimo: qualcosa deve arrivare sullo schermo. **Tutti i pass vengono compilati e validati prima di sostituire quello che c'era**: un buffer rotto non deve lasciare il proiettore a metà
- **ISF multi-pass**: cade il rifiuto `'ISF multi-pass non supportato'`. Il corpo viene emesso una volta per pass con il suo `PASSINDEX` — e' esattamente cosi' che uno shader ISF distingue i pass — e ogni `TARGET` viene aliasato sull'uniform che l'engine collega davvero. I filtri (`inputImage`) restano rifiutati, con la ragione
- **Import Shadertoy** (`ShadertoyLoader.ts`, bottone nell'editor). Accetta due cose, perche' due sono tutto quello che esiste: il GLSL con `mainImage` (un pass, quello che ti da' un copia-incolla dal sito) oppure il **JSON dell'API**, che e' l'unico modo di portarsi dietro i **Buffer A-D**. I buffer diventano buffer dell'engine in ordine, `iChannelN` viene collegato a quello che quel pass legge davvero, il codice `common` finisce in tutti i pass, e un canale texture diventa un'immagine che scegli tu. `iResolution` e `iMouse` sono `#define`: GLSL ES vieta di inizializzare un globale da una uniform, e senza mouse la posizione deriva lenta in una Lissajous
- **`yarn check:loaders`**: 11 controlli sui due importatori e sullo splitter dei pass. Un parser che produce GLSL *quasi* giusto non si vede finche' non e' un proiettore nero dieci minuti dopo
- `scripts/check-output.py` accetta anche un **file shader**: `python3 scripts/check-output.py scripts/fixtures/trail.multipass.frag` verifica un multi-pass custom sul proiettore vero. La fixture e' una scia che decade, quindi un buffer che in realta' non e' persistente lascia un puntino solo e fa fallire il gate

### Changed
- `splitCustomPasses()` vive in `src/engine/customPasses.ts`: e' logica pura e va provata senza tirarsi dietro three
- Un'immagine assegnata a uno shader custom arriva anche ai suoi pass di buffer, non solo a quello visibile

## [0.33.0-beta] — 2026-09-14

Terzo e ultimo passo: un effetto non e' piu' obbligato a essere un quad.

### Added
- **Effetti a geometria**: un effetto puo' dichiarare un `build(uniforms)` che restituisce il materiale con gli uniform dell'effetto (audio, palette, parametri e transizioni continuano a funzionare come sempre) e l'oggetto da disegnare — nuvole di punti, mesh istanziate, modelli caricati
  - Tutto cio' che disegna un effetto passa ora per `renderEffect()`: pass di simulazione, poi il quad oppure la scena dell'effetto. Il target di un effetto a geometria viene pulito, perche' la geometria lascia buchi dove un quad fullscreen avrebbe riscritto ogni pixel
- **Swarm** (Movimento), il primo: **36.864 particelle** la cui posizione e velocita' vivono in un buffer di simulazione half-float (lo sblocco precedente) e vengono lette dal **vertex shader**, indicizzate con `gl_VertexID`. La CPU non tocca un vertice e il numero di particelle non costa niente per frame
  - Il campo e' curl + gradiente di rumore: il curl fa girare, il gradiente fa ammassare. Solo curl e' a divergenza nulla e 36k particelle diventano polvere uniforme; la struttura — vortici e filamenti — viene dalla parte di gradiente
  - Vite finite e sfalsate: le particelle rinascono su un disco il cui raggio segue la banda di spettro assegnata a ciascuna. Senza, lo sciame diffonde finche' copre il frame in modo uniforme e smette di sembrare uno sciame
  - Il kick le spara in fuori, i medi decidono quanto il campo ammassa, l'energia quanto e' veloce. Parametri Turbulence, Drag, Burst, Dots
  - In rotazione nell'AutoVJ di drum-n-bass, psytrance e minimal-hypnotic
- I buffer di simulazione possono essere **point-sampled** (`nearest`). Obbligatorio quando i texel sono dati e non un'immagine: con il filtro lineare un campione al centro di un texel puo' comunque mescolare il vicino, e un valore sbagliato si propaga a tutta la griglia un frame alla volta

### Changed
- `scripts/shader-preview.py` disegna anche gli effetti a geometria: se esiste `<effetto>.vert` costruisce la nuvola di punti, la compone in additivo dentro un buffer float e fa **un solo passaggio di tone mapping alla fine**, come lo stadio master dell'app (tonemappare ogni sprite slava tutto lo sciame). `DJG_W`/`DJG_H` scelgono la risoluzione: la densita' di un sistema particellare e' il suo aspetto, e a 960x540 si giudica male quello che esce a 1080p

### Fixed
- **Swarm era invisibile a sala muta** e lo ha detto solo il proiettore: l'ampiezza del campo e la dimensione degli sprite erano quasi tutte moltiplicate per l'energia audio, quindi senza musica lo sciame stava fermo e minuscolo. Ora l'audio si somma a un pavimento invece di esserne l'unico termine
- La dimensione degli sprite scala con la **radice** della risoluzione, non con la risoluzione: la luminosita' di uno sprite va con l'area, e a risoluzione dimezzata lo sciame diventava quattro volte piu' scuro

## [0.32.0-beta] — 2026-09-14

Secondo dei tre passi: un effetto non e' piu' obbligato a essere un solo pass.

### Added
- **Effetti multi-pass con buffer persistenti**. Un effetto puo' dichiarare dei pass di simulazione che girano prima di quello visibile, ognuno con il suo buffer ping-pong: lo shader rilegge quello che ha scritto al frame precedente. E' la cosa che serve a reaction-diffusion, fluidi, automi cellulari e in generale a ogni simulazione, ed e' strutturalmente impossibile con un solo pass fullscreen (il post-FX `feedback` e' globale, non per effetto)
  - Il pass visibile (`main`) resta un effetto normale: transizioni, deck B e parametri funzionano senza modifiche
  - Ogni pass riceve `tBuffer<nome>` e `uBuffer<nome>Size` per ogni buffer, piu' `uFrame` (0 al primo frame di quell'istanza, serve per il seed)
  - Il buffer viene scambiato **subito dopo il pass che lo scrive**: elencare lo stesso pass N volte esegue N iterazioni vere. Gray-Scott a un passo per frame striscia; React ne fa otto
  - Buffer in **half-float**: una simulazione che si rialimenta attraverso target a 8 bit quantizza un po' a ogni frame e l'errore si accumula finche' il pattern muore
  - La dimensione si dichiara con `rows` (altezza fissa in texel, larghezza dall'aspect dell'uscita) invece che con una frazione dello schermo: la scala delle forme di una reaction-diffusion la decide la griglia, quindi su un proiettore piu' grande lo stesso effetto non sembrerebbe piu' se stesso
  - I buffer appartengono al **materiale** dell'effetto, non all'engine: l'effetto uscente continua a simulare durante una transizione e il deck B ha la sua copia
- **React** (Organici), la prima simulazione: Gray-Scott. Membrane che crescono, si dividono e si riorganizzano; medi e alti spostano il punto feed/kill (corallo → vermi → macchie) e **il kick inietta** reagente in tre punti che cambiano a ogni battuta. Parametri Feed, Kill, Inject. In rotazione nell'AutoVJ di acid-techno, psytrance e ambient

### Changed
- `scripts/shader-preview.py` riscritto: se esiste `<effetto>.sim.frag` lo tratta come pass di simulazione e lo ping-ponga in un buffer half-float per `t*60` frame prima di disegnare il pass visibile, come fa l'Engine. Senza, un effetto multi-pass si poteva solo guardare dentro l'app
- `scripts/check-output.py` accetta un effetto: `yarn check:output` oppure `python3 scripts/check-output.py reaction` fissa quell'effetto sul proiettore invece di verificare quello che c'era salvato. L'id arriva al renderer leggendo l'ambiente nel preload — via IPC arrivava prima che React montasse, e non lo riceveva nessuno
- `scripts/audit-shaders.py` leggeva gli id degli effetti con un'indentazione qualsiasi, e una voce multi-pass gli faceva scambiare per effetti anche le sue chiavi annidate
- Il battito di salute del proiettore riporta i buffer di simulazione dell'effetto attivo (`sim=A:640x360@f283`). Una simulazione che gira in silenzio sulla griglia sbagliata sembra un altro effetto, e nel log non ci sarebbe stato niente a dirlo

### Fixed
- **React nasceva da un seme troppo piccolo**: trovato dal gate, non a occhio. La simulazione girava ma partiva da una macchia al centro e ci metteva quasi un minuto a coprire il proiettore. Ora il seme e' sparso su tutto il frame e l'immagine e' piena in un secondo

## [0.31.0-beta] — 2026-09-14

Primo dei tre passi verso grafiche piu' complesse: gli shader non vedevano
l'audio, ne vedevano cinque numeri. Ora vedono lo spettro.

### Added
- **`uSpectrum`**: lo spettro audio come texture disponibile a ogni shader (inclusi quelli scritti nell'editor e gli ISF importati). Una riga, 512 texel, filtrata lineare — `texture2D(uSpectrum, vec2(u, 0.5))`
  - `.r` = magnitudine, con **u logaritmico**: `u=0` e' 20Hz, `u=1` e' 20kHz. I bin lineari sprecherebbero nove decimi della larghezza su frequenze che nessun pezzo usa e schiaccerebbero tutto il basso nei primi texel; il pack mappa per ottave e prende il **massimo** di ogni intervallo, cosi' un picco stretto sopravvive invece di essere mediato via
  - `.g` = campione nel tempo, centrato su 0.5: la traccia dell'oscilloscopio
  - La texture viene impacchettata una volta sola nella finestra di controllo e **i byte gia' impacchettati viaggiano nel messaggio audio IPC**: il proiettore disegna esattamente dagli stessi dati, senza un secondo pack che potrebbe divergere
- `AudioAnalyzer` espone anche la forma d'onda (`getByteTimeDomainData`) e l'ampiezza in Hz di un bin — prima l'FFT c'era ma non usciva dall'analizzatore

### Changed
- **Pulsar** usa lo spettro vero: le creste in primo piano prendono la forma dello spettro live e si sciolgono nel terreno procedurale qualche fetta piu' indietro. Lo spettro si campiona **una volta per pixel** (la colonna dipende solo dalla x sullo schermo, che il loop delle fette non cambia), quindi cinque fetch invece di cinque per fetta
- **Pulsar**: le fasce del kick tornano una per battuta invece che una per battuta forte — a una per battuta forte quasi tutto il primo piano cadeva fra due fasce e restava piatto
- `docs/ARCHITECTURE.md`: la tabella degli uniform era ferma a sei voci, ora e' completa (hit per banda, fasi, `uBeatClock`, clock gated, `uSpectrum`)
- `scripts/shader-preview.py` costruisce una texture spettro sintetica (tilt rosa, qualche parziale, un po' di rumore) cosi' l'anteprima headless non mente sugli effetti che la leggono

## [0.30.0-beta] — 2026-09-14

### Added
- **Pulsar**, l'effetto delle creste dei Joy Division, fatto come si deve: non uno stack piatto di righe ma un *linescape* in prospettiva. Un unico terreno continuo viene tagliato in fette dal vicino al lontano e disegnato con rimozione delle linee nascoste vera (ogni cresta mangia quelle dietro), con i lati tenuti piatti da una finestra gaussiana — la firma della copertina. Le fette avanzano a passo costante in 1/z, cosi' le righe restano equidistanti sullo schermo e non si impastano in una barra all'orizzonte
  - **Agganciato al tempo**: il campo scorre verso la camera a `flow` unita' per battuta usando il beat clock, e ogni battuta forte alza una fascia di creste che poi arriva addosso insieme al terreno. Il kick alza le creste, gli alti assottigliano il tratto, la camera respira sul beat
  - Parametri: `Lines` (numero di fette), `Peaks` (altezza), `Flow` (scorrimento per battuta; a 0 il terreno si ferma e resta la copertina)
  - In rotazione nell'AutoVJ di dark-industrial, minimal-hypnotic e ambient

### Changed
- Gli shader ricevono un nuovo uniform **`uBeatClock`**, il contatore di battute continuo che l'engine gia' teneva per gli LFO tempo-sincronizzati. Serviva a Pulsar per far scorrere il terreno a tempo invece che a orologio, ed e' disponibile a tutti gli effetti
- `scripts/shader-preview.py` alimenta anche `uBeatClock`, `uSub` e `uPresence`, cosi' l'anteprima headless non mente piu' sugli effetti che li usano

### Fixed
- **`yarn check:output` falliva a proiettore sano**: il colpo di scena partiva 14 secondi dopo l'avvio dell'app, ma su macOS la richiesta del microfono si mangia una decina di secondi prima ancora che le finestre si aprano. La foto arrivava quando la finestra di uscita era viva da un secondo, cioe' prima del primo battito di salute (che e' ogni 5s), e il gate leggeva "nessun battito" su un'immagine perfetta. Ora il conto parte da quando il proiettore dipinge davvero

## [0.29.2-beta] — 2026-09-08

Passata di caccia ai bug sul codice degli ultimi rilasci. Quattro trovati, tutti
introdotti oggi.

### Fixed
- **Cancellare una scaletta poteva farne sovrascrivere un'altra**: se stavi modificando una scaletta e ne cancellavi una che veniva prima nell'elenco, il salvataggio successivo finiva sulla scaletta sbagliata. Perdita di lavoro silenziosa
- **La fine di una scaletta senza loop dipendeva da quante volte React rieseguiva un aggiornamento**: lo stop era dentro un aggiornamento di stato, dove non deve stare
- **Un preset con un effetto che non esiste piu' cambiava post-FX e colori senza dirlo a nessuno**: il proiettore restava con quelli vecchi. Effetto collaterale della protezione dallo schermo rosso aggiunta in 0.27.2
- **Un video mancante o illeggibile non avvisava piu'**: da quando i video scorrono da disco (0.27.3) l'errore era muto, mentre l'avviso era appena stato aggiunto in 0.28.0. Ora un file che non si apre torna a segnalarsi

## [0.29.1-beta] — 2026-09-08

### Fixed
- **Il controllo di rilascio non ruba piu' il computer**: `yarn check:output` avvia l'app intera, e su macOS questo portava le finestre davanti a tutto e si prendeva la tastiera, piu' volte per ogni release, mentre l'utente stava lavorando. Sotto il controllo l'app non compare nel Dock e le finestre si aprono senza fuoco. La finestra di uscita copre il proiettore come sempre: quello che viene verificato non cambia

## [0.29.0-beta] — 2026-09-08

### Added
- **Scalette** — la scheda Playlist diventa un editor vero. Una scaletta e' una sequenza di look, e **ogni passo ha la sua durata**: puoi tenerne uno 16 battute e il successivo 64, cosa che prima era impossibile perche' l'intervallo era uno solo per tutta la lista. Ogni passo ha anche la sua transizione, se vuoi.
  - **Si riaprono**: fino a ieri una playlist salvata non si poteva piu' toccare — per spostare un passo la si rifaceva da capo. Ora il tasto ✎ la carica nell'editor, e Salva la aggiorna (oppure "Salva come nuova" per tenerne due versioni)
  - **Si costruiscono da dove vuoi**: dal look sullo schermo (con la sua miniatura), dai look salvati nel Look Bank, o dai preset
  - Riordino trascinando, duplica passo, anteprima di un passo singolo, durata totale sempre in vista, loop, import/export JSON
- `yarn check:sequences` — verifica che le playlist salvate con le versioni vecchie continuino a caricarsi, e che l'avanzamento della scaletta sia corretto

### Changed
- **Look Bank e scalette leggono lo stesso archivio di look**: erano due idee parallele, il Look Bank con nomi e miniature e le playlist con copie dei preset senza ne' l'uno ne' l'altro
- Le playlist salvate in precedenza si aprono come scalette: ogni passo eredita l'intervallo unico che aveva la lista. Niente da rifare

## [0.28.0-beta] — 2026-09-08

Passata di ottimizzazione su tutto il codice: niente di visibile cambia, l'app fa
meno lavoro per lo stesso risultato e smette di perdere memoria fra una sessione
e l'altra.

### Added
- `yarn check:beat` — controllo del rilevamento dei beat su un segnale sintetico a 120/128/140/174 BPM. Serve perche' la soglia adattiva puo' rompersi in silenzio: l'app continua a girare e semplicemente smette di trovare i beat

### Fixed
- **Gli LFO andavano fuori fase fra preview e proiettore**: il contatore delle battute e l'orologio degli effetti erano accumulati da ogni finestra per conto proprio, quindi dopo qualche minuto i parametri modulati mostravano fasi diverse sui due schermi. Ora viaggiano col resto dei dati audio, 30 volte al secondo
- **Import di media senza rete di sicurezza**: un'immagine corrotta o un video su un disco scollegato fallivano in silenzio; ora compare un avviso
- **Preset e playlist non salvati a spazio esaurito**: la scrittura falliva dopo che l'elenco era gia' aggiornato a schermo, e l'utente se ne accorgeva al riavvio successivo
- **Il contatore degli effetti diceva 21**: sono 35, ora e' derivato dall'elenco vero
- **La preview poteva restare nera** se il pannello veniva misurato a larghezza zero (schermo appena risvegliato): stessa guardia che la finestra di uscita aveva gia'
- **Modalita' dell'interfaccia non validata** al caricamento: un valore corrotto entrava direttamente nel layout

### Changed
- **Memoria rilasciata davvero alla chiusura del motore**: geometrie, texture bianca, texture degli ISF e ascoltatori restavano appesi a ogni ricreazione
- **Meno lavoro per fotogramma**: l'elenco dei parametri dell'effetto attivo non viene piu' ricostruito ogni volta, la modulazione audio non alloca piu' un oggetto per parametro, la mediana della soglia dei beat lavora su un buffer riusato invece di creare tre array e due ordinamenti a ogni fotogramma, e due bande di frequenza calcolate per nessuno sono state tolte
- **Un cambio scena dell'AutoVJ e' un solo aggiornamento di stato** invece di una decina nello stesso fotogramma, e il pannello effetti non si ridisegna piu' quando non e' cambiato niente
- **Gli slider degli overlay non mandano piu' un messaggio per fotogramma** alla finestra di uscita: raggruppati a 30 volte al secondo, come gia' facevano quelli del telefono
- **Il telefono non scarica piu' le immagini degli ISF** (in base64) e il mapping a ogni interrogazione: non li usa
- **Lo shader personalizzato non viene piu' inviato due volte** a ogni modifica
- Tolto codice mai chiamato: API legacy del motore, accessori duplicati, un impulso di beat calcolato a ogni fotogramma senza lettori

## [0.27.3-beta] — 2026-09-08

### Changed
- **I video overlay scorrono da disco invece di essere caricati in memoria**: ogni finestra costruisce il proprio elemento video dallo stesso file, e prima ognuna ne leggeva l'intero contenuto in RAM — due copie complete, con una clip da 1 GB il renderer moriva a meta' set. Ora il processo principale espone il file su un protocollo interno (`djg-media://`) e il video viene letto man mano che serve. Accetta solo percorsi con estensione video
- **Lo stato non viene piu' spedito alle altre finestre a ogni fotogramma**: trascinando uno slider l'app inviava lo snapshot completo (parametri di tutti gli effetti, mapping, angoli del mapping, immagini degli ISF in base64) 60 volte al secondo al processo principale e da li' alla finestra di uscita e al telefono. Ora al massimo 30 volte al secondo, con invio immediato al primo cambio e invio finale garantito: stessa reattivita', meta' traffico e nessun picco durante i trascinamenti

## [0.27.2-beta] — 2026-09-08

### Fixed
- **La preview zoomava cambiando la risoluzione di uscita** (segnalato dall'utente): scegliendo 1440p o 4K il pannello mostrava il quadrante in basso a sinistra ingrandito. `uResolution` riportava la risoluzione scelta mentre il buffer della preview e' limitato a 1080p, e tutti gli effetti calcolano le coordinate come `(gl_FragCoord.xy - uResolution*0.5) / uResolution.y`: con il centro dichiarato fuori dal buffer si vedeva un angolo. Ora `uResolution` riporta la dimensione reale del buffer; l'inquadratura resta identica perche' gli effetti normalizzano gia' su `uResolution.y`. **Lo stesso calcolo usa la scala della risoluzione dinamica: senza questa correzione il proiettore si sarebbe zoomato da solo sugli shader pesanti**
- **Il proiettore disegnava il doppio dei frame necessari**: il watchdog che tiene viva la finestra output quando il sistema sospende `requestAnimationFrame` scattava a 14 ms, sotto il periodo di un frame a 60 Hz (16,7 ms), quindi interveniva fra un frame e l'altro invece che solo in emergenza. Soglia portata a 40 ms, sopra anche il periodo di un proiettore 4K a 30 Hz
- **La risoluzione dinamica non interveniva mai**: i frame del watchdog spostavano il riferimento temporale usato per misurare il carico, quindi il frame successivo risultava sempre velocissimo e la media non superava mai la soglia. Uno shader pesante restava a frame rate basso invece di scalare i buffer
- **Schermo rosso con un effetto sconosciuto**: un id non valido (preset importato, comando dal telefono o da OSC, impostazioni salvate prima della rimozione di un effetto) arrivava a three.js come shader vuoto e faceva ripiegare sul suo materiale di default, che e' rosso pieno. Ora l'id viene validato e in ultima istanza si ripiega su un effetto vero
- **Salvataggio di un look che non si completava**: due richieste di cattura ravvicinate (salvare un look mentre l'app genera una miniatura) lasciavano la prima appesa per sempre

## [0.27.1-beta] — 2026-09-08

### Added
- `yarn check:shaders` — renderizza tutti e 35 gli effetti in headless a due istanti diversi e segnala compile error, immagini bruciate, vuote, piatte o statiche
- `yarn shader:preview <file.frag>` — anteprima headless di un singolo shader con la pipeline vera dell'app (GLSL ES 3.00, tone mapping ACES, esposizione), errori di compilazione stampati nella pagina invece di una schermata bianca

### Changed
- Gli strumenti di verifica vivono nel repo sotto `scripts/` invece che in una cartella temporanea: erano gia' stati persi una volta dalla pulizia di `/tmp`
- TODO riscritto: roadmap funzionalita' 2026-09-08 (18 voci in Serata / Preparazione / Qualita' visiva / Integrazione) e nuova sezione "Codice — miglioramenti" con 20 voci verificate file:riga dall'audit del codice
- Rimossa la dipendenza `zustand`, mai importata da nessun file

## [0.27.0-beta] — 2026-09-07

### Fixed
- **PROIETTORE NERO — risolto alla radice**: l'app non usa piu' il fullscreen di macOS per la finestra di output. macOS realizza il fullscreen con gli Spaces e su setup multi-monitor la superficie della finestra puo' restare congelata o finire su uno Space non mostrato: il motore continuava a disegnare (i log lo provano, migliaia di frame al secondo) mentre il proiettore restava nero, a volte con un lampo iniziale di immagine. Ora il proiettore e' una finestra senza bordi grande esattamente quanto lo schermo, portata sopra la barra dei menu: stesso risultato visivo, nessuna transizione che possa congelarla. E' il problema noto di Electron [#39572](https://github.com/electron/electron/issues/39572) / [#6036](https://github.com/electron/electron/issues/6036)
- La proiezione copre l'intero schermo: prima restavano 30px di scrivania in alto (macOS riserva lo spazio della barra dei menu su ogni display)
- Niente piu' lampo all'avvio: la finestra non viene piu' ri-mostrata ne' ridimensionata dopo il primo frame

## [0.26.7-beta] — 2026-09-07

### Fixed
- **"In attesa di segnale" appariva sopra un visual funzionante** — il cartello introdotto nella 0.26.5 si accendeva quando la finestra di controllo non aveva aggiornamenti da inviare, anche con il proiettore che disegnava correttamente. Ora compare solo se il rendering e' davvero fermo

### Added
- **Controllo del proiettore prima delle release** (`yarn check:output`) — avvia l'app, cattura il frame che la finestra output sta realmente dipingendo e boccia la build se e' nero, uniforme o congelato: i contatori di frame da soli non bastavano a garantire che sullo schermo ci fosse qualcosa

## [0.26.6-beta] — 2026-09-07

### Fixed
- **Proiettore nero quando l'app parte gia' in fullscreen** — il fullscreen veniva applicato prima che la finestra di output avesse disegnato il primo frame: la transizione di macOS coglieva una finestra non ancora attiva e restava nera. Ora si va a schermo intero solo dopo che il proiettore ha davvero disegnato (con timeout di sicurezza)
- **Microfono chiesto due volte al primo avvio** — l'onboarding e il pannello audio chiedevano l'accesso contemporaneamente per leggere i nomi dei dispositivi. Ora la richiesta e' una sola, condivisa

## [0.26.5-beta] — 2026-09-07

### Added
- **Cartello "in attesa di segnale" sul proiettore** — se la finestra di output e' sullo schermo ma non riceve contenuto (o il rendering si e' fermato), lo scrive sul proiettore invece di restare nera: cosi' si distingue subito una finestra assente da una finestra presente ma senza segnale. Sparisce da sola appena il contenuto arriva

## [0.26.4-beta] — 2026-09-07

### Fixed
- **Proiettore che finiva sul portatile** — con qualche entrata/uscita dal fullscreen la finestra di output migrava sullo schermo del computer (macOS risolve il fullscreen sullo schermo corrente) e il secondo schermo restava nero. Ora l'output e' ancorato al suo display: ogni fullscreen lo riporta li', e un controllo periodico lo rimette a posto se il sistema lo sposta
- **Schermo nero silenzioso** — un blackout dimenticato o il master a zero rendevano il proiettore nero senza spiegazioni. Ora compare un avviso rosso "PROIETTORE NERO" con il motivo e un bottone Ripristina

### Added
- **Battito del proiettore nel log** — ogni 5 secondi il log di sessione registra frame, dimensioni, effetto, master, blackout e quanti aggiornamenti di stato sono arrivati: un proiettore nero adesso si spiega dal file

## [0.26.3-beta] — 2026-09-07

### Fixed
Rassegna di tutti i 35 effetti con render reali: quattro erano difettosi.
- **Matrix** — era rumore statico, non pioggia di codice: la scia era calcolata da un valore identico per tutta la colonna, quindi nessun gradiente verticale. Ora sono colonne che cadono con testa luminosa e scia che sfuma
- **Lattice (raymarch)** — la camera finiva dentro la struttura e riempiva lo schermo con una faccia gigante. Ora c'è un tunnel scavato lungo il percorso: si vola dentro il reticolo
- **Lissajous** — puntini sparsi invece della curva: campionava punti troppo distanti fra loro. Ora la curva è continua (distanza dai segmenti)
- **Fractal** — tinte piatte dentro e fuori: quasi tutti i punti esterni ricevevano lo stesso colore. Ora scala espansa e orbit trap, con struttura interna e filamenti

## [0.26.2-beta] — 2026-09-07

### Added
- **Log di sessione su file** — ogni avvio scrive in `~/.djtographikz/logs/`: errori del programma, della finestra di controllo **e della finestra output**, piu' la topologia degli schermi e dove finiscono le finestre. Si apre dal menu **?** -> "Apri log della sessione": per segnalare un problema basta allegare il file (restano le ultime 10 sessioni)

### Fixed
- **Effetto Vortex rifatto** — disegnava una macchia piatta invece della spirale: la funzione dei bracci era invertita e copriva quasi tutto lo schermo. Ora sono spire sottili che confluiscono in un cuore luminoso
- **Proiettore su Space diverso (macOS)** — la finestra output viene ora fissata su tutti gli Space: uno dei modi in cui il secondo schermo resta nero pur risultando "visibile" al sistema
- La risoluzione non crolla piu' al 30% quando il watchdog di rendering subentra: i frame temporizzati non vengono piu' scambiati per GPU in affanno

## [0.26.1-beta] — 2026-09-07

### Fixed
- **Secondo schermo nero — causa trovata e risolta**: macOS sospende `requestAnimationFrame` quando considera la finestra del proiettore non visibile (coperta da un'app a schermo intero, occlusa, display in stand-by). Il loop di rendering moriva **dopo il primo frame**, quindi il proiettore restava congelato sul nero iniziale, prima ancora di ricevere lo stato. Ora un watchdog tiene vivo il frame anche quando rAF tace (verificato: prima si fermava al frame 1, ora prosegue)
- Il letterbox non può più produrre un buffer 0×0 (finestra non ancora impaginata) e la dimensione viene ricontrollata a ogni frame, così il proiettore si riprende da solo se la finestra cambia senza emettere eventi
- **Errori della finestra output ora visibili nel log** — prima venivano ingoiati in silenzio: è il motivo per cui questo bug è rimasto invisibile così a lungo

## [0.26.0-beta] — 2026-09-07

### Changed
- **BPM v4** — envelope degli onset su **griglia fissa a 100Hz con timestamp reali** (il jitter del frame rate e la risoluzione dinamica non spostano più il tempo: errore max ±0.5%, prima ~±1.5%), **voto a doppia banda** (kick + spettro pieno: il tempo regge anche nei breakdown senza cassa), e **prior di genere**: il genere scelto nell'AutoVJ centra la ricerca del tempo (dnb cerca intorno a 174, ambient a 95 — gli errori d'ottava spariscono). 10 casi di test sintetici tutti verdi, incluso frame timing casuale 12-24ms

## [0.25.1-beta] — 2026-09-07

### Fixed
- **PS2 e Snow rifatti da zero** (il primo tentativo era piatto e brutto — verificato con render reali stavolta): le torri PS2 sono ora **prismi 3D veri** (raycast a colonne con facce, occlusione, corridoio di camera, riflessi e lucciole nella nebbia blu); la pista da snowboard ha **camera che banka in curva**, alberi e porte slalom proiettati in 3D con bandierine, tavola in campo, spray e salto sul kick

## [0.25.0-beta] — 2026-09-07

### Added
- **Categoria Videogame** — 2 effetti nuovi (35 totali): **PS2** (le torri della boot screen PlayStation 2: prismi luminosi nella nebbia blu, camera orbitante, il kick alza torri nuove) e **Snow** (gameplay snowboard alla 1080°: pista pseudo-3D che serpeggia, porte slalom, spray di neve, salto sul kick, velocità dai bassi)
- **2 generi AutoVJ nuovi** — Tech House (groove caldo, geometrie morbide) e Psytrance (frattali e caleidoscopi acidi): 10 generi totali

### Changed
- **Preset AutoVJ ampliati** — ogni genere passa da ~9 a ~14 scene curate: 136 scene totali, 126 mapping audio, con varianti accordate degli stessi effetti e i nuovi effetti videogame distribuiti dove hanno senso (PS2 in ambient/trance/minimal, Snow in trance/dnb)

## [0.24.0-beta] — 2026-09-07

### Added
- **12 effetti nuovi (la libreria passa a 33)** — Lasers (fasci con sweep), Strobe (LED wall a pattern sul kick), Vortex (spirale ipnotica), Terrain (synthwave), Orbits (sistemi orbitali con scie), Shatter (voronoi che esplode sul kick), Moiré (op-art), City (skyline-equalizer), Neon (poligoni nested), Ink (inchiostro marmorizzato), Lattice (raymarch 3D infinito), Ripples (acqua con onde dai colpi) — tutti col vocabolario audio esteso e 2-3 parametri curati

### Changed
- **AutoVJ a scene curate** — ogni genere ora ruota su ~9 scene complete (effetto + parametri accordati + mapping audio/LFO scelti musicalmente) invece di soli nomi di effetto: 73 scene, 70 mapping. Il cambio non eredita più i parametri rimasti dalla sessione — ogni switch è un look che funziona

## [0.23.0-beta] — 2026-09-07

### Added
- **Notifica aggiornamenti** — l'app controlla le release GitHub ogni 6 ore e mostra un toast "Nuova versione X — Scarica" che apre la pagina di download (le build non firmate non possono auto-installarsi, quindi il flusso onesto è notifica + link)
- **Projection mapping (keystone/quad-warp)** — pannello Mapping: trascina i 4 angoli per adattare l'immagine a un proiettore storto; omografia calcolata su CPU, warp nel master shader, nero fuori dal quad, stato sincronizzato sull'output e persistito, reset con Annulla
- **Luci DMX via ArtNet** — pannello Luci DMX: PAR RGB che seguono la palette e pulsano con energia/bass/beat, flash sul beat opzionale; UDP :6454 broadcast o verso un nodo specifico, universo/canale base/numero fixture configurabili — nessun hardware richiesto oltre a un'interfaccia ArtNet

## [0.22.1-beta] — 2026-09-07

### Fixed
- **Finestra output ridimensionata: niente più video deformato** — il canvas mantiene il rateo della risoluzione di output con letterbox (bande nere) invece di stirarsi alla forma della finestra; verificato con cattura reale a 800×700

## [0.22.0-beta] — 2026-09-04

### Changed
- **Effetto Fire rifatto** — domain-warped fbm (le fiamme leccano e si arricciano invece di scorrere rumore statico), rampa di temperatura tinta dalla palette (glow → corpo → caldo → cuore bianco), letto di braci sul fondo, scintille con sfarfallio; il kick fa balzare la fiamma, i bassi ne alimentano il vigore, gli alti accendono le scintille

## [0.21.1-beta] — 2026-09-04

### Fixed
- **Finestra output decentrata**: il fullscreen veniva applicato prima che la finestra fosse pronta (regressione 0.14.0) — ora aspetta `ready-to-show` e riapplica i bounds del display
- La risoluzione dinamica non scatta più durante l'avvio (warmup portato a ~5 secondi: lo spawn della finestra output rallenta i primi frame)

## [0.21.0-beta] — 2026-09-04

### Changed
- **Pass di performance sul motore**: niente depth/stencil buffer (pipeline a quad fullscreen, non servono — meno memoria e banda), clear rimossi prima dei pass opachi (12+ per frame risparmiati), `powerPreference: high-performance` (su laptop dual-GPU usa la discreta)
- **Blackout a costo zero** — a schermo nero la GPU riposa invece di renderizzare frame moltiplicati per zero
- **Post FX con wet a 0 saltati** — un effetto in catena col fader a zero non costa più nulla
- La risoluzione dinamica ignora gli spike isolati (compilazione shader, GC): il cambio effetto non fa più scalare la risoluzione

## [0.20.1-beta] — 2026-09-04

### Fixed
- Risoluzione dinamica più aggressiva per i raymarcher volumetrici (es. "Cloudy Shapes": 32 step × 8 shadow step per pixel) — passo di riduzione proporzionale al ritardo (da 15fps converge a fluido in ~1s invece di 12), pavimento al 30% invece del 50%

## [0.20.0-beta] — 2026-09-04

### Added
- **Risoluzione dinamica** — gli shader pesanti (raymarcher ISF) non fanno più laggare tutto: se il frame rate scende sotto ~42fps i buffer di rendering scalano automaticamente (fino al 50%) e risalgono da soli quando c'è margine; mai durante una transizione, warmup all'avvio, ogni finestra si adatta per conto suo. `uResolution` resta quella di output, quindi l'inquadratura non cambia.

## [0.19.0-beta] — 2026-09-04

### Changed
- **Lettura BPM di nuova generazione** (tecniche da BTrack/aubio/Mixxx): onset **SuperFlux** (flux contro il massimo locale del frame precedente — i glissato e i pad non contano più come colpi), tempo via **comb filterbank a 4 armoniche** sull'autocorrelazione con **prior di Rayleigh** a 126 BPM (gli errori d'ottava si risolvono verso il range club), interpolazione parabolica per precisione sub-frame, mediana degli ultimi 5 candidati (una finestra sporca non strappa il tempo). Test: 90/124/130/150/174 BPM entro ±2, cambio tempo 130→140 riagganciato in 5 secondi.

## [0.18.0-beta] — 2026-09-04

### Changed
- **Motore audio riscritto (BeatTracker)** — onset in scala logaritmica (indipendente dal volume), soglia mediana+MAD (regge i build-up), peak-picking anti doppi trigger, **fase agganciata con PLL** (correzione morbida, mai strappi sui falsi beat), rilevamento anti-fase (se si aggancia sugli hats si corregge da solo), **stima BPM propria** ad autocorrelazione sulla banda kick (niente alias 3:2 dagli hats) che copre i buchi della libreria, downbeat stimato dall'energia dei 4 slot. Verificato con pattern sintetici: 130/174/124 BPM entro ±2, 100% dei beat allineati, zero doppi, silenzio muto.
- **Mappatura parametri rifatta** — ogni parametro ha una **chip colorata** (verde=bass, ambra=mid, azzurro=high, rosso=beat, viola=LFO) che mostra sorgente e profondità; tocca la chip e si apre un editor con griglia di sorgenti a bersagli grandi, slider profondità e velocità LFO a bottoni. Niente più menu a tendina microscopici.

## [0.17.0-beta] — 2026-09-04

### Added
- **Preview riducibile** — bottone "▾ riduci" sulla preview: diventa una striscia da 150px e i pannelli prendono lo spazio; persistito, disattivo in modalità LIVE

### Changed
- Nomi degli shader ISF su due righe invece dell'ellissi — si legge il nome completo
- Errori shader dettagliati anche per i fallimenti di **link** (varying mancanti, ecc.): niente più "unknown GLSL error"

## [0.16.1-beta] — 2026-09-04

### Fixed
- Hoisting degli init globali ISF più robusto: dichiarazioni multiple sulla stessa riga (`float a = 1., b = TIME;`) gestite senza corrompere il codice, `true`/`false` riconosciuti come costanti, commenti a blocco ignorati nel conteggio delle graffe — verificato su tutti i 3.722 generator del sito

## [0.16.0-beta] — 2026-09-04

### Changed
- **Smart map v2** — non più solo nomi: analizza il sorgente GLSL per capire cosa fa davvero ogni parametro (scala le coordinate → bass, alimenta i colori → LFO lento, dentro sin/cos col tempo → LFO saw, soglie/branch → beat), pesa la profondità sull'impatto (uniform usate ovunque = modulazione più gentile) e applica un budget di ruoli (max 2 parametri per banda audio, gli altri su LFO sfalsati) così il risultato respira invece di strobare tutto insieme

## [0.15.0-beta] — 2026-09-04

### Changed
- **Smart map spostato e potenziato** — ora è in testa al pannello **Parametri** (visibile per qualsiasi effetto, non solo ISF): euristica più ricca (beat/strobe, hue/palette su LFO lento, phase/wave su saw, bool pulsati sul beat), abbassa la base dei parametri troppo alti per dare headroom alla modulazione, e il toast ha **Annulla** che ripristina valori e mapping precedenti

### Fixed
- **Shader ISF che non compilavano** ("global variable initializers must be constant expressions", "l-value required"): gli inizializzatori globali non costanti (legali su GL desktop, vietati in WebGL) vengono spostati automaticamente in cima a `main()`, e gli input color/point2D sono ora variabili vere (assegnabili) invece di `#define`

## [0.14.0-beta] — 2026-09-04

### Added
- **Libreria ISF online** — "Sfoglia online…" nel pannello Effects: cerca tra ~3.700 generator di editor.isf.video (con thumbnail, ordinati per stelle) e importali con un click in `~/.djtographikz/isf`
- **Import file ISF** — "Importa file…" accetta `.fs`/`.frag`/`.glsl` e gli **.zip scaricati dal sito** (estrae il `.fs`, il `.vs` non serve); errore di parsing mostrato subito nel toast
- **Smart map** — un tasto mappa automaticamente i parametri dello shader ISF attivo sull'audio (bass/mid/high/energy/beat/LFO) in base al nome del parametro
- **Input image negli ISF** — gli shader con input `image` ora caricano: un bottone per input permette di scegliere l'immagine, che arriva anche alla finestra output
- Compatibilità ISF estesa: input `color`/`point2D` fissati al default, `long` come slider, `event` mappato sul beat, input "mouse" animato con drift automatico, macro `IMG_*`/`PASSINDEX`/`TIMEDELTA`/`DATE`

### Fixed
- **Fullscreen output**: avanti/indietro ripetuto poteva lasciare lo schermo nero — colpa del mix tra fullscreen nativo e `simpleFullScreen` su macOS, ora si usa solo il secondo ovunque (toggle, creazione finestra, cambio display)
- Nome app nei menu: `app.setName('DJtoGraphikz')` — in sviluppo la barra macOS mostra comunque "Electron" (è l'Info.plist del binario dev), l'app pacchettizzata mostra il nome giusto

## [0.13.1-beta] — 2026-09-04

### Fixed
- **Telefono: rilevamento app chiusa** — se l'app si chiude (o cade il wifi) la pagina mobile mostra un banner a schermo intero "App non raggiungibile" dopo 2 poll falliti, invece di restare con i controlli congelati; sparisce da solo al ritorno della connessione

## [0.13.0-beta] — 2026-09-04

### Added
- **Release automatiche multi-piattaforma** — GitHub Action su ogni tag `v*`: compila e pubblica gli installer per macOS (.dmg), Windows (.exe) e Linux (.AppImage) nella release GitHub; badge e sezione Download nel README puntano sempre all'ultima versione
- Icona anche per le build Windows/Linux (build/icon.png dall'SVG sorgente)

### Changed
- Regola di progetto in CLAUDE.md: README sempre allineato allo stato dell'app

## [0.12.0-beta] — 2026-08-28

Batch usabilità + redesign: l'intera roadmap U1-U5 e D1-D8 in una release.

### Added
- **PANIC** (tasto P + bottone) — un gesto riporta a stato sicuro: post azzerati, crossfade/motion blur 0, master 1, blackout/freeze off, AutoVJ off
- **Indicatori live in top bar** — pallino che pulsa col beat (grigio se l'audio non gira), banner ambra durante la riconnessione audio, chip stato finestra output (display + fullscreen) con bottone Riapri
- **Toast azioni esterne** — quando un comando arriva da telefono o OSC l'operatore vede cosa è successo ("Look 3 · telefono"); gli stream degli slider si compattano
- **Menu aiuto vero** — "?" apre Scorciatoie (cheat-sheet, anche col tasto ?), Guida rapida in italiano, Rifai configurazione
- **Onboarding v2 + 8 look di fabbrica** — il Look Bank non parte mai vuoto: Tunnel Acid, Kaleido Trance, Dark Grid, Fluid Ambient, Strobo Glitch, Sacred Minimal, Fire Gabber, Starfield Chill (alcuni già con mappature audio/LFO)
- **Modalità LIVE** — terza vista accanto a Simple/Pro: preview massima + striscia Look Bank, nient'altro; beat flash opzionale sul bordo preview
- **Look Bank pro** — rinomina col doppio click, riordino drag&drop
- **Undo leggero** — cancellazioni (look, media, binding MIDI) con toast "Annulla" 5s
- **Remote**: vibrazione al tap, layout landscape con rail laterale, favicon occhio

### Changed
- **Redesign completo** — design system a token (spaziature, tipo min 11px, elevazioni stratificate, accent verde solo per stati attivi), slider/select/campi/bottoni custom con focus visibile, scrollbar custom, micro-motion 140ms con rispetto di prefers-reduced-motion, grana scanline impercettibile sul fondo
- **Top bar a gruppi logici** (brand · modalità · trasporto · cattura/output · aiuto) con icone SVG coerenti al posto delle emoji, mini-logo occhio
- **UI tutta in italiano** — termini tecnici DJ/VJ restano in inglese (wet, beat, crossfader…); tooltip sistematici con hotkey su ogni controllo
- **Sidebar destra ad accordion** — un pannello aperto alla volta (Media/Preset/Shader/MIDI), stato persistito; il Look Bank resta sempre disponibile
- README riscritto in italiano: quick-start in 7 passi per la prima serata

## [0.11.0-beta] — 2026-08-28

### Added
- **MIDI learn** — pannello MIDI (Pro, sidebar destra) su Web MIDI nativa: armi Learn su un target, muovi un controllo sul controller e il binding è fatto (persistito). Target: master, crossfade A/B, motion blur, wet/dry dei 9 post, i 5 controlli grade, trigger tap/blackout/freeze/AutoVJ e i 16 slot del Look Bank. CC = fader (o bottone con soglia), note = trigger; i comandi passano dallo stesso dispatch di telefono e OSC

### Changed
- Dispatch comandi unificato in App: telefono, OSC e MIDI guidano l'engine dallo stesso switch

## [0.10.0-beta] — 2026-08-28

### Added
- **Media library persistente** — immagini/GIF/video importati vengono copiati in `~/.djtographikz/assets` e compaiono nella sezione Libreria del pannello Media: dopo un riavvio si ri-aggiungono con un tap (la webcam è un device, non si persiste)
- **Text overlay** — testo con color picker nel pannello Media, renderizzato su canvas trasparente nella pipeline overlay: opacity/scale/offset/displace e tutti i post-FX si applicano gratis, sincronizzato alla finestra di output
- **OSC input** — server UDP su :9700 (TouchOSC e qualsiasi controller OSC): `/djg/brightness`, `/djg/crossfade`, `/djg/effect` (per nome o `/djg/effect/N`), `/djg/post`, `/djg/look/N`, `/djg/grade/*`, `/djg/param/<chiave>` (scalato al range reale), blackout/freeze/autovj/tap/motionblur; throttle per address, parser OSC 1.0 con bundle
- **Thumbnail effetti** — le griglie diventano scene card visive: cattura automatica dal vivo quando l'effetto è pulito a schermo (niente custom shader/crossfade/blackout), cache locale, l'AutoVJ popola la banca da solo
- **Libreria ISF su cartella** — i generator in `~/.djtographikz/isf` compaiono come categoria ISF nel pannello Effects; quelli rotti o non-generator sono elencati come ignorati con l'errore GLSL esatto alla selezione

## [0.9.0-beta] — 2026-08-28

### Added
- **Logo e icona app** — marchio vettoriale disegnato a mano (occhio con cuffie DJ sopra e bozza di console sotto, verde neon su dark come l'identità dell'app): `build/icon.svg` sorgente, `build/icon.icns` generata con margini Apple standard e collegata a electron-builder — il .dmg non usa più l'icona default di Electron

## [0.8.0-beta] — 2026-08-28

### Added
- **LFO come sorgente parametri** — sine/saw/square accanto a bass/mid/high in ogni mappatura, sincronizzati al tempo (rate in battute: 1/4…32, default 4 = una battuta); funzionano anche sull'output window e dal telefono (le sorgenti arrivano da /defs)
- **Registrazione WebM** — bottone 🔴 in top bar: registra la preview (VP9, 12Mbps, chunk da 1s), ⏹ salva il file. Zero dipendenze

### Removed
- Dead code: API template IPC mai usata (save/load/list/delete) e componente TemplateManager orfano

## [0.7.2-beta] — 2026-08-18

Batch di hardening da audit completo (24 finding verificati nel codice).

### Fixed
- **Loop di render protetto** — un'eccezione in un frame (GIF rotta, listener) non congela più il proiettore per il resto della serata: rAF in `finally`
- **Custom shader sul proiettore** — ora viaggia nello snapshot di stato: qualsiasi slider toccato non fa più tornare l'output all'effetto stock; lo shader sopravvive anche al riavvio; l'output ricompila solo se il sorgente cambia
- **Look/preset ora salvano i parametri** — valori + mappature audio + shader custom: richiamare un look riproduce ciò che mostra la thumbnail
- **Audio recovery con backoff** — dopo un retry fallito riprova con backoff esponenziale (1s→30s) invece di arrendersi per sempre
- **Finestra output ricreabile** — handshake all'avvio (stato + overlay replayati al caricamento), ricreazione automatica su crash del render process e su richiesta dopo una chiusura accidentale
- **Teardown media completo** — rimuovere una webcam spegne la camera (track.stop), rimuovere un video libera il blob (revokeObjectURL)
- **Cambio risoluzione col freeze attivo** non svuota più il frame congelato
- **Beat-sync senza beat** — i cambi effetto in coda partono comunque dopo 2s senza beat
- **Pannelli sempre sincronizzati** — effetto/chain/grade/crossfade/parametri seguono i cambi da telefono, AutoVJ, hotkey e preset (prima si aggiornavano solo al mount; SimplePanel partiva sempre da tunnel)
- **BPM live sul telefono** — /state ora porta bpm/energy dal canale audio (prima si aggiornava solo alle azioni utente)
- **AutoVJ sincronizzato col telefono** — toggle e genere confermati via stato, inclusi gli spegnimenti silenziosi da hotkey
- **Multi-telefono** — fino a 4 dispositivi abbinati; il secondo non slogga più il primo
- **Parametri sul telefono con shader custom** — usava i valori dell'ultimo effetto stock
- **Transizione `wipe-down`** mancava dal pannello desktop (solo da telefono)
- **GIF: cap memoria** — max 720px lato lungo e 240 frame (~1GB → ~350MB caso peggiore, GIF tipiche intatte)
- **Gestione WebGL context loss** (preventDefault + resetState su restore)
- Immagini corrotte: errore invece di promise appesa

### Added
- **Preferenze persistenti**: transizioni (tipo/durata/beat-sync), velocità colori, config palette-cycling, e impostazioni audio (device, gain, sensitivity, BPM mode) con riavvio automatico dell'analisi se era attiva

## [0.7.1-beta] — 2026-08-18

### Fixed
- **Webcam nell'app pacchettizzata**: mancava l'entitlement `com.apple.security.device.camera` — con l'hardened runtime la webcam veniva rifiutata nel .dmg (in dev funzionava); descrizione d'uso in italiano
- `author` in package.json (warning di electron-builder rimosso)

## [0.7.0-beta] — 2026-08-18

### Added
- **Look Bank** — griglia 4×4 di look con thumbnail reale (screenshot al salvataggio): click su slot vuoto = salva il look completo, click = applica con transizione, Shift+click = sovrascrivi, hotkey Shift+1..0 per i primi 10 slot (`e4c4572`)
- **Vocabolario audio esteso** — nuovi uniform su tutti gli effetti (anche custom/ISF): `uBassHit`/`uMidHit`/`uHighHit` (onset per banda: kick / synth / hats, soglia adattiva), `uBassTime`/`uHighTime` (clock gated: avanzano solo quando la banda suona — il breakdown congela, il drop riparte), `uSub`/`uPresence` (`f74525c`)
- **50 parametri curati sui 21 effetti** — 2-3 uniform veri per effetto (segments, density, zoom, iterations, twist…), tutti con slider + mappatura audio (source + depth) già nel pannello e sul telefono; default identici al look precedente; starfield/glitch/fire usano già il nuovo vocabolario (`95a6c27`)
- **Remote mobile a parità completa** — la pagina del telefono controlla tutto: Look Bank con thumbnail, parametri dell'effetto attivo con mappatura audio, catena post con wet/riordino/rimozione, grade, motion blur, blend mode, transizioni, deck B. Redesign touch-first: striscia BLACK/FREEZE/TAP+master+BPM sempre visibile, tab LIVE/FX/MIX/COLORI/SETUP, target ≥48px (`8dc6a79`)
- **Remote sempre allineato** — la pagina si costruisce dai dati: cataloghi (effetti, post, palette, generi, blend, transizioni) inviati dal renderer e serviti da `GET /defs` insieme alla versione dell'app; i cataloghi in App.tsx sono vincolati ai tipi dell'engine, quindi aggiungere un effetto senza esporlo al remote non compila (`8dc6a79`)
- **Pannello Media unificato** — immagini/GIF, video e webcam in un solo flusso con card identiche (stessi slider, stessi filtri — la pipeline era già comune); thumbnail live 2fps per video/webcam, scelta della camera quando ce n'è più di una, errori inline in italiano (`e9909ee`)

### Changed
- **AutoVJ: Bag + downbeat** — effetti/post/palette pescati senza ripetizioni finché il sacchetto non si svuota (stile Resolume) e switch eseguiti sul downbeat (aggancio al barPhase, timeout di sicurezza ~2 battute); il bias per energia resta sul ritmo degli switch (`023c316`)
- Flusso git documentato in CLAUDE.md: main sempre stabile, branch per batch, merge `--no-ff` + tag di release

### Fixed
- Riapplicato il debounce della persistenza andato perso da `f299622` (il commit lo dichiarava ma App.tsx non era stato staged) (`833215b`)

## [0.6.1-beta] — 2026-08-18

### Fixed
- **Ingresso audio che moriva** (spesso notato collegando il remote): l'AudioContext di Chromium può morire da solo ("The AudioContext encountered an error from the audio device") — ora niente più `sampleRate: 44100` forzato (resampling su hardware 48k, causa nota dell'errore) e **auto-recovery**: context sospeso → resume, context chiuso o track del mic terminata → restart automatico dell'analisi entro 1s sullo stesso device
- **Lag col remote**: `localStorage.setItem` sincrono girava ad ogni stato emesso (~16 scritture/s trascinando uno slider dal telefono) — ora debounce 400ms; gli slider della pagina mobile mandano il valore finale al rilascio e `/state` è `no-store`

## [0.6.0-beta] — 2026-08-18

### Added
- **Web remote dal telefono** — server HTTP nel main process (zero framework, porta 9666+): bottone 📱 mostra QR + codice di abbinamento a 6 cifre; il telefono sulla stessa wifi apre il pannello mobile e controlla tutto — blackout/freeze/tap BPM, master, effetti, crossfader A/B, deck B, post-FX, palette, AutoVJ e genere
- **Sicurezza pairing** — codice per sessione, token via crypto.randomBytes, confronto timing-safe, lockout 60s dopo 8 tentativi, "Nuovo codice" revoca i telefoni collegati
- Stato live sul telefono: polling di /state evidenzia effetto/post/blackout attivi

## [0.5.2-beta] — 2026-08-06

### Fixed
- Sidebar davvero non scrollabile (lista effetti tagliata dopo Organic): i pannelli sono flex children con `flex-shrink:1` — quello con `overflow:hidden` (EffectPanel) ha `min-height:0` e veniva schiacciato all'altezza del viewport invece di far overfloware la sidebar. Ora `flex-shrink:0` su tutti i figli delle sidebar

## [0.5.1-beta] — 2026-08-06

### Fixed
- Shader custom/ISF rotti venivano accettati e spammavano `useProgram: program not valid` + feedback-loop GL ogni frame: three.js compila solo al primo render, ora `setCustomShader` valida con un render di prova via `renderer.debug.onShaderError` e respinge mostrando l'errore GLSL esatto nell'editor
- Pannello Effects non scrollabile: rimosso il box di scroll annidato (60vh) — scrolla la sidebar
- Scroll difficile in modalità Pro: la rotella sui valori numerici catturava sempre l'evento; ora regola il valore solo dopo un click sul campo

## [0.5.0-beta] — 2026-08-06

### Added
- **Parametri per effetto** — Speed e Reactivity su tutti i 21 effetti; ogni parametro mappabile a bass/mid/high/energy/beat con depth ±100% (`8d3108b`)
- **ISF generator import** — header JSON → slider automatici audio-mappabili, transpile a convenzioni interne; generator-only con errori chiari per filtri/multi-pass (`453b382`)
- **Onboarding primo avvio** — device → genere → via, rilanciabile dal bottone "?" (`3b633a0`)
- **Modalità Simple / Pro** — vista minimale di default (Auto VJ, griglia effetti grande, palette), tutto il resto dietro il toggle Pro (`3b633a0`)
- **Hotkey estesi** — 1-0 effetti, Q/W/E/R post-FX, Space tap BPM (`c5ddf48`)
- **Persistenza impostazioni** — look completo (effetto, chain, colori, deck, grade, parametri) ripristinato all'avvio (`c5ddf48`)
- **Selettore monitor** per la finestra di output (`c5ddf48`)
- **BPM ×½ / ×2** — correzione rapida half/double tempo (`c5ddf48`)
- **Screenshot PNG** dal bottone 📷 (`c5ddf48`)

### Fixed
- Webcam/video overlay renderizzato capovolto — doppio flip Y rimosso (`2fc4662`)

## [0.4.0-beta] — 2026-08-06

### Added
- **Tone mapping ACES + output sRGB** — i neon saturi non clippano più a bianco sul proiettore (`dd7ba36`)
- **Bloom con threshold** — prefiltro luminanza + blur separabile a mezza risoluzione (`dd7ba36`)
- **Color grade master** — exposure, contrast, saturation, lift, vignette come pass finale sempre attivo (`dd7ba36`, `1ab911a`)
- **Deck A/B + crossfader** — 5 blend mode: mix, add, screen, multiply, difference (`1ab911a`)
- **Post-FX chain riordinabile** con wet/dry per effetto (`1ab911a`)
- **Motion blur temporale** — accumulo frame (`dd7ba36`)
- **Feedback con displacement** — trail che si arriccia su campo di noise, stile TouchDesigner (`dd7ba36`)
- **Video clip + webcam** come layer overlay o displacement map (`1ab911a`)
- **Blackout, Freeze, Master brightness** con hotkey B / F / [ ] (`a0955ee`)
- **Beat phase / bar phase** — rampe continue 0-1 per anticipare il beat negli shader (`40242fa`)
- **Envelope follower** attack veloce / release lento, **auto-gain** e **noise gate** (`40242fa`)
- **Antialiasing procedurale** — larghezza bordi da `fwidth()` sugli shader geometrici (`dd7ba36`)
- Preview allineata all'output: `uResolution` segue la risoluzione di uscita (`1ab911a`)

## [0.3.1-beta] — 2026-08-06

### Fixed
- Transizioni tra effetti molto più lente della durata impostata (`getDelta()` consumato da `getElapsedTime()`)
- Pipeline duplicata (~500 righe) tra finestra di controllo e output — l'output ora riusa `Engine` in modalità remote
- Avanzamento playlist a beat perdeva la maggior parte dei beat (polling 20Hz su un flag che vive un frame)
- `gifSync` non sincronizzato alla finestra di output
- Nome file asset rotto su Windows (split su `/`)
- Componenti morti rimossi (Sidebar, OutputPreview)

## [0.3.0-beta]

Baseline: 21 effetti GLSL, 9 post-FX, 16 palette, beat/BPM detection, overlay immagini/GIF, preset e playlist, dual window, AutoVJ 8 generi, shader editor live.
