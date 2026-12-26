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

uniform float niches;
uniform float beam;
uniform float inmates;
uniform float orbitClock;

// Panottico: standing still inside an endless circular prison. Rings of cells
// all around, a black watchtower in the middle, one searchlight. Nothing is
// marched: the building is three concentric cylinders (gallery edge, cell
// fronts, cell backs), each one a ray-circle hit, joined by flat floors and by
// arched niches whose exit point is closed form. Every edge is a coverage in
// pixels, so bars and railings stay clean at any size.
// The searchlight rides the rim of the lantern room, on the side the camera can
// see. A shadow is the line from a point back to the lamp, met with the cylinder
// that holds the caster (railing, bars): one more ray-circle hit.
// Beat: a whole gallery lights and climbs one floor. Every 2 beats the lamp
// snaps to another cell. Every 16 the rings counter-rotate by whole cells.

const float TAU = 6.2831853;
const float R1 = 10.0;     // edge of the galleries: slab and railing
const float R2 = 11.15;    // cell fronts
const float R3 = 12.5;     // cell backs
const float RT = 1.32;     // tower
const float RL = 1.70;     // its lantern room
const float CAM = 7.7;     // how far the camera stands from the axis
const float FH = 2.3;      // one storey
const float SLAB = 0.26;
const float SPRING = 1.24; // where the arch starts to curve
const float YL = 3.3;      // the lamp
const vec3 LAMP = vec3(1.80, YL - 0.05, -0.62);   // its centre, just off the lantern's rim
const float LR = 0.33;     // its housing
const float LW = 0.21;     // half width of the beam as it leaves the glass

float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}

// coverage of the half plane d < 0 for a pixel w wide
float cov(float d, float w) { return clamp(0.5 - d / w, 0.0, 1.0); }

// coverage of bars of half width h every `per`; under a pixel it is their mean
float bars(float x, float per, float h, float w) {
  float d = abs(mod(x + 0.5 * per, per) - 0.5 * per);
  float c = clamp((min(d + 0.5 * w, h) - max(d - 0.5 * w, -h)) / w, 0.0, 1.0);
  return mix(c, 2.0 * h / per, smoothstep(0.5 * per, per, w));
}

// railing: x along the gallery, v above the storey's base
float railing(float x, float v, float cw, float w) {
  float top = cov(abs(v - 1.06) - 0.035, w);
  float low = cov(abs(v - 0.42) - 0.018, w);
  float in_ = cov(v - 1.06, w);
  float b = bars(x, cw / 12.0, 0.017, w) * in_;
  float post = bars(x + 0.5 * cw, cw, 0.045, w) * in_;
  return max(max(top, low), max(b, post));
}

float archD(vec2 q, float hw) {
  return q.y < SPRING ? abs(q.x) - hw : length(vec2(q.x, q.y - SPRING)) - hw;
}

float grate(vec2 q, float w) {
  return max(bars(q.x, 0.21, 0.02, w), cov(abs(q.y - 1.02) - 0.03, w));
}

// a cylinder around the axis, seen from inside
float hitOut(float a, float b, float R) {
  return (-b + sqrt(max(b * b - a * (CAM * CAM - R * R), 0.0))) / a;
}

mat3 gCam;
float gF, gCw, gCa, gNc, gK, gOrb, gRot, gPh, gStep, gBar, gTan, gLamp;
vec3 gA;                   // the beam's axis
float gDeep;               // how fast the bottom of the well goes dark
float gLen, gWash;          // its length, and how much spills around it
vec3 gGal, gWhite, gHaze;

// the ring that is lit: 1 on the beat, the one it just left dies behind it
float gallery(float n) {
  float dn = mod(n + 2.0 - gStep, 8.0);
  float now = step(dn, 0.5) * (0.42 + 0.35 * exp(-3.0 * gPh) + 0.75 * uBassHit);
  float old = step(6.5, dn) * 0.42 * exp(-5.0 * gPh);
  return (now + old) * gK;
}

