#!/usr/bin/env python3
"""Release gate: does the PROJECTOR actually show an image?

Launches the app, waits for it to settle, grabs the frame the output window is
really painting and fails if it is black, uniform or frozen. Logs and frame
counters were not enough: a projector can report healthy numbers and still show
nothing, so this looks at the pixels.

    python3 scripts/check-output.py              # exit 0 = projector OK
    python3 scripts/check-output.py reaction     # verify one specific effect
    python3 scripts/check-output.py x.frag       # verify a custom shader (multi-pass too)
"""
import os
import pathlib
import re
import subprocess
import sys
import time

import numpy as np
from PIL import Image

REPO = pathlib.Path(__file__).resolve().parent.parent
SHOT = pathlib.Path(os.environ.get("DJG_SHOT_DIR", "/tmp")) / "djg-selftest.png"
LOG_DIR = pathlib.Path.home() / ".djtographikz" / "logs"


def session_text(log) -> str:
    """Every file of the session `log` belongs to, in order: a full log file
    is continued in <name>-2.log, <name>-3.log (src/main/debug-log.ts)."""
    # a stray <session>-copy.log in the folder is not a file of the session
    parts = sorted((p for p in LOG_DIR.glob(log.name[:15] + "*.log") if re.fullmatch(r"\d{8}-\d{6}(-\d+)?\.log", p.name)),
                   key=lambda p: int(p.stem[16:] or 1))
    return "".join(p.read_text(errors="replace") for p in parts)


def newest_log(after: float):
    # by the start time in the name, not by mtime alone: an app the user left
    # open keeps writing its own, older session in the same folder
    since = time.strftime("%Y%m%d-%H%M%S", time.localtime(after))
    logs = [p for p in LOG_DIR.glob("[0-9]*-[0-9]*.log") if p.name[:15] >= since]
    return max(logs, key=lambda p: p.stat().st_mtime, default=None)


def projector_beats(text: str) -> list[str]:
    """Heartbeats of the first output, the one whose frame is grabbed: the
    others end in ` uscita=N` (logWindow in src/main/debug-log.ts)."""
    return [l for l in text.splitlines() if "output/health" in l and not re.search(r" uscita=\d+$", l)]


def beat_problems(beat: str, effect: str = "", custom: bool = False) -> list[str]:
    """What the last heartbeat (Engine.health()) says is wrong: a frame full
    of pixels proves nothing if it is another effect's."""
    problems = []
    m = re.search(r"\beffect=(\S+)", beat)
    shown = m.group(1) if m else "?"
    if effect and shown != effect:
        problems.append(f"in onda c'e' {shown}, non {effect}")
    if custom and not shown.endswith("(custom)"):
        problems.append(f"in onda c'e' {shown}, non lo shader richiesto")
    if "ctxLost=true" in beat:
        problems.append("contesto GPU perso")
    return problems


def main() -> int:
    SHOT.unlink(missing_ok=True)
    started = time.time() - 1

    env = {**os.environ, "DJG_SELFTEST": str(SHOT)}
    effect, custom = "", False
    if len(sys.argv) > 1:
        arg = sys.argv[1]
        if arg.endswith(".frag") or arg.endswith(".glsl"):
            custom = True
            # the shader's SOURCE travels in the variable: the renderer cannot
            # read files, and sending it over IPC raced React mounting
            env["DJG_SELFTEST_SHADER"] = pathlib.Path(arg).read_text()
            print("shader richiesto:", arg)
        else:
            effect = arg
            env["DJG_SELFTEST_EFFECT"] = arg
            print("effetto richiesto:", arg)
    env.pop("ELECTRON_RUN_AS_NODE", None)   # silently kills Electron
    print("avvio app…")
    # DJG_GATE_PREVIEW=1 runs the BUILT output (bytecode main/preload,
    # obfuscated renderer) instead of the dev server: the release gate for
    # what actually ships. `yarn preview` does not rebuild (a rebuild would
    # skip the obfuscation): run `yarn build` right before.
    # DJG_GATE_CMD=<path to the packaged binary> gates the installed app itself
    # (fuses, asar integrity, bytecode, obfuscation, all at once).
    cmd = (os.environ["DJG_GATE_CMD"].split() if os.environ.get("DJG_GATE_CMD")
           else ["yarn", "preview"] if os.environ.get("DJG_GATE_PREVIEW") else ["yarn", "dev"])
    proc = subprocess.run(cmd, cwd=REPO, env=env,
                          capture_output=True, text=True, timeout=180)

    if not SHOT.exists() or SHOT.stat().st_size < 1000:
        print("FALLITO: il proiettore non ha restituito nessun frame")
        print(proc.stdout[-1500:])
        return 1

    img = np.asarray(Image.open(SHOT).convert("RGB"), dtype=np.float32) / 255.0
    lum = img @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    mean, std, bright = float(lum.mean()), float(lum.std()), float((lum > 0.08).mean())
    print(f"frame proiettore: {img.shape[1]}x{img.shape[0]} media={mean:.3f} "
          f"std={std:.3f} pixel_accesi={bright * 100:.1f}%")

    problems = []
    if mean < 0.008:
        problems.append("immagine nera")
    if std < 0.01:
        problems.append("immagine uniforme (nessun contenuto)")
    if bright < 0.02:
        problems.append("quasi nessun pixel acceso")

    log = newest_log(started)
    if log:
        text = session_text(log)
        beats = projector_beats(text)
        if not beats:
            problems.append("nessun battito dal proiettore nel log")
        else:
            print("ultimo battito:", beats[-1].split("output/health]")[-1].strip())
            problems += beat_problems(beats[-1], effect, custom)
            if "NOSIGNAL" in beats[-1]:
                problems.append("il proiettore segnala IN ATTESA DI SEGNALE")
            frames = [int(l.split("frames=")[1].split()[0]) for l in beats if "frames=" in l]
            if len(frames) >= 2 and frames[-1] <= frames[0]:
                problems.append("i frame non avanzano")
    else:
        problems.append("nessun log di sessione trovato")

    if problems:
        print("FALLITO:", "; ".join(problems))
        print("frame salvato in", SHOT)
        return 1
    print("OK: il proiettore mostra contenuto")
    return 0


if __name__ == "__main__":
    sys.exit(main())
