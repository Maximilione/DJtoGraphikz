precision highp float;

uniform float uTime;
uniform float uBass;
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

uniform float gap;    // opening between the rolls, 0..1
uniform float heat;   // strip temperature, 0.5..1.6
uniform float wave;   // sideways snaking of the strip, 0..2
uniform float steam;  // 0..2

// Laminatoio: a glowing steel strip runs at the camera out of the bite of two
// colossal rolls; a second stand stands behind in the cold backlight. Rolls
// and housings are solved exactly (ray against circle, ray against box) and
// layered back to front with sub-pixel coverage, so no silhouette crawls; only
// the strip, a moving height field, is marched. Its light on the rolls is
// closed form: a luminous band under a cylinder.
// Everything that travels hangs on one number, gPos: the rolls make a quarter
// turn per beat, the strip advances by the arc they roll, and the bump born in
// the bite on each beat is part of the strip, so nothing ever slips.

const float PI = 3.14159265;
const float R = 1.12;                  // roll radius
const float LB = 1.7593;               // strip per beat: R * PI / 2
const float HALF_L = 1.72;             // half length of a roll's barrel
const float W = 0.98;                  // half width of the strip
const float FARW = 1.75;               // the far stand is wider
const float Z1 = 4.7;
const float Z2 = 10.6;
const float CAM_Y = 1.02;
const float FLOOR_Y = -1.5;
const float FOCAL = 1.20;
const float WRAP = 64.0;               // beats after which the strip's surface repeats

float gK, gPos, gAng, gGap, gHot, gSway, gPx, gHump, gCrust;
vec3 gGlow;

float hash21(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030) + 0.007);
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x * 17.31 + p.y * 7.7);
}

// value noise, periodic in y so the strip can run for hours without a seam
float noiseP(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float y0 = mod(i.y, per), y1 = mod(i.y + 1.0, per);
  return mix(mix(hash21(vec2(i.x, y0)), hash21(vec2(i.x + 1.0, y0)), f.x),
             mix(hash21(vec2(i.x, y1)), hash21(vec2(i.x + 1.0, y1)), f.x), f.y);
}

// ---- the strip -------------------------------------------------------------
// free = how far it is from the rolls that hold it: 0 in a bite, 1 in the open
float freeRun(float z) {
  float d = z < Z1 ? Z1 - z : min(z - Z1, Z2 - z);
  return smoothstep(0.15, 2.6, d);
}
float swayX(float z) {
  float s = z < Z1 ? Z1 - z : z - Z1;
  return gSway * freeRun(z) * (sin(s * 1.9 - uTime * 2.3) + 0.45 * sin(s * 3.7 - uTime * 3.9 + 1.0));
}
// the bump rolled in on each beat: a crest at every whole number of v
float crest(float z, float sharp) {
  float v = gPos - (Z1 - z) / LB;
  float e = abs(fract(v + 0.5) - 0.5) * LB;
  return z < Z1 ? exp(-e * e * sharp) * smoothstep(0.0, 0.35, Z1 - z) : 0.0;
}
float stripY(vec2 q) {
  float s = Z1 - q.y;
  float y = (0.035 + 0.02 * gK) * (sin(s * 1.6 - uTime * 1.7) + 0.6 * sin(s * 2.9 - uTime * 2.6 + 2.0)) * freeRun(q.y);
  y += gHump * crest(q.y, 15.0) * (0.7 + 0.3 * cos(q.x * 1.5));
  return y + q.x * swayX(q.y) * 0.5;
}

// black, uColor1, white
vec3 ramp(float h) {
  vec3 hot = mix(uColor1, vec3(1.0), 0.05);
  vec3 c = hot * h * h * 1.15;
  // on its way to white the colour goes through its own bright tint
  c = mix(c, mix(uColor1, vec3(1.0), 0.45) * 1.7, smoothstep(0.75, 1.25, h));
  return mix(c, vec3(2.4), smoothstep(1.15, 2.1, h));
}

