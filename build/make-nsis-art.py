#!/usr/bin/env python3
"""Genera la grafica dell'installer Windows (NSIS) con la stessa identita' del dmg:
build/installerHeader.bmp (150x57) e build/installerSidebar.bmp (164x314), BMP 24 bit
senza alpha come vuole NSIS. Uso, dalla radice del repo: python3 build/make-nsis-art.py
Stessi colori e font di scripts/make-dmg-background.py; il logo viene da build/icon.icns."""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
BG, ACC, INK, DIM = (10, 10, 14), (0, 255, 136), (235, 235, 240), (140, 140, 150)
FONT = "/System/Library/Fonts/SFNS.ttf"  # ponytail: font di sistema macOS, lo script gira solo su Mac
S = 4  # disegnato a 4x e ridotto: a 150 px il testo senza supersampling esce sgranato


def canvas(w, h, cx, cy, strength):
    """Fondo scuro con l'alone verde tenue del dmg, centrato in (cx, cy) (frazioni 0..1)."""
    y, x = np.mgrid[0:h, 0:w]
    d = np.hypot((x - w * cx) / max(w, h), (y - h * cy) / max(w, h))
    glow = np.clip(1 - d * 2.2, 0, 1) ** 2 * strength
    img = np.zeros((h, w, 3), float)
    for i in range(3):
        img[..., i] = BG[i] + (ACC[i] - BG[i]) * glow
    return Image.fromarray(img.astype("uint8"))


def logo(size):
    """Il logo da build/icon.icns (build/icon.png NON e' il logo: e' la schermata di un
    errore del browser), ritagliato sul suo riquadro; l'alpha fa da maschera."""
    im = Image.open(os.path.join(HERE, "icon.icns")).convert("RGBA")
    im = im.crop(im.getchannel("A").point(lambda a: 255 if a > 128 else 0).getbbox())
    im = im.resize((size, size), Image.LANCZOS)
    return im.convert("RGB"), im.getchannel("A")


def spaced(dr, text, font, cx, y, gap, fill):
    """Maiuscoletto spaziato, centrato su cx: come 'DRAG TO APPLICATIONS' nel dmg."""
    w = sum(dr.textlength(c, font=font) + gap for c in text) - gap
    x = cx - w / 2
    for c in text:
        dr.text((x, y), c, font=font, fill=fill)
        x += dr.textlength(c, font=font) + gap


def finish(im, w, h, name):
    out = im.resize((w, h), Image.LANCZOS).convert("RGB")  # RGB = BMP a 24 bit, niente alpha
    out.save(os.path.join(HERE, name), "BMP")
    return out


def header():
    W, H = 150, 57
    w, h = W * S, H * S
    im = canvas(w, h, 0.16, 0.5, 0.10)
    dr = ImageDraw.Draw(im)
    icon = 41 * S
    pic, mask = logo(icon)
    im.paste(pic, (6 * S, (h - icon) // 2), mask)
    f = ImageFont.truetype(FONT, 14 * S)
    x = 52 * S
    dr.text((x, 16 * S), "DJtoGraphikz", font=f, fill=INK)
    dr.rectangle([x, 38 * S, x + 20 * S, 39 * S + S // 2], fill=ACC)
    return finish(im, W, H, "installerHeader.bmp")


def sidebar():
    W, H = 164, 314
    w, h = W * S, H * S
    im = canvas(w, h, 0.5, 0.30, 0.09)
    dr = ImageDraw.Draw(im)
    icon = 104 * S
    pic, mask = logo(icon)
    im.paste(pic, ((w - icon) // 2, 40 * S), mask)
    f = ImageFont.truetype(FONT, 21 * S)
    t = "DJtoGraphikz"
    dr.text(((w - dr.textlength(t, font=f)) / 2, 162 * S), t, font=f, fill=INK)
    dr.rectangle([w / 2 - 20 * S, 196 * S, w / 2 + 20 * S, 197 * S + S // 2], fill=ACC)
    spaced(dr, "LIVE VISUALS", ImageFont.truetype(FONT, 9 * S), w / 2, 284 * S, 2 * S, DIM)
    return finish(im, W, H, "installerSidebar.bmp")


if __name__ == "__main__":
    for im in (header(), sidebar()):
        assert im.mode == "RGB"
    # prova che i file sono davvero quello che NSIS accetta: 24 bit, dimensioni esatte
    for name, size in (("installerHeader.bmp", (150, 57)), ("installerSidebar.bmp", (164, 314))):
        with open(os.path.join(HERE, name), "rb") as fh:
            head = fh.read(30)
        assert head[:2] == b"BM" and int.from_bytes(head[28:30], "little") == 24, name
        assert Image.open(os.path.join(HERE, name)).size == size, name
        print("ok", name, size, "24 bit")
