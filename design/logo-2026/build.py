#!/usr/bin/env python3
"""Genera le 20 proposte logo/icona DJtoGraphikz (icon.svg, logo.svg, logo-light.svg, index.html).
Uso: PYTHONPATH=<dir con fonttools> python3 build.py
Ogni marchio è costruito su griglia 1024; i wordmark sono convertiti in tracciati dai font di sistema macOS."""
import math, os, html
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

OUT = os.path.dirname(os.path.abspath(__file__))
SF, SUP = "/System/Library/Fonts/", "/System/Library/Fonts/Supplemental/"
FONTS = {
    "hn_bold": (SF + "HelveticaNeue.ttc", 1), "hn_light": (SF + "HelveticaNeue.ttc", 7),
    "hn_med": (SF + "HelveticaNeue.ttc", 10), "hn_thin": (SF + "HelveticaNeue.ttc", 12),
    "hn_cblack": (SF + "HelveticaNeue.ttc", 9), "hn_cbold": (SF + "HelveticaNeue.ttc", 4),
    "din_c": (SUP + "DIN Condensed Bold.ttf", 0), "din_a": (SUP + "DIN Alternate Bold.ttf", 0),
    "fut_bold": (SUP + "Futura.ttc", 2), "fut_med": (SUP + "Futura.ttc", 0),
    "fut_cx": (SUP + "Futura.ttc", 4), "fut_cm": (SUP + "Futura.ttc", 3),
    "anc_heavy": (SF + "Avenir Next Condensed.ttc", 8), "anc_demi": (SF + "Avenir Next Condensed.ttc", 2),
    "anc_reg": (SF + "Avenir Next Condensed.ttc", 7), "anc_ul": (SF + "Avenir Next Condensed.ttc", 10),
    "an_heavy": (SF + "Avenir Next.ttc", 8), "an_bold": (SF + "Avenir Next.ttc", 0),
    "an_reg": (SF + "Avenir Next.ttc", 7), "an_demi": (SF + "Avenir Next.ttc", 2),
    "menlo_b": (SF + "Menlo.ttc", 1), "menlo": (SF + "Menlo.ttc", 0),
    "ptmono_b": (SUP + "PTMono.ttc", 0), "arial_black": (SUP + "Arial Black.ttf", 0),
}
_fc = {}
def font(k):
    if k not in _fc:
        p, i = FONTS[k]
        _fc[k] = TTFont(p, fontNumber=i)
    return _fc[k]

def n(v):
    return ("%.1f" % v).rstrip("0").rstrip(".")

def wordmark(segs, cap, tracking, x0, base):
    """segs: [(testo, fontkey, ruolo)] -> ([(d, ruolo)], x finale). cap = altezza maiuscole in unita'."""
    out, x = [], x0
    for text, fk, role in segs:
        f = font(fk); gs = f.getGlyphSet(); cmap = f.getBestCmap(); hm = f["hmtx"]
        ch = getattr(f["OS/2"], "sCapHeight", 0) or 0.7 * f["head"].unitsPerEm
        s = cap / ch
        pen = SVGPathPen(gs, ntos=n)
        for c in text:
            g = cmap[ord(c)]
            gs[g].draw(TransformPen(pen, (s, 0, 0, -s, x, base)))
            x += hm[g][0] * s + tracking * cap
        out.append((pen.getCommands(), role))
    return out, x - tracking * cap

# ---------------------------------------------------------------- marchi (griglia 1024, area utile 100..924)
def poly(pts, close=False):
    return "M" + " L".join("%s,%s" % (n(x), n(y)) for x, y in pts) + ("Z" if close else "")

def m_kick(c, sm=False):
    # transiente di cassa: inviluppo esponenziale, frequenza che scende (pitch drop)
    pts = [(132, 512), (212, 512)]
    f0, f1, tau = (5.0, 1.5, 0.2) if sm else (9.0, 2.2, 0.18)
    for i in range(1, 481):
        t = i / 480
        ph = 2 * math.pi * (f1 * t + (f0 - f1) * tau * (1 - math.exp(-t / tau)))
        pts.append((212 + 680 * t, 512 - 320 * math.exp(-2.4 * t) * math.sin(ph)))
    return ('<path d="M212,152 V872" stroke="%s" stroke-width="%d"/>' % (c["acc"], 28 if sm else 12) +
            '<path d="%s" fill="none" stroke="%s" stroke-width="%d" stroke-linejoin="round" stroke-linecap="round"/>' % (poly(pts), c["ink"], 84 if sm else 50))

