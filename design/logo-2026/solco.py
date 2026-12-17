#!/usr/bin/env python3
"""Evoluzioni del concept 17 "Solco": solco del vinile inciso con una battuta di cassa per giro.
Scrive 17a-solco-inciso/, 17b-solco-quantizzato/, 17c-solco-rgb/ (icon, icon-md, icon-small, logo, logo-light) e solco.html.
Uso: PYTHONPATH=<dir con fonttools> python3 solco.py   (riusa marchio piccolo, wordmark e lockup di build.py)"""
import math, os, html
import build
from build import poly, n, W, m_solco, lockup, svg

CX = CY = 512
EXIT_END = 900
# tre tagli dello stesso segno: full (>= 128 px), md (64 px e lockup), sm (<= 32 px, spirale di build.m_solco)
# vincolo: stroke + 4*mod < passo tra i giri (r1-r0)/turns, così i giri modulati non si toccano
SIZES = {
    "full": dict(turns=7, r0=150, r1=360, w=12, mod=4.2, lab=118, hole=15, ex=38),
    "md":   dict(turns=4, r0=150, r1=360, w=26, mod=2.5, lab=112, hole=18, ex=52),
}
BEATS, CYC = 4, 5.0                   # 4/4 per giro, 5 cicli di cassa per colpo
SM_TOP = 512 - 310                    # y d'uscita della spirale piccola di build.m_solco
RGB = ("#FF3B30", "#30D158", "#0A84FF")


def kick(t):
    """Un colpo di cassa su t in [0,1): inviluppo esponenziale e pitch drop. Valori in [-1,1]."""
    return math.exp(-4.2 * t) * math.sin(2 * math.pi * CYC * t * (1 - 0.35 * t))


def groove(P, N=4200):
    """Spirale di Archimede dal centro verso l'esterno, in senso orario, che finisce in alto.
    Il raggio è modulato dalla cassa: l'incisione laterale di un vero solco."""
    T, r0, r1, mod = P["turns"], P["r0"], P["r1"], P["mod"]
    assert P["w"] + 4 * mod < (r1 - r0) / T, "i giri modulati si toccano"
    pts = []
    for i in range(N + 1):
        u = i / N
        a = -math.pi / 2 - 2 * math.pi * T * (1 - u)
        beat = (T * BEATS * u) % 1
        amp = mod * (0.35 + 0.65 * u) * min(1, u * 40, (1 - u) * 60)  # attacco/rilascio ai capi, cresce verso l'esterno
        r = r0 + (r1 - r0) * u + amp * kick(beat)
        pts.append((CX + r * math.cos(a), CY + r * math.sin(a)))
    return pts


def label(c, fill, P):
    # etichetta del disco con foro del perno
    return ('<circle cx="512" cy="512" r="%d" fill="%s"/>' % (P["lab"], fill) +
            '<circle cx="512" cy="512" r="%d" fill="%s"/>' % (P["hole"], c["bg"]))


def stroke(d, col, w, join="round", cap="round"):
    return ('<path d="%s" fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="%s" stroke-linecap="%s"/>'
            % (d, col, n(w), join, cap))


def is_sm(size):
    return size is True or size == "sm"   # build.lockup/contact sheet passano True per il taglio piccolo


def m_inciso(c, size="full"):
    """A: il solco esce e diventa oscillogramma, l'ampiezza cresce: il suono che si vede."""
    if is_sm(size):
        return m_solco(c, True)
    P = SIZES[size]; T0 = CY - P["r1"]
    ex, L = [], EXIT_END - CX
    for i in range(1, 601):
        t = i / 600
        amp = P["ex"] * min(1, t * 2.2) * (1 - 0.25 * t)
        ex.append((CX + L * t, T0 + amp * kick((t * 2.5) % 1)))
    return stroke(poly(groove(P) + ex), c["ink"], P["w"]) + label(c, c["acc"], P)


def m_quantizzato(c, size="full"):
    """B: lo stesso segnale, campionato e tenuto: il tratto analogico diventa gradini e finisce in un pixel."""
    if is_sm(size):
        # l'uscita della spirale piccola si ferma e lascia il posto al pixel arancione
        return (m_solco(c, True) + '<rect x="740" y="%d" width="190" height="100" fill="%s"/>' % (SM_TOP - 50, c["bg"]) +
                '<rect x="790" y="%d" width="100" height="100" fill="%s"/>' % (SM_TOP - 50, c["acc"]))
    P = SIZES[size]; T0 = CY - P["r1"]
    step, q = (34, 22) if size == "full" else (52, 36)
    x, k, ex = 600, 0, [(600, T0)]
    while x + step <= EXIT_END - 70:
        # sample-and-hold di un'onda che si smorza: gradini leggibili anche a 64 px
        y = T0 - round(1.6 * P["ex"] * math.sin(2 * math.pi * (k + 1) / 5) * (1 - 0.12 * k) / q) * q
        ex += [(x, y), (x + step, y)]
        x += step; k += 1
    ex.append((x, T0))
    sq = 50 if size == "full" else 70
    return (stroke(poly(groove(P) + ex), c["ink"], P["w"], "miter") +
            '<rect x="%s" y="%s" width="%d" height="%d" fill="%s"/>' % (n(x + 10), n(T0 - sq / 2), sq, sq, c["acc"]) +
            label(c, c["acc"], P))


def fan(x0, y0, w, off, length, end, cap="round"):
    """Tre linee R G B che partono sovrapposte da (x0, y0) e si aprono di ±off in 'length', poi parallele fino a 'end'."""
    out = ""
    for o, col in zip((-off, 0, off), RGB):
        pts = [(x0 + length * t, y0 + o * (t * t * (3 - 2 * t))) for t in (i / 120 for i in range(121))]
        out += stroke(poly(pts + [(end, y0 + o)]), col, w, cap=cap)
    return out


