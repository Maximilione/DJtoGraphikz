#!/usr/bin/env python3
"""Round 2 (21-28): monogramma djg a stencil + wordmark disegnato in proprio.
Nessun font: ogni lettera è costruita qui da aste, archi e diagonali (funzione glyph). Uso: python3 build2.py"""
import math, os, html

OUT = os.path.dirname(os.path.abspath(__file__))
YEL, BLK, NIGHT, BONE = "#FFE600", "#0A0A0A", "#0A0A0E", "#F2EFE9"
DARK, LIGHT = "#0B0B0D", "#F3F1EC"

def n(v):
    return ("%.1f" % v).rstrip("0").rstrip(".")

def P(pts):
    return "M" + " L".join("%s,%s" % (n(x), n(y)) for x, y in pts) + "Z"

# ------------------------------------------------------------------ alfabeto proprio
def glyph(ch, C, W, s, X):
    """Lettera su linea di base y=0. Ritorna (tracciati a tratto, forme piene, avanzamento).
    C altezza maiuscole, W larghezza modulo, s spessore asta, X altezza minuscole."""
    h, st, fl = s / 2.0, [], []
    T, B, Tx = -C + h, -h, -X + h
    def diag(xa, ya, xb, yb):
        hw = s * math.hypot(1, (xb - xa) / float(yb - ya)) / 2
        fl.append(P([(xa - hw, ya), (xa + hw, ya), (xb + hw, yb), (xb - hw, yb)]))
    def rr(x0, y0, x1, y1):
        r = (x1 - x0) / 2.0
        st.append("M%s,%s A%s,%s 0 0 1 %s,%s V%s A%s,%s 0 0 1 %s,%s Z" % (n(x0), n(y0 + r), n(r), n(r), n(x1), n(y0 + r), n(y1 - r), n(r), n(r), n(x0), n(y1 - r)))
    w = W; L, R = h, W - h
    if ch == "D":
        r = (R - L) * 0.82
        st.append("M%s,%s V%s H%s A%s,%s 0 0 1 %s,%s V%s A%s,%s 0 0 1 %s,%s Z" % (n(L), n(B), n(T), n(R - r), n(r), n(r), n(R), n(T + r), n(B - r), n(r), n(r), n(R - r), n(B)))
    elif ch == "O":
        rr(L, T, R, B)
    elif ch == "G":
        r = (R - L) / 2.0
        st.append("M%s,%s V%s A%s,%s 0 0 0 %s,%s V%s A%s,%s 0 0 0 %s,%s V%s H%s" % (
            n(R), n(T + r + 0.06 * C), n(T + r), n(r), n(r), n(L), n(T + r), n(B - r), n(r), n(r), n(R), n(B - r), n(-0.48 * C), n(w * 0.5)))
    elif ch == "J":
        w = 0.8 * W; R = w - h; r = (R - L) / 2.0
        st.append("M%s,%s V%s A%s,%s 0 0 1 %s,%s V%s" % (n(R), n(-C), n(B - r), n(r), n(r), n(L), n(B - r), n(B - r - 0.06 * C)))
    elif ch == "T":
        w = 0.95 * W
        st.append("M0,%s H%s M%s,%s V0" % (n(T), n(w), n(w / 2), n(T)))
    elif ch in "RP":
        yb = -C * (0.46 if ch == "R" else 0.42); rb = (yb - T) / 2.0
        st.append("M%s,0 V%s H%s A%s,%s 0 0 1 %s,%s H%s" % (n(L), n(T), n(R - rb), n(rb), n(rb), n(R - rb), n(yb), n(L)))
        if ch == "R": diag(w * 0.5, yb, w - s * 0.6, 0)
    elif ch == "A":
        w = 1.12 * W
        diag(s * 0.56, 0, w / 2, -C); diag(w - s * 0.56, 0, w / 2, -C)
        fl.append(P([(w * 0.25, -C * 0.34), (w * 0.75, -C * 0.34), (w * 0.75, -C * 0.34 + s * 0.85), (w * 0.25, -C * 0.34 + s * 0.85)]))
    elif ch == "H":
        st.append("M%s,0 V%s M%s,0 V%s M%s,%s H%s" % (n(L), n(-C), n(R), n(-C), n(L), n(-C * 0.52), n(R)))
    elif ch == "I":
        w = s; st.append("M%s,0 V%s" % (n(h), n(-C)))
    elif ch in "Kk":
        top = -C if ch == "K" else -X
        w = (1.05 if ch == "K" else 1.0) * W
        st.append("M%s,0 V%s" % (n(L), n(-C)))
        diag(w - s * 0.6, top, s * 0.8, top * 0.36); diag(w * 0.42, top * 0.6, w - s * 0.6, 0)
    elif ch in "Zz":
        top = -C if ch == "Z" else -X
        w = (0.95 if ch == "Z" else 0.85) * W
        st.append("M0,%s H%s M0,%s H%s" % (n(top + h), n(w), n(B), n(w)))
        diag(w - s * 0.58, top, s * 0.58, 0)
    elif ch in "oap":
        w = 0.95 * W; R = w - h
        rr(L, Tx, R, B)
        if ch == "a": st.append("M%s,%s V0" % (n(R), n(-X)))
        if ch == "p": st.append("M%s,%s V%s" % (n(L), n(-X), n(0.28 * C)))
    elif ch == "h":
        w = 0.95 * W; R = w - h; r = (R - L) / 2.0
        st.append("M%s,0 V%s M%s,%s A%s,%s 0 0 1 %s,%s V0" % (n(L), n(-C), n(L), n(Tx + r), n(r), n(r), n(R), n(Tx + r)))
    elif ch == "r":
        r = (0.95 * W - s) / 2.0; w = L + r + 0.07 * C
        st.append("M%s,0 V%s M%s,%s A%s,%s 0 0 1 %s,%s H%s" % (n(L), n(-X), n(L), n(Tx + r), n(r), n(r), n(L + r), n(Tx), n(w)))
    elif ch == "t":
        w = 0.74 * W
        st.append("M%s,0 V%s M0,%s H%s" % (n(w * 0.42), n(-C * 0.93), n(Tx), n(w)))
    elif ch == "i":
        w = s; st.append("M%s,0 V%s" % (n(h), n(-X)))
        fl.append(P([(0, -C), (s, -C), (s, -C + s * 0.9), (0, -C + s * 0.9)]))
    elif ch == ">":  # freccia al posto di "to"
        w = 0.92 * C; m = -C * 0.5
        fl.append(P([(0, m - s * 0.42), (w * 0.5, m - s * 0.42), (w * 0.5, m + s * 0.42), (0, m + s * 0.42)]))
        fl.append(P([(w * 0.46, m - 0.3 * C), (w, m), (w * 0.46, m + 0.3 * C)]))
    else:
        raise KeyError(ch)
    return st, fl, w

