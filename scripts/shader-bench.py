#!/usr/bin/env python3
"""GPU ms per frame of one project shader, headless, at a given size.

Same page as shader-preview.py (real .frag, same uniforms), but the visible
pass is drawn N times, a second of show time apart frame to frame, and timed
on the wall clock with a pixel read-back forcing the GPU to finish.

    python3 scripts/shader-bench.py pulsar 3840 2160
    python3 scripts/shader-bench.py lissajous 1920 1080 6.0 120
      (args: effect w h [t=6.0] [frames=60]; audio as shader-preview's default)

Buffer passes run once per frame (DJG_ITERS to change), point clouds are not
supported. Effects that Engine.ts draws at a reduced scale (today mandelbulb,
scale: 0.5) are drawn here at the size you ask: pass half the output's width
and half its height. Their upscale is not measured. Opens no window (Chrome headless).
"""
import importlib.util
import os
import pathlib
import re
import subprocess
import sys

spec = importlib.util.spec_from_file_location("preview", pathlib.Path(__file__).with_name("shader-preview.py"))
preview = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preview)

BENCH = """
const px = new Uint8Array(4);
const draw = (time) => {
  if (SIMSTEP) SIMSTEP(time);   // the effect's passes are part of its frame
  setCommon(mainProg, time);
  if (CFG.sim) ui(mainProg, 'tBuffer' + CFG.buf, 1);
  u2(mainProg, 'uResolution', W, H);
  attrib(mainProg);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
};
for (let f = 0; f < 10; f++) draw(T + f / 60);
gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
const N = __N__, ms = [];
for (let f = 0; f < N; f++) {
  const t0 = performance.now();
  draw(T + f / 60);
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  ms.push(performance.now() - t0);
}
ms.sort((a, b) => a - b);
document.title = 'DJG-BENCH ' + (ms.reduce((a, b) => a + b, 0) / N).toFixed(2) + ' ' + ms[N >> 1].toFixed(2) + ' ' + ms[Math.floor(N * 0.95)].toFixed(2);
})();
"""


def main() -> int:
    if len(sys.argv) < 4:
        print(__doc__)
        return 2
    effect, w, h = sys.argv[1], sys.argv[2], sys.argv[3]
    t = float(sys.argv[4]) if len(sys.argv) > 4 else 6.0
    n = int(sys.argv[5]) if len(sys.argv) > 5 else 60
    os.environ["DJG_W"], os.environ["DJG_H"] = w, h
    os.environ.setdefault("DJG_ITERS", "1")
    page = preview.build_page(effect, t, [0.6, 0.4, 0.35, 0.55, 0.4, 0.5])
    html = page.read_text()
    # run during parsing (no wait for load), so --dump-dom sees the result
    html = html.replace("if (document.readyState !== 'complete') await new Promise(r => addEventListener('load', r));", "")
    html = html.replace("gl.finish();\n})();", BENCH.replace("__N__", str(n)), 1)
    page.write_text(html)
    run = subprocess.run([preview.CHROME, "--headless=new", "--disable-gpu-sandbox", "--no-sandbox",
                          "--use-angle=metal", "--dump-dom", "--window-size=320,200", f"file://{page}"],
                         capture_output=True, text=True, timeout=300)
    m = re.search(r"DJG-BENCH ([\d.]+) ([\d.]+) ([\d.]+)", run.stdout)
    if not m:
        print("shader-bench: no result (compile error?)", run.stdout[-400:], file=sys.stderr)
        return 1
    print(f"{effect} {w}x{h}: mean {m.group(1)} ms, median {m.group(2)} ms, p95 {m.group(3)} ms")
    return 0


if __name__ == "__main__":
    sys.exit(main())