def m_lissajous(c, sm=False):
    R = 310 if sm else 290
    pts = [(512 + R * math.sin(3 * t + math.pi / 2), 512 + R * math.sin(2 * t))
           for t in (2 * math.pi * i / 720 for i in range(720))]
    ticks = "".join('<path d="M%d,500 v24 M500,%d h24"/>' % (v, v) for v in range(152, 873, 72) if v != 512)
    grat = "" if sm else '<g stroke="%s" stroke-width="6" fill="none"><path d="M152,512 H872 M512,152 V872"/>%s</g>' % (c["dim"], ticks)
    return grat + '<path d="%s" fill="none" stroke="%s" stroke-width="%d" stroke-linejoin="round"/>' % (poly(pts, True), c["acc"], 70 if sm else 38)

def m_stepg(c, sm=False):
    rows = [".XXX.", "X....", "X.XXX", "X...X", ".XXX."]
    o = ""
    for r, row in enumerate(rows):
        for q, ch in enumerate(row):
            col = c["ink"] if (r, q) == (2, 2) else (c["acc"] if ch == "X" else c["dim"])
            o += '<rect x="%d" y="%d" width="116" height="116" rx="14" fill="%s"/>' % (170 + q * 142, 170 + r * 142, col)
    return o

def m_beam(c, sm=False):
    # schema ottico: tre raggi paralleli, lente biconvessa (freccia 70 su corda 600), fuoco
    w, b = (64, 100) if sm else (40, 70)
    R = (300 * 300 + b * b) / (2.0 * b)
    return ('<path d="M152,332 H470 L832,512 M152,512 H832 M152,692 H470 L832,512" fill="none" stroke="%s" stroke-width="%d" stroke-linejoin="round"/>' % (c["ink"], w) +
            '<path d="M430,212 A%s,%s 0 0 1 430,812 A%s,%s 0 0 1 430,212 Z" fill="%s" stroke="%s" stroke-width="20"/>' % (n(R), n(R), n(R), n(R), c["ink"], c["bg"]) +
            '<circle cx="832" cy="512" r="%d" fill="%s"/>' % (84 if sm else 60, c["acc"]))

def m_stencil(c, sm=False):
    D = "M0,0 H100 A100,100 0 0 1 200,100 V420 A100,100 0 0 1 100,520 H0 Z M72,72 V448 H100 A28,28 0 0 0 128,420 V100 A28,28 0 0 0 100,72 Z"
    J = "M128,0 H200 V420 A100,100 0 0 1 0,420 V350 H72 V420 A28,28 0 0 0 128,420 Z"
    G = "M200,170 H128 V100 A28,28 0 0 0 72,100 V420 A28,28 0 0 0 128,420 V332 H100 V260 H200 V420 A100,100 0 0 1 0,420 V100 A100,100 0 0 1 200,100 Z"
    o = '<g transform="translate(180,252)" fill="%s" fill-rule="evenodd">' % c["ink"]
    for i, d in enumerate((D, J, G)):
        o += '<path transform="translate(%d,0)" d="%s"/>' % (i * 232, d)
    # ponticelli stencil: stessa quota su tutte le lettere
    o += '<g fill="%s"><rect x="-10" y="251" width="684" height="18"/></g></g>' % c["bg"]
    return o

def sector(cx, cy, r0, r1, a0, a1):
    a0, a1 = math.radians(a0), math.radians(a1)
    P = lambda r, a: "%s,%s" % (n(cx + r * math.cos(a)), n(cy + r * math.sin(a)))
    return "M%s A%d,%d 0 0 1 %s L%s A%d,%d 0 0 0 %s Z" % (P(r1, a0), r1, r1, P(r1, a1), P(r0, a1), r0, r0, P(r0, a0))

def m_loopg(c, sm=False):
    o = "".join('<path d="%s" fill="%s"/>' % (sector(512, 512, 212, 332, a + 2.5, a + 27.5), c["ink"]) for a in range(0, 300, 30))
    return o + '<rect x="512" y="512" width="332" height="112" fill="%s"/>' % c["acc"]