HEAVY = dict(W=0.60, s=0.175, X=0.72)   # dal lettering di 16: stretto, nero, maiuscole/minuscole
HEAVY_LT = dict(W=0.54, s=0.08, X=0.72)
CAPS = dict(W=0.50, s=0.15, X=0.72)    # dal lettering di 15: maiuscole spaziate
CAPS_LT = dict(W=0.50, s=0.055, X=0.72)

def wordmark(w, col, x0, base, cid="wc"):
    C, x, o = w["C"], x0, ""
    for text, sty, role in w["segs"]:
        s = sty["s"] * C
        for ch in text:
            st, fl, adv = glyph(ch, C, sty["W"] * C, s, sty["X"] * C)
            t = ' transform="translate(%s,%s)"' % (n(x), n(base))
            if st: o += '<path%s d="%s" fill="none" stroke="%s" stroke-width="%s"/>' % (t, " ".join(st), col[role], n(s))
            if fl: o += '<path%s d="%s" fill="%s"/>' % (t, " ".join(fl), col[role])
            x += adv + w["tr"] * C
        x += w.get("seg", 0) * C
    x -= w["tr"] * C + w.get("seg", 0) * C
    if w.get("cut"):
        pos, g = w["cut"]; y = base - pos * C
        o = ('<clipPath id="%s"><path d="M-99,%s H9999 V%s H-99Z M-99,%s H9999 V%s H-99Z"/></clipPath><g clip-path="url(#%s)">%s</g>'
             % (cid, n(base - 2 * C), n(y - g * C / 2), n(y + g * C / 2), n(base + C), cid, o))
    return o, x

