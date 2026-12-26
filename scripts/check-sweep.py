#!/usr/bin/env python3
"""Does any effect, post or Auto VJ post chain paint the projector white, black
or flat? Launches the built app once with DJG_SELFTEST_SWEEP, which walks all
of them in the real pipeline and probes the output window after each; this
reads the lines back and fails on the first wall nobody wants.

    yarn build && python3 scripts/check-sweep.py          # one launch, gives up after 21.5 min
    DJG_SWEEP_DEV=1 python3 scripts/check-sweep.py         # against yarn dev
"""
import os
import pathlib
import re
import subprocess
import sys
import time

REPO = pathlib.Path(__file__).resolve().parent.parent
LOG_DIR = pathlib.Path.home() / ".djtographikz" / "logs"


def session_text(log) -> str:
    """Every file of the session `log` belongs to, in order: a full log file
    is continued in <name>-2.log, <name>-3.log (src/main/debug-log.ts)."""
    import re  # a stray <session>-copy.log in the folder is not a file of the session
    parts = sorted((p for p in LOG_DIR.glob(log.name[:15] + "*.log") if re.fullmatch(r"\d{8}-\d{6}(-\d+)?\.log", p.name)),
                   key=lambda p: int(p.stem[16:] or 1))
    return "".join(p.read_text(errors="replace") for p in parts)


def newest_log(after: float):
    # by the start time in the name, not by mtime alone: an app the user left
    # open keeps writing its own, older session in the same folder
    since = time.strftime("%Y%m%d-%H%M%S", time.localtime(after))
    logs = [p for p in LOG_DIR.glob("[0-9]*-[0-9]*.log") if p.name[:15] >= since]
    return max(logs, key=lambda p: p.stat().st_mtime, default=None)


WHITE_MEAN, BLACK_MEAN, FLAT_STD = 0.92, 0.015, 0.006
SETTLE_MS = 1200000
SLOW_FPS = 30   # a warning only: the GPU changes from machine to machine
ROW = re.compile(r"\[Sweep\] kind=(\w+) id=(\S+) mean=([\d.]+) std=([\d.]+) bright=([\d.]+) fps=(\d+)(?:.*? want=(\S+) now=(\S+))?")


def verdict(mean: float, std: float, fps: int, want: str, now: str) -> str:
    """Why this measure fails, or an empty string"""
    # want = effect/post+post the sweep asked for, now = what the OUTPUT window has
    chain = lambda s: (s.split("/")[0], set(s.split("/")[-1].split("+")))
    if chain(now) != chain(want):
        return "ALTRO"    # ignored, queued or never arrived: these are another scene's pixels
    if fps == 0:
        return "FERMO"
    # black = dark AND no structure; a thin-line effect at rest is dark
    # with structure (std 0.05 on a 0.01 mean) and reads fine on a wall
    return ("BIANCO" if mean > WHITE_MEAN else "NERO" if mean < BLACK_MEAN and std < 0.02
            else "PIATTO" if std < FLAT_STD else "")


def main() -> int:
    started = time.time() - 1
    env = {**os.environ,
           "DJG_SELFTEST": "/tmp/djg-sweep.png",
           "DJG_SELFTEST_SWEEP": "1",
           "DJG_SELFTEST_DELAY_MS": str(SETTLE_MS)}
    # --audio: the same sweep with a synthetic 128 BPM track playing (looped),
    # the condition that pushes bloom + feedback + strobes toward WHITE. The
    # default run is silence, the condition that pushes toward black. Both
    # matter; the audio one is audible on the machine for the whole sweep.
    if "--audio" in sys.argv:
        import importlib.util
        spec = importlib.util.spec_from_file_location("dryrun", REPO / "scripts" / "check-dryrun.py")
        dry = importlib.util.module_from_spec(spec); spec.loader.exec_module(dry)
        wav = pathlib.Path("/tmp/djg-sweep-128.wav")
        dry.make_wav(wav, 128.0)
        env["DJG_SELFTEST_AUDIO"] = str(wav)
        print("con audio sintetico a 128 BPM (si sente)")
    env.pop("ELECTRON_RUN_AS_NODE", None)
    cmd = ["yarn", "dev"] if os.environ.get("DJG_SWEEP_DEV") else ["yarn", "preview"]
    print("avvio app, sweep di effetti, post e catene Auto VJ (~5 min)…")
    proc = subprocess.run(cmd, cwd=REPO, env=env, capture_output=True, text=True, timeout=SETTLE_MS / 1000 + 90)
    # the newest log only: two runs back to back must not be read as one
    log = newest_log(started)
    text = (session_text(log) if log else "") + proc.stdout
    rows = ROW.findall(text)
    noprobe = re.findall(r"\[Sweep\] kind=(\w+) id=(\S+) NOPROBE", text)
    done = "[Sweep] done" in text
    # the sweep itself threw: say what, instead of a generic 'INTERROTTO'
    err = re.search(r"\[Sweep\] ERROR (.*)", text)
    if err:
        print(f"FALLITO: lo sweep si e' fermato con un errore: {err.group(1)[:200]}")
        return 1
    if not rows:
        print("FALLITO: nessuna misura (lo sweep non e' partito?)")
        for line in text.splitlines():
            if "Sweep" in line or "error" in line.lower():
                print("   ", line[-160:])
        return 1
    bad = []
    dark = []
    slow = []
    for kind, ident, mean, std, bright, fps, want, now in rows:
        mean, std, bright, fps = float(mean), float(std), float(bright), int(fps)
        flag = verdict(mean, std, fps, want, now)
        if flag:
            bad.append((flag, kind, ident, mean, std, f"  in onda: {now}, chiesto: {want}" if flag == "ALTRO" else ""))
        elif mean < BLACK_MEAN:
            dark.append((kind, ident, mean, std))
        if 0 < fps < SLOW_FPS:
            slow.append((kind, ident, fps))
    print(f"{len(rows)} misure, sweep {'completo' if done else 'INTERROTTO'}, {len(noprobe)} senza risposta")
    for flag, kind, ident, mean, std, why in bad:
        print(f"  {flag:7} {kind:6} {ident:40} media={mean:.3f} std={std:.3f}{why}")
    for kind, ident, mean, std in dark:
        print(f"  scuro   {kind:6} {ident:40} media={mean:.3f} std={std:.3f}  (struttura visibile, non fallisce)")
    for kind, ident, fps in slow:
        print(f"  lento   {kind:6} {ident:40} {fps} fps  (non fallisce)")
    worst = max(rows, key=lambda r: float(r[2]))
    print(f"  piu' chiaro: {worst[0]} {worst[1]} media={worst[2]}  ·  piu' scuro: " +
          "{0} {1} media={2}".format(*min(rows, key=lambda r: float(r[2]))))
    if bad or not done or noprobe:
        print("FALLITO")
        return 1
    print("OK: nessun effetto, post o catena dipinge il proiettore bianco, nero o fermo")
    return 0


if __name__ == "__main__":
    sys.exit(main())