// where the lamp looks during a given 2-beat step: a point picked on the
// screen, so it is always in frame, then snapped to the cell behind it
vec2 target(float s) {
  float asp = uResolution.x / uResolution.y;
  float hx = min(0.5 * asp, 1.0);
  vec2 h = vec2(hash21(vec2(s, 3.7)), hash21(vec2(s, 19.1)));
  // alternate high and low, so that every snap is a real sweep
  h.y = 0.5 * h.y + 0.5 * mod(s, 2.0);
  vec2 q = vec2(mix(-0.05, 0.72, h.x) * hx, mix(-0.24, 0.30, h.y));
  vec3 rd = gCam * normalize(vec3(q, gF));
  float t = hitOut(dot(rd.xz, rd.xz), -CAM * rd.z, R1);
  vec3 p = vec3(0.0, 0.0, -CAM) + rd * t;
  // the camera orbits: hold the cell, then slide to the next one
  float c = (atan(p.x, p.z) + gOrb) / gCa;
  c = floor(c) + smoothstep(0.38, 0.62, fract(c)) - 0.5;
  float fl = p.y / FH;
  fl = floor(fl) + smoothstep(0.38, 0.62, fract(fl));      // same for the storey: the lens sways
  return vec2(c * gCa - gOrb, (fl - 0.5) * FH);
}

// searchlight on a point (no shadows)
float spot(vec3 p) {
  vec3 v = p - LAMP;
  float ax = dot(v, gA);
  float d = length(v - gA * ax) / (LW + max(ax, 0.0) * gTan);
  return (1.0 - smoothstep(0.80, 1.0, d)) * (0.62 + 0.38 * (1.0 - d * d)) + gWash * exp(-1.1 * d * d);
}

// where the light that reaches p crossed the cylinder of radius R (p is outside it)
vec3 crossed(vec3 p, float R) {
  vec3 d = LAMP - p;
  float a = dot(d.xz, d.xz), b = dot(p.xz, d.xz), c = max(dot(p.xz, p.xz) - R * R, 0.0);
  return p + d * (-b - sqrt(max(b * b - a * c, 0.0))) / a;
}

// how much of it got past the slabs and the railing of the storey at y0
float past(vec3 p, float y0, float rot, float w) {
  vec3 h = crossed(p, R1);
  float v = h.y - y0;
  return (1.0 - railing((atan(h.x, h.z) + rot) / gCa * gCw - 0.5 * gCw, v, gCw, w))
       * smoothstep(SLAB - 0.02, SLAB + 0.04, v) * (1.0 - smoothstep(FH - 0.06, FH, v));
}

float limb(vec2 p, vec2 a, vec2 b, float ra, float rb) {
  vec2 q = p - a, e = b - a;
  float h = clamp(dot(q, e) / dot(e, e), 0.0, 1.0);
  return length(q - e * h) - mix(ra, rb, h);
}

// somebody standing, feet at the origin: every one holds himself differently
float person(vec2 p, float k) {
  float pose = fract(k * 7.0), side = fract(k * 29.0) < 0.5 ? -1.0 : 1.0;
  p.x *= side;
  p.x -= (fract(k * 43.0) - 0.3) * 0.13 * smoothstep(0.1, 1.2, p.y);          // weight on one leg
  float bow = smoothstep(0.62, 0.72, pose);                                   // head down
  vec2 hp = p - vec2(0.035 + 0.04 * bow, 1.335 - 0.075 * bow);
  float d = length(hp * vec2(1.22, 1.0)) - 0.108;
  d = min(d, limb(p, vec2(0.0, 1.08), vec2(0.02, 1.24), 0.065, 0.05));
  p.y += 0.05 * p.x;                                                          // one shoulder lower
  float ax = abs(p.x);
  vec2 q = vec2(ax, p.y);
  d = min(d, limb(q, vec2(0.0, 1.13), vec2(0.165, 1.06), 0.07, 0.062));       // shoulders
  d = min(d, max(ax - mix(0.125, 0.20, smoothstep(0.62, 1.08, p.y)), abs(p.y - 0.86) - 0.23));
  d = min(d, limb(q, vec2(0.068, 0.68), vec2(0.082 + 0.05 * step(p.x, 0.0), 0.05), 0.078, 0.048));
  // arms: hanging, or one or both hands up on the bars
  bool grip = pose < 0.34 || (pose < 0.62 && p.x > 0.0);
  vec2 el = grip ? vec2(0.345, 0.99) : vec2(0.245, 0.84);
  vec2 ha = grip ? vec2(0.315, 1.27) : vec2(0.225, 0.62);
  d = min(d, limb(q, vec2(0.195, 1.06), el, 0.052, 0.040));
  return min(d, limb(q, el, ha, 0.038, 0.034));
}