# ------------------------------------------------------------------ marchi
def holes(cid, rects):
    d = "M0,0H1024V1024H0Z" + "".join(" M%s,%s h%s v%s h%sZ" % (n(x), n(y), n(w), n(h), n(-w)) for x, y, w, h in rects)
    return '<clipPath id="%s"><path clip-rule="evenodd" d="%s"/></clipPath>' % (cid, d)

def djg(col, w, r=105, gap=28, asc=200, cut=0, bridges=0, dot="sq", arrow=0, chamfer=False, cy=None, cid="mk"):
    """Monogramma minuscolo a tratto unico: d e g sono lo stesso occhiello con l'asta su o giu'."""
    dcx = w / 2.0 + r; xd = dcx + r; xj = xd + w + gap; gcx = xj + w + gap + r; xg = gcx + r
    total = xg + w / 2.0
    ox = 512 - (total + (arrow and 96)) / 2.0
    dcx, xd, xj, gcx, xg = (v + ox for v in (dcx, xd, xj, gcx, xg))
    cy = (512 - w / 4.0) if cy is None else cy
    top, yb, rj = cy - r - asc, cy + r + asc, 0.9 * r
    if chamfer:
        c = r * 0.5
        bowl = lambda cx: P([(cx - r + c, cy - r), (cx + r - c, cy - r), (cx + r, cy - r + c), (cx + r, cy + r - c), (cx + r - c, cy + r), (cx - r + c, cy + r), (cx - r, cy + r - c), (cx - r, cy - r + c)])
        jd = "M%s,%s V%s L%s,%s h-26" % (n(xj), n(cy - r - w / 2.0), n(yb - c), n(xj - c), n(yb))
        gd = "M%s,%s V%s L%s,%s H%s" % (n(xg), n(cy - r - w / 2.0), n(yb - c), n(xg - c), n(yb), n(gcx - 0.6 * r))
    else:
        bowl = lambda cx: "M%s,%s A%s,%s 0 1 1 %s,%s A%s,%s 0 1 1 %s,%sZ" % (n(cx - r), n(cy), r, r, n(cx + r), n(cy), r, r, n(cx - r), n(cy))
        jd = "M%s,%s V%s A%s,%s 0 0 1 %s,%s h-12" % (n(xj), n(cy - r - w / 2.0), n(yb - rj), n(rj), n(rj), n(xj - rj), n(yb))
        gd = "M%s,%s V%s A%s,%s 0 0 1 %s,%s H%s" % (n(xg), n(cy - r - w / 2.0), n(yb - r), r, r, n(xg - r), n(yb), n(gcx - 0.6 * r))
    d = "%s M%s,%s V%s %s %s %s" % (bowl(dcx), n(xd), n(top), n(cy + r + w / 2.0), jd, bowl(gcx), gd)
    hs = []
    if cut: hs.append((0, cy - cut / 2.0, 1024, cut))
    if bridges: hs += [(cx - bridges / 2.0, cy - r - w, bridges, 2 * r + 2 * w) for cx in (dcx, gcx)]
    o = '<path d="%s" fill="none" stroke="%s" stroke-width="%s" stroke-linejoin="miter"/>' % (d, col["ink"], n(w))
    if dot == "tri":
        o += '<path d="%s" fill="%s"/>' % (P([(xj - w * 0.55, top), (xj - w * 0.55, top + 1.3 * w), (xj + w * 0.8, top + 0.65 * w)]), col["acc"])
    else:
        o += '<rect x="%s" y="%s" width="%s" height="%s" fill="%s"/>' % (n(xj - w / 2.0), n(top), n(w), n(w), col["ink"])
    if hs: o = holes(cid, hs) + '<g clip-path="url(#%s)">%s</g>' % (cid, o)
    if arrow:
        xe = ox + total
        o += '<path d="%s %s" fill="%s"/>' % (P([(ox, cy - arrow / 2.0), (xe + 20, cy - arrow / 2.0), (xe + 20, cy + arrow / 2.0), (ox, cy + arrow / 2.0)]),
                                             P([(xe + 14, cy - 50), (xe + 96, cy), (xe + 14, cy + 50)]), col["acc"])
    return o