def m_cono(c, sm=False):
    k, step, sh = (5, 70, 1.4) if sm else (7, 50, 1.0)
    return "".join('<circle cx="%s" cy="%s" r="%d" fill="%s"/>' % (n(512 + 24 * sh * i), n(512 - 18 * sh * i), 340 - step * i, c["bg"] if i % 2 else c["ink"]) for i in range(k))

def m_feedback(c, sm=False):
    th, k_n, w, o, s = (30, 3, 54) if sm else (20, 5, 26), 0, 0, "", 660.0
    th, k_n, w = th
    k = 1 / (math.cos(math.radians(th)) + math.sin(math.radians(th)))  # quadrato inscritto: i vertici toccano i lati
    for i in range(k_n):
        last = i == k_n - 1
        o += '<rect x="%s" y="%s" width="%s" height="%s" transform="rotate(%d 512 512)" fill="%s" stroke="%s" stroke-width="%d"/>' % (
            n(512 - s / 2), n(512 - s / 2), n(s), n(s), th * i, c["acc"] if last else "none", c["acc"] if last else c["ink"], w)
        s *= k
    return o

def m_quantize(c, sm=False):
    A, steps, w = 250, (4 if sm else 8), (88 if sm else 54)
    sine = [(132 + x, 512 - A * math.sin(2 * math.pi * x / 380)) for x in range(0, 381, 2)]
    d = "M512,512"
    for k in range(steps):
        d += " V%s H%s" % (n(512 - A * math.sin(2 * math.pi * (k + 0.5) / steps)), n(512 + 380.0 / steps * (k + 1)))
    return ('<path d="%s" fill="none" stroke="%s" stroke-width="%d" stroke-linecap="round" stroke-linejoin="round"/>' % (poly(sine), c["ink"], w) +
            '<path d="%s" fill="none" stroke="%s" stroke-width="%d" stroke-linejoin="miter" stroke-linecap="butt"/>' % (d, c["acc"], w))

def m_inter(c, sm=False):
    return ('<clipPath id="ix"><rect x="452" y="302" width="420" height="420"/></clipPath>'
            '<circle cx="400" cy="512" r="248" fill="%s"/><rect x="452" y="302" width="420" height="420" fill="%s"/>'
            '<circle cx="400" cy="512" r="248" fill="%s" clip-path="url(#ix)"/>' % (c["ink"], c["acc"], c["bg"]))

def m_moire(c, sm=False):
    o = ""
    for cx, col in ((402, c["ink"]), (622, c["acc"])):
        o += "".join('<circle cx="%d" cy="512" r="%d" fill="none" stroke="%s" stroke-width="%d"/>' % (cx, r, col, 64 if sm else 40) for r in ((110, 240) if sm else (90, 170, 250)))
    return o

def m_muro(c, sm=False):
    o = ""
    for i, (x, y) in enumerate(((180, 180), (526, 180), (180, 526), (526, 526))):
        if i == 1:
            o += '<rect x="%d" y="%d" width="318" height="318" rx="22" fill="%s"/>' % (x, y, c["acc"])
        else:
            o += ('<rect x="%d" y="%d" width="318" height="318" rx="22" fill="%s"/><circle cx="%d" cy="%d" r="112" fill="%s"/>'
                  '<circle cx="%d" cy="%d" r="34" fill="%s"/>') % (x, y, c["ink"], x + 159, y + 159, c["bg"], x + 159, y + 159, c["ink"])
    return o

def m_glitch(c, sm=False):
    R, hs, dxs, y, o = 290, [90, 130, 52, 140, 74, 94], [-30, 70, -56, 96, -90, 36], 222, ""
    for i, (h, dx) in enumerate(zip(hs, dxs)):
        y1, y2 = y, y + h
        w1 = math.sqrt(max(0, R * R - (y1 - 512) ** 2)); w2 = math.sqrt(max(0, R * R - (y2 - 512) ** 2))
        cx = 512 + dx
        o += '<path d="M%s,%d L%s,%d A%d,%d 0 0 1 %s,%d L%s,%d A%d,%d 0 0 1 %s,%d Z" fill="%s"/>' % (
            n(cx - w1), y1, n(cx + w1), y1, R, R, n(cx + w2), y2, n(cx - w2), y2, R, R, n(cx - w1), y1, c["acc"] if i == 2 else c["ink"])
        y = y2
    return o