// the wall of cells and the air in front of it
vec3 wallOf(vec3 ro, vec3 rd, float a, float b, float pw, float mist, float ry, float gnow) {
  float t1 = hitOut(a, b, R1), t2 = hitOut(a, b, R2), t3 = hitOut(a, b, R3);
  vec3 p1 = ro + rd * t1, p2 = ro + rd * t2, p3 = ro + rd * t3;
  float cosi = max((p1.x * rd.x + p1.z * rd.z) / R1, 0.4);
  float wx = 1.2 * pw * t1 / cosi, wy = 1.2 * pw * t1;

  float n = floor((p1.y - 0.5 * SLAB) / FH);       // storey, split in mid slab
  float y0 = n * FH;
  float v1 = p1.y - y0, v2 = p2.y - y0, v3 = p3.y - y0;
  float rot = gOrb + gRot * (mod(n, 2.0) < 0.5 ? 1.0 : -1.0);
  float ph1 = atan(p1.x, p1.z), ph2 = atan(p2.x, p2.z), ph3 = atan(p3.x, p3.z);
  float c2 = (ph2 + rot) / gCa;
  float id = floor(c2);
  float x2 = (c2 - id - 0.5) * gCw;
  float x1 = ((ph1 + rot) / gCa - id - 0.5) * gCw;
  float x3 = ((ph3 + rot) / gCa - id - 0.5) * gCw;
  id = mod(id, gNc);
  float hw = min(0.31 * gCw, 0.72);

  float gal = gallery(n);
  float galDn = gallery(n - 1.0);

  // damp concrete: blotches, pores, streaks running down from the slab
  vec2 cq = vec2(x2 + id * 5.3, p2.y + 40.0);
  float fine = 1.0 - smoothstep(0.03, 0.12, wx);
  float stain = noise(cq * vec2(0.9, 0.7));
  float drip = noise(cq * vec2(5.5, 0.45));
  float conc = 0.45 + 0.55 * stain + 0.35 * (noise(cq * 7.0) - 0.5) * fine;
  conc *= 0.62 + 0.38 * smoothstep(0.15, 0.75, drip + 0.35 * (1.0 - v2 / FH));

  // light from the open sky at the top of the well, dying downwards
  vec3 sky = gHaze * mix(1.25, 0.55 + 0.45 * smoothstep(-6.0, 12.0, p1.y), smoothstep(0.05, 0.22, gDeep));

  // -- cell fronts
  float up = FH - v2;
  float strip = 0.21 / (0.16 + up * up);           // tube under the slab, seen from the wall
  float ad = archD(vec2(x2, v2), hw);
  float frame = cov(abs(ad - 0.075) - 0.05, wx);
  float joint = cov(abs(abs(x2) - 0.5 * gCw) - 0.02, wx);
  float sp2 = spot(p2);
  if (sp2 > 1e-3) sp2 *= past(p2, y0, rot, 0.03 + wx);
  float ao = 0.35 + 0.65 * smoothstep(0.0, 0.9, up) * (0.5 + 0.5 * smoothstep(SLAB, SLAB + 0.5, v2));
  float relief = (1.0 + 0.7 * frame) * (1.0 - 0.75 * joint);
  vec3 wall = conc * relief * (sky * 0.5 * ao + gGal * gal * strip * 2.1 + gWhite * gLamp * sp2 * 2.8);

  // -- the niche behind the arch: follow the ray to jamb, vault, floor or back
  // (on the edge pixel the start is pulled back inside the arch)
  vec2 o = vec2(x2, v2), d = vec2(x3 - x2, v3 - v2);
  if (v2 > SPRING) o = vec2(0.0, SPRING) + (o - vec2(0.0, SPRING)) * min(1.0, (hw - 0.004) / max(length(o - vec2(0.0, SPRING)), 1e-3));
  else o.x = clamp(x2, 0.004 - hw, hw - 0.004);
  float sb = (sign(d.x) * hw - o.x) / (abs(d.x) < 1e-4 ? 1e-4 : d.x);
  if (o.y + d.y * sb > SPRING) {
    vec2 oc = o - vec2(0.0, SPRING);
    float A = max(dot(d, d), 1e-5), B = dot(oc, d), C = dot(oc, oc) - hw * hw;
    sb = (-B + sqrt(max(B * B - A * C, 0.0))) / A;
  }
  if (d.y < 0.0) sb = min(sb, (SLAB - o.y) / d.y);
  float s = clamp(sb, 0.0, 1.0);
  vec2 q = o + d * s;
  float back = smoothstep(0.97, 1.0, sb);
  vec3 lp = vec3(q.x, q.y - (SPRING + 0.35), (s - 0.42) * (R3 - R2));   // from the bulb
  float bulb = 0.30 / (0.16 + dot(lp, lp)) * (0.72 + 0.28 * back);

  // who is awake: re-dealt every bar, one cell always is
  float hc = hash21(vec2(id + 0.5, n + 31.0) + gBar * vec2(7.0, 13.0));
  float always = step(abs(mod(id, 7.0) - 3.0), 0.1) * step(abs(n - 2.0), 0.1);
  float lit = max(step(hc, clamp(inmates, 0.0, 1.0) * 0.8 * gK), always);
  float hs = hash21(vec2(id, n + 57.0));
  // hats: a few tubes misfire, never the same ones for long
  float tick = mod(floor(uTime * 14.0), 512.0);
  float sick = step(0.86, hash21(vec2(id + 3.0, n + 11.0 + floor(gStep * 0.5) * 5.0)));
  float fl = 1.0 - sick * step(0.45, hash21(vec2(tick, id + n * 9.0))) * smoothstep(0.12, 0.5, uHigh);
  fl += sick * (1.0 - lit) * step(0.72, hash21(vec2(tick + 7.0, id - n * 5.0))) * smoothstep(0.2, 0.6, uHigh);
  float cellL = (lit * fl + max(fl - 1.0, 0.0)) * (0.55 + 0.45 * hs) * (0.55 + 0.95 * uMid);
  cellL = max(cellL, always * 0.55 * min(fl, 1.0));
  vec3 cellC = mix(hs > 0.84 ? uColor3 : uColor2, vec3(1.0), 0.16);

  // lamp light that got through the bars
  vec3 pn = mix(p2, p3, s);
  float inl = ad < wx ? spot(pn) : 0.0;
  if (inl > 1e-3) {
    vec3 h2 = crossed(pn, R2);
    vec2 hq = vec2(((atan(h2.x, h2.z) + rot) / gCa - floor(c2) - 0.5) * gCw, h2.y - y0);
    inl *= cov(archD(hq, hw), 0.05) * (1.0 - grate(hq, 0.03 + wx)) * past(pn, y0, rot, 0.05 + wx);
  }
  vec3 niche = (0.55 + 0.45 * conc) * (cellC * cellL * (bulb * bulb * 0.62 + bulb * 0.85 + 0.04)
             + gWhite * gLamp * inl * 1.5
             + sky * 0.10 * (1.0 - 0.7 * s) + gGal * gal * 0.10 * (1.0 - s));
  // somebody stands there, looking at the tower
  float who = step(0.42, hash21(vec2(id + 9.0, n + 71.0)));
  vec2 f = o + d * 0.5;
  f -= vec2((hs - 0.5) * 0.8 * hw + 0.03 * sin(uTime * (0.4 + 0.5 * hs) + hs * 40.0), SLAB);
  float man = ad < wx && who > 0.5 ? cov(person(f / (0.90 + 0.18 * fract(hs * 17.0)), hs), wx) * step(0.48, s) : 0.0;
  niche *= 1.0 - 0.94 * man;

  float gr = grate(vec2(x2, v2), wx);
  vec3 iron = sky * 0.12 + gGal * gal * strip * 0.35 + gWhite * gLamp * sp2 * 0.45 + cellC * cellL * 0.05;
  niche = mix(niche, iron, gr);
  vec3 col = mix(wall, niche, cov(ad, wx));

  // -- gallery floor and ceiling
  float kf = clamp((SLAB - v1) / min(v2 - v1, -1e-4), 0.0, 1.0);
  float kc = clamp((FH - v1) / max(v2 - v1, 1e-4), 0.0, 1.0);
  vec3 pf = mix(p1, p2, kf), pc = mix(p1, p2, kc);
  float sf = v2 < SLAB + wy && y0 < YL ? spot(pf) : 0.0;
  if (sf > 1e-3) sf *= past(pf + vec3(0.0, 0.05, 0.0), y0, rot, 0.04 + wx);
  vec3 flo = conc * (sky * 0.45 * (1.0 - 0.7 * kf) + gGal * gal * 0.16
           + gWhite * gLamp * sf * 0.7);
  float rc = mix(R1, R2, kc);
  vec3 cei = conc * (sky * 0.10 + gGal * gal * 0.30 / (0.10 + 1.6 * (rc - R1 - 0.08) * (rc - R1 - 0.08) + 0.12)
           + gWhite * gLamp * spot(pc) * 0.7 * step(YL, y0));
  col = mix(col, flo, cov(v2 - SLAB, wy));
  col = mix(col, cei, cov(FH - v2, wy));

  // -- what stands on the edge: tube, railing, slab
  float sp1 = spot(p1);
  float tubeX = cov(abs(x1 - gCw * floor(x1 / gCw + 0.5)) - 0.43 * gCw, wx);
  float tube = cov(abs(v1 - (FH - 0.085)) - 0.035, wy) * tubeX;
  col = mix(col, gGal * (0.035 + 2.6 * gal) + vec3(1.5) * gal * gal, tube);
  float rl = railing(x1, v1, gCw, wx) * step(SLAB, v1 + 0.02);
  float topr = cov(abs(v1 - 1.06) - 0.035, wy);
  vec3 steel = sky * (0.22 + 0.55 * topr) + gGal * gal * (0.10 + 0.25 * topr) + gWhite * gLamp * sp1 * (0.5 + 0.6 * topr);
  col = mix(col, steel, rl);
  float sd = abs(p1.y - (floor((p1.y - 0.5 * SLAB) / FH + 0.5) * FH + 0.5 * SLAB)) - 0.5 * SLAB;
  float lip = smoothstep(0.5 * SLAB, SLAB, mod(p1.y, FH)) * step(mod(p1.y, FH), SLAB);
  vec3 slab = (0.6 + 0.5 * mix(0.5, stain, smoothstep(0.5, 0.36, abs(x2) / gCw))) * (sky * (0.62 + 0.5 * lip) + gWhite * gLamp * sp1 * 2.0 + gGal * (galDn + gal) * 0.10);
  col = mix(col, slab, cov(sd, wy));

  // -- haze between here and there: the well has no top and no bottom
  float ext = exp(-0.016 * mist * t1) * exp(-0.105 * mist * max(p1.y - 4.0, 0.0)) * exp(-gDeep * max(-3.0 - p1.y, 0.0));
  vec3 air = gHaze * (0.10 + 0.25 * mist * smoothstep(-5.0, 14.0, p1.y));
  // the lit ring fills the air at its own height
  air += gGal * gnow * mist * 0.085 * exp(-0.12 * (p1.y - ry) * (p1.y - ry));
  return col * ext + air * (1.0 - exp(-0.075 * t1));
}