// temperature at x across (-1..1), z along. foot = beats of strip under a pixel. detail 0 = what a rough mirror sees
// detail 1: gCrust comes back as how much of the point is under scale
float tempAt(float x, float z, float foot, float detail) {
  gCrust = 0.0;
  float d = abs(Z1 - z);
  float e = 1.0 - abs(x);
  float core = smoothstep(0.0, 0.75, e);
  float h = gHot * (0.42 + 0.58 * core) * mix(1.0, 0.62, smoothstep(0.0, 3.4, z < Z1 ? d : 0.0));
  h += gHot * 0.55 * exp(-d * 2.6) * (0.4 + 0.6 * core);        // fresh out of the bite
  // a rough mirror also smears the bumps along the run, more the farther they lie
  float bl = 1.0 + (1.0 - detail) * (4.0 + d * d);
  h += 0.42 * gK * crest(z, 15.0 / bl) / sqrt(bl) * (0.35 + 0.65 * core);
  if (detail > 0.0) {
    float v = gPos - (Z1 - z) / LB;                              // strip coordinate, in beats
    float pxz = foot * 2.5;
    // mill scale: angular flakes of grey crust, longer along the run, thicker at
    // the edges, that crack and shed. Cells of a jittered grid, bent by noise
    float n2 = noiseP(vec2(x * 9.0 + 31.0, v * 11.0), WRAP * 11.0);
    float n3 = noiseP(vec2(x * 23.0 + 3.0 + n2 * 1.7, v * 29.0), WRAP * 29.0);
    float n4 = noiseP(vec2(x * 57.0 + 3.0 + n3 * 1.5, v * 71.0 + n2 * 4.0), WRAP * 71.0);
    float f3 = 1.0 - smoothstep(0.012, 0.05, pxz), f4 = 1.0 - smoothstep(0.005, 0.02, pxz);
    vec2 g = vec2(x * 13.0 + 24.0, v * 10.0) + (vec2(n3, n2) - 0.5) * 0.70 + (n4 - 0.5) * 0.20 * f4;
    vec2 gi = floor(g), gf = g - gi, id = gi;
    float d1 = 9.0, d2 = 9.0, idr = 0.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j)), ci = vec2(gi.x + o.x, mod(gi.y + o.y, WRAP * 10.0));
      float a = hash21(ci);
      vec2 q = o + vec2(0.1) + 0.8 * vec2(a, fract(a * 57.0)) - gf;
      float dd = dot(q, q);
      if (dd < d1) { d2 = d1; d1 = dd; id = ci; idr = fract(a * 311.0); } else d2 = min(d2, dd);
    }
    // whole flakes switch on where the crust is thick; at the margin only their heart
    float thick = noiseP(vec2(id.x * 0.24 + 7.0, id.y * 0.2), WRAP * 2.0) * 0.66 + idr * 0.34
                + 0.10 * smoothstep(0.0, 3.2, d) + 0.24 * (1.0 - core) + 0.08 * (1.0 - gK) - 0.66;
    float aa = 0.03 + pxz * 7.0;
    float gapc = 0.05 + 0.75 * (1.0 - smoothstep(-0.04, 0.10, thick));
    float bd = sqrt(d2) - sqrt(d1);
    gCrust = smoothstep(gapc - aa, gapc + aa, bd) * smoothstep(-0.04, 0.0, thick);
    // the steel under and around a flake has cooled too
    h *= 1.0 - 0.26 * smoothstep(-0.12, 0.06, thick) * smoothstep(0.0, 0.30 + aa, bd);
    h *= 0.88 + 0.24 * mix(n2, n4, 0.35 * f4);
    gCrust *= 0.90 + 0.10 * mix(0.5, n3, f3);
    // rolling lines, along the run
    float ln = noiseP(vec2(x * 46.0, v * 2.0), WRAP * 2.0);
    h *= 1.0 + 0.10 * (ln - 0.5) * (1.0 - smoothstep(0.004, 0.016, foot * 0.25));
  }
  return h;
}

// strip as a rough mirror sees it: hit point on y = 0, blurred by `b`
vec3 stripMirror(vec3 p, vec3 rf, float b) {
  if (rf.y > -0.02) return vec3(0.0);
  float s = -p.y / rf.y;
  if (s < 0.0) return vec3(0.0);
  vec3 h = p + rf * s;
  float w = 0.05 + b * s;
  float m = smoothstep(W + w, W - w, abs(h.x - swayX(max(h.z, 0.0)) / (1.0 + s)));
  m *= smoothstep(-0.02, -0.42, rf.y);
  m *= smoothstep(-7.0, 2.5, h.z);
  return ramp(tempAt(clamp(h.x / W, -1.0, 1.0), h.z, 8.0, 0.0)) * m;
}

// irradiance from the glowing band on a point at height y and position x with
// normal n: half the sky below the horizon, cut to the band's width
float bandLight(vec3 p, vec3 n, float side) {
  float d = max(abs(p.y), 0.04);
  float ax = (atan((W - p.x) / d) + atan((W + p.x) / d)) / PI;
  return 0.5 * max(1.0 - side * n.y, 0.0) * ax;
}

