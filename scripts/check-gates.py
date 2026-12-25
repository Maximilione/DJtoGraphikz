#!/usr/bin/env python3
"""Do the release gates still catch what they are there for? Feeds fake log
lines to the judges of check-output.py and check-sweep.py; launches nothing.

    python3 scripts/check-gates.py
"""
import importlib.util
import pathlib
import sys
import types

# the gates import numpy and PIL for the pixels; no pixels here, and the CI
# runner does not have them
for name in ("numpy", "PIL", "PIL.Image"):
    sys.modules[name] = types.ModuleType(name)
sys.modules["PIL"].Image = sys.modules["PIL.Image"]


def load(name: str):
    spec = importlib.util.spec_from_file_location(name, pathlib.Path(__file__).with_name(f"check-{name}.py"))
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


failed = 0


def check(name: str, got, want) -> None:
    global failed
    failed += got != want
    print(f"  {'ok  ' if got == want else 'FAIL'} {name}" + ("" if got == want else f": {got!r}, atteso {want!r}"))


out = load("output")
beat = "16:43:57.179 [output/health] frames=601 canvas=1920x1080 effect={} brightness=1.00 ctxLost={} masterBrightness=1"
hit = lambda shown, lost="false", **ask: len(out.beat_problems(beat.format(shown, lost), **ask))
check("output: nessuna richiesta, nessun problema", hit("plasma"), 0)
check("output: l'effetto richiesto e' in onda", hit("reaction", effect="reaction"), 0)
check("output: in onda c'e' un altro effetto", hit("plasma", effect="reaction"), 1)
check("output: un nome che comincia uguale non basta", hit("reaction2", effect="reaction"), 1)
check("output: shader al posto dell'effetto", hit("reaction(custom)", effect="reaction"), 1)
check("output: lo shader richiesto e' in onda", hit("plasma(custom)", custom=True), 0)
check("output: lo shader richiesto non e' in onda", hit("plasma", custom=True), 1)
check("output: contesto GPU perso", hit("plasma", "true"), 1)

sweep = load("sweep")


def judge(ident: str, tail: str, kind: str = "effect") -> str:
    rows = sweep.ROW.findall(f"[Sweep] kind={kind} id={ident} mean=0.300 std=0.200 bright=0.500 {tail}")
    k, i, mean, std, _, fps, now = rows[0]
    return sweep.verdict(k, i, float(mean), float(std), int(fps), now)


check("sweep: l'effetto chiesto e' in onda", judge("tunnel", "fps=60 avg=0.300 now=tunnel/-"), "")
check("sweep: in onda c'e' un altro effetto", judge("tunnel", "fps=60 avg=0.300 now=plasma/bloom+mirror"), "ALTRO")
check("sweep: un nome che comincia uguale non basta", judge("x", "fps=60 avg=0.300 now=x2/-"), "ALTRO")
check("sweep: per un post now= e' l'effetto sotto", judge("bloom@1", "fps=60 avg=0.300 now=plasma/bloom", "post"), "")
check("sweep: 0 fps", judge("bloom@1", "fps=0 avg=0.300 now=plasma/bloom", "post"), "FERMO")
check("sweep: pochi fps avvisano e basta", judge("tunnel", "fps=1 avg=0.300 now=tunnel/-"), "")
check("sweep: una riga senza now= resta una misura", judge("tunnel", "fps=60"), "")

print("check-gates:", f"{failed} FALLITI" if failed else "tutto ok")
sys.exit(1 if failed else 0)