// the tower's skin: cast joints every storey, a cold rim, the lit ring sliding up it
vec3 concrete(float nx, float world, float y, float wt, float wy, float ry, float gnow) {
  float nz = sqrt(1.0 - nx * nx);
  float rim = pow(abs(nx), 12.0);
  float e = smoothstep(0.08, 0.2, nz);
  float jy = bars(y, FH * 0.5, 0.012, wy);
  float jx = bars(world, TAU / 24.0, 0.006, wt / RT / max(nz, 0.2)) * e;
  float base = 0.7 + 0.3 * noise(vec2(world * 6.0, y * 0.7 + 40.0));
  float dy = y - ry;
  return gHaze * base * (0.07 + 0.5 * rim * smoothstep(-4.0, 9.0, y)) * (1.0 - 0.5 * max(jx, jy))
       + gGal * gnow * base * (0.022 + 0.40 * rim) * exp(-0.30 * dy * dy);
}

vec3 shaft(float nx, float y, float wt, float wy, float mist, float ry, float gnow) {
  float world = asin(nx) - gOrb, nz = sqrt(1.0 - nx * nx);
  vec3 tc = concrete(nx, world, y, wt, wy, ry, gnow);
  // loopholes: one band every two storeys, gone before the silhouette squeezes them
  float band = mod(y + 0.5 * FH, 2.0 * FH) - FH;
  float slit = bars(world, TAU / 18.0, 0.022, wt / RT / max(nz, 0.1)) * cov(abs(band) - 0.34, wy) * smoothstep(0.18, 0.42, nz);
  tc = mix(tc, mix(uColor1, vec3(1.0), 0.25) * (0.30 + 0.35 * uMid * gK + step(6.5, gStep) * gK * (0.5 * exp(-3.0 * gPh) + 1.3 * uBassHit)), slit);
  float te = exp(-0.105 * mist * max(y - 5.0, 0.0));
  return tc * te + gHaze * 0.22 * mist * (1.0 - te);
}

