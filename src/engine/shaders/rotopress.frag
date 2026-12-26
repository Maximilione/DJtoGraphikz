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

uniform float ribbon;
uniform float density;
uniform float scale;
uniform float dir;

// Rotativa: the flat cross-section of a rotary press. One white web snakes
// around black cylinders; it comes up from the floor, a printing roller fed by
// an ink roller nips it against the first cylinder and every beat a new block comes out from under it, so what is on the
// paper is the rhythm of the last bars, travelling away.
// The path is exact: arcs of radius RHO joined by the inner tangents of
// neighbouring cylinders, all derived from the centres. `s` runs continuously
// along it and the print is a pattern of s minus the advance. The advance per
// beat is a quarter turn of a cylinder whatever the params are, so no param
// ever multiplies the beat clock: moving one cannot make the print jump.

const float TAU = 6.2831853;
const float RHO = 0.23;               // cylinder centre to the web's axis
const float STEP = RHO * TAU / 4.0;   // web per beat: a quarter turn
const float CELL = STEP * 0.5;        // half a beat of paper
const float RP = RHO;                 // printing roller: a quarter turn per beat
const float RI = RHO * 0.75;          // ink roller: a third of a turn per beat
const float WRAP = 1536.0;            // beats: multiple of 3, 4 and 32

float hash11(float n) { return fract(sin(mod(n, 3072.0) * 12.9898 + 4.137) * 43758.5453); }

// coverage of the inside of a distance, one pixel wide
float cov(float d, float px) { return clamp(0.5 - d / px, 0.0, 1.0); }

// coverage of the n spokes of a wheel
float spokes(vec2 q, float n, float rot, float halfw, float px) {
  float sec = TAU / n;
  float a = mod(atan(q.y, q.x) - rot + 0.5 * sec, sec) - 0.5 * sec;
  return cov(abs(length(q) * sin(a)) - halfw, px);
}

// one cell of print. f = 0..1 along the web, v = -1..1 across the printed area
// ds = distance along the web from the middle of the cell, true on the turns too
float glyph(float kind, vec2 f, float v, vec2 fp, float ds) {
  float x = f.x - 0.5;
  if (kind < 0.5) return cov(abs(x) - 0.41, fp.x) * cov(abs(v) - 1.0, fp.y);          // solid block
  if (kind < 1.5) {                                                                   // bars across the web
    float b = abs(fract(f.x * 2.0) - 0.5) - 0.27;     // two: finer ones run backwards at 60 fps
    return cov(b, fp.x * 2.0) * cov(abs(v) - 1.0, fp.y);
  }
  if (kind < 2.5) return cov(length(vec2(ds, v * f.y)) - min(f.y, CELL * 0.46), fp.x * CELL);   // disc
  if (kind < 3.5) {                                                                   // checkerboard, 4 x 3
    vec2 c = vec2(f.x * 4.0, (v * 0.5 + 0.5) * 3.0);
    c = clamp(c, vec2(fp.x * 4.0, fp.y * 1.5), vec2(4.0 - fp.x * 4.0, 3.0 - fp.y * 1.5));   // no hairline on the border
    vec2 t = abs(fract(c * 0.5 + 0.25) - 0.5) - 0.25;                                        // signed, period 2
    vec2 k = clamp(t / (0.5 * vec2(fp.x * 4.0, fp.y * 1.5)), -0.5, 0.5);
    return (0.5 - 2.0 * k.x * k.y) * cov(abs(v) - 1.0, fp.y) * cov(abs(x) - 0.47, fp.x);
  }
  float l = abs(fract(v * 1.5 + 0.5) - 0.5) - 0.26;                                         // rules along the web
  return cov(l, fp.y * 1.5) * cov(abs(v) - 1.0, fp.y) * cov(abs(x) - 0.47, fp.x);
}