def m_bars(c, sm=False):
    cols = ["#C0C0C0", "#C0C000", "#00C0C0", "#00C000", "#C000C0", "#C00000", "#0000C0"]
    R = 380 if sm else 300
    w = 2 * R / 7.0
    o = '<clipPath id="tb"><circle cx="512" cy="512" r="%d"/></clipPath><g clip-path="url(#tb)">' % R
    o += "".join('<rect x="%s" y="%d" width="%s" height="%d" fill="%s"/>' % (n(512 - R + i * w), 512 - R, n(w + 0.5), 2 * R, col) for i, col in enumerate(cols))
    o += '<rect x="%d" y="582" width="%d" height="%d" fill="%s"/></g>' % (512 - R, 2 * R, 100 if sm else 70, c["bg"])
    if sm: return o
    br = "M152,262 V152 H262 M762,152 H872 V262 M872,762 V872 H762 M262,872 H152 V762"
    return o + '<path d="%s" fill="none" stroke="%s" stroke-width="26"/>' % (br, c["ink"])

def m_subpixel(c, sm=False):
    o = ""
    for i, (col, h) in enumerate((("#FF3B30", 400), ("#30D158", 600), ("#0A84FF", 240))):
        x = 204 + i * 220
        o += '<rect x="%d" y="192" width="176" height="640" rx="20" fill="%s"/>' % (x, c["dim"])
        o += '<rect x="%d" y="%d" width="176" height="%d" rx="20" fill="%s"/>' % (x, 512 - h // 2, h, col)
    return o

def m_garrow(c, sm=False):
    d = "M742,322 L642,222 H382 L222,382 V642 L382,802 H642 L802,642 V512 H590"
    return ('<path d="%s" fill="none" stroke="%s" stroke-width="100" stroke-linejoin="miter"/>' % (d, c["ink"]) +
            '<path d="M440,512 L600,382 V642 Z" fill="%s"/>' % c["acc"])

def m_solco(c, sm=False):
    turns, r0, r1, w = (1.75, 110, 310, 78) if sm else (2.75, 70, 320, 46)
    N = 600
    pts = []
    for i in range(N + 1):
        u = i / N
        a = -math.pi / 2 - 2 * math.pi * turns * (1 - u)  # finisce in alto, senso orario
        r = r0 + (r1 - r0) * u
        pts.append((512 + r * math.cos(a), 512 + r * math.sin(a)))
    pts.append((872, 512 - r1))
    return ('<path d="%s" fill="none" stroke="%s" stroke-width="%d" stroke-linejoin="round"/>' % (poly(pts), c["ink"], w) +
            '<circle cx="512" cy="512" r="%d" fill="%s"/>' % (44 if sm else 30, c["acc"]))

def chladni_paths(nn, mm, sign, N=180, lo=192, hi=832):
    f = lambda x, y: math.cos(nn * math.pi * x) * math.cos(mm * math.pi * y) + sign * math.cos(mm * math.pi * x) * math.cos(nn * math.pi * y)
    v = [[f(i / N, j / N) for j in range(N + 1)] for i in range(N + 1)]
    S = (hi - lo) / N
    def cross(i0, j0, i1, j1):
        a, b = v[i0][j0], v[i1][j1]
        t = a / (a - b)
        return (round(lo + S * (i0 + t * (i1 - i0)), 1), round(lo + S * (j0 + t * (j1 - j0)), 1))
    adj = {}
    for i in range(N):
        for j in range(N):
            e = []
            for (a, b) in (((i, j), (i + 1, j)), ((i + 1, j), (i + 1, j + 1)), ((i, j + 1), (i + 1, j + 1)), ((i, j), (i, j + 1))):
                if (v[a[0]][a[1]] > 0) != (v[b[0]][b[1]] > 0):
                    e.append(cross(a[0], a[1], b[0], b[1]))
            for k in range(0, len(e) - 1, 2):
                if e[k] != e[k + 1]:
                    adj.setdefault(e[k], []).append(e[k + 1]); adj.setdefault(e[k + 1], []).append(e[k])
    out, used = [], set()
    starts = [p for p in adj if len(adj[p]) == 1] + list(adj)
    for s in starts:
        for q in adj[s]:
            if (s, q) in used: continue
            path, a, b = [s], s, q
            while True:
                used.add((a, b)); used.add((b, a)); path.append(b)
                nx = [z for z in adj[b] if (b, z) not in used]
                if not nx: break
                a, b = b, nx[0]
            out.append(poly(path[::3] + [path[-1]] if len(path) > 6 else path))
    return " ".join(out)

CHL, CHL_SM = (3, 5, 1), (1, 3, 1)
def m_chladni(c, sm=False):
    return ('<rect x="162" y="162" width="700" height="700" rx="18" fill="%s"/>' % c["dim"] +
            '<path d="%s" fill="none" stroke="%s" stroke-width="%d" stroke-linecap="round" stroke-linejoin="round"/>' % (chladni_paths(*(CHL_SM if sm else CHL)), c["ink"], 56 if sm else 24))

def m_decay(c, sm=False):
    ws, gs = ([210, 136, 84, 46, 22], [34, 50, 70, 92, 0]) if sm else ([128, 92, 66, 46, 32, 22, 14, 8], [16, 22, 30, 40, 52, 66, 82, 0])
    x, o = (140 if sm else 154), ""
    for i, (w, g) in enumerate(zip(ws, gs)):
        o += '<rect x="%d" y="212" width="%d" height="600" fill="%s"/>' % (x, w, c["acc"] if i == 0 else c["ink"])
        x += w + g
    return o

def m_djg(c, sm=False):
    return ('<g transform="translate(0,-16)" fill="none" stroke="%s" stroke-width="%d">'
            '<circle cx="292" cy="512" r="105"/><path d="M397,207 V649"/>'
            '<path d="M512,407 V722 A95,95 0 0 1 417,817"/>'
            '<circle cx="712" cy="512" r="105"/><path d="M817,375 V712 A105,105 0 0 1 712,817 H640"/>'
            '</g><circle cx="512" cy="271" r="%d" fill="%s"/>' % (c["ink"], 90 if sm else 64, 56 if sm else 42, c["acc"]))

DARK, LIGHT = "#0B0B0D", "#F3F1EC"
def W(a, b, cc, fa, fb=None, fc=None, rb="mute", cap=78, tr=0.0):
    return dict(segs=[(a, fa, "ink"), (b, fb or fa, rb), (cc, fc or fa, "ink")], cap=cap, tr=tr)

C = [
 dict(name="Kick", fn=m_kick, col=dict(bg="#0B0B0D", ink="#EDE8DF", acc="#FF3B30", dim="#1E1E22"),
      why="Il transiente di una cassa techno: attacco verticale, pitch che scende, coda che si spegne. La linea rossa è il trigger che fa partire la grafica.",
      word=W("DJ", "to", "Graphikz", "hn_bold", "hn_light")),
 dict(name="Lissajous", fn=m_lissajous, col=dict(bg="#0C0A07", ink="#F3EBDD", acc="#FFB000", dim="#2E2718"),
      why="Figura di Lissajous 3:2 su reticolo da oscilloscopio: due segnali audio che disegnano una forma. Fosforo ambra, strumento da laboratorio.",
      word=W("DJ", "to", "Graphikz", "menlo_b", rb="acc", cap=70, tr=-0.04), light=dict(acc="#C27A00")),
 dict(name="Step G", fn=m_stepg, col=dict(bg="#0C0C0D", ink="#FFFFFF", acc="#FF4B1F", dim="#1F1F23"),
      why="La G scritta sugli step di un sequencer 5x5: i pad accesi sono la lettera, quello bianco è la testina che avanza sul beat.",
      word=W("DJ", "to", "Graphikz", "din_a", rb="acc")),
 dict(name="Fuoco", fn=m_beam, col=dict(bg="#07090D", ink="#EEF2F7", acc="#3D9FFF", dim="#1A2230"),
      why="Schema ottico da manuale: tre segnali paralleli entrano nella lente del proiettore e vanno a fuoco in un punto. Usa il blu dell'interfaccia dell'app.",
      word=W("DJ", "to", "Graphikz", "an_bold", "an_reg"), light=dict(acc="#0071E3")),
 dict(name="Stencil DJG", fn=m_stencil, col=dict(bg="#FFE600", ink="#0A0A0A", acc="#0A0A0A", dim="#E6CF00"),
      why="Monogramma DJG a stencil, nero su giallo segnaletico: flight case, free party, cartelli di cantiere. L'unica icona chiara nel Dock.",
      word=W("DJ", "TO", "GRAPHIKZ", "hn_cblack", tr=0.03), dark=dict(ink="#FFE600", acc="#FFE600", bg=DARK)),
 dict(name="Loop G", fn=m_loopg, col=dict(bg="#08070D", ink="#ECEAF5", acc="#7A5CFF", dim="#1B1830"),
      why="Una G fatta di dieci battute su un anello: il loop che gira, con la barra viola come punto di cue. Viola UV da blacklight.",
      word=W("DJ", "to", "Graphikz", "fut_bold", "fut_med", rb="acc"), light=dict(acc="#5B3DF0")),
 dict(name="Tunnel", fn=m_cono, col=dict(bg="#000000", ink="#F2F2F0", acc="#F2F2F0", dim="#1C1C1C"),
      why="Sette cerchi eccentrici bianco/nero: il cono di un woofer visto di tre quarti e insieme il tunnel stroboscopico. Solo bianco e nero, nessun colore.",
      word=W("DJ", "TO", "GRAPHIKZ", "fut_cx", tr=0.04)),
 dict(name="Feedback", fn=m_feedback, col=dict(bg="#0A0A0C", ink="#F0F0F0", acc="#FF2D55", dim="#1E1E22"),
      why="Feedback video: ogni quadrato è inscritto nel precedente e ruotato di 20 gradi, come una camera che riprende il proprio schermo.",
      word=W("DJ", "TO", "GRAPHIKZ", "anc_heavy", "anc_reg", tr=0.08)),
 dict(name="Quantize", fn=m_quantize, col=dict(bg="#0A0A0E", ink="#F2F2F5", acc="#3D9FFF", dim="#1C1C26"),
      why="Il nome alla lettera: a sinistra l'onda analogica del DJ, a destra la stessa onda campionata a gradini, cioè pixel. Blu dell'app.",
      word=W("DJ", "to", "Graphikz", "hn_med", "hn_thin"), light=dict(acc="#0071E3")),
 dict(name="Intersezione", fn=m_inter, col=dict(bg="#0B0B0D", ink="#F2EFE9", acc="#FF5A1F", dim="#1E1E22"),
      why="Il disco (suono) e il quadrato (schermo, pixel) si sovrappongono; l'intersezione è vuota: lì lavora l'app.",
      word=W("DJ", "TO", "GRAPHIKZ", "fut_med", rb="acc", cap=66, tr=0.14)),
 dict(name="Interferenza", fn=m_moire, col=dict(bg="#050505", ink="#F4F4F0", acc="#D4FF1E", dim="#1C1C1C"),
      why="Due sorgenti di onde concentriche che interferiscono: la grafica da flyer techno anni '90 ed è fisica vera di due casse.",
      word=W("DJ", "TO", "GRAPHIKZ", "din_c", rb="acc", cap=84, tr=0.1), light=dict(acc="#7FA000")),
 dict(name="Muro", fn=m_muro, col=dict(bg="#0A0A0C", ink="#E9E7E2", acc="#FF2D6F", dim="#1E1E22"),
      why="Il muro di casse del sound system: tre coni e un quarto modulo che è diventato schermo. Dalla tekno alla luce.",
      word=W("DJ", "to", "Graphikz", "hn_cblack", "hn_cbold", rb="acc", cap=84)),
 dict(name="Glitch", fn=m_glitch, col=dict(bg="#000000", ink="#F4F4F4", acc="#FF2D2D", dim="#1C1C1C"),
      why="Un disco affettato in sei bande spostate lateralmente: lo strappo del segnale video, con una banda rossa fuori sincrono.",
      word=W("DJ", "to", "Graphikz", "an_heavy", "an_reg")),
 dict(name="Monoscopio", fn=m_bars, col=dict(bg="#0B0B0D", ink="#F2F2F2", acc="#C00000", dim="#1E1E22"),
      why="Le barre colore del monoscopio dentro un cerchio, con i crocini di registro: il segnale di prova che ogni VJ manda prima di iniziare.",
      word=W("DJ", "TO", "GRAPHIKZ", "menlo", "menlo_b", "menlo", rb="ink", cap=62, tr=0.06)),
 dict(name="Subpixel", fn=m_subpixel, col=dict(bg="#050506", ink="#F5F5F7", acc="#30D158", dim="#17171A"),
      why="Il pixel di un LED wall visto da vicino: tre subpixel R G B accesi a livelli diversi, come tre bande di un analizzatore.",
      word=W("DJ", "TO", "GRAPHIKZ", "anc_demi", "anc_ul", tr=0.12), light=dict(dim="#DAD7D0")),
 dict(name="G-freccia", fn=m_garrow, col=dict(bg="#ECE9E2", ink="#0B0B0D", acc="#FF3B1F", dim="#D8D4CB"),
      why="G ottagonale a smussi, da logo di sound system: la barra della G è una freccia che entra, il 'to' del nome. Fondo chiaro, inchiostro nero.",
      word=W("DJ", "to", "Graphikz", "fut_cx", "fut_cm", rb="acc", cap=84), dark=dict(ink="#ECE9E2", bg=DARK)),
 dict(name="Solco", fn=m_solco, col=dict(bg="#0B0A0A", ink="#EFEAE2", acc="#FF4B1F", dim="#1E1E22"),
      why="Il solco del vinile come spirale di Archimede che esce in linea retta: il segnale lascia il disco e va verso lo schermo.",
      word=W("DJ", "to", "Graphikz", "fut_med", rb="acc", cap=72)),
 dict(name="Chladni", fn=m_chladni, col=dict(bg="#060607", ink="#EDE6D6", acc="#EDE6D6", dim="#141416"),
      why="Figura di Chladni: le linee che la sabbia disegna su una lastra messa in vibrazione. Il suono che diventa immagine, senza metafore.",
      word=W("DJ", "TO", "GRAPHIKZ", "hn_light", "hn_bold", "hn_light", rb="ink", cap=64, tr=0.16), light=dict(dim="#E4E1DA")),
 dict(name="Decay", fn=m_decay, col=dict(bg="#060608", ink="#F1F1EE", acc="#FF3B30", dim="#1E1E22"),
      why="Otto barre: spessore che cala e pausa che cresce. È la coda di un colpo, un'eco, uno strobo che rallenta; la prima barra è il battere.",
      word=W("DJ", "TO", "GRAPHIKZ", "din_a", rb="acc", tr=0.05)),
 dict(name="djg", fn=m_djg, col=dict(bg="#0A0A0C", ink="#F4F4F6", acc="#3D9FFF", dim="#1E1E22"),
      why="Monogramma minuscolo a tratto unico: d e g sono lo stesso cerchio con l'asta su o giù, la j in mezzo porta il punto blu dell'app.",
      word=W("dj", "to", "graphikz", "fut_med", rb="acc", cap=74), light=dict(acc="#0071E3")),
]

def slug(i, c):
    return "%02d-%s" % (i + 1, c["name"].lower().replace(" ", "-"))

def svg(vb, body):
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="%s">%s</svg>\n' % (vb, body)

def lockup(c, light):
    col = dict(c["col"])
    if light:
        col.update(ink="#0B0B0D", bg=LIGHT, dim="#DDDAD3"); col.update(c.get("light", {}))
        if c["col"]["bg"] != DARK and "dark" in c: col["acc"] = c["col"]["acc"]
    else:
        col.update(bg=DARK); col.update(c.get("dark", {}))
    mute = "#77777D" if light else "#8E8E96"
    w = c["word"]
    paths, xe = wordmark(w["segs"], w["cap"], w["tr"], 264, 120 + w["cap"] / 2)
    body = '<g transform="translate(20,20) scale(%.5f) translate(-120,-120)">%s</g>' % (200 / 784, c["fn"](col))
    body += "".join('<path d="%s" fill="%s"/>' % (d, {"ink": col["ink"], "acc": col["acc"], "mute": mute}[r]) for d, r in paths)
    return svg("0 0 %d 240" % (xe + 36), body)

def main():
    cards = ""
    for i, c in enumerate(C):
        d = os.path.join(OUT, slug(i, c)); os.makedirs(d, exist_ok=True)
        col = c["col"]
        open(os.path.join(d, "icon.svg"), "w").write(svg("0 0 1024 1024", '<rect width="1024" height="1024" fill="%s"/>%s' % (col["bg"], c["fn"](col))))
        open(os.path.join(d, "icon-small.svg"), "w").write(svg("0 0 1024 1024", '<rect width="1024" height="1024" fill="%s"/>%s' % (col["bg"], c["fn"](col, True))))
        open(os.path.join(d, "logo.svg"), "w").write(lockup(c, False))
        open(os.path.join(d, "logo-light.svg"), "w").write(lockup(c, True))
        pal = [("fondo", col["bg"]), ("segno", col["ink"])] + ([("accento", col["acc"])] if col["acc"] != col["ink"] else [])
        if c["fn"] is m_subpixel: pal = [("fondo", col["bg"]), ("R", "#FF3B30"), ("G", "#30D158"), ("B", "#0A84FF")]
        if c["fn"] is m_bars: pal += [("barre 75%", "#C0C000"), ("", "#00C0C0"), ("", "#00C000"), ("", "#C000C0"), ("", "#0000C0")]
        chips = "".join('<span class="chip"><i style="background:%s"></i>%s %s</span>' % (h, l, h) for l, h in pal)
        s = slug(i, c)
        cards += ('<section class="card" data-i="%d"><h2><b>%02d</b> %s</h2><div class="icons">' % (i, i + 1, html.escape(c["name"])) +
                  "".join('<figure><img src="%s/icon%s.svg" width="%d" height="%d"><figcaption>%d</figcaption></figure>' % (s, "-small" if z <= 32 else "", z, z, z) for z in (256, 64, 32, 16)) +
                  '</div><div class="lock dark"><img src="%s/logo.svg"></div><div class="lock light"><img src="%s/logo-light.svg"></div>' % (s, s) +
                  '<p>%s</p><div class="pal">%s</div></section>' % (html.escape(c["why"]), chips))
    page = """<!doctype html><html lang="it"><meta charset="utf-8"><title>DJtoGraphikz — 20 proposte logo e icona</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#050506;color:#d6d6da;font:14px/1.45 -apple-system,"Helvetica Neue",sans-serif;padding:28px}
h1{font-size:20px;font-weight:600;margin:0 0 4px;color:#fff}.sub{color:#9a9aa0;margin:0 0 24px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(680px,1fr));gap:20px}
.card{background:#111114;border:1px solid #222227;border-radius:14px;padding:20px}
h2{margin:0 0 16px;font-size:17px;font-weight:600;color:#fff}h2 b{color:#9a9aa0;font-weight:500;margin-right:8px;font-variant-numeric:tabular-nums}
.icons{display:flex;align-items:flex-end;gap:28px;margin-bottom:18px}figure{margin:0;text-align:center}
figure img{display:block;border-radius:22.4%}figcaption{font-size:11px;color:#8e8e94;margin-top:6px}
.lock{border-radius:8px;padding:14px 18px;margin-bottom:8px;height:92px;display:flex;align-items:center}.lock img{height:64px;display:block}
.dark{background:#0B0B0D;border:1px solid #1d1d22}.light{background:#F3F1EC}
p{margin:12px 0 10px;color:#b4b4ba}.pal{display:flex;flex-wrap:wrap;gap:6px 14px;font:11px/1 Menlo,monospace;color:#8a8a90}
.chip{display:inline-flex;align-items:center;gap:6px}.chip i{width:14px;height:14px;border-radius:3px;border:1px solid #333}
</style><h1>DJtoGraphikz — 20 proposte logo e icona</h1><p class="sub">Icona a 256 / 64 / 32 / 16 px, lockup su scuro e su chiaro. 32 e 16 px usano icon-small.svg (disegno ottico semplificato). File: NN-nome/icon.svg, icon-small.svg, logo.svg, logo-light.svg</p>
<main>%s</main>
<script>var s=new URLSearchParams(location.search).get('s');if(s)document.querySelectorAll('.card').forEach(function(c){if(Math.floor(c.dataset.i/4)!=s-1)c.remove()});if(s)document.querySelector('h1').remove(),document.querySelector('.sub').remove()</script></html>""".replace("%s", cards)
    open(os.path.join(OUT, "index.html"), "w").write(page)

if __name__ == "__main__":
    main()