vec3 render(vec2 uv, float px) {
  vec3 ro = vec3(0.0, 0.0, -CAM);
  vec3 rd = gCam * normalize(vec3(uv, gF));
  float a = dot(rd.xz, rd.xz);
  float b = -CAM * rd.z;
  float pw = px / gF * dot(vec3(uv, gF), vec3(uv, gF)) / (gF * length(vec3(uv, gF)));   // pixel angle, kept a little wide at the edges
  float mist = 0.75 + 0.6 * uMid;
  float ry = (gStep - 2.0 + 0.8) * FH;             // height of the lit ring
  float gnow = gallery(gStep - 2.0);

  // ---- the tower ----
  float sq = sqrt(a);
  float side = -(ro.z * rd.x) / sq;                      // signed distance from the axis
  float wt = pw * CAM * 1.3;
  float tl = (-b - sqrt(max(b * b - a * (CAM * CAM - RL * RL), 0.0))) / a;
  float ts = (-b - sqrt(max(b * b - a * (CAM * CAM - RT * RT), 0.0))) / a;
  float yl = rd.y * tl, ys = rd.y * ts;
  float YB = YL - 0.62;
  // on a cylinder the height runs away towards the silhouette: widen the pixel with it
  float as = abs(side), sl = rd.y / sq * as;
  float wl = wt * sqrt(1.0 + sl * sl / max(RL * RL - as * as, RL * wt));
  float ws = wt * sqrt(1.0 + sl * sl / max(RT * RT - as * as, RT * wt));
  float cS = cov(as - RT, wt);
  float cL = cov(as - RL, wt) * cov(abs(yl - YL) - 0.62, wl);
  // the lantern room overhangs: its underside, seen from below. Its near edge is
  // the lantern's own, so it runs a pixel under it and nothing leaks between
  float ey = max(rd.y, 1e-3);
  float tu = YB / ey;
  vec2 pu = vec2(rd.x * tu, ro.z + rd.z * tu);
  float lu = length(pu);
  float al = dot(pu, rd.xz) / (max(lu, 1e-3) * sq);
  float wu = pw * tu * sqrt(1.0 + al * al * (1.0 / (ey * ey) - 1.0));
  float cU = cov(lu - RL - wu * smoothstep(0.0, 0.5, -al), wu) * (1.0 - cS * cov(ys - YB, ws));
  float tow = 1.0 - (1.0 - cS) * (1.0 - cU) * (1.0 - cL);
  vec3 col = tow < 0.999 ? wallOf(ro, rd, a, b, pw, mist, ry, gnow) : vec3(0.0);
  float tWall = hitOut(a, b, R1);
  if (cS > 0.0) col = mix(col, shaft(clamp(side / RT, -1.0, 1.0), ys, wt, ws, mist, ry, gnow), cS);
  if (cU > 0.0) col = mix(col, gHaze * 0.03 + gGal * gnow * 0.10 * exp(-0.12 * (ry - YL) * (ry - YL)) * smoothstep(RT, RL, lu), cU);
  if (cL > 0.0) {
    // the lantern: a belt of dark glass, mullions, lit by the lamp on its rim
    float nx = clamp(side / RL, -1.0, 1.0), nz = sqrt(1.0 - nx * nx);
    float ang = asin(nx), wa = wt / RL / max(nz, 0.15);
    float e = smoothstep(1.0, 5.0, (RL - as) / wt);      // no detail on the last pixels
    vec3 lc = concrete(nx, ang - gOrb, yl, wt, wl, ry, gnow);
    float glass = cov(abs(yl - YL) - 0.30, wl) * (1.0 - bars(ang - gOrb, TAU / 20.0, 0.022, wa) * e);
    lc += gHaze * cov(abs(abs(yl - YL) - 0.58) - 0.04, wl) * 0.55;
    float la = ang - 1.22;
    float glow = 0.014 + 0.035 * uMid * gK + 0.42 * exp(-9.0 * la * la);
    lc = mix(lc, gWhite * glow * gLamp * (0.75 + 0.25 * cos((yl - YL) * 5.0)), glass);
    col = mix(col, lc, cL);
  }

  // ---- the beam: chord of the view ray through a thin cone ----
  vec3 r0 = ro - LAMP;
  float bb = dot(rd, gA), dd = dot(rd, r0), ee = dot(gA, r0);
  float den = max(1.0 - bb * bb, 0.02);
  float tc = (bb * ee - dd) / den;
  float sc = (ee - bb * dd) / den;
  float scc = clamp(sc, 0.0, gLen);
  float w = LW + scc * gTan;
  float dm = length(r0 + rd * tc - gA * sc);
  float h = sqrt(max(w * w - dm * dm, 0.0)) / sqrt(den);
  // behind the wall's edge or behind the tower's: weighed, not switched
  float tT = cL > 0.5 ? tl : ts;
  float n0 = max(tc - h, 0.0);
  float seg = mix(max(min(tc + h, tWall) - n0, 0.0), max(min(tc + h, tT) - n0, 0.0), tow);
  float front = mix(smoothstep(-2.5, 1.5, tWall - tc), smoothstep(-0.6, 0.6, tT - tc), tow);
  float on = smoothstep(0.0, 0.35, sc);
  float dust = 0.6 + 0.8 * noise(vec2(sc * 1.1 - uTime * 0.5, dm * 2.0 + uTime * 0.13));
  float core = seg / (0.55 + 0.30 * scc * scc) * on;
  float halo = exp(-dm * dm / (w * w * 5.0 + 0.05)) * on * front * (1.0 - smoothstep(gLen - 1.0, gLen + 3.0, sc));
  col += gWhite * gLamp * mist * (core * dust * 0.92 + halo * 0.05);

  // ---- the lamp itself: an iron ball with a glass cap, on the lantern's rim ----
  float tb = -dot(r0, rd);
  float db = length(r0 + rd * tb);
  float wb = pw * tb;
  float ball = cov(db - LR, wb);
  if (ball > 0.0) {
    vec3 nb = (r0 + rd * (tb - sqrt(max(LR * LR - db * db, 0.0)))) / LR;
    float k = dot(nb, gA), wk = 2.0 * wb / LR;
    float rimb = pow(clamp(db / LR, 0.0, 1.0), 6.0);
    vec3 bc = gHaze * (0.10 + 0.55 * rimb + 0.35 * max(nb.y, 0.0)) * (1.0 - 0.7 * bars(k, 0.16, 0.022, wk) * step(k, 0.2));
    bc += gGal * gnow * 0.25 * rimb * exp(-0.12 * (ry - YL) * (ry - YL));
    bc = mix(bc, gHaze * (0.5 + 0.6 * max(-nb.z, 0.0)), cov(abs(nb.y + 0.05) - 0.09, wk));   // the yoke it swivels in
    bc = mix(bc, gHaze * 1.3, cov(abs(k - 0.30) - 0.06, wk));
    bc = mix(bc, gWhite * gLamp * 3.0, cov(0.36 - k, wk));
    col = mix(col, bc, ball);
  }
  // glare where the light leaves the glass
  float gl = 1.0 - dot(rd, normalize(LAMP + gA * LR - ro));
  col += gWhite * gLamp * 0.0016 / (gl + 0.0022) * exp(-10.0 * gl) * mix(1.0 - 0.6 * tow, 0.12, ball);
  return col;
}

