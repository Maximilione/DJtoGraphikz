#!/usr/bin/env python3
"""Genera l'icona dell'app dal logo scelto (29: DJG freccia + nastro, design/logo-2026/29-…).
Scrive build/icon.svg (sorgente), build/icon.png (1024, usata da electron-builder per Windows e Linux)
e build/icon.icns (macOS). Forma macOS: riquadro 824 a 100 px dal bordo, raggio 185, ombra leggera.
Sotto i 64 px usa il taglio piccolo (icon-small.svg: taglio stencil più largo, senza nastro, come nel concept 27).
Uso, dalla radice del repo, solo su Mac (Chrome headless + iconutil): python3 scripts/make-icon.py"""
import os, re, shutil, subprocess, tempfile
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "design/logo-2026/29-djg-freccia-nastro")
BUILD = os.path.join(ROOT, "build")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"


def inner(path):
    """Contenuto dell'svg 1024x1024 sorgente, senza il tag <svg>."""
    s = open(path).read()
    return re.sub(r"^.*?<svg[^>]*>|</svg>\s*$", "", s, flags=re.S)


def mac_icon(art, bg):
    # il disegno a tutta pagina 1024 va dentro il riquadro 824: scala 824/1024 e ritaglio arrotondato
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">'
            '<defs><clipPath id="sq"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath>'
            '<filter id="sh" x="-10%" y="-10%" width="120%" height="130%"><feDropShadow dx="0" dy="12" stdDeviation="14" flood-opacity="0.28"/></filter></defs>'
            '<rect x="100" y="100" width="824" height="824" rx="185" fill="BG" filter="url(#sh)"/>'
            '<g clip-path="url(#sq)"><g transform="translate(100,100) scale(0.8046875)">ART</g></g></svg>\n').replace("ART", art).replace("BG", bg)


def raster(svg_path, size, out_png, tmp):
    html = os.path.join(tmp, "r.html")
    open(html, "w").write('<html><body style="margin:0;background:transparent">'
                          '<img src="file://%s" width="%d" height="%d" style="display:block"></body></html>' % (svg_path, size, size))
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--allow-file-access-from-files",
                    "--default-background-color=00000000", "--force-device-scale-factor=1",
                    "--window-size=%d,%d" % (size, size), "--screenshot=" + out_png, "file://" + html],
                   check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    im = Image.open(out_png).convert("RGBA")
    assert im.size == (size, size), (out_png, im.size)
    assert im.getchannel("A").getextrema()[0] == 0, "sfondo non trasparente: " + out_png
    return im


def main():
    src = open(os.path.join(SRC, "icon.svg")).read()
    bg = re.search(r'<rect width="1024" height="1024" fill="(#[0-9A-Fa-f]{6})"', src).group(1)  # fondo del marchio
    big = mac_icon(inner(os.path.join(SRC, "icon.svg")), bg)
    small = mac_icon(inner(os.path.join(SRC, "icon-small.svg")), bg)
    open(os.path.join(BUILD, "icon.svg"), "w").write(big)
    with tempfile.TemporaryDirectory() as tmp:
        sb, ss = os.path.join(tmp, "big.svg"), os.path.join(tmp, "small.svg")
        open(sb, "w").write(big); open(ss, "w").write(small)
        iconset = os.path.join(tmp, "icon.iconset"); os.makedirs(iconset)
        for base in (16, 32, 128, 256, 512):
            for scale in (1, 2):
                px = base * scale
                name = "icon_%dx%d%s.png" % (base, base, "@2x" if scale == 2 else "")
                raster(ss if px < 64 else sb, px, os.path.join(iconset, name), tmp)
        shutil.copy(os.path.join(iconset, "icon_512x512@2x.png"), os.path.join(BUILD, "icon.png"))
        subprocess.run(["iconutil", "-c", "icns", iconset, "-o", os.path.join(BUILD, "icon.icns")], check=True)
    print("build/icon.svg, build/icon.png (1024), build/icon.icns")


if __name__ == "__main__":
    main()
