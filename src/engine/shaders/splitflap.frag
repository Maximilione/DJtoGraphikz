precision highp float;

uniform float uTime;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeatClock;
uniform float uBassHit;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;

varying vec2 vUv;

uniform float flaps;     // cells across a 16:9 wall, whole
uniform float wave;     // 0 mixed, 1 side, 2 centre, 3 diagonal
uniform float flutter;  // how far the idle slaps open
uniform float hold;     // bars per sign, whole: 1 to 4

// Tabellone: a split-flap board as big as the wall. Every cell is hinged in
// the middle and all of them together print one giant sign. The sign stands
// for the bar, then from beat 3 the flaps fall in a wave and the next one is
// whole on the downbeat. No raymarching: a falling flap is its own height
// squeezed by cos(angle) around the hinge, front = top half of the old sign,
// back = bottom half of the new one; above it the new top is already showing,
// below it the old bottom still is. The sign is an SDF read once per quarter
// of a cell, so its edge stays stepped like print on real flaps.
// Each cell always falls twice: old, middle, new. The mids decide how far a
// solid uColor2 sheet covers the middle, from the hinge out, so nothing pops
// when the level moves and no pixel is ever half sign, half blank.
// The kick throws a ring of flaps open and the lamps behind the board blaze
// through it as it runs out to the edges.

const float PI = 3.14159265;

float gU;       // short side in pixels
float gAsp;     // width / height
float cw;       // cell width, short side = 1
float gPx;      // one pixel in cell widths
float gK;       // gate: 0 in silence, 1 with music
vec3 gOld;      // sign type, turn, coloured part
vec3 gNew;

float hash21(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x * 57.31);
}

float box(vec2 p, vec2 b) { vec2 d = abs(p) - b; return max(d.x, d.y); }

// one digit out of seven thick bars
float digit(vec2 p, float n) {
  // bars lit: top, upper left, upper right, middle, lower left, lower right, bottom
  int m = n < 1.0 ? 119 : n < 2.0 ? 93 : n < 3.0 ? 109 : n < 4.0 ? 46 : 37;   // 0 2 3 4 7
  float d = 1.0;
  if ((m & 1) != 0) d = min(d, box(p - vec2(0.0, 0.34), vec2(0.26, 0.068)));
  if ((m & 2) != 0) d = min(d, box(p - vec2(-0.192, 0.18), vec2(0.068, 0.228)));
  if ((m & 4) != 0) d = min(d, box(p - vec2(0.192, 0.18), vec2(0.068, 0.228)));
  if ((m & 8) != 0) d = min(d, box(p, vec2(0.26, 0.068)));
  if ((m & 16) != 0) d = min(d, box(p - vec2(-0.192, -0.18), vec2(0.068, 0.228)));
  if ((m & 32) != 0) d = min(d, box(p - vec2(0.192, -0.18), vec2(0.068, 0.228)));
  if ((m & 64) != 0) d = min(d, box(p - vec2(0.0, -0.34), vec2(0.26, 0.068)));
  return d;
}