def m21(c, sm=False, lock=False): return djg(c, 80, r=100, gap=46, cut=40) if sm else djg(c, 96, r=104, gap=24, cut=22)
def m22(c, sm=False, lock=False): return djg(c, 80, r=100, gap=46, bridges=40) if sm else djg(c, 62, r=110, gap=30, bridges=24)
def m23(c, sm=False, lock=False):
    C, W, s, tr = 500.0, (200.0 if sm else 215.0), (84.0 if sm else 62.0), (60.0 if sm else 38.0)
    gs = [glyph(ch, C, W, s, 0) for ch in "DJG"]
    x = 512 - (sum(g[2] for g in gs) + 2 * tr) / 2; o, hs, g = "", [], (36 if sm else 24)
    for (st, fl, adv), k in zip(gs, (0.44, 0.5, 0.47)):
        o += '<path transform="translate(%s,762)" d="%s" fill="none" stroke="%s" stroke-width="%s"/>' % (n(x), " ".join(st), c["ink"], n(s))
        hs.append((x + adv * k - g / 2.0, 200, g, 620)); x += adv + tr
    return holes("mk", hs) + '<g clip-path="url(#mk)">%s</g>' % o
def m24(c, sm=False, lock=False): return djg(c, 78, r=90, gap=42, cut=92, arrow=34) if sm else djg(c, 84, r=100, gap=24, cut=60, arrow=16)
def m25(c, sm=False, lock=False):
    D = "M0,0 H100 A100,100 0 0 1 200,100 V420 A100,100 0 0 1 100,520 H0 Z M72,72 V448 H100 A28,28 0 0 0 128,420 V100 A28,28 0 0 0 100,72 Z"
    J = "M128,0 H200 V420 A100,100 0 0 1 0,420 V350 H72 V420 A28,28 0 0 0 128,420 Z"
    G = ("M260,170 H188 V100 A28,28 0 0 0 160,72 H100 A28,28 0 0 0 72,100 V420 A28,28 0 0 0 100,448 H160 A28,28 0 0 0 188,420 V332 H164 V372 L92,296 L164,220 V260 H260"
         " V420 A100,100 0 0 1 160,520 H100 A100,100 0 0 1 0,420 V100 A100,100 0 0 1 100,0 H160 A100,100 0 0 1 260,100 Z")
    g = 34 if sm else 18
    o = '<g transform="translate(152,252)" fill="%s" fill-rule="evenodd"><path d="%s"/><path transform="translate(230,0)" d="%s"/><path transform="translate(460,0)" d="%s"/></g>' % (c["ink"], D, J, G)
    return holes("mk", [(0, 252 + 196 - g / 2.0, 1024, g)]) + '<g clip-path="url(#mk)">%s</g>' % o
def m26(c, sm=False, lock=False):
    w, r, g = (80, 100, 46) if sm else (96, 104, 24)
    a = djg(dict(ink=BLK, acc=BLK), w, r=r, gap=g, cy=512); b = djg(dict(ink=YEL, acc=YEL), w, r=r, gap=g, cy=512)
    return ('<clipPath id="up"><rect width="1024" height="512"/></clipPath><clipPath id="dn"><rect y="512" width="1024" height="512"/></clipPath>'
            '<rect width="1024" height="512" fill="%s"/><rect y="512" width="1024" height="512" fill="%s"/><g clip-path="url(#up)">%s</g><g clip-path="url(#dn)">%s</g>' % (YEL, BLK, a, b))
def m27(c, sm=False, lock=False):
    if sm or lock: return djg(c, 76 if sm else 46, r=100 if sm else 108, gap=48 if sm else 34)
    tape = "".join(P([(x, 832), (x + 78, 832), (x - 114, 1024), (x - 192, 1024)]) for x in range(40, 1300, 156))
    return djg(c, 46, r=108, gap=34, cy=440) + '<path d="%s" fill="%s"/>' % (tape, c["ink"])
def m28(c, sm=False, lock=False): return djg(c, 80, r=100, gap=46, bridges=40, dot="tri", chamfer=True) if sm else djg(c, 72, r=108, gap=28, bridges=22, dot="tri", chamfer=True)

def WM(a, b, cc, sa, sb, rb="acc", C=84, tr=0.06, cut=None, seg=0):
    return dict(segs=[(a, sa, "ink"), (b, sb, rb), (cc, sa, "ink")], C=C, tr=tr, cut=cut, seg=seg)