// ---- rolls -----------------------------------------------------------------
// ray against an infinite cylinder along x, as a circle in the yz plane.
// Returns coverage; t = front hit
float rollCov(vec3 ro, vec3 rd, vec2 c, float r, out float t) {
  float l = length(rd.yz);
  vec2 d = rd.yz / l, o = c - ro.yz;
  float b = dot(o, d);
  float m = abs(o.x * d.y - o.y * d.x);
  t = (b - sqrt(max(r * r - m * m, 0.0))) / l;
  float w = b / l * gPx;
  return smoothstep(0.7 * w, -0.7 * w, m - r) * step(0.0, b);
}

// side: +1 the upper roll, -1 the lower. dim: air in front of it
// oiled black steel: a reflection keeps the strip's colour, white only at the core
vec3 mirrorTint(vec3 c) { return mix(uColor1 * dot(c, vec3(0.42)), c, clamp(dot(c, vec3(0.16)) - 0.35, 0.0, 1.0)); }

// big = 1 the near stand, 2 the far one, twice as large and turning half as fast
vec4 roll(vec3 ro, vec3 rd, float z, float side, float big, float dim, out float t) {
  float r = R * big, hl = HALF_L * (big < 1.5 ? 1.0 : FARW);
  vec2 c = vec2(side > 0.0 ? gGap + r : -0.03 - r, z);
  float cov = rollCov(ro, rd, c, r, t);
  vec3 p = ro + rd * t;
  float w = t * gPx;
  float ax = abs(p.x);
  cov *= smoothstep(hl + w, hl - w, ax);
  if (cov <= 0.0) return vec4(0.0);
  vec3 n = vec3(0.0, normalize(p.yz - c));
  float facing = max(-dot(n, rd), 0.0);

  // the skin, turning: 0..4 = one turn, a unit is a beat
  float u = atan(n.y, -n.z) / (0.5 * PI) + side * gAng / big;
  float wu = w / (r * max(facing, 0.08));                        // footprint along the turn
  float gloss = 1.0, dark = 1.0, lift = 0.0;
  // turning marks: fine rings, a few deep ones
  float rg = noiseP(vec2(p.x * 34.0, 1.0), 64.0);
  n.x += (rg - 0.5) * 0.10 * (1.0 - smoothstep(0.004, 0.02, w));
  float deep = abs(fract(p.x * 2.0 + 0.5) - 0.5) / 2.0;
  dark *= 1.0 - 0.75 * smoothstep(0.012 + w, 0.012 - w, deep);
  // ragging: short notches along the axis, six rows a beat, so the turn reads
  float cu = u * 4.0;
  float row = mod(floor(cu), 16.0);
  vec2 g = vec2(p.x * 5.0 + 0.5 * mod(row, 2.0), cu);
  float hn = hash21(vec2(floor(g.x) + 40.0, row + (side > 0.0 ? 3.0 : 50.0)));
  vec2 f = fract(g) - 0.5;
  float aw = wu * 4.0 / 1.5708 + 0.02;
  float notch = smoothstep(0.07 + aw, 0.07 - aw, abs(f.y)) * smoothstep(0.40, 0.34, abs(f.x)) * step(0.35, hn);
  notch *= 1.0 - smoothstep(0.10, 0.35, aw);
  dark *= 1.0 - 0.8 * notch;
  // its far lip catches the light
  lift = smoothstep(0.05 + aw, 0.0, abs(f.y * side - 0.12)) * smoothstep(0.40, 0.34, abs(f.x)) * step(0.35, hn) * (1.0 - smoothstep(0.10, 0.3, aw));
  // the collars at the ends carry coarse teeth
  float collar = smoothstep(hl - 0.20 - w, hl - 0.20 + w, ax);
  float te = abs(fract(u * 3.0) - 0.5);
  float tooth = smoothstep(0.25 - wu * 2.0, 0.25 + wu * 2.0, te);
  dark *= mix(1.0, 0.15 + 0.85 * tooth, collar);
  gloss *= mix(1.0, 0.6, collar);
  lift *= 1.0 - collar;
  // worn patches
  gloss *= 0.75 + 0.5 * noiseP(vec2(p.x * 2.3 + 9.0, u * 3.0), 12.0);
  n = normalize(n);

  vec3 hot = gGlow;
  float irr = bandLight(p, n, side) * (side > 0.0 ? 1.0 : 0.55);
  vec3 col = hot * irr * irr * 0.16 * dark;
  col += hot * irr * 0.30 * lift;
  if (side > 0.0) {
    vec3 rf = reflect(rd, n);
    float fr = 0.16 + 0.84 * pow(1.0 - facing, 5.0);
    col += mirrorTint(stripMirror(p, rf, 0.16)) * fr * gloss * dark * 0.75;
  }
  // the cold light behind: a wire on the upper edge
  float rim = pow(1.0 - facing, 4.0) * smoothstep(0.1, 0.9, n.y);
  col += uColor2 * rim * (side > 0.0 ? 1.15 + 0.5 * uBassHit * gK : 0.30) * mix(1.0, dark, 0.6);
  col += uColor2 * 0.012 * max(n.y, 0.0);
  return vec4(col * dim, cov);
}