def m_rgb(c, size="full"):
    """C: alla fine del giro il solco si apre in tre canali R G B, tre righe di scansione verso lo schermo."""
    if is_sm(size):
        # la barra d'uscita (spessa 78) si divide in tre fasce da 26 che si aprono
        return (m_solco(c, True) + '<rect x="620" y="%d" width="300" height="100" fill="%s"/>' % (SM_TOP - 50, c["bg"]) +
                fan(620, SM_TOP, 40, 50, 130, 900, cap="butt"))
    P = SIZES[size]; T0 = CY - P["r1"]
    off = 34 if size == "full" else 44
    return (stroke(poly(groove(P) + [(600, T0)]), c["ink"], P["w"]) + fan(600, T0, P["w"], off, 130, EXIT_END) +
            label(c, c["ink"], P))


BASE = dict(bg="#0B0A0A", ink="#EFEAE2", acc="#FF4B1F", dim="#1E1E22")
V = [
    dict(slug="17a-solco-inciso", name="Solco inciso", fn=m_inciso, col=dict(BASE),
         why="Un solco vero: sette giri, ognuno è una battuta in 4/4 e i quattro colpi di cassa sono incisi nel tracciato. "
             "Alla fine del disco il solco esce dritto e il segnale diventa onda visibile.",
         word=W("DJ", "to", "Graphikz", "fut_med", rb="acc", cap=72)),
    dict(slug="17b-solco-quantizzato", name="Solco quantizzato", fn=m_quantizzato, col=dict(BASE),
         why="Lo stesso solco, ma all'uscita il segnale viene campionato: la curva analogica diventa gradini e chiude su un pixel arancione. "
             "Il passaggio da DJ a Graphikz detto in un tratto.",
         word=W("DJ", "to", "Graphikz", "fut_med", rb="acc", cap=72)),
    dict(slug="17c-solco-rgb", name="Solco RGB", fn=m_rgb, col=dict(BASE, acc="#EFEAE2"),
         why="Il solco esce dal disco e si apre in tre canali R G B, come le righe di uno schermo. "
             "Etichetta chiara, colore solo dove il suono diventa immagine.",
         word=W("DJ", "to", "Graphikz", "fut_med", rb="mute", cap=72), light=dict(acc="#0B0B0D")),
]


def main():
    out = build.OUT
    cards = ""
    for c in V:
        d = os.path.join(out, c["slug"]); os.makedirs(d, exist_ok=True)
        col = c["col"]
        open(os.path.join(d, "icon.svg"), "w").write(svg("0 0 1024 1024", '<rect width="1024" height="1024" fill="%s"/>%s' % (col["bg"], c["fn"](col))))
        for name, size in (("icon-md.svg", "md"), ("icon-small.svg", "sm")):
            open(os.path.join(d, name), "w").write(svg("0 0 1024 1024", '<rect width="1024" height="1024" fill="%s"/>%s' % (col["bg"], c["fn"](col, size))))
        lk = dict(c, fn=lambda cc, f=c["fn"]: f(cc, "md"))  # nel lockup il marchio è alto ~60 px: taglio md
        open(os.path.join(d, "logo.svg"), "w").write(lockup(lk, False))
        open(os.path.join(d, "logo-light.svg"), "w").write(lockup(lk, True))
        s = c["slug"]
        cards += ('<section class="card"><h2>%s</h2><div class="big"><img src="%s/icon.svg"></div><div class="icons">' % (html.escape(c["name"]), s) +
                  "".join('<figure><img src="%s/icon%s.svg" width="%d" height="%d"><figcaption>%d</figcaption></figure>' % (s, "-small" if z <= 32 else ("-md" if z <= 64 else ""), z, z, z) for z in (128, 64, 32, 16)) +
                  '</div><div class="lock dark"><img src="%s/logo.svg"></div><div class="lock light"><img src="%s/logo-light.svg"></div><p>%s</p></section>' % (s, s, html.escape(c["why"])))
    page = """<!doctype html><html lang="it"><meta charset="utf-8"><title>DJtoGraphikz — Solco, evoluzioni</title>
<style>*{box-sizing:border-box}body{margin:0;background:#050506;color:#d6d6da;font:14px/1.45 -apple-system,"Helvetica Neue",sans-serif;padding:28px}
h1{font-size:20px;font-weight:600;margin:0 0 4px;color:#fff}.sub{color:#9a9aa0;margin:0 0 24px}
main{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}.card{background:#111114;border:1px solid #222227;border-radius:14px;padding:20px}
h2{margin:0 0 14px;font-size:17px;font-weight:600;color:#fff}.big img{width:100%;display:block;border-radius:22.4%}
.icons{display:flex;align-items:flex-end;gap:22px;margin:18px 0}figure{margin:0;text-align:center}figure img{display:block;border-radius:22.4%}
figcaption{font-size:11px;color:#8e8e94;margin-top:6px}.lock{border-radius:8px;padding:12px 16px;margin-bottom:8px;height:80px;display:flex;align-items:center}
.lock img{height:56px;max-width:100%;display:block}.dark{background:#0B0B0D;border:1px solid #1d1d22}.light{background:#F3F1EC}p{margin:12px 0 0;color:#b4b4ba}</style>
<h1>Solco — tre evoluzioni</h1><p class="sub">Partono dal concept 17. Tre tagli per variante: completo da 128 px, medio (4 giri) a 64 px e nel logo, semplificato a 32 e 16 px.</p><main>%s</main></html>""".replace("%s", cards)
    open(os.path.join(out, "solco.html"), "w").write(page)


if __name__ == "__main__":
    main()