C2 = [
 dict(name="Taglio", fn=m21, bg=YEL, ink=BLK, acc=BLK,
      why="Il djg minuscolo di 20, portato al peso di 05 e attraversato da un unico taglio da stencil all'altezza degli occhielli. Nero su giallo segnaletico; wordmark stretto e nero dal lettering di 16, tagliato alla stessa quota.",
      word=WM("DJ", "to", "Graphikz", HEAVY, HEAVY_LT, rb="mute", cut=(0.33, 0.05)),
      dark=dict(mink=YEL, macc=YEL, wink=YEL), light=dict(mink=BLK, macc=BLK, wink=BLK)),
 dict(name="Ponticelli", fn=m22, bg=NIGHT, ink=YEL, acc=YEL,
      why="Stesso monogramma a peso medio con ponticelli verticali in cima e in fondo agli occhielli, come uno stencil vero da bomboletta. Giallo sul fondo scuro dell'app; maiuscole spaziate dal lettering di 15, 'TO' a filo sottile giallo.",
      word=WM("DJ", "TO", "GRAPHIKZ", CAPS, CAPS_LT, C=66, tr=0.2),
      dark=dict(mink=YEL, macc=YEL, wink=BONE, wacc=YEL), light=dict(tile=True, wink=BLK, wacc="#77777D")),
 dict(name="Maiuscolo", fn=m23, bg=YEL, ink=BLK, acc=BLK,
      why="DJG maiuscolo monolinea: le stesse tre lettere del wordmark ingrandite a marchio, con ponticelli verticali. Più leggero e arioso di 05, sempre nero su giallo.",
      word=WM("DJ", "TO", "GRAPHIKZ", CAPS, CAPS_LT, C=66, tr=0.2, cut=(0.66, 0.06)),
      dark=dict(mink=YEL, macc=YEL, wink=YEL, wacc=BONE), light=dict(mink=BLK, macc=BLK, wink=BLK, wacc=BLK)),
 dict(name="Freccia nel taglio", fn=m24, bg=NIGHT, ink=BONE, acc=YEL,
      why="Il taglio dello stencil diventa il 'to': una freccia gialla attraversa dj e g ed esce a destra. Nel wordmark la freccia prende il posto di 'to' (si legge DJ > Graphikz).",
      word=WM("DJ", ">", "Graphikz", HEAVY, HEAVY, seg=0.1),
      dark=dict(mink=BONE, macc=YEL, wink=BONE, wacc=YEL), light=dict(tile=True, wink=BLK, wacc=BLK)),
 dict(name="DJG freccia", fn=m25, bg=BLK, ink=YEL, acc=YEL,
      why="Il marchio di 05 quasi intatto, in negativo: giallo su nero, G allargata con la barra che diventa la freccia di 16. Wordmark tutto maiuscolo nero pesante con lo stesso taglio.",
      word=WM("DJ", "TO", "GRAPHIKZ", HEAVY, HEAVY_LT, rb="mute", tr=0.07, cut=(0.7, 0.05)),
      dark=dict(mink=YEL, macc=YEL, wink=YEL), light=dict(tile=True, wink=BLK)),
 dict(name="Inverso", fn=m26, bg=YEL, ink=BLK, acc=YEL,
      why="Il taglio è un cambio di polarità: sopra nero su giallo, sotto giallo su nero. Le due palette nello stesso marchio, uno strobo a metà fotogramma.",
      word=WM("DJ", "to", "Graphikz", HEAVY, HEAVY_LT, rb="mute"),
      dark=dict(tile=True, wink=BONE), light=dict(tile=True, wink=BLK)),
 dict(name="Nastro", fn=m27, bg=YEL, ink=BLK, acc=BLK,
      why="djg a tratto sottile, senza tagli, sopra una fascia di nastro segnaletico: il monogramma di 20 così com'era, ma con il mondo di 05. Sotto i 32 px il nastro sparisce e il tratto si ispessisce.",
      word=WM("DJ", "TO", "GRAPHIKZ", CAPS, CAPS_LT, C=66, tr=0.2),
      dark=dict(mink=YEL, macc=YEL, wink=BONE, wacc=YEL), light=dict(mink=BLK, macc=BLK, wink=BLK, wacc=BLK)),
 dict(name="Smusso", fn=m28, bg=NIGHT, ink=BONE, acc=YEL,
      why="djg con gli occhielli ottagonali a smusso della G di 16 e ponticelli da stencil; il punto della j è la freccia gialla del 'to'. Fondo scuro dell'app, wordmark nero stretto con 'to' sottile giallo.",
      word=WM("DJ", "to", "Graphikz", HEAVY, HEAVY_LT),
      dark=dict(mink=BONE, macc=YEL, wink=BONE, wacc=YEL), light=dict(tile=True, wink=BLK, wacc="#77777D")),
]

