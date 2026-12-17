#!/usr/bin/env python3
"""29 — DJG freccia (25) + Nastro (27): il marchio di 25 alzato, sotto la fascia di nastro di 27
(dritta, da y=832 al bordo, a tutta larghezza). Come in 27, sotto i 32 px e nel lockup il nastro non c'è.
Scrive 29-djg-freccia-nastro/ e djgnastro.html. Uso: python3 djgnastro.py (riusa build2.py)"""
import os, html
import build2 as b
from build2 import YEL, BLK, P, holes

DY = 156  # il DJG (alto 520) centrato nello spazio sopra il nastro: (832 - 520) / 2


def mark(c, sm=False, lock=False):
    # m25 con il taglio dello stencil; spostato in alto solo quando c'è il nastro
    y = 252 if (sm or lock) else DY
    g = 34 if sm else 18
    m = b.m25(c, sm, lock)
    m = m.replace("translate(152,252)", "translate(152,%d)" % y)
    m = m.replace(holes("mk", [(0, 252 + 196 - g / 2.0, 1024, g)]), holes("mk", [(0, y + 196 - g / 2.0, 1024, g)]))
    if sm or lock:
        return m
    # nastro di 27, identico: strisce del colore del segno sul fondo
    tape = "".join(P([(x, 832), (x + 78, 832), (x - 114, 1024), (x - 192, 1024)]) for x in range(40, 1300, 156))
    return m + '<path d="%s" fill="%s"/>' % (tape, c["ink"])


C = dict(b.C2[4], name="DJG freccia + nastro", fn=mark,
         why="Il DJG di 25, giallo su nero con la freccia nella G, sopra la fascia di nastro di 27 che chiude il fondo. "
             "Sotto i 32 px e nel logo orizzontale il nastro non c'è, come in 27.")
assert C["word"] is b.C2[4]["word"] and b.C2[4]["name"] == "DJG freccia"


def main():
    s = "29-djg-freccia-nastro"; d = os.path.join(b.OUT, s); os.makedirs(d, exist_ok=True)
    for fn, data in (("icon.svg", b.icon(C, False)), ("icon-small.svg", b.icon(C, True)), ("logo.svg", b.lockup(C, False)),
                     ("logo-light.svg", b.lockup(C, True)), ("wordmark.svg", b.wordonly(C, False)), ("wordmark-light.svg", b.wordonly(C, True))):
        open(os.path.join(d, fn), "w").write(data)
    figs = "".join('<figure><img src="%s/icon%s.svg" width="%d" height="%d"><figcaption>%d</figcaption></figure>' % (s, "-small" if z <= 32 else "", z, z, z) for z in (512, 128, 64, 32, 16))
    refs = "".join('<figure><img src="%s/icon.svg" width="200" height="200"><figcaption>%s</figcaption></figure>' % (r, t) for r, t in (("25-djg-freccia", "25 DJG freccia"), ("27-nastro", "27 Nastro")))
    page = ("""<!doctype html><html lang="it"><meta charset="utf-8"><title>DJtoGraphikz — 29 DJG freccia + nastro</title>
<style>body{margin:0;background:#050506;color:#d6d6da;font:14px/1.45 -apple-system,"Helvetica Neue",sans-serif;padding:28px}h1{font-size:20px;color:#fff;margin:0 0 16px}
.row{display:flex;align-items:flex-end;gap:28px;margin-bottom:22px}figure{margin:0;text-align:center}figure img{display:block;border-radius:22.4%}
figcaption{font-size:11px;color:#8e8e94;margin-top:6px}.lock{border-radius:8px;padding:12px 16px;margin-bottom:8px;height:96px;display:flex;align-items:center;width:760px}
.lock img{height:64px}.dark{background:#0B0B0D;border:1px solid #1d1d22}.light{background:#F3F1EC}p{color:#b4b4ba;max-width:760px}</style>
<h1>29 — DJG freccia + nastro</h1><div class="row">FIGS</div><div class="lock dark"><img src="S/logo.svg"></div><div class="lock light"><img src="S/logo-light.svg"></div>
<p>WHY</p><h1>Riferimenti</h1><div class="row">REFS</div></html>""").replace("FIGS", figs).replace("REFS", refs).replace("S/", s + "/").replace("WHY", html.escape(C["why"]))
    open(os.path.join(b.OUT, "djgnastro.html"), "w").write(page)


if __name__ == "__main__":
    main()
