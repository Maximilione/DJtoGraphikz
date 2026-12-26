# DJtoGraphikz

[![Latest release](https://img.shields.io/github/v/release/Maximilione/DJtoGraphikz?label=latest%20version&color=00cc6a)](https://github.com/Maximilione/DJtoGraphikz/releases/latest)

**English** · [Italiano](README.it.md)

Real-time generative visuals for techno nights: it listens to the mixer and follows the music on its own, on a second screen or a projector. Electron desktop app, offline, macOS/Windows/Linux.

<!-- screenshot -->

## Download

**[⬇ Download the latest version](https://github.com/Maximilione/DJtoGraphikz/releases/latest)** — installers are built automatically on every release. Take only the file for your system (`.blockmap` and `.yml` are for auto-update, ignore them).

| System | File | Install |
| --- | --- | --- |
| macOS 13 or later (Apple Silicon) | `DJtoGraphikz-X.Y.Z-arm64.dmg` | Open the `.dmg`, drag the app into **Applications** |
| Windows | `DJtoGraphikz-Setup-X.Y.Z.exe` | Run the installer |
| Linux | `DJtoGraphikz-X.Y.Z.AppImage` | `chmod +x` and run it, no install |

Builds are not signed, so the OS warns on first launch:

- **macOS** — "damaged" or "unidentified developer": on macOS 15 and later try to open the app once, then **System Settings → Privacy & Security → Open Anyway**; up to macOS 14 right-click the app → **Open** → **Open** again. If that is not enough: `xattr -cr /Applications/DJtoGraphikz.app` in Terminal.
- **Windows** — SmartScreen: **More info** → **Run anyway**.
- **Linux** — if double-click does nothing, run it from a terminal: the error shows there. Ubuntu 24.04 and later usually need `sudo apt install libfuse2t64` (`libfuse2` on 22.04) and a launch with `./DJtoGraphikz-X.Y.Z.AppImage --no-sandbox`, which turns the Chromium sandbox off; keeping it on takes an AppArmor profile with `userns`. Not yet tried on a real Ubuntu.

**Warning: flashing lights.** The app produces flashes, strobes and high-contrast patterns that can trigger seizures in photosensitive people, even with no previous history. Read the notice at first launch and warn your audience at the door.

On first launch the app asks for **microphone/audio input** access (to listen to the mixer) and, only if you use the webcam as a source, for the **camera**.

## First night in 5 steps

1. **Audio in** — Simple mode is a three-step path: **1 Musica** asks where the music comes from (line-in from the mixer, or the microphone) and tells you when it actually hears it; **2 Stile** picks the genre from colour tiles; **3 Grafiche in automatico** starts the Auto VJ. No cable? "Niente mixer? Prova con un brano" rehearses on an mp3. No mixer, no tracks? In Simple, step 1, press "Prova con un brano demo" (try a demo track): the app plays 48 seconds of techno it generates itself, and the Auto VJ follows the break, the build and the drop. From the second time on, the app offers the genre of your last night: just press **Grafiche in automatico**.
2. **Output** — pick the projector in the monitor selector and press **Fullscreen**. Save the room as a **venue**: next time it is one click.
3. **Genre** — step 2 of the path. From here the app runs the night on its own; the card under step 3 says what it is doing (phase, current effect) and lets you hold an effect.
4. **Soundcheck** — one button in the top bar: a green/red list in a few seconds (audio in, output really drawing, fps, ArtNet, phone, disk).
5. **Emergency keys** — **B** blackout, **F** freeze, **P** panic. Hold B or F for a momentary, tap to latch; P is undone with **Annulla** (Undo) in the toast. **?** opens the cheat sheet.

Optional: **📱** in the top bar → scan the QR → 6-digit code, and the phone on the same wifi controls everything.

## What it does

### Visual engine

**141 effects in 6 categories, by look** — Club & Strobe (Flash, Strobe, Lasers, Beamfield, Truss, Fireworks, Aegis, Pump, Balls, Tube Men — giant inflatable dancers pumped by the kick, Jackpot — a slot machine that plays one round every 16 beats, Muro di casse — the sound system seen from the dancefloor: subs travel on the kick, mids on the mids, horns on the hats, Strobosfera — a mirror ball that scatters coloured dots over walls and floor, Gatti — neon maneki-neko beckoning on the beat, Domino, Conto alla rovescia — a full-screen countdown, Cartelli — warning signs, Omini — a dancing pictogram crowd…), Industrial & Dark (Bunker, Datacenter, Pistons, Chainfence, Cathedral, Reactor, Android, Occhi — a wall of eyes that all snap to the same point on the kick, Maschere — a serene monumental porcelain head, eyes closed, between its hologram echoes, with seams of light that open on the kick, the workshop: Laminatoio (rolling mill), Crogiolo (molten ladle), Ingranaggi (gears), Saldatori (welding robots), Catena (anchor chain), Cerniera (zipper), Rotativa (rotary press), Affettatrice (slicer), Elettromagnete (scrap magnet), plus Bandiera (torn flag) and Teschio inciso (engraved skull)…), 3D Journeys (Tunnel, Pipes, PS2 towers, big-air night snowboarding, Gyroid, Mandelbulb, Ringworld, Escher, Black Hole, Armillary, Galaxy, Mesh, Cubo magico — a 3×3×3 twisty cube that turns one slice a beat and bursts open on the bass, Panottico — a circular prison swept by a searchlight, Clessidra — two concrete ziggurats tip to tip…), Psychedelic (Kaleido, Mandala, Sacred, Fractal, Spiral, Plasma, Space Ghost, Phantom — optical illusions: still plates that seem to move, Pendoli — a pendulum wave that drifts apart and falls back in line every 64 beats, made for breaks, Chladni — sand that draws a new figure every bar…), Organic & Nature (Fire, Smoke, Reaction, Caustics, Aurora, Medusae, Mycelium, Agate, Swarm, Ferrofluido, Serpente (snake coils), Falena (moth), Corona (liquid crown)…) and Digital & Glitch (Glitch, Matrix, ASCII, Macroblock Mosh, Pixel Sort, Telemetry, Titan Hand, Kaiju Stomp, Robo vs Kaiju, Dentiere — an army of wind-up chattering teeth, Voronoi, Grid — an outrun sunset drive: wedge coupé, slit sun, neon grid, wireframe mountains, Tabellone — a giant split-flap board…). On top of the grid three quick rows: **Fits now** (what the Auto VJ scenes of the chosen genre use in the current break/build/groove/peak), **★ Favourites** (right-click an effect, or `S` with the effect focused; they show on the phone too) and **Recent** (last 8 picked). 3D models (GLB, OBJ, STL, PLY, FBX) can be loaded into the Mesh effect (chrome, hologram, particle-dissolve looks), and an Anyma-style chrome android bust is built in. Each has 2 to 5 real parameters, mappable to audio (bass/mid/high/energy/beat) or to a tempo-synced LFO; **✨ Magic Mapping** connects the parameters to the music in one click — the effect's hand-tuned preset, or a usage-aware heuristic on custom shaders — and every effect also gets a recommended mapping applied when you pick it (one-click undo on both). A **master camera** (zoom, rotation, pan, mirrored tiling, push-in on the kick) and an **Intensity** macro act on the whole scene; a global **line thickness** control keeps thin lines readable through haze and room lights; the **Impact** layer adds kick shake, elastic beat punch-zoom and drop flash.

**Photosensitive epilepsy warning** — many effects, Club & Strobe above all, flash the whole screen, and the Auto VJ picks them on its own: they can trigger seizures in photosensitive people. Warn the audience at the door. The flash limiter, on by default, reduces flashes but does not remove the risk. The full notice is under Aiuto (Help), Luci lampeggianti.

**Post on the frame** — 18 reorderable post-FX with per-effect wet/dry: Bloom, Chromatic, RGB Split, RGB Delay, Invert, Feedback (trail at low, MilkDrop at full), Mirror (horizontal → kaleido), Pixelate, Displace, Film Grain, Scanlines, Frame Glitch, Outline, plus the Cinema set (anamorphic flare, halation, god rays, cine grade, tilt-shift). Plus master color grade, ACES tone mapping and motion blur. **16 palettes**, a custom editor, and a palette from any picture: drop the club's flyer on the last slot. Effects that show only one or two of the palette's three colours carry a dot badge (● / ●●) in the grid.

**Shaders** — live GLSL editor with validation and multi-pass buffers; import from **Shadertoy** (paste the code, or the API JSON with Buffer A-D) and **ISF** (local files or ~3,700 generators browsed online with thumbnails). Imported shaders get audio-mappable sliders and image inputs like any other effect.

### Auto VJ

**11 genres** — Acid Techno, Hard Tekno, Dark Industrial, Minimal, Trance, Drum & Bass, Ambient, Gabber, Tech House, Psytrance, Bounce Techno — **689 curated scenes** in all (effect, tuned parameters, audio mappings and the post-FX that fit, each at its own dose — kaleidoscope mirror in trance and psytrance, soft displace in the breaks). It follows the track, not a timer: it hears **break / build / groove / peak**, cuts to a peak scene on the first kick of a **drop**, and in the groove holds a scene for a phrase. The track's **key picks the palette** (warm for major, cool for minor), so the same track gets the same colours every night. Save your own looks as scenes of a genre and a phase: they join the rotation, or replace it. It also drives the **Intensity** macro and the master camera's **push-in on the kick** by phase — calm in the break, rising in the build, full with push-in at the peak, per genre; a hand on them wins until the next phase, and turning the Auto VJ off puts back what you had. The **"Hold here"** button pins the current look without turning the automation off — phase and palette keep following the music underneath. **"Prossima scena"** (next scene) switches right away, **"Non mostrarlo più"** (don't show it again) takes an effect out of the rotation (put it back from the Auto VJ panel), **"Tieni questi colori"** (keep these colours) holds the palette while the effects change, and **Cambi: Calmo / Normale / Veloce** (calm / normal / fast) sets how long a scene lasts without touching the drop. The same controls are on the phone. Colours and pace last for the night, excluded effects stay excluded. **Imported shaders** (ISF, Shadertoy) can be saved as scenes too, and **your own clips** on deck B can come in by themselves: during breaks, cut away on the drop, or every 4 scenes. Touch the deck and you are in charge.

### Tempo and audio

A beat tracker built for club music (spectral flux, phase-locked loop, genre-aware tempo prior, up to 225 BPM once a hard genre is picked) with tap, manual, ×½/×2, **MIDI Clock**, **Pro DJ Link** (tempo, beat, master deck and track title from Pioneer CDJs on the booth LAN) and **StagelinQ** (the same from Denon players; not yet tried on a real one) as alternatives. Auto-gain, noise gate, recovery if the audio device drops: the chosen interface is taken back as soon as it reappears, and while the app listens from a fallback (for example the computer's microphone) a standing warning says so in every mode. The app never moves on its own to an input that carries no music: virtual drivers (BlackHole, Loopback, OBS, NDI), webcams and the iPhone are left to a manual choice — Dante, an interface's loopback channels and HDMI grabbers still count as real cards — and a card it only guessed is listened to first. A switch to an input that will not open goes back to the one that was playing; tap and manual tempo keep running with no input at all; after 15 s of silence on an open input a **no signal** banner names it, in every mode. From the Help menu, **Save diagnostic bundle** puts a zip of the session logs in Downloads, without user names or codes, and copies version, system, outputs and input type to paste into your request. **Track-change detection** from the CDJ or from the audio itself drives setlists. With the Auto VJ off, **silence** fades the wall to a calm effect and the music brings the look back.

### Live control

Everything is on the keyboard (table below) and **hold = momentary**: a tap latches, holding and releasing puts it back — blackout, freeze, post-FX, effects, looks, MIDI pads, a thumb on the phone. **Beat-roll** (`,` `.` `/`) loops the visual over a quarter, an eighth or a sixteenth of a beat. **GIF export** (3–8 s or N beats, looping), a declarative **plugin** folder (ISF shaders, palettes, looks, setlists, no code), **gamepad** learn and a graphical dmg installer. **Look Bank**: 16 slots with thumbnails, Shift+1-0 to recall, drag or Alt+arrows to reorder (setlist steps have up/down buttons). In Pro every section is **resizable**: drag the edge between the left column, preview, Look Bank, effects, parameters and the right drawer (double-click puts it back); sizes are kept between launches and never squeeze a smaller window. On a narrow window the top bar folds photo, record and phone into Tools and moves the faders to a second row, so nothing ever covers BLACK · FREEZE · PANIC. **PANIC** (`P`, a MIDI pad or the phone) resets post-FX, crossfade, intensity, beat-roll, blackout and freeze, stops the setlist and the Auto VJ, with an Undo toast; **Auto VJ** can be switched back on from the Regia block in Live too. Screenshots, recordings and GIFs go straight to Downloads, and closing the console with the projector in fullscreen asks first. **MIDI learn** for any controller, **phone** (up to 4 devices, QR pairing — the session is tied to the phone's address, so a phone that changes IP pairs again, and the code changes after every pairing — a read-only header that says what is on the wall, a fixed dock with BLACK · TAP · FREEZE · PANIC in the thumb arc — PANIC takes two taps on the phone, then for 5 s the button becomes ANNULLA (Undo) — and each tab's main gesture resting on it, live effect previews on the effect buttons, one tap to remove every post-FX), **OSC** on UDP `:9700` (`/djg/*`, TouchOSC-ready): off by default, turned on from the Remote window, with an optional list of allowed sender addresses. While it is on, anyone on the same network can send commands, with no pairing code. MIDI pads and gamepads also drive scene hold, next scene, playlists, beat-roll, palettes, the intensity hit and the reel; optionally, the LEDs of pads bound to blackout, freeze, Auto VJ, scene hold, beat-roll and looks light up, with the output picked by hand if the controller names it differently (not yet tried on a real controller). From the phone, type a message onto the wall or put up a logo or GIF from your library, and take it down with two taps (up to 6 at once).

### Setlists and media

**Setlists**: an ordered list of looks, each with its own duration (seconds, beats, per song, or by hand with `N` / `Shift+N`) and transition, and its own graphics per step: images, GIFs and text that appear with the step and leave with the next. Ready-made 80-minute sets for hard tekno, bounce techno and techno are in `docs/scalette/live-4h.json` (Setlists > Import). **Export** puts the step images and GIFs inside the file: a setlist moved to another computer arrives with its graphics. **Media** panel: images (PNG, JPEG, GIF/APNG, WebP, AVIF, SVG, BMP, ICO; on macOS also HEIC, TIFF, PSD, RAW, JPEG 2000), video (mp4, mov, webm, mkv, ogv, 3gp), webcam, image sequences (a folder of numbered frames, e.g. a TouchDesigner render) and text as overlays with the full post chain. **Deck B** with crossfader: a second effect (5 blend modes, split/radial/luma/audio **masks**) or a **video deck**, a playlist of mp4/webm/**HAP** (every variant: Hap1, Hap5, HapY, HapA, HapM, Hap7, HapH — the common VJ-pack codec, compressed frames go straight to the GPU, no conversion needed) clips locked to the BPM. Each overlay has its own blend (mix, add, screen: black backgrounds disappear), can sit above the effects without being distorted and, if you want, stay visible during BLACK. **Logos and graphics that come in by themselves**: during breaks, on the drop for 8 bars, or every 5, 10 or 20 minutes, even with the Auto VJ off. **Reload at start**: the DJ's name or logo comes back when you reopen the app, where and how it was; after a console crash the other graphics come back too.

### Outputs

Control window + fullscreen output on any display, 720p-4K. **Multiple outputs**, one window per wall, each with its own resolution, slice of the scene, gamma/ceiling and 4-corner **keystone**. Each output takes a display of its own: one whose screen is unplugged waits and opens when the screen comes back, even if it is a different one or on another port, and an output that stops responding is restarted on its own (if it hangs again on the same look, a toast offers **Riapri uscita**). The output page is also served to **OBS** or a second PC over the LAN (`:9666/output`; the Remote window gives one address for this computer, which survives a change of network, and one for another computer). **Recording** with the music from the input (switch it off in PRO > Uscite, «Con la musica»), written to disk as it goes, with no size limit: it stops and saves by itself when less than 2 GB are left. PNG screenshots, and a **reel**: `V` saves the last 15-30 s in 9:16, music included, ready to post (switch it on first in PRO > Uscite). **Test card** on every output, with a grid, a circle and each output's name and resolution, to line up projectors without touching the show. **Specchia** (mirror) and **Capovolgi** (upside down) for each output: projector behind the screen, hung upside down, or both. **Flash limiter**, on at every start: above 3 flashes per second it lets only some through and dims the others, on screens, pixel map and DMX lights. It lowers the risk for photosensitive people, it does not remove it. Turn it off at the top of the Uscite (Outputs) panel, with a confirmation; the bottom bar and the phone show when it is acting or off.

### Lights

**ArtNet DMX**: RGB PARs follow the palette and pulse with energy/bass/beat. **Pixel mapping**: the frame sampled at a LED panel's or strip's resolution (any W×H, snake wiring) over sACN (E1.31, universes from 1) or ArtNet, 1-60 fps. The **Interfaccia** menu in the DMX panel picks the network card ArtNet and sACN leave from — for a node on ethernet while the laptop is on the venue's wifi. **Canali per faro** (channels per fixture) spaces PARs that take more channels (7, 8 or more), and **RGBW** drives the white LED too.

### Venues and soundcheck

A **venue profile** saves the room by name: output displays and resolutions, keystone corners, pixel mapping, audio device and gain, ArtNet node. The **soundcheck** checks in a few seconds that everything is really working — including a frame read back from the projector. Every run writes a **session log** (`?` → open log) to attach to a bug report, and the app tells you when a newer release is out. **Backup**: from the Help menu, save your whole setup (looks, setlists, venues, scenes, palettes, mappings and settings) to one file and restore it, on another computer too. One automatic copy a day is kept in `~/.djtographikz/backup`, the last seven. Images, videos, converted sequences, ISF shaders and plugins are not in the file: they stay in `~/.djtographikz` or wherever you picked them from.

## Keys

| Key | Does |
| --- | --- |
| `B` / `F` / `P` | blackout / freeze / panic |
| `[` `]` | master down / up |
| `Space` | tap BPM |
| `1-0` | effects |
| `Q` `W` `E` `R` | post-FX |
| `I` | intensity macro |
| `,` `.` `/` | beat-roll 1/4 · 1/8 · 1/16 |
| `Shift+1-0` | looks (Shift+click or Shift+Enter on a slot overwrites it) |
| `V` | reel: save the last 15-30 s (switch it on first in PRO > Uscite) |
| `N` / `Shift+N` | setlist: next / previous step |
| `?` | cheat sheet |

`B`, `F`, `1-0`, `Q` `W` `E` `R`, `I`, beat-roll and looks are momentary when held: release and it goes back as it was. `P` is undone with **Annulla** (Undo) in the toast.

## Development

```bash
yarn                 # dependencies
yarn dev             # Electron + Vite
yarn build           # production build
yarn check:offline   # every suite that does not launch the app, in one command (the same ones CI runs)
yarn check:output    # release gate: is the projector really drawing? (launches the app)
yarn check:dryrun    # the beat tracker follows a synthetic 128 BPM track
yarn check:sweep     # in-app sweep of every effect and post: fails on a white, black or flat frame (launches the app)
yarn check:phases    # replay a recording through the Auto VJ phase detector
yarn check:ui        # photograph the control window
yarn check:media     # media loaders offline: Range replies, HAP/GIF/zip limits on hostile files
yarn check:net       # OSC caps, DNS cache and DMX sequence numbers, without sockets
yarn package:mac     # .dmg (also package:win / package:linux)
```

Minimal check before a commit: `npx tsc -p tsconfig.web.json --noEmit && npx tsc -p tsconfig.node.json --noEmit && yarn build`. Project rules (versioning, git flow, release gate): [CLAUDE.md](CLAUDE.md). Engine internals: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Changelog

[CHANGELOG.md](CHANGELOG.md) (Keep a Changelog) and the notes of each [release](https://github.com/Maximilione/DJtoGraphikz/releases).

## License

Proprietary — all rights reserved. Since v0.53.0 the source is closed; earlier releases were published under MIT and stay so.