void main() {
  float mn = min(uResolution.x, uResolution.y);
  vec2 p = (gl_FragCoord.xy - 0.5 * uResolution) / mn;
  float asp = max(uResolution.x, uResolution.y) / mn;
  vec2 lit = normalize(vec2(-0.55, 0.83));
  // the web runs along the long side of the screen, whichever it is
  if (uResolution.y > uResolution.x) { p = vec2(-p.y, p.x); lit = vec2(-lit.y, lit.x); }
  float sd = dir < 0.0 ? -1.0 : 1.0;
  p.x *= sd; lit.x *= sd;

  float hit = clamp(uBassHit, 0.0, 1.0);
  float k = smoothstep(0.03, 0.3, uEnergy);
  float sc = clamp(scale, 0.75, 1.35);
  float zoom = sc * (1.0 + 0.018 * hit * k);
  p /= zoom;
  float px = 1.0 / (mn * zoom);

  // ---- the clock: a step per beat. The easing is fixed: tied to the energy, a
  // sudden drop in the middle of a beat would pull the paper back. Its weight keeps
  // the bars under 0.45 periods a frame at 170 BPM, or the eye sees them reverse ----
  float b = mod(uBeatClock, WRAP);
  float n = floor(b), f = b - n;
  float ease = 1.0 - (1.0 - f) * (1.0 - f) * (1.0 - f);
  float adv = n + mix(f, ease, 0.6);

  // ---- geometry of the web, all of it from the centres ----
  float w = 0.066 * clamp(ribbon, 0.5, 1.4);
  // zoomed out the zigzag grows with the frame, zoomed in the view stays on the nip
  float rise = 0.185 + 0.36 * max(1.0 / sc - 1.0, 0.0);     // half the height of the zigzag
  p.y += max(0.5 - 0.5 / sc, 0.0);
  float left = 2.0 * RP + w + RHO + 0.025;                  // room for the printing roller
  float dx = max(0.385 * asp / 1.7778, (asp / sc - left + 0.37) / 5.0);   // the sixth cylinder is always out
  p.x += 0.5 * asp / sc - left;                             // origin under cylinder 1
  float D = length(vec2(dx, 2.0 * rise));
  float phi = atan(2.0 * rise, dx) + asin(2.0 * RHO / D);   // half the wrap
  float seg = sqrt(D * D - 4.0 * RHO * RHO);                // inner tangent
  float pitch = 2.0 * RHO * phi + seg;                      // web from cylinder to cylinder
  vec2 t0 = RHO * vec2(sin(phi), cos(phi));
  vec2 td = vec2(cos(phi), -sin(phi));

  // the nip: printing roller against cylinder 1, on its left
  float nipA = -1.45;
  vec2 c1 = vec2(0.0, rise);
  vec2 nd = vec2(sin(nipA), cos(nipA));
  float sNip = RHO * nipA;

  // the nearest of the 11 stretches: only distances here, the rest once below
  float best = 1e5, s = 0.0, v = 0.0, onArc = 0.0, shade = 1.0;
  float hitI = 0.0, hitK = 0.0, hitT = 0.0, hitS = 0.0;     // cylinder, 1 arc / 2 straight / 3 feed, abscissa
  vec2 hitQ = vec2(1.0);
  float cphi = cos(phi);
  float tm = mod(uTime, 10.0 * TAU);   // a whole number of turns for both hums below
  for (int j = 0; j < 5; j++) {
    float i = float(j);   // cylinder 1 is j = 0
    float sg = mod(i, 2.0) > 0.5 ? -1.0 : 1.0;   // even ones on top
    vec2 q = p - vec2(i * dx, sg * rise);
    q.y *= sg;
    float r = length(q);
    float d = abs(r - RHO);
    // the first cylinder is fed straight up from the floor: its arc starts at the left
    if (d < best && q.y >= (j == 0 && q.x < 0.0 ? 0.0 : r * cphi)) {
      best = d; hitI = i; hitK = 1.0; hitQ = q; v = (r - RHO) * sg;
    }
    if (j == 0 && q.x < 0.0 && q.y < 0.0 && abs(q.x + RHO) < best) {
      best = abs(q.x + RHO); hitI = i; hitK = 3.0; hitT = q.y; v = -q.x - RHO;
    }
    vec2 e = q - t0;
    float t = dot(e, td);
    float o = dot(e, t0) / RHO;
    if (t >= 0.0 && t <= seg && abs(o) < best + 0.04) {
      // free stretches only: slack at rest, humming on the mids, taut on the kick
      float u = t / seg;
      float belly = sin(u * 0.5 * TAU);
      float amp = min(1.0, 11.0 * seg * seg) * (0.010 * (1.0 - hit) * (0.35 + 0.65 * k) * sin(tm * 1.3 + i * 2.1)
         + 0.028 * k * uMid * (1.0 - 0.7 * hit) * sin(tm * 41.0 + i * 1.7));
      float slope = amp * 0.5 * TAU / seg * sin(u * TAU);
      o = (o - amp * belly * belly) / sqrt(1.0 + slope * slope);   // sin^2: leaves the cylinders without a kink
      if (abs(o) < best) { best = abs(o); hitI = i; hitK = 2.0; hitT = t; hitS = slope; v = o * sg; }
    }
  }
  if (best < w + px) {
    float sg = mod(hitI, 2.0) > 0.5 ? -1.0 : 1.0;
    float s0 = hitI * pitch;
    if (hitK < 1.5) {
      float a = atan(hitQ.x, hitQ.y), r = length(hitQ);
      float in_ = smoothstep(0.0, 0.9, (hitI < 0.5 && a < 0.0 ? 0.25 * TAU : phi) - abs(a));
      s = s0 + RHO * a; onArc = sg * in_;
      shade = 0.86 + 0.14 * dot(vec2(hitQ.x, hitQ.y * sg) / r, lit);
    } else if (hitK < 2.5) {
      s = s0 + RHO * phi + hitT + v * sg * hitS;   // square to the bent web, so the print does not shear
      shade = 0.86 + 0.14 * dot(vec2(t0.x, t0.y * sg) / RHO, lit) * (1.0 - 2.0 * hitT / seg);
    } else {
      s = hitT - RHO * 0.25 * TAU;
      shade = 0.86 - 0.14 * lit.x;
    }
  }

  // ---- the machine behind: a frame you barely see, lit from the nip ----
  vec2 pc = c1 + nd * (RHO + w + RP - 0.006 * hit * k);
  float pool = exp(-1.7 * dot(p - pc, p - pc));
  float steelL = 0.55 + 0.25 * k + 0.9 * hit * k;
  vec3 col = vec3(0.010) + vec3(0.020) * pool + uColor1 * 0.035 * pool * (0.4 + 2.2 * hit * k);
  float ix = clamp(floor(p.x / dx + 0.5), 0.0, 4.0);
  float isg = mod(ix, 2.0) > 0.5 ? -1.0 : 1.0;
  vec2 cq = p - vec2(ix * dx, isg * rise);
  // bearing arms, from each hub out to the rail
  float arm = max(abs(cq.x) - 0.05, -cq.y * isg);
  col += vec3(0.016) * cov(arm, px) + vec3(0.05 + 0.10 * pool) * cov(abs(arm) - 0.0012, px);
  float rail = abs(abs(p.y) - rise - 0.245) - 0.028;
  col += vec3(0.012) * cov(rail, px) + vec3(0.035 + 0.10 * pool) * cov(abs(rail) - 0.0012, px);
  vec2 bq = vec2((fract(p.x / dx * 2.0 + 0.25) - 0.5) * dx * 0.5, abs(p.y) - rise - 0.245);
  col += vec3(0.07 + 0.22 * pool) * cov(abs(length(bq) - 0.010) - 0.0016, px);
  // the web throws its shadow on all of it
  float drop = best - w;
  col *= 1.0 - 0.75 * exp(-max(drop, 0.0) * 34.0);

  // the nearest cylinder: a big one reaches into its neighbour's column
  float jx = clamp(ix + (cq.x > 0.0 ? 1.0 : -1.0), 0.0, 4.0);
  float jsg = mod(jx, 2.0) > 0.5 ? -1.0 : 1.0;
  vec2 cj = p - vec2(jx * dx, jsg * rise);
  if (dot(cj, cj) < dot(cq, cq)) { cq = cj; isg = jsg; ix = jx; }

  // ---- cylinders: true black, steel wire, flat spokes ----
  float R = RHO - w - 0.004;
  float r = length(cq);
  float turn = mod(adv, 4.0) * TAU / 4.0 * -isg;   // over the top = clockwise
  float body = cov(r - R, px);
  if (r < R + 2.0 * px) {
    vec2 un = cq / max(r, 1e-4);
    float sheen = 0.30 + 0.70 * pow(abs(dot(un, lit)), 6.0);
    vec3 st = mix(vec3(1.0), uColor3, 0.12);
    // the hats: rims and pins flash, a different set of wheels every time
    float hat = k * uHigh * step(0.45, hash11(ix * 7.0 + floor(mod(uTime, 512.0) * 12.0)));
    float web = spokes(cq, 5.0, turn, 0.011, px) * cov(r - R + 0.010, px);
    vec3 cyl = st * cov(abs(r - R + 0.026) - 0.0010, px) * 0.22 * steelL;
    cyl = mix(cyl, st * 0.13 * (0.6 + 0.6 * steelL), web);
    cyl = mix(cyl, st * (sheen * steelL + 1.3 * hat), cov(abs(r - R + 0.010 + 0.004 * hat) - 0.0030 - 0.0045 * hat, px));
    cyl = mix(cyl, st * 0.05, cov(r - 0.046, px));
    cyl += st * cov(abs(r - 0.046) - 0.0022, px) * sheen * 0.8 * steelL;
    cyl += st * cov(r - 0.013, px) * 0.55 * steelL;
    // one white pin off centre: the turn reads from the back of the room
    vec2 pin = cq - (R - 0.052) * vec2(cos(turn + TAU / 10.0), sin(turn + TAU / 10.0));
    cyl = mix(cyl, vec3(0.85) * (0.5 + 0.5 * steelL + 0.6 * hat), cov(length(pin) - 0.011 - 0.009 * hat, px));
    // the web presses here: contact shadow on the wrapped side
    cyl *= 1.0 - 0.6 * exp(-max(drop, 0.0) * 60.0);
    col = mix(col, cyl, body);
  }

  // ---- the web ----
  float av = abs(v);
  float web = cov(av - w, px) * step(best, w + px);
  if (web > 0.0) {
    float u = (s - sNip) / CELL - 2.0 * adv;
    float id = floor(u);
    float fx = u - id;
    float printed = smoothstep(0.002, 0.012, s - sNip);   // clear of the nip: a bar is not born as a hairline
    float hw = w * 0.70;
    vec2 fp = vec2(px / CELL, px / hw);

    // 8 bars per run of print; the run changes at the roller and travels
    float run = floor(mod(id, 2.0 * WRAP) / 64.0);
    float h1 = hash11(id), h2 = hash11(id + 811.0), h3 = hash11(id * 3.0 + 97.0);
    float lead = floor(mod(run * 3.0 + 1.0, 5.0));       // the run's own shape
    float kind = h2 < 0.55 ? lead : floor(h1 * 4.99);
    float onBeat = step(0.5, mod(id, 2.0));              // odd cells leave first
    float fill = clamp(density, 0.0, 1.0) * (0.75 + 0.5 * hash11(run + 31.0));
    float there = step(h3, mix(fill, 0.55 + 0.6 * fill, onBeat) * smoothstep(0.0, 0.1, density) - 1e-4);
    // on a turn the outside of the paper is longer: only for the part of ds that
    // lies on the turn, or a disc half way off a cylinder would get a step
    float ds = (fx - 0.5) * CELL;
    float m = floor((s - 0.5 * ds) / pitch + 0.5);
    float on = clamp(s - m * pitch, -RHO * phi, RHO * phi) - clamp(s - ds - m * pitch, -RHO * phi, RHO * phi);
    ds += on * (sqrt(max(1.0 + (mod(m, 2.0) > 0.5 ? -v : v) / RHO, 0.0)) - 1.0);
    float g = glyph(kind, vec2(fx, hw), v / hw, fp, ds) * there;

    float h4 = fract(h1 * 7.31 + h2 * 3.7);
    vec3 ink = h4 < 0.58 ? vec3(0.004) : h4 < 0.82 ? uColor1 : uColor2;
    float hk = hit * k;
    float pw = 0.47 + 0.27 * k + 2.3 * hk * hk;
    // a pale palette still has to read on white paper: the less hue an ink has, the
    // darker it must be than the paper of this moment
    float top = max(ink.r, max(ink.g, ink.b));
    float sat = (top - min(ink.r, min(ink.g, ink.b))) / max(top, 1e-3);
    ink *= min(1.0, mix(0.25, 0.62, sat) * min(pw, 0.8) / max(dot(ink, vec3(0.30, 0.59, 0.11)), 1e-3));
    // the kick floods the paper on every cylinder at once, then a front running with
    // the web wipes it off, one whole cell at a time, while the kick decays
    vec2 hc = (id + 0.5 + vec2(0.0, fx > 0.5 ? 1.0 : -1.0) + 2.0 * adv) * CELL;   // this cell and the one it touches
    hc = mod(hc + 0.1, pitch) - 0.1;
    vec2 fl2 = step(vec2(1.35 * STEP * (1.0 - max(hk - 0.06, 0.0) / 0.94)), hc) * step(hc, vec2(1.35 * STEP));
    float hot = mix(fl2.x, fl2.y, max(0.5 - (0.5 - abs(fx - 0.5)) * CELL / px, 0.0));

    vec3 paper = vec3(1.0, 0.985, 0.96) * pw;
    // on the kick it flips: paper takes the colour, ink burns white. A colour close to
    // white would not show on white paper: there the paper goes anthracite, the ink takes it
    float pale = smoothstep(0.70, 0.80, dot(uColor1, vec3(0.30, 0.59, 0.11)));
    vec3 flood = mix(uColor1 * 1.15, vec3(0.13), pale);
    vec3 burn = mix(vec3(1.0), uColor1, pale) * 1.9;
    vec3 c = mix(mix(paper, flood, hot), mix(ink, burn, hot), g * (0.92 + 0.08 * k));

    // register marks on the margins
    float mk = cov(abs(abs(fx - 0.5) - 0.5) * CELL - 0.0085, px) * cov(abs(av - w * 0.86) - w * 0.085, px);
    float fl = step(0.45, hash11(floor(u + 0.5) * 5.0 + floor(mod(uTime, 512.0) * 14.0)));
    vec3 mark = mix(paper * 0.35, uColor3 * (0.55 + 1.6 * uHigh * fl), 0.35 + 0.65 * k);
    c = mix(c, mark, mk);
    // one edge, at the nip; before it only the punched marks tell the paper runs
    c = mix(paper * (1.0 - 0.75 * mk), c, printed);

    c *= shade;
    // where it lies on steel the inner edge goes into shadow, the outer one catches light
    float inn = -v * onArc;
    c *= 1.0 - 0.55 * abs(onArc) * smoothstep(0.2, 1.0, inn / w) * smoothstep(0.2, 1.0, inn / w);
    c *= 1.0 - 0.25 * smoothstep(w - 0.006, w, av);
    // the roller's own shadow at the nip
    c *= 1.0 - 0.55 * exp(-abs(s - sNip) * 22.0) * smoothstep(-w, w, v);
    col = mix(col, c, web);
  }

  // ---- the ink roller under it: a black drum with a film of colour ----
  vec2 iq = p - pc - (RP + RI) * vec2(-0.14, -0.99);
  float ir = length(iq);
  col *= 1.0 - 0.5 * exp(-max(ir - RI, 0.0) * 40.0);
  if (ir < RI + 2.0 * px) {
    float it = -mod(adv, 3.0) * TAU / 3.0;
    float sheen = 0.30 + 0.70 * pow(abs(dot(iq / max(ir, 1e-4), lit)), 6.0);
    vec3 c = vec3(0.0);
    c = mix(c, uColor1 * (0.24 + 0.41 * k + 0.55 * hit * k), cov(abs(ir - RI + 0.010) - 0.010, px));
    c += vec3(0.9) * sheen * steelL * cov(abs(ir - RI * 0.62) - 0.0025, px);
    c = mix(c, vec3(0.85) * (0.5 + 0.5 * steelL), cov(length(iq - RI * 0.40 * vec2(cos(it), sin(it))) - 0.011, px));
    c += vec3(0.55) * steelL * cov(ir - 0.013, px);
    col = mix(col, c, cov(ir - RI, px));
  }

  // ---- the printing roller: the only big colour in the picture ----
  vec2 rq = p - pc;
  // squashed against the web on the beat, along the nip
  float press = k * max(hit, 0.6 * (1.0 - f) * (1.0 - f));
  vec2 lq = vec2(dot(rq, vec2(nd.y, -nd.x)), dot(rq, nd));
  lq *= vec2(1.0 - 0.015 * press, 1.0 + 0.02 * press);
  lq.y += RP * 0.025 * press;
  float rr = length(lq);
  float rd = cov(rr - RP, px);
  col *= 1.0 - 0.5 * exp(-max(rr - RP, 0.0) * 40.0) * (1.0 - rd);
  if (rd > 0.0) {
    float rt = mod(adv, 4.0) * TAU / 4.0;
    float lum = 0.26 + 0.49 * k + 0.55 * hit * k;
    vec3 c = uColor1 * lum * (0.85 + 0.15 * dot(rq / RP, lit));
    c = mix(c, vec3(0.0), cov(abs(rr - RP * 0.80) - 0.004, px));
    c = mix(c, vec3(0.0), spokes(lq, 3.0, rt, 0.018, px) * cov(rr - RP * 0.80, px));
    c = mix(c, vec3(0.0), cov(rr - 0.040, px));
    c += vec3(0.75) * steelL * cov(abs(rr - 0.030) - 0.003, px);
    col = mix(col, c, rd);
  }

  // the sides fall back into the room, the picture stays on the web
  float e = abs(gl_FragCoord.xy - 0.5 * uResolution)[uResolution.y > uResolution.x ? 1 : 0] / (0.5 * asp * mn);
  col *= 1.0 - 0.35 * smoothstep(0.55, 1.05, e);
  // half a level of grain: the slow falloffs of the dark frame do not band
  col = max(col + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.005 * step(1e-4, col.g), 0.0);
  gl_FragColor = vec4(col, 1.0);
}
