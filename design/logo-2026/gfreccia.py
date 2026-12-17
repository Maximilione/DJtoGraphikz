#!/usr/bin/env python3
"""G-freccia (concept 16) + nastro segnaletico nero/giallo dello Stencil (concept 05).
Scrive 16a-…, 16b-…, 16c-… (icon, icon-small, logo, logo-light) e gfreccia.html.
Uso: PYTHONPATH=<dir con fonttools> python3 gfreccia.py   (riusa wordmark e svg di build.py)"""
import math, os, html
import build
from build import n, wordmark, svg

YEL, BLK = "#FFE600", "#0A0A0A"       # dallo Stencil DJG
G_D = "M742,322 L642,222 H382 L222,382 V642 L382,802 H642 L802,642 V512 H590"
ARROW = "M440,512 L600,382 V642 Z"


def g_mark(ink, acc, cx, cy, k, w=100):
    """La G ottagonale con la freccia, centrata in (cx, cy) e scalata di k (la G originale è 580 unità)."""
    t = "translate(%s,%s) scale(%s) translate(-512,-512)" % (n(cx), n(cy), n(k))
    return ('<g transform="%s"><path d="%s" fill="none" stroke="%s" stroke-width="%d" stroke-linejoin="miter"/>'
            '<path d="%s" fill="%s"/></g>' % (t, G_D, ink, w, ARROW, acc))


_cid = [0]
def tape(x, y, w, h, stripe, angle=0, pivot=None, edge=0):
    """Nastro da cantiere: fondo giallo, strisce nere a 45°, bordi netti. Strisce larghe 'stripe', passo 2*stripe."""
    _cid[0] += 1
    cid = "tape%d" % _cid[0]
    o = '<defs><clipPath id="%s"><rect x="%s" y="%s" width="%s" height="%s"/></clipPath></defs>' % (cid, n(x), n(y), n(w), n(h))
    rot = ' transform="rotate(%s %s %s)"' % (n(angle), n(pivot[0]), n(pivot[1])) if angle else ""
    o += '<g%s><rect x="%s" y="%s" width="%s" height="%s" fill="%s"/><g clip-path="url(#%s)" fill="%s">' % (rot, n(x), n(y), n(w), n(h), YEL, cid, BLK)
    xs = x - h
    while xs < x + w:
        # parallelogramma a 45°: base in basso spostata a sinistra di h
        o += '<path d="M%s,%s H%s L%s,%s H%s Z"/>' % (n(xs + h), n(y), n(xs + h + stripe), n(xs + stripe), n(y + h), n(xs))
        xs += 2 * stripe
    if edge:  # bordi gialli pieni: su fondo scuro le strisce nere altrimenti si fondono con lo sfondo
        o += '<rect x="%s" y="%s" width="%s" height="%s" fill="%s"/><rect x="%s" y="%s" width="%s" height="%s" fill="%s"/>' % (
            n(x), n(y), n(w), n(edge), YEL, n(x), n(y + h - edge), n(w), n(edge), YEL)
    return o + "</g></g>"


# ---------------------------------------------------------------- icone (griglia 1024)
def icon_a(sm=False):
    # chiaro, nastro dritto a tutta larghezza sotto la G
    bg = "#ECE9E2"
    if sm:  # 16/32 px: G più grossa e solo 4 strisce larghe
        return bg, g_mark(BLK, "#FF3B1F", 512, 400, 0.86, 128) + tape(0, 770, 1024, 254, 128)
    return bg, g_mark(BLK, "#FF3B1F", 512, 418, 0.78) + tape(0, 790, 1024, 150, 60)


def icon_b(sm=False):
    # chiaro, nastro inclinato che passa sotto la G, come attaccato di sbieco su un flight case
    bg = "#ECE9E2"
    if sm:
        return bg, tape(-100, 700, 1224, 230, 115, -8, (512, 815)) + g_mark(BLK, "#FF3B1F", 512, 430, 0.86, 128)
    return bg, tape(-100, 700, 1224, 160, 64, -8, (512, 780)) + g_mark(BLK, "#FF3B1F", 512, 440, 0.82)


def icon_c(sm=False):
    # scuro: G chiara, freccia gialla; colore solo giallo + nero, come il nastro
    bg = "#0B0B0D"
    if sm:
        return bg, g_mark("#ECE9E2", YEL, 512, 400, 0.86, 128) + tape(0, 770, 1024, 254, 128, edge=26)
    return bg, g_mark("#ECE9E2", YEL, 512, 418, 0.78) + tape(0, 790, 1024, 150, 60, edge=14)