def slug(i, c):
    return "%02d-%s" % (i + 21, c["name"].lower().replace(" ", "-"))

def svg(vb, body):
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="%s">%s</svg>\n' % (vb, body)

def icon(c, sm):
    return svg("0 0 1024 1024", '<rect width="1024" height="1024" fill="%s"/>%s' % (c["bg"], c["fn"](dict(ink=c["ink"], acc=c["acc"]), sm)))

def wcol(L, light):
    ink = L["wink"]
    return dict(ink=ink, acc=L.get("wacc", ink), mute="#77777D" if light else "#8E8E96")

def lockup(c, light):
    L = c["light" if light else "dark"]
    if L.get("tile"):
        body = ('<clipPath id="tl"><rect width="1024" height="1024" rx="229"/></clipPath><g transform="translate(20,20) scale(%.5f)" clip-path="url(#tl)">'
                '<rect width="1024" height="1024" fill="%s"/>%s</g>' % (200 / 1024.0, c["bg"], c["fn"](dict(ink=c["ink"], acc=c["acc"]), False, True)))
    else:
        body = '<g transform="translate(20,20) scale(%.5f) translate(-120,-120)">%s</g>' % (200 / 784.0, c["fn"](dict(ink=L["mink"], acc=L["macc"]), False, True))
    w = c["word"]
    o, xe = wordmark(w, wcol(L, light), 264, 120 + w["C"] / 2.0)
    return svg("0 0 %d 240" % (xe + 36), body + o)

def wordonly(c, light):
    w = c["word"]; C = w["C"]
    o, xe = wordmark(w, wcol(c["light" if light else "dark"], light), 0, 0)
    return svg("0 %s %s %s" % (n(-1.3 * C), n(xe), n(1.7 * C)), o)

