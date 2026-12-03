"""The two stages of the toku sprite scripts, and the reduced poses that sit between them.

Stage one (cut out, classify, reduce) reads the raw pose sheets: 83 MB of generated
art that is not in the repository. Stage two (placing, FX carry-over, sheet assembly)
reads only what stage one left in scripts/toku/poses/: one small PNG per character,
its reduced poses side by side, a pixel's grey being its class (material * 8 + tone).

    yarn gen:sprites    stage two: the sheets from the poses in the repository
    yarn gen:poses      both stages; any ingest script takes --reduce to do the same for one character

The raw art is looked for in $DJG_TOKU_ART, or in DJtoGraphikz-toku-art next to the
repository. Stage two always reads the stored poses, also right after stage one wrote
them, so a sheet can only ever show what is committed.
"""
import json
import os
import pathlib
import sys

import numpy as np
from PIL import Image
from PIL.PngImagePlugin import PngInfo

HERE = pathlib.Path(__file__).resolve().parent
RAW = pathlib.Path(os.environ.get("DJG_TOKU_ART") or HERE.parents[2] / "DJtoGraphikz-toku-art")
POSES = HERE / "poses"
REDUCE = "--reduce" in sys.argv
if REDUCE:
    sys.argv.remove("--reduce")                             # the scripts read their own arguments by position
_done = set()


def save(name, poses, notes=None):
    """poses: {key (a tuple): 2-D array of ints 0..255}. Where each one is on the strip goes in a text chunk,
    and so does notes: whatever stage one measured on the raw art that stage two needs (JSON)."""
    strip = np.zeros((max(p.shape[0] for p in poses.values()), sum(p.shape[1] for p in poses.values())), np.uint8)
    index, x = [], 0
    for key, p in poses.items():
        h, w = p.shape
        assert 0 <= p.min() and p.max() <= 255, f"{name} {key}: not a class"
        strip[:h, x:x + w] = p
        index.append([list(key), x, w, h])
        x += w
    info = PngInfo()
    info.add_text("poses", json.dumps(index))
    info.add_text("notes", json.dumps(notes or {}))
    POSES.mkdir(exist_ok=True)
    Image.fromarray(strip, "L").save(POSES / f"{name}.png", pnginfo=info, optimize=True)
    back = load(name)                                       # what stage two will read is what stage one made
    assert list(back) == list(poses) and all(np.array_equal(back[k], p) and back[k].dtype == p.dtype for k, p in poses.items()), f"{name}: the stored poses differ"


def load(name):
    path = POSES / f"{name}.png"
    assert path.exists(), f"{path} is missing: run with --reduce where the raw art is"
    im = Image.open(path)
    strip = np.asarray(im).astype(int)
    return {tuple(k): strip[:h, x:x + w].copy() for k, x, w, h in json.loads(im.text["poses"])}


def notes(name):
    """What stage one noted next to the poses of a character ({} if nothing)."""
    return json.loads(Image.open(POSES / f"{name}.png").text.get("notes", "{}"))


def staged(reduce):
    """Wraps stage one of a script, reduce(name) -> poses, or (poses, notes): it runs on --reduce only, and the stored poses are what comes back."""
    def poses(name):
        if REDUCE and name not in _done:
            assert RAW.is_dir(), f"no raw art in {RAW}: --reduce needs it (set DJG_TOKU_ART)"
            out = reduce(name)
            save(name, *(out if isinstance(out, tuple) else (out,)))
            _done.add(name)
        return load(name)
    poses.__doc__ = reduce.__doc__
    return poses