// ---- housings: two posts and a crown per stand ------------------------------
// front face as a rectangle on its plane, inner cheek as one on x = +-xi
vec4 housing(vec3 ro, vec3 rd, float z, float dim, out float t) {
  bool far = z > Z1 + 1.0;
  float zf = z - 0.62, xi = HALF_L * (far ? FARW : 1.0) + 0.06, xo = xi + 0.80;
  t = (zf - ro.z) / rd.z;
  vec3 p = ro + rd * t;
  float w = t * gPx, ax = abs(p.x), sx = sign(p.x);
  float post = smoothstep(xi - w, xi + w, ax) * smoothstep(xo + w, xo - w, ax);
  float crownB = far ? 5.15 : 2.62, crownT = crownB + 0.93;
  float crown = smoothstep(crownB - w, crownB + w, p.y) * smoothstep(xo + 0.12 + w, xo + 0.12 - w, ax);
  // far stand: the two screws that press the roll, black against the light
  if (far) post = max(post, smoothstep(0.17 + w, 0.17 - w, abs(ax - 1.75)));
  float cov = max(post, crown) * smoothstep(crownT + w, crownT - w, p.y);
  vec3 col = vec3(0.0);
  vec3 hot = gGlow;

  // the inner cheek, seen past the post's edge
  float rx = abs(rd.x) > 1e-5 ? rd.x : 1e-5, tc = (xi * sx - ro.x) / rx;
  vec3 pc = ro + rd * tc;
  float wz = abs(tc / rx) * gPx * 0.7, wy = abs(tc * rd.y / rx) * gPx * 0.7 + 1e-4;
  float cheek = step(0.0, tc) * smoothstep(zf - wz, zf + wz, pc.z) * smoothstep(z + 0.62 + wz, z + 0.62 - wz, pc.z)
              * smoothstep(crownB + wy, crownB - wy, pc.y) * step(ax, xi + w);
  if (cheek > 0.0) {
    float dy = max(abs(pc.y), 0.05);
    col = hot * 0.10 / (1.0 + 5.0 * dy * dy);
    col += uColor2 * 0.10 * smoothstep(z + 0.1, z + 0.62, pc.z);
    cov = max(cov, cheek);
  }
  if (max(post, crown) > 0.0) {
    vec2 q = vec2(ax - (xi + xo) * 0.5, p.y);
    vec3 c = vec3(0.0);
    // arris lines: the inner edge takes the strip's fire, the outer one the cold
    float ew = 0.014 + w;
    float inner = smoothstep(ew + w, ew - w, abs(ax - xi - ew)) * step(p.y, crownB);
    float outer = smoothstep(ew + w, ew - w, abs(ax - xo + ew)) * step(p.y, crownB);
    c += hot * inner * 0.55 / (1.0 + 2.2 * p.y * p.y);
    c += uColor2 * outer * 0.30 * smoothstep(-0.6, 3.0, p.y);
    c += uColor2 * smoothstep(ew + w, ew - w, abs(p.y - crownB - ew)) * crown * 0.18;
    // a plate with weight: panels sunk in the face. The strip burns low and
    // inside, so it catches the walls turned down and inwards; the cold the sills
    float fall = 1.0 / (1.0 + 1.1 * p.y * p.y);
    c += hot * 0.030 * fall * post * (1.25 - 0.8 * (ax - xi));
    c += uColor2 * 0.010 * smoothstep(-0.5, 3.0, p.y);
    vec2 pc2, ph;
    if (p.y > crownB) { pc2 = vec2(p.x, crownB + 0.50); ph = vec2(xo - 0.22, 0.25); q.x = p.x; }
    else if (p.y > 1.60) { pc2 = vec2(0.0, 0.5 * (1.72 + crownB - 0.12)); ph = vec2(0.20, 0.5 * (crownB - 0.12 - 1.72)); }
    else if (p.y > 0.34) { pc2 = vec2(0.0, 0.94); ph = vec2(0.20, 0.50); }
    else { pc2 = vec2(0.0, -0.72); ph = vec2(0.20, 0.88); }
    if (p.y > crownB) pc2.x = 0.0;
    vec2 e2 = abs(q - pc2) - ph;
    float bx = max(e2.x, e2.y), wall = 0.034;
    float body = max(post, crown);
    float inP = smoothstep(w, -w, bx), inF = smoothstep(w, -w, bx + wall);
    c *= 1.0 - 0.55 * inF;
    vec2 sd = sign(q - pc2);
    bool side = e2.x > e2.y;
    vec3 wl = side ? hot * (sd.x > 0.0 ? 0.30 : 0.02) * fall + uColor2 * (sd.x > 0.0 ? 0.015 : 0.05) * smoothstep(-0.5, 3.0, p.y)
                   : hot * (sd.y > 0.0 ? 0.34 : 0.01) * fall + uColor2 * (sd.y > 0.0 ? 0.0 : 0.13) * smoothstep(-1.5, 2.5, p.y);
    c = mix(c, wl, (inP - inF) * body);
    // bolts: a whole disc, a dark seat around it, a blade of light towards the strip
    vec2 b = vec2(abs(ax - (xi + xo) * 0.5) - 0.30, (fract(p.y * 1.6) - 0.5) / 1.6);
    float br = length(b), isB = post * step(p.y, crownB - 0.05);
    vec2 bn = b / max(br, 1e-4) * vec2(sign(ax - (xi + xo) * 0.5), 1.0);
    float lit = max(dot(bn, -normalize(vec2(ax, p.y))), 0.0), cold = max(bn.y, 0.0);
    c *= 1.0 - 0.7 * isB * smoothstep(0.062 + w, 0.046, br);
    c += isB * smoothstep(0.044 + w, 0.044 - w, br) * (hot * 0.045 * fall + uColor2 * 0.022
       + smoothstep(0.022 - w, 0.034, br) * (hot * 0.42 * fall * lit * lit * lit + uColor2 * 0.10 * cold * cold));
    // signal lamps: three a post, in turn with the beat
    float ly = (p.y - 0.62) / 0.30;
    float li = floor(ly + 0.5);
    vec2 lq = vec2(ax - (xi + xo) * 0.5, (ly - li) * 0.30);
    float isL = step(-0.5, li) * step(li, 2.5) * step(z, Z1 + 1.0);
    float on = 0.09 + 1.6 * step(abs(li - mod(floor(uBeatClock), 3.0)), 0.5) * (0.35 + 0.65 * gK);
    float r = length(lq);
    c += uColor3 * isL * on * (smoothstep(0.058 + w, 0.058 - w, r) * (0.55 + 0.45 * smoothstep(0.05, 0.0, r)) + 0.30 * exp(-r * 13.0) * smoothstep(0.15, 0.04, r)) * post;
    c += uColor2 * isL * 0.10 * smoothstep(0.012 + w, 0.012 - w, abs(r - 0.085)) * post;
    col = mix(col, c, max(post, crown));
  }
  return vec4(col * dim, cov);
}