// the eight signs, short side = 1. x: 1 inside, 0 outside; y: 1 where the ink
// is uColor1, always one whole part of the sign: an arm, a stroke, the core
vec2 sign8(vec2 p, vec3 s) {
  bool tall = gAsp < 1.0;
  bool strip = s.x > 5.5 && s.x < 6.5 || s.x > 2.5 && s.x < 3.5;
  // on a tall wall the strips run along it and the others stand taller
  if (tall && strip) p = p.yx;
  else if (tall) p.y /= min(1.0 / gAsp, 1.5);
  vec2 a = abs(p);
  float d, part;
  if (s.x < 0.5) {          // arrow, four ways: the head or the shaft
    float t = tall ? step(2.0, s.y) * 2.0 : floor(s.y);
    vec2 q = t < 1.0 ? p : t < 2.0 ? vec2(-p.y, p.x) : t < 3.0 ? -p : vec2(p.y, -p.x);
    d = min(box(q - vec2(0.0, -0.19), vec2(0.115, 0.21)),
            max(-q.y, abs(q.x) - (0.42 - q.y) * 0.88));
    part = s.z < 0.0 ? step(q.y, 0.0) : step(0.0, q.y);
  } else if (s.x < 1.5) {   // cross: one arm, laid over the other
    d = max(abs(a.x - a.y) - 0.135, max(a.x, a.y) - 0.39);
    part = step(abs(p.x - (s.z < 0.0 ? -p.y : p.y)), 0.135);
  } else if (s.x < 2.5) {   // eyelet: the core
    float r = length(p);
    d = min(abs(r - 0.32) - 0.085, r - 0.115);
    part = step(r, 0.17);
  } else if (s.x < 3.5) {   // zigzag, wall to wall: the stroke in the middle
    float z = abs(fract(p.x / 0.62 + 0.25) - 0.5) * 2.0 - 0.5;
    d = abs(p.y - z * 0.46) - 0.145;
    part = step(a.x, 0.155);
  } else if (s.x < 4.5) {   // digit: the middle bar, the top one if it has none
    float n = s.y * 1.25;
    d = digit(p, n);
    part = step(box(p - vec2(0.0, n < 1.0 || n >= 4.0 ? 0.34 : 0.0), vec2(0.26, 0.068)), 0.0);
  } else if (s.x < 5.5) {   // hollow diamond: two sides out of four
    d = abs(a.x + a.y - 0.33) - 0.115;
    part = step(0.0, s.z < 0.0 ? p.x : p.y);
  } else if (s.x < 6.5) {   // chevrons marching along the long side: one of them
    if (s.y > 2.0) p.x = -p.x;
    float k = (p.x + a.y * 0.85) / 0.52 + 0.1;
    d = max(abs(fract(k) - 0.5) - 0.25, a.y - 0.37);
    part = 1.0 - step(0.5, abs(floor(k)));
  } else {                  // gunsight: four corners and a core
    d = min(max(abs(max(a.x, a.y) - 0.315) - 0.085, 0.10 - min(a.x, a.y)), box(p, vec2(0.14)));
    part = step(max(a.x, a.y), 0.18);
  }
  return d < 0.0 ? vec2(1.0, part) : vec2(0.0);
}

// sign number i: even ones from one set, odd from the other, so never twice in
// a row; every run of eight deals all eight, in an order of its own
vec3 pick(float i) {
  i = mod(i, 1024.0);
  float odd = mod(i, 2.0), run = floor(i / 8.0);
  float h = hash21(vec2(run * 2.0 + odd, 3.7));
  float stp = fract(h * 91.0) < 0.5 ? 1.0 : 3.0;
  float t = mod(floor(h * 4.0) + stp * floor(i * 0.5), 4.0) * 2.0 + odd;
  return vec3(t, hash21(vec2(i, 9.1)) * 4.0, floor(hash21(vec2(i, 5.3)) * 3.0) - 1.0);
}

// what is printed at q (cell units, hinge at 0) on cell id; im = how far the
// blank covers it, 0 at the hinge, 1 to the rim; py = pixel height there
vec3 printed(vec2 q, vec2 id, vec3 s, float im, float py) {
  vec2 g = (q + vec2(0.5, 0.75)) * 4.0;
  vec2 c = floor(g), f = g - c;
  vec2 base = (id + vec2(0.5)) * vec2(1.0, 1.5) - vec2(0.5, 0.75);
  vec2 v = sign8((base + (c + 0.5) * 0.25) * cw, s);
  // antialias the stair: only the nearer side of the quarter matters
  vec2 e = min(f, 1.0 - f) / (4.0 * vec2(gPx, py));
  vec2 st = e.x < e.y ? vec2(f.x < 0.5 ? -1.0 : 1.0, 0.0) : vec2(0.0, f.y < 0.5 ? -1.0 : 1.0);
  float ed = min(e.x, e.y);
  if (ed < 0.7) v = mix(sign8((base + (c + st + 0.5) * 0.25) * cw, s), v, clamp(0.5 + ed * 0.72, 0.0, 1.0));

  float h = hash21(id + 40.0);
  vec3 white = vec3(0.93, 0.92, 0.89) * (0.86 + 0.14 * h);
  // v.y is already covered by v.x: premultiplied, so the stairs blend clean
  vec3 col = vec3(0.022) * (1.0 - v.x) + white * (v.x - v.y) + uColor1 * 0.95 * v.y;
  // the blank: a solid colour with a bar punched out of it, an opaque sheet
  float bar = clamp((abs(abs(q.y) - 0.36) - 0.07) / max(py, 1e-3) + 0.5, 0.0, 1.0);
  float cover = im > 0.0 ? clamp((im * 0.78 - abs(q.y)) / py + 0.5, 0.0, 1.0) : 0.0;
  return mix(col, uColor2 * (0.12 + 0.75 * bar), cover);
}