void main() {
  float asp = uResolution.x / uResolution.y;
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  float px = 1.0 / uResolution.y;

  gNc = floor(clamp(niches, 20.0, 40.0) + 0.5);
  gCa = TAU / gNc;
  gCw = gCa * R2;
  gK = smoothstep(0.03, 0.3, uEnergy);
  gOrb = mod(orbitClock * 0.03, TAU);
  gPh = fract(uBeatClock);
  gStep = mod(floor(uBeatClock), 8.0);
  gBar = mod(floor(uBeatClock / 4.0), 61.0);
  // the combination lock: whole cells, eased, over the last 3 beats of 16
  gRot = 2.0 * (mod(floor(uBeatClock / 16.0), gNc) + smoothstep(13.0, 16.0, mod(uBeatClock, 16.0))) * gCa;

  // tower on the left third; a tall frame widens the lens and lets it slide out
  gDeep = mix(0.05, 0.22, smoothstep(0.6, 1.3, asp));
  gF = mix(0.62, 1.12, smoothstep(0.5, 1.6, asp));
  float tx = asp < 1.0 ? 0.62 * 0.5 * asp : min(0.27 * asp, 0.62);
  float yaw = atan(tx, gF) + 0.02 * sin(uTime * 0.13);
  float pit = 0.20 + 0.02 * sin(uTime * 0.17);
  float rol = -0.035 + 0.012 * sin(uTime * 0.11);
  vec3 fw = vec3(sin(yaw) * cos(pit), sin(pit), cos(yaw) * cos(pit));
  vec3 rt = normalize(vec3(fw.z, 0.0, -fw.x));
  vec3 up = cross(fw, rt);
  gCam = mat3(rt * cos(rol) + up * sin(rol), up * cos(rol) - rt * sin(rol), fw);

  gWhite = mix(vec3(1.0), uColor1, 0.05);
  gGal = mix(uColor1, vec3(1.0), 0.01);
  gHaze = mix(vec3(0.62, 0.68, 0.74), uColor2, 0.14) * 0.27;

  // the lamp: snaps every 2 beats, overshoots, settles
  float s2 = mod(floor(uBeatClock * 0.5), 256.0);
  float x = fract(uBeatClock * 0.5);
  float el = 1.0 - exp(-9.0 * x) * cos(15.0 * x);
  vec2 aim = mix(target(mod(s2 + 255.0, 256.0)), target(s2), el);
  gA = vec3(sin(aim.x) * R1, aim.y, cos(aim.x) * R1) - LAMP;
  gLen = length(gA);
  gA /= gLen;
  gTan = 0.125 * clamp(beam, 0.3, 2.0) * (1.0 + 0.32 * uBassHit * gK);
  gLamp = 0.85 + 0.85 * uBassHit * gK;
  gWash = 0.05 + 0.16 * uBassHit * gK;              // the kick lights the bays around it too

  vec3 col = render(uv, px);
  col = col / (1.0 + 0.20 * max(col.r, max(col.g, col.b)));
  col *= 1.0 - 0.28 * smoothstep(0.35, 1.0, length(uv / vec2(max(asp, 1.0), 1.0)));
  // dither: the haze is a slow gradient near black
  col += (hash21(gl_FragCoord.xy + mod(uTime, 8.0) * 61.0) - 0.5) / 255.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