void over(inout vec3 col, inout float depth, vec4 l, float t) {
  col = mix(col, l.rgb, l.a);
  depth = mix(min(depth, 12.0), t, l.a);   // blended, or the dithered steam would dot the edges
}

// height of the ray above the strip
float above(vec3 ro, vec3 rd, float t) { vec3 p = ro + rd * t; return p.y - stripY(p.xz); }

// the strip where the ray meets it: colour, and coverage across its width
vec4 stripAt(vec3 ro, vec3 rd, float t) {
  vec3 p = ro + rd * t;
  float w = t * gPx, e = 0.03;
  float sl = (stripY(p.xz + vec2(0.0, e)) - stripY(p.xz - vec2(0.0, e))) / (2.0 * e);
  // one pixel up the screen runs far along the strip: the edge's width counts it
  float dt = w / max(sl * rd.z - rd.y, 0.08);
  float dx = rd.x * dt - (swayX(p.z + e) - swayX(p.z - e)) / (2.0 * e) * rd.z * dt;
  float x = p.x - swayX(p.z), we = 0.8 * length(vec2(w, dx));
  float cov = smoothstep(W + we, W - we, abs(x));
  if (cov <= 0.0) return vec4(0.0);
  float h = tempAt(clamp(x / W, -1.0, 1.0), p.z, dt * rd.z / LB, 1.0);
  // the crust is grey and nearly out, with a breath of the heat below
  vec3 c = mix(ramp(h), uColor2 * 0.035 + ramp(h * 0.25) * 0.4 + gGlow * 0.006, gCrust);
  // relief: the face of a bump turned to the lens is brighter, its back darker
  c *= clamp(1.0 + 1.1 * sl, 0.45, 1.6);
  // black steel still mirrors the cold light a little
  c += uColor2 * 0.03 * max(gCrust, 1.0 - smoothstep(0.2, 0.7, h)) * clamp(1.0 - 2.0 * sl, 0.0, 2.0);
  return vec4(c, cov);
}