def main():
    cards, tiny = "", ""
    for i, c in enumerate(C2):
        s = slug(i, c); d = os.path.join(OUT, s); os.makedirs(d, exist_ok=True)
        for fn, data in (("icon.svg", icon(c, False)), ("icon-small.svg", icon(c, True)), ("logo.svg", lockup(c, False)),
                         ("logo-light.svg", lockup(c, True)), ("wordmark.svg", wordonly(c, False)), ("wordmark-light.svg", wordonly(c, True))):
            open(os.path.join(d, fn), "w").write(data)
        pal = [("fondo", c["bg"]), ("segno", c["ink"])] + ([("accento", c["acc"])] if c["acc"] != c["ink"] else [])
        chips = "".join('<span class="chip"><i style="background:%s"></i>%s %s</span>' % (h, l, h) for l, h in pal)
        ph = lambda k: '<i class="ph" style="background:%s"></i>' % k
        dock = '<div class="dock">%s%s<img src="%s/icon.svg" width="52" height="52">%s%s</div>' % (ph("#5b6472"), ph("#2f6fd6"), s, ph("#d9d9de"), ph("#3a9d5d"))
        cards += ('<section class="card" data-i="%d"><h2><b>%02d</b> %s</h2><div class="icons">' % (i, i + 21, html.escape(c["name"])) +
                  "".join('<figure><img src="%s/icon%s.svg" width="%d" height="%d"><figcaption>%d</figcaption></figure>' % (s, "-small" if z <= 32 else "", z, z, z) for z in (256, 64, 32, 16)) +
                  '</div><div class="lock dark"><img src="%s/logo.svg"></div><div class="lock light"><img src="%s/logo-light.svg"></div>' % (s, s) +
                  '<div class="ctx"><div class="strip sd">%s</div><div class="strip sl">%s</div></div>' % (dock, dock) +
                  '<div class="bar"><i class="tl" style="background:#ff5f57"></i><i class="tl" style="background:#febc2e"></i><i class="tl" style="background:#28c840"></i>'
                  '<img class="bi" src="%s/icon-small.svg" width="20" height="20"><img src="%s/wordmark.svg" height="24"><span>Auto VJ &nbsp; Effetti &nbsp; Scaletta &nbsp; MIDI</span></div>' % (s, s) +
                  '<p>%s</p><div class="pal">%s</div></section>' % (html.escape(c["why"]), chips))
        tiny += '<div>%s<br><canvas data-s="%s" data-z="16" width="16" height="16"></canvas> <canvas data-s="%s" data-z="32" width="32" height="32"></canvas></div>' % (s, s, s)
    page = """<!doctype html><html lang="it"><meta charset="utf-8"><title>DJtoGraphikz — round 2, proposte 21-28</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#050506;color:#d6d6da;font:14px/1.45 -apple-system,"Helvetica Neue",sans-serif;padding:28px}
h1{font-size:20px;font-weight:600;margin:0 0 4px;color:#fff}.sub{color:#9a9aa0;margin:0 0 24px}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(680px,1fr));gap:20px}
.card{background:#111114;border:1px solid #222227;border-radius:14px;padding:20px}
h2{margin:0 0 16px;font-size:17px;font-weight:600;color:#fff}h2 b{color:#9a9aa0;font-weight:500;margin-right:8px;font-variant-numeric:tabular-nums}
.icons{display:flex;align-items:flex-end;gap:28px;margin-bottom:18px}figure{margin:0;text-align:center}
figure img,.dock img,.bi{display:block;border-radius:22.4%}figcaption{font-size:11px;color:#8e8e94;margin-top:6px}
.lock{border-radius:8px;padding:14px 18px;margin-bottom:8px;height:92px;display:flex;align-items:center}.lock img{height:64px;display:block}
.dark{background:#0B0B0D;border:1px solid #1d1d22}.light{background:#F3F1EC}
.ctx{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px}.strip{border-radius:8px;height:96px;display:flex;align-items:flex-end;justify-content:center;padding-bottom:8px}
.sd{background:#23262d}.sl{background:#cfd3d9}.dock{display:flex;gap:8px;padding:7px;border-radius:19px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.18)}
.sl .dock{background:rgba(255,255,255,.5);border-color:rgba(255,255,255,.7)}.ph{width:52px;height:52px;border-radius:22.4%;display:block}
.bar{height:44px;border-radius:8px;background:#141418;border:1px solid #24242a;display:flex;align-items:center;gap:8px;padding:0 14px}
.tl{width:12px;height:12px;border-radius:50%}.bi{margin-left:10px}.bar span{margin-left:auto;color:#9a9aa0;font-size:12px}
p{margin:12px 0 10px;color:#b4b4ba}.pal{display:flex;flex-wrap:wrap;gap:6px 14px;font:11px/1 Menlo,monospace;color:#8a8a90}
.chip{display:inline-flex;align-items:center;gap:6px}.chip i{width:14px;height:14px;border-radius:3px;border:1px solid #333}
</style><h1>DJtoGraphikz — round 2, proposte 21–28</h1><p class="sub">djg a stencil (05 + 20) con wordmark disegnato in proprio dal lettering di 15 e 16. Sotto ogni lockup: icona nel Dock su scrivania scura e chiara, titolo nella barra dell'app a 24 px.</p>
<main>%s</main>
<script>var s=new URLSearchParams(location.search).get('s');if(s)document.querySelectorAll('.card').forEach(function(c){if(Math.floor(c.dataset.i/4)!=s-1)c.remove()});if(s)document.querySelector('h1').remove(),document.querySelector('.sub').remove()</script></html>""".replace("%s", cards)
    open(os.path.join(OUT, "round2.html"), "w").write(page)
    open(os.path.join(OUT, "round2-check.html"), "w").write(
        '<body style="background:#222;color:#aaa;font:12px Menlo;margin:10px"><style>canvas{width:128px;height:128px;image-rendering:pixelated}</style>'
        '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px">%s</div><script>document.querySelectorAll("canvas").forEach(function(k){var im=new Image();'
        'im.onload=function(){k.getContext("2d").drawImage(im,0,0,+k.dataset.z,+k.dataset.z)};im.src=k.dataset.s+"/icon-small.svg"})</script>' % tiny)

if __name__ == "__main__":
    main()