# ---------------------------------------------------------------- logo orizzontale: marchio + scritta, nastro sotto tutta la scritta
def lock(variant, light):
    if variant == "c":
        ink, acc = ("#0B0B0D", "#0B0B0D") if light else ("#ECE9E2", YEL)
    else:
        ink, acc = ("#0B0B0D", "#FF3B1F") if light else ("#ECE9E2", "#FF3B1F")
    mute = "#77777D" if light else "#8E8E96"
    cap = 84
    paths, xe = wordmark([("DJ", "fut_cx", "ink"), ("to", "fut_cm", "acc"), ("Graphikz", "fut_cx", "ink")], cap, 0.0, 268, 96 + cap / 2)
    body = g_mark(ink, acc, 110, 120, 0.31)                       # G alta ~180
    body += "".join('<path d="%s" fill="%s"/>' % (d, {"ink": ink, "acc": acc, "mute": mute}[r]) for d, r in paths)
    edge = 3 if (variant == "c" and not light) else 0
    if variant == "b":
        body += tape(268, 166, xe - 268, 30, 15, -1.2, (268, 181), edge)
    else:
        body += tape(268, 166, xe - 268, 30, 15, edge=edge)
    return svg("0 0 %d 240" % (xe + 36), body)


V = [
    dict(slug="16a-g-freccia-nastro", name="G-freccia + nastro", fn=icon_a, v="a",
         why="La G a smussi resta com'era, nero su carta con la freccia rossa. Sotto, una fascia di nastro da cantiere a tutta larghezza: "
             "il flight case, il palco montato, la free party."),
    dict(slug="16b-g-freccia-nastro-sbieco", name="G-freccia + nastro di sbieco", fn=icon_b, v="b",
         why="Stesso segno, ma il nastro è attaccato storto e passa sotto la G, come una striscia messa a mano su una cassa. Più gesto, meno griglia."),
    dict(slug="16c-g-freccia-nastro-scuro", name="G-freccia + nastro, scuro", fn=icon_c, v="c",
         why="Versione scura: la freccia diventa gialla e il colore è solo quello del nastro. Nero, giallo, carta: tre tinte in tutto."),
]


def main():
    out = build.OUT
    cards = ""
    for c in V:
        d = os.path.join(out, c["slug"]); os.makedirs(d, exist_ok=True)
        for name, sm in (("icon.svg", False), ("icon-small.svg", True)):
            bg, body = c["fn"](sm)
            open(os.path.join(d, name), "w").write(svg("0 0 1024 1024", '<rect width="1024" height="1024" fill="%s"/>%s' % (bg, body)))
        open(os.path.join(d, "logo.svg"), "w").write(lock(c["v"], False))
        open(os.path.join(d, "logo-light.svg"), "w").write(lock(c["v"], True))
        s = c["slug"]
        cards += ('<section class="card"><h2>%s</h2><div class="big"><img src="%s/icon.svg"></div><div class="icons">' % (html.escape(c["name"]), s) +
                  "".join('<figure><img src="%s/icon%s.svg" width="%d" height="%d"><figcaption>%d</figcaption></figure>' % (s, "-small" if z <= 32 else "", z, z, z) for z in (128, 64, 32, 16)) +
                  '</div><div class="lock dark"><img src="%s/logo.svg"></div><div class="lock light"><img src="%s/logo-light.svg"></div><p>%s</p></section>' % (s, s, html.escape(c["why"])))
    page = """<!doctype html><html lang="it"><meta charset="utf-8"><title>DJtoGraphikz — G-freccia con nastro</title>
<style>*{box-sizing:border-box}body{margin:0;background:#050506;color:#d6d6da;font:14px/1.45 -apple-system,"Helvetica Neue",sans-serif;padding:28px}
h1{font-size:20px;font-weight:600;margin:0 0 4px;color:#fff}.sub{color:#9a9aa0;margin:0 0 24px}
main{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}.card{background:#111114;border:1px solid #222227;border-radius:14px;padding:20px}
h2{margin:0 0 14px;font-size:17px;font-weight:600;color:#fff}.big img{width:100%;display:block;border-radius:22.4%}
.icons{display:flex;align-items:flex-end;gap:22px;margin:18px 0}figure{margin:0;text-align:center}figure img{display:block;border-radius:22.4%}
figcaption{font-size:11px;color:#8e8e94;margin-top:6px}.lock{border-radius:8px;padding:12px 16px;margin-bottom:8px;height:80px;display:flex;align-items:center}
.lock img{height:56px;max-width:100%;display:block}.dark{background:#0B0B0D;border:1px solid #1d1d22}.light{background:#F3F1EC}p{margin:12px 0 0;color:#b4b4ba}</style>
<h1>G-freccia con nastro segnaletico</h1><p class="sub">Concept 16 combinato con il nero/giallo dello Stencil (05). A 32 e 16 px: G più spessa e strisce più larghe.</p><main>%s</main></html>""".replace("%s", cards)
    open(os.path.join(out, "gfreccia.html"), "w").write(page)


if __name__ == "__main__":
    main()
