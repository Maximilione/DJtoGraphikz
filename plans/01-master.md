# Piano — DJtoGraphikz

Due tracce indipendenti, nate da due richieste diverse. Possono procedere in
parallelo: non condividono file.

**Stato al 2026-12-03 (app a v0.83.1-beta).** Traccia A chiusa: A1–A4 rilasciate
in v0.36.0–v0.39.0-beta, verifica finale V fatta (contro-audit 21/30, REFINE);
restano solo i controlli manuali segnati in `02-track-a-redesign.md`. Traccia B
aperta: di B1 esiste una parte nel codice, B2 e B3 non sono iniziate (dettaglio in
cima a `03-track-b-logging.md`).

| Traccia | Da dove viene | Dove sta |
|---|---|---|
| **A — Redesign dell'interfaccia** | Audit Rams, 11/30, verdetto REDESIGN (`DESIGN-IS-2026-09-14/03-verdict.md`) | `plans/02-track-a-redesign.md` |
| **B — Logging strutturato + invio remoto** | Richiesta diretta dell'utente | `plans/03-track-b-logging.md` |

**Prima di ogni fase, di entrambe le tracce: leggere `plans/00-allowed-apis.md`.**
È la lista delle API rilevate a v0.35.0-beta: i numeri di riga e i conteggi non
sono più attuali (vedi la nota in cima a quel file). La verità corrente sta in
`docs/ARCHITECTURE.md`, `src/preload/index.ts` e `src/engine/Engine.ts`: se una
API non è lì, non esiste — cercarla nel codice prima di usarla, non inventarla.

## Ordine consigliato

1. **B1** per primo, anche se la traccia A è più urgente. È piccolo, non tocca
   nessun file della UI, e dà osservabilità strutturata proprio mentre la UI
   viene riscritta — cioè quando serve di più.
2. **A1**, **A2**, **A3**, **A4** in ordine: A1 fa le fondamenta su cui le altre
   appoggiano, A2 è la causa singola di tre voti bassi dell'audit.
3. **B2**, **B3** quando conviene.
4. **V** alla fine di ogni traccia.

## Regole di lavorazione (da `CLAUDE.md`, non negoziabili)

- Ogni fase è **un batch**: branch `feat/<tema>` o `fix/<tema>`, un commit per
  task logico, Conventional Commits, niente commit "wip".
- Fine batch: bump di `package.json` (SemVer, suffisso `-beta`), voce in
  `CHANGELOG.md`, commit `chore(release): vX.Y.Z-beta`, merge su `main` con
  `--no-ff`, push di main. **Niente tag a ogni batch** (regola in `CLAUDE.md`
  dal 2026-10-01): il tag annotato, con l'elenco delle versioni che comprende,
  si mette ogni 5 versioni o a fine giornata di lavoro, la prima delle due.
- README bilingue (`README.md` + `README.it.md`) aggiornato nello stesso batch
  se la fase cambia qualcosa che l'utente vede.
- Verifica minima prima di committare:
  `npx tsc -p tsconfig.web.json --noEmit && npx tsc -p tsconfig.node.json --noEmit && yarn build`
- **Prima di ogni tag: `yarn check:output`.** Avvia l'app sulla macchina
  dell'utente: **una volta per release, non a ripetizione per diagnosi.** Per i
  batch intermedi (merge senza tag) bastano la verifica minima e le suite
  `check:*` offline.

## Cosa non si tocca, in nessuna delle due tracce

`src/engine/**` e gli shader in `src/engine/shaders/` (46 effetti quando il piano
è stato scritto; oggi 113 effetti in `EFFECT_PARAMS` e 143 file `.frag`). I
visual sono il prodotto. Se una fase si trova a modificare uno shader, la fase è
sbagliata.

Questo divieto vale **dentro le due tracce**, ed era nato per la fase di
redesign (chiusa in v0.39.0-beta): non è una regola generale del progetto. Fuori
dalle tracce il motore è stato modificato regolarmente da v0.40 in poi.

Eccezione unica e dichiarata: la traccia B tocca `Engine.health()`
(`Engine.ts:2279` a v0.35, oggi `:3428`) solo se serve, e **solo preservando** i quattro contratti di
stringa del gate elencati in `00-allowed-apis.md §0.7`.