void main() {
  float asp = uResolution.x / uResolution.y;
  // portrait: step back until both housings and their lamps stay in the frame
  float fit = min(1.0, max(asp, 0.45) / 1.25);
  float zoom = FOCAL * pow(fit, 1.13);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  gPx = 1.0 / (uResolution.y * zoom);

  gK = smoothstep(0.03, 0.3, uEnergy);
  float hit = clamp(uBassHit, 0.0, 1.0) * gK;
  float b = mod(uBeatClock, WRAP), f = fract(b);
  float ease = 1.0 - (1.0 - f) * (1.0 - f) * (1.0 - f);
  gPos = floor(b) + mix(f, ease, gK);
  gAng = mod(gPos, 8.0);
  gGap = mix(0.05, 0.62, clamp(gap, 0.0, 1.0)) * (1.0 - 0.72 * hit);
  gHot = clamp(heat, 0.4, 1.7) * (0.56 + 0.30 * gK + 0.14 * uBass * gK + 0.42 * hit);
  gSway = wave * (0.018 + 0.16 * uMid * gK);
  gHump = 0.13 * gK;

  // the stand jumps when it bites
  vec3 ro = vec3(0.10 * fit * fit * sin(uTime * 0.11), CAM_Y + 0.06 * sin(uTime * 0.083) + 0.012 * hit, 0.0);
  vec3 rd = normalize(vec3(uv.x, uv.y - 0.03 - 0.17 * (1.0 - fit) + 0.006 * hit, zoom));

  // what the strip throws on the room: the ramp again, but the air keeps it red
  gGlow = ramp(gHot * 1.1);
  gGlow = mix(gGlow, uColor1 * dot(gGlow, vec3(0.45)), 0.72);
  vec3 hot = gGlow;
  float t, depth = 26.0;

  // the near upper roll covers a third of the frame: solved first, and what
  // it hides is not drawn
  float tf;
  vec4 front = roll(ro, rd, Z1, 1.0, 1.0, 1.0, tf);
  vec3 col = vec3(0.0);
  if (front.a < 0.999) {
  // ---- the hall: cold light coming down behind the second stand ----
  float el = rd.y / rd.z, az = rd.x / rd.z;
  col = uColor2 * 0.20 * exp(-az * az * 3.2) * smoothstep(-0.14, 0.34, el) * exp(-max(el - 0.34, 0.0) * 2.4);
  // the bays to either side: a rank of columns, each with a cold edge and a lamp
  {
    float cx = abs(az) * 8.0 - 3.6;
    float i = floor(cx / 1.9), w = 8.0 * gPx;
    float q = cx - (i + 0.5) * 1.9;
    float y = ro.y + el * 8.0;
    float bay = step(0.0, cx) * exp(-max(cx, 0.0) * 0.16);
    col += uColor2 * bay * 0.055 * smoothstep(-1.5, 3.5, y) * smoothstep(0.42 - w, 0.42 + w, abs(q));
    col += uColor2 * bay * 0.32 * smoothstep(0.03 + w, 0.03 - w, abs(q + 0.42)) * smoothstep(-1.5, 3.0, y);
    float lr = length(vec2(q, y - 1.5));
    col += uColor3 * bay * (smoothstep(0.075 + w, 0.075 - w, lr) + 0.10 * exp(-lr * 9.0)) * (0.25 + 0.75 * step(abs(mod(i - floor(gPos + 0.001), 4.0)), 0.5) * gK);
  }

  // the pit floor: oil, a dull mirror of the strip above it
  if (rd.y < -0.001) {
    t = (FLOOR_Y - ro.y) / rd.y;
    vec3 p = ro + rd * t;
    float d = abs(p.x) - W * 0.8;
    float gl = 0.6 * noiseP(p.xz * vec2(1.7, 0.8) + 50.0, 512.0) + 0.4 * noiseP(p.xz * vec2(5.0, 2.1) + 90.0, 512.0);
    vec3 fl = hot * 0.26 * exp(-max(d, 0.0) * 0.75) * smoothstep(0.25, 0.85, gl) * smoothstep(20.0, 6.0, t);
    // edges of the floor plates
    vec2 pl = abs(fract(p.xz * vec2(0.8, 0.8)) - 0.5) / 0.8;
    fl *= 1.0 - 0.7 * smoothstep(0.62 - 0.02 - 2.0 * t * gPx, 0.62, max(pl.x, pl.y));
    if (t < depth) { col = fl; depth = t; }
  }

  vec4 l;
  float air2 = 0.8;
  l = housing(ro, rd, Z2, air2, t);          over(col, depth, l, t);
  l = roll(ro, rd, Z2, -1.0, 2.0, air2, t);       over(col, depth, l, t);
  l = roll(ro, rd, Z2, 1.0, 2.0, air2, t);        over(col, depth, l, t);
  l = housing(ro, rd, Z1, 1.0, t);           over(col, depth, l, t);
  l = roll(ro, rd, Z1, -1.0, 1.0, 1.0, t);        over(col, depth, l, t);

  // ---- the strip ----
  float fz = -ro.y / min(rd.y, -1e-3);
  float amp = (0.035 + 0.02 * gK) * 1.6 + gSway * 0.72;
  // as wide as it can snake and as high as it can rise, or the swing would be cut
  if (rd.y < 0.02 && abs(ro.x + rd.x * fz) < W + 0.05 + 1.45 * gSway + (amp + gHump) * abs(rd.x / rd.y)) {
    float top = amp + gHump, bot = -amp;
    float ta = max((top - ro.y) / min(rd.y, -1e-3), 0.3);
    float tb = min((bot - ro.y) / min(rd.y, -1e-3), Z2 / rd.z);
    float pt = ta, pd = 1.0, ht = -1.0;
    for (int i = 0; i <= 14; i++) {
      // even steps in 1/t: even steps on the screen of a grazing plane
      float s = float(i) / 14.0;
      float tt = 1.0 / mix(1.0 / ta, 1.0 / max(tb, ta + 0.01), s);
      vec3 p = ro + rd * tt;
      float d = p.y - stripY(p.xz);
      if (d < 0.0) {
        float a = pt, c = tt, da = pd, dc = d;
        for (int j = 0; j < 4; j++) {
          float m = mix(a, c, da / (da - dc));
          vec3 q = ro + rd * m;
          float dm = q.y - stripY(q.xz);
          if (dm < 0.0) { c = m; dc = dm; } else { a = m; da = dm; }
        }
        ht = mix(a, c, da / (da - dc));
        break;
      }
      pt = tt; pd = d;
    }
    if (ht > 0.0) {
      // the bump in front of this point. Its skyline is where the ray grazes it:
      // the march steps over the last sliver of it, so it is solved here, with
      // the pixel just above it blended
      float k = min(floor(gPos - (Z1 - ro.z - rd.z * ht) / LB), floor(gPos));
      float tg = (Z1 - (gPos - k) * LB - ro.z) / rd.z, d0 = 1.0, d1 = 0.0, d2 = 0.0;
      float skyline = 0.0;
      if (gHump > 0.005 && tg > 0.3) {
        const float E = 0.03;
        float t0 = tg;
        for (int i = 0; i < 3; i++) {
          float da = above(ro, rd, tg - E), dc = above(ro, rd, tg + E);
          d0 = above(ro, rd, tg);
          d1 = (dc - da) / (2.0 * E); d2 = (da + dc - 2.0 * d0) / (E * E);
          if (i < 2) tg = clamp(tg - d1 / max(d2, 0.4), t0 - 0.2, t0 + 0.2);
        }
        if (d2 > 0.1 && abs(d1) < 0.05 && tg < ht - 0.01) {
          if (d0 <= 0.0) ht = tg - sqrt(-2.0 * d0 / d2);
          else skyline = smoothstep(1.6, 0.0, d0 / (tg * gPx));
        }
      }
      over(col, depth, stripAt(ro, rd, ht), ht);
      if (skyline > 0.0) { l = stripAt(ro, rd, tg); l.a *= skyline; over(col, depth, l, tg); }
    }
  }

  }
  over(col, depth, front, tf);

  // ---- steam: eight samples, jittered by a fixed pattern ----
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float tmax = min(depth, 12.0), tmin = 1.4;
  float ds = (tmax - tmin) / 8.0;
  vec3 fog = vec3(0.0);
  float drift = mod(uTime * 0.30, 256.0);
  for (int i = 0; i < 8; i++) {
    vec3 p = ro + rd * (tmin + (float(i) + jit) * ds);
    float n = noiseP(vec2(p.x * 0.9 + p.z * 0.75 + 60.0, p.y * 1.1 - p.z * 0.45 - drift + 300.0), 1024.0);
    float dens = smoothstep(0.30, 0.95, n);
    // lit from below by the strip, from behind by the hall
    float dx = max(abs(p.x) - W, 0.0);
    fog += (hot * (p.y > -0.1 ? 0.10 : 0.03) * exp(-max(p.y, 0.0) * 2.0 - dx * 2.2) * dens
          + uColor2 * 0.045 * dens * smoothstep(3.0, 9.0, p.z) * smoothstep(-0.3, 1.6, p.y) * exp(-abs(p.x) * 0.35)) * ds;
  }
  // the halo of the bite, integrated along the ray: 1 / (a + r * r)
  vec3 bc = vec3(clamp(ro.x + rd.x / rd.z * (Z1 - 0.8), -W, W), 0.06, Z1 - 0.8) - ro;
  float bt = dot(bc, rd), q = sqrt(0.035 + max(dot(bc, bc) - bt * bt, 0.0));
  fog += hot * 0.055 / q * (0.5 + atan((depth - bt) / q) / PI) * (0.6 + 0.8 * hit);
  col += fog * 0.5 * clamp(steam, 0.0, 2.0);

  // ---- scale thrown off: from the bite, and off the edges of the strip ----
  float loud = clamp(uHigh * gK, 0.0, 1.0);
  if (loud > 0.01) {
    vec2 s = rd.xy / rd.z;
    // folded on the axis: every spark flies outward and stays on its side, so
    // each half of the frame only looks at its own eight
    float sg = s.x < 0.0 ? -1.0 : 1.0;
    float spk = 0.0;
    for (int i = 0; i < 8; i++) {
      float fi = float(i);
      float cl = uBeatClock * (i < 5 ? 1.0 : 1.5) + fi * 0.381966 + sg * 0.11;
      float id = mod(floor(cl), 512.0), a = fract(cl);
      float h0 = hash21(vec2(fi * 7.0 + 30.0 + sg * 11.0, id));
      vec4 h = fract(h0 * vec4(1.0, 17.0, 71.0, 253.0));
      float gate = smoothstep(h.w * 0.7, h.w * 0.7 + 0.25, loud);
      if (gate <= 0.0) continue;
      vec3 o, v;
      if (i < 5) { o = vec3(sg * h.x * W, 0.06, Z1 - 0.35); v = vec3(sg * (0.2 + 2.6 * h.x), 0.9 + 1.7 * h.y, -1.6 - 2.6 * h.z); }
      else        { o = vec3(sg * W, 0.05, Z1 - 0.8 - 2.2 * h.w);     v = vec3(sg * (0.5 + 1.5 * h.y), 0.8 + 1.3 * h.z, -1.2); }
      float gr = 3.2;
      float a0 = max(a - 0.035, 0.0);
      vec3 p1 = o + v * a - vec3(0.0, gr * a * a, 0.0);
      vec3 p0 = o + v * a0 - vec3(0.0, gr * a0 * a0, 0.0);
      p1 -= ro; p0 -= ro;
      if (p1.z < 0.4) continue;
      vec2 q1 = p1.xy / p1.z, q0 = p0.xy / p0.z;
      vec2 ba = q1 - q0, pa = s - q0;
      float hh = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-7), 0.0, 1.0);
      float dd = length(pa - ba * hh);
      float wd = max(0.007 / p1.z, 0.9 * gPx) * (0.35 + 0.65 * hh);
      spk += gate * smoothstep(wd * 1.6, wd * 0.3, dd) * (0.3 + 0.7 * hh) * (1.0 - a) * (1.0 - a);
    }
    col += mix(uColor1, vec3(1.0), 0.65) * spk * 2.6;
  }

  col *= 1.0 - 0.35 * smoothstep(0.35, 0.95, length(uv * vec2(0.55, 1.0)));
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