// one fall: gravity, then a small bounce on the stop. 0..1 -> 0..PI
float fall(float t) {
  t = clamp(t, 0.0, 1.0);
  return t < 0.72 ? PI * pow(t / 0.72, 1.9) : PI - 0.32 * sin((t - 0.72) / 0.28 * PI);
}

void main() {
  gU = min(uResolution.x, uResolution.y);
  gAsp = uResolution.x / uResolution.y;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / gU;
  vec2 ext = 0.5 * uResolution / gU;
  gK = smoothstep(0.03, 0.3, uEnergy);
  float hit = clamp(uBassHit, 0.0, 1.0) * gK;

  // the wall sways a few degrees in front of the lens, and gives on the kick
  vec2 tl = vec2(0.075 * sin(uTime * 0.21), 0.05 * sin(uTime * 0.16 + 1.0));
  float w = 1.0 + dot(uv, tl);
  vec2 p = uv / w * (1.0 - 0.012 * hit);
  float n = floor(clamp(flaps, 10.0, 40.0) + 0.5);
  cw = 16.0 / 9.0 / n;
  gPx = 1.0 / (gU * cw * w);

  vec2 cs = cw * vec2(1.0, 1.5);
  vec2 id = floor(p / cs);
  vec2 q = (p / cs - id - 0.5) * vec2(1.0, 1.5);   // cell width = 1, hinge at y = 0
  vec2 cc = (id + 0.5) * cs;                       // cell centre on the wall
  float h1 = hash21(id + 11.0), h2 = hash21(id + 71.0);

  // ---- the bar ----
  float per = 4.0 * floor(clamp(hold, 1.0, 4.0) + 0.5);
  float idx = floor(uBeatClock / per);
  float ph = uBeatClock - idx * per;
  gOld = pick(idx);
  gNew = pick(idx + 1.0);

  // ---- when this cell falls ----
  float hw = hash21(vec2(mod(idx, 1024.0), 21.0));
  float wv = floor(clamp(wave, 0.0, 3.0) + 0.5);
  if (wv < 0.5) wv = 1.0 + floor(hw * 2.999);
  float dir = fract(hw * 37.0) < 0.5 ? -1.0 : 1.0;
  vec2 nrm = clamp(cc / ext, -1.0, 1.0);
  float dl = wv < 1.5 ? 0.5 + 0.5 * nrm.x * dir
           : wv < 2.5 ? length(nrm) * 0.707
           : 0.5 + 0.25 * (nrm.x * dir - nrm.y);
  float t0 = per - 2.0 + 0.98 * dl + 0.16 * h1;
  float ft = (ph - t0) / 0.74;                     // 0..1 across the two falls
  bool second = ft > 0.5;
  float im = smoothstep(h2 * 0.9, h2 * 0.9 + 0.12, uMid * 1.1) * gK;
  float ang = ft <= 0.0 || ft >= 1.0 ? 0.0 : fall(second ? ft * 2.0 - 1.0 : ft * 2.0);
  // A = the sheet still hanging, B = the one behind it
  vec3 sA = ft < 0.5 ? gOld : gNew;
  vec3 sB = ft <= 0.0 ? gOld : gNew;
  float mA = ft >= 0.5 && ft < 1.0 ? im : 0.0;
  float mB = ft > 0.0 && ft < 0.5 ? im : 0.0;

  // ---- idle slaps: the flap opens and drops back on the same sign ----
  float fl = clamp(flutter, 0.0, 2.0);
  float bt = floor(uBeatClock), bf = uBeatClock - bt;
  float hb = hash21(vec2(mod(bt, 1024.0), 57.0));
  float row = step(0.5, fract(hb * 13.0));
  vec2 lines = floor(ext / cs * 0.8);
  float pickL = floor((hb * 2.0 - 1.0) * mix(lines.x, lines.y, row) + 0.5);
  float onL = 1.0 - step(0.5, abs(mix(id.x, id.y, row) - pickL));
  float along = 0.5 + 0.5 * mix(nrm.y, nrm.x, row);
  float bs = clamp((bf - along * 0.35) / 0.4, 0.0, 1.0);
  float slap = onL * sin(PI * pow(bs, 0.6)) * 1.25;
  // hats: lone cells on the sixteenths
  float s16 = floor(uBeatClock * 4.0), f16 = uBeatClock * 4.0 - s16;
  float hh = hash21(id + vec2(mod(s16, 512.0) * 1.7, mod(s16, 512.0) * 0.31));
  slap = max(slap, sin(PI * pow(f16, 0.6)) * 1.2 * smoothstep(0.0, 0.05, hh - 1.0 + 0.16 * uHigh));
  slap *= gK * fl;
  // silence: one flap somewhere lets go every couple of seconds
  float sl = floor(uTime / 2.2), sf = clamp((uTime / 2.2 - sl) * 4.0, 0.0, 1.0);
  vec2 who = floor((vec2(hash21(vec2(mod(sl, 1024.0), 1.0)), hash21(vec2(mod(sl, 1024.0), 2.0))) - 0.5) * 1.5 * ext / cs);
  slap = max(slap, all(equal(who, id)) ? sin(PI * sf) * 1.3 : 0.0);
  // kick: a ring of flaps thrown open, running outwards as the hit decays
  float rd = (length(cc) - (0.12 + (1.0 - hit) * 1.05 * length(ext))) * 4.2 + (h1 - 0.5) * 0.9;
  float ring = exp(-rd * rd) * smoothstep(0.0, 0.3, hit);
  float ajar = 0.16 * hit + ring;
  // no two flaps swing alike, or their edges would line up into plain stripes
  slap = max(slap, (0.55 + 0.75 * h2) * ajar);
  // hand over to the real fall, or the angle would jump
  slap *= max(smoothstep(0.0, 0.10, t0 - ph), smoothstep(0.0, 0.10, ph - t0 - 0.74));
  ang = max(ang, slap);

  // ---- light: a lamp above the board, and what the black plastic mirrors ----
  float pool = 0.42 + 0.58 * exp(-dot(cc - vec2(0.0, 0.08), cc - vec2(0.0, 0.08)) * 1.5);
  float gain = pool * (0.50 + 0.42 * gK + 0.75 * hit) + 1.3 * ring;
  float lx = (p.x - 0.75 * ext.x * sin(uTime * 0.17)) + (h1 - 0.5) * 0.55 + p.y * 0.35;
  float gloss = exp(-lx * lx * 7.0);

  float sa = sin(ang), ca = cos(ang);
  const float GX = 0.46, GY = 0.715, SLIT = 0.012;
  float aaX = 0.75 * gPx;

  // ---- the flap in the air: does this pixel land on it? ----
  // depth swells it a little toward the lens: y = v ca / (1 - v sa z)
  const float Z = 0.13;
  float side = ca >= 0.0 ? 1.0 : -1.0;
  float c = max(abs(ca), 0.001);
  float yy = q.y * side / GY;
  float v = yy / (c + yy * sa * Z);
  float tip = c / (1.0 - sa * Z);
  float swell = 1.0 - clamp(v, 0.0, 1.0) * sa * Z;
  bool onFlap = ang > 0.004 && yy > 0.0 && yy < tip;

  // one sheet is seen per pixel, so one is read: the flap's tip needs no
  // blending, the lit edge below is drawn right over it
  float up = step(0.0, q.y);
  vec2 sq = onFlap ? vec2(q.x * swell, v * GY * side) : q;
  bool showA = onFlap ? side > 0.0 : up < 0.5;
  vec3 col = printed(sq, id, showA ? sA : sB, showA ? mA : mB, onFlap ? min(gPx / c, 0.5) : gPx) * gain;

  vec3 lampC = mix(vec3(1.0), uColor3, 0.35);
  float leak = 0.10 + 1.25 * ajar + 0.8 * smoothstep(0.0, 1.0, sa) * (0.35 + 0.65 * gK);
  // a thread of light from the slit, and on the ring a wide wash over the sheet
  float glow = exp(-abs(q.y) * 16.0) + 0.55 * ring * exp(-abs(q.y) * 3.0);
  // black plastic: a soft vertical roll of light, stronger on the top half
  bool top = onFlap ? side > 0.0 : up > 0.5;
  float vs = onFlap ? v : abs(q.y) / GY;
  float sheen = (0.13 + gloss) * (top ? 0.35 + 0.65 * vs : 0.55 * (1.0 - vs)) * (0.6 + 0.8 * h2);
  col += lampC * sheen * 0.19 * (0.55 + 0.45 * gK);
  col *= top ? 0.88 + 0.12 * vs : 1.0 - 0.22 * vs;
  if (onFlap) {
    // front turns to the floor and goes dark, back comes up facing the lamp
    col *= top ? mix(0.25 + 0.75 * ca * ca, 1.0, 0.6 * ring) : 1.0 + 0.5 * sa;
    // the mirror angle sweeps the flap: one flash on the way down
    float sp = top ? (ang - 0.55) * 5.0 : (ang - 2.2) * 3.2;
    col += lampC * exp(-sp * sp) * (0.03 + 0.18 * sa) * (0.4 + 0.8 * gloss) * pool;
  } else if (top) {
    // shadow of the flap: on the sheet it uncovers, and down the lower one
    col *= 1.0 - 0.75 * (1.0 - 0.8 * ring) * smoothstep(0.0, 0.25, sa) * (1.0 - smoothstep(0.2, 1.15, vs / max(ca, 0.15)));
  } else {
    col *= 1.0 - 0.8 * (1.0 - 0.6 * ring) * sa * (1.0 - smoothstep(sa * 0.35, sa * 1.1 + 0.05, vs));
  }
  // light behind the hinge
  col += uColor3 * leak * glow * 0.42 * pool;

  // sheet outline: rounded corners, slit, notches of the pivots
  vec2 dq = abs(sq) - vec2(GX, GY) + 0.05;
  float edge = length(max(dq, 0.0)) + min(max(dq.x, dq.y), 0.0) - 0.05;
  float mask = 1.0 - smoothstep(-aaX, aaX, edge);
  mask *= smoothstep(-aaX, aaX, box(vec2(abs(q.x) - GX, q.y), vec2(0.045, 0.075)));
  // bevel: the sheet's upper rim takes the lamp
  col += lampC * (1.0 - smoothstep(0.0, 0.035, abs(edge + 0.03))) * smoothstep(0.55, 0.7, q.y) * 0.05 * pool;

  // the box behind: black, with the hinge light in the cracks
  vec3 bg = vec3(0.0035) + uColor3 * leak * glow * 0.10 * pool;
  col = mix(uColor3 * (0.05 + 0.95 * leak) * 0.75 * pool, col, smoothstep(SLIT - aaX, SLIT + aaX, abs(q.y)));
  col = mix(bg, col, mask);
  // pivots: two steel pins
  float pin = 1.0 - smoothstep(-aaX, aaX, box(vec2(abs(q.x) - GX - 0.004, q.y), vec2(0.026, 0.046)));
  float cyl = clamp(1.0 - abs(q.y - 0.012) / 0.046, 0.0, 1.0);
  col = mix(col, vec3(0.035 + 0.30 * cyl * cyl) * pool * (0.6 + 0.6 * gloss) + uColor3 * leak * 0.06, pin);

  // the flap's edge, the thickness of the sheet
  float ap = gPx / GY;
  float th = (0.016 + 0.018 * sa) / GY + ap;
  float rim = (1.0 - smoothstep(th - ap, th + ap, abs(yy - tip))) * (1.0 - smoothstep(-aaX, aaX, abs(q.x) - GX / (1.0 - sa * Z) + 0.01));
  col = mix(col, (lampC * 0.30 + uColor3 * 0.35 * leak) * pool * (0.45 + 0.55 * gK), rim * smoothstep(0.03, 0.25, sa));

  // the wall falls off into the room
  vec2 vg = uv / ext;
  col *= 1.0 - 0.45 * smoothstep(0.55, 1.35, length(vg));
  // dither: the sheen is a slow gradient on near black
  col += (hash21(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 400.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
