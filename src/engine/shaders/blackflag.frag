precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uBeatClock;
uniform float uBassHit;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;

varying vec2 vUv;

uniform float wind;
uniform float tears;
uniform float backlight;
uniform float folds;

// Bandiera: one huge torn black flag in a warehouse wind, lit from the side so
// that only the crests of the folds and the frayed edge show. The cloth is an
// almost flat sheet, a height field z(x, y, t) met by a short march inside its
// slab. Travelling waves run from the pole to the free edge, locked to the beat
// clock; every beat a steep fold leaves the pole and cracks at the free edge on
// the next one, where a corner flips over and shows the coloured lining. With no
// music the waves die and the cloth hangs in heavy vertical folds.

const float TAU = 6.2831853;
const float H = 0.365;           // half height of the cloth

// set once per pixel in main()
float gW, gL, gP, gK, gAir, gWind, gTears, gT, gPhase, gHit, gScale, gEdge;
float gWide;                     // 1 on an ultrawide wall: longer, brighter threads hold the free edge
float gRing;                     // size of the rings: the cloth starts where they hold it
float gThr;                      // how bright the loose thread under the pixel is
vec2 gDiag, gCorner, gFold;     // the corner that flips and the normal of its fold
float gFlip;
bool gLine;                     // the crest lines are wanted (last call only)
vec2 gLip;                       // away from the nearest tear

// the top of a slider goes on moving the cloth, but never past what the sheet can bear
float knee(float v, float k) { return clamp(v, 0.0, 1.0) + k * clamp(v - 1.0, 0.0, 1.0); }

float hash11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise1(float x) {
  float i = floor(x), f = x - i;
  return mix(hash11(i), hash11(i + 1.0), f * f * (3.0 - 2.0 * f));
}
float noise2(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1, 0)), f.x),
             mix(hash21(i + vec2(0, 1)), hash21(i + vec2(1, 1)), f.x), f.y);
}

// A cloth wave: crisp crest, round trough. Returns value and derivative.
vec2 crest(float a, float e) {
  float s = sin(a * 0.5), c = cos(a * 0.5);
  float r = sqrt(s * s + e);
  return vec2(1.0 - 1.75 * r, -0.875 * s * c / r);
}

void addWave(inout vec3 z, float amp, float dampx, float ph, vec2 g, float e) {
  vec2 w = crest(ph, e);
  if (gLine) {      // a line on the crest, not a halo; only on folds that lie across the lamp
    float s = sin(ph * 0.5);
    gEdge += amp * exp(-s * s * 160.0) * smoothstep(0.35, 0.85, abs(dot(g, vec2(0.78, -0.63))) / length(g));
  }
  z += vec3(amp * w.x, amp * w.y * g + vec2(dampx * w.x, 0.0));
}

// height and gradient of the sheet; X = distance from the pole
vec3 sheet(vec2 p) {
  float s = (p.x - gP) / gL, iL = 1.0 / gL;
  float a = s * (2.5 - 1.5 * s), da = (2.5 - 3.0 * s) * iL;   // pinned at the pole
  float wa = 2.9 * p.y + 2.4 * s + 0.21 * uTime;
  float w = sin(wa);
  vec2 dw = cos(wa) * vec2(2.4 * iL, 2.9);
  vec3 z = vec3(0.0);
  gEdge = 0.0;

  float A = gScale * gWind * gK;
  float ph;
  if (A > 1e-4) {      // still air: none of these folds to pay for
    ph = TAU * (1.35 * gW * s + 0.42 * p.y) + 0.9 * w - 7.0 * gT;
    addWave(z, 0.074 * A * a, 0.074 * A * da, ph, TAU * vec2(1.35 * gW * iL, 0.42) + 0.9 * dw, 0.012);
    ph = TAU * (2.3 * gW * s - 0.55 * p.y) - 1.3 * w - 13.0 * gT + 1.7;
    addWave(z, 0.052 * A * a, 0.052 * A * da, ph, TAU * vec2(2.3 * gW * iL, -0.55) - 1.3 * dw, 0.010);
    ph = TAU * (3.9 * gW * s + 0.9 * p.y) + 1.9 * w - 22.0 * gT + 4.1;
    addWave(z, 0.020 * A * a, 0.020 * A * da, ph, TAU * vec2(3.9 * gW * iL, 0.9) + 1.9 * dw, 0.02);
    // mids: diagonal folds, the slant changes with the bar
    float M = 0.080 * A * (0.04 + 1.05 * uMid) * knee(folds, 0.25);
    ph = TAU * (gDiag.x * gW * s + gDiag.y * p.y) + 0.8 * w - 16.0 * gT;
    addWave(z, M * a, M * da, ph, TAU * vec2(gDiag.x * gW * iL, gDiag.y) + 0.8 * dw, 0.02);

    // the beat: a steep fold from the pole to the free edge in one beat
    float lean = s - 0.16 * p.y;
    float B = 0.100 * A;
    float u = lean - gPhase;
    u -= floor(u + 0.5);       // one fold per beat: the next one is already coming in from behind the pole
    float iw = u > 0.0 ? 17.0 : 6.5;
    float g = exp(-u * u * iw * iw);
    float gd = -2.0 * u * iw * iw * g;
    if (gLine) gEdge += B * a * exp(-u * u * 2600.0);
    z += B * vec3(a * g, da * g + a * gd * iL, -0.16 * a * gd);
  }

  // at rest: heavy vertical folds hanging from the top edge
  float R = 0.046 * gScale * (1.0 - gAir);
  if (R > 1e-4) {
    float ar = smoothstep(0.0, 0.18, s);
    ph = TAU * 5.0 * gW * s + 1.5 * w + 1.1 * sin(9.0 * s) + 0.3 * sin(0.37 * uTime);
    addWave(z, R * ar, 0.0, ph, vec2((TAU * 5.0 * gW + 9.9 * cos(9.0 * s)) * iL, 0.0) + 1.5 * dw, 0.02);
  }
  // the kick: the whole cloth swells toward the room
  vec2 c = vec2((s - 0.52) * 2.0, p.y * 2.1);
  float bl = exp(-dot(c, c)) * gHit * 0.13 * gScale;
  z += vec3(bl, bl * -2.0 * c * vec2(2.0 * iL, 2.1));
  return z;
}

// slope of the small folds pulled out of an eyelet: seen by the light only
vec2 tension(vec2 d, float n, float seed) {
  float r2 = dot(d, d) + 1e-4, r = sqrt(r2);
  float ps = atan(d.y, d.x + 1e-5);
  float amp = 0.60 * exp(-r * 9.0 / max(gScale, 0.5)) * smoothstep(0.01, 0.06, r);
  float w = crest(ps * n + 2.4 * sin(ps * 2.3 + seed) + 1.6 * sin(r * 9.0 + ps * 4.0) + seed, 0.15).y
          * (0.1 + 1.3 * noise2(vec2(ps * 4.0 + seed, r * 16.0)));
  return amp * w * vec2(-d.y, d.x) / r;
}

// slope of one set of old creases: ridged gradient noise drawn out along ax,
// cells of size 1/fr. Quintic blend and exact derivative: the slope is smooth
// across the cells, so a full crest does not show them as cuts
vec2 grad2(vec2 i) {
  vec2 h = fract(sin(vec2(dot(i, vec2(127.1, 311.7)), dot(i, vec2(269.5, 183.3)))) * 43758.5453);
  return 2.0 * h - 1.0;
}
vec2 creaseSet(vec2 p, vec2 ax, vec2 fr, float seed, float amp, float e) {
  vec2 q = vec2(ax.x * p.x - ax.y * p.y, ax.y * p.x + ax.x * p.y) * fr + seed;
  vec2 i = floor(q), f = q - i;
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0), du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = grad2(i), gb = grad2(i + vec2(1, 0)), gc = grad2(i + vec2(0, 1)), gd = grad2(i + vec2(1, 1));
  float a = dot(ga, f), b = dot(gb, f - vec2(1, 0)), c = dot(gc, f - vec2(0, 1)), d = dot(gd, f - vec2(1, 1));
  float n = 1.7 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  vec2 g = mix(mix(ga, gb, u.x), mix(gc, gd, u.x), u.y) + du * vec2(mix(b - a, d - c, u.y), mix(c - a, d - b, u.x));
  g *= -1.7 * amp * fr * n / sqrt(n * n + e);
  return vec2(ax.x * g.x + ax.y * g.y, ax.x * g.y - ax.y * g.x);
}
vec2 crease(vec2 p) {
  p += 0.018 * sin(p.yx * vec2(9.0, 7.0) + 1.3);       // no two creases quite parallel
  return creaseSet(p, vec2(0.94, 0.34), vec2(9.0, 2.6), 3.0, 0.0190, 0.0016)
       + creaseSet(p, vec2(0.80, -0.60), vec2(4.0, 13.0), 17.0, 0.0085, 0.0020);
}

// sharp pleats: the cloth climbs slowly toward the lamp and drops at once behind
// the crest, so every pleat is one lit face and one hard line of shadow.
// Each has its own depth and comes and goes along its length
vec2 pleats(vec2 p, vec2 ax, float fr, float seed, float px) {
  vec2 q = vec2(dot(p, ax), dot(p, vec2(-ax.y, ax.x)));
  float v = q.y, a = v * 4.1 + q.x * 3.7 + seed, b = v * 9.7 - q.x * 6.1 + seed * 2.3;   // no two bend alike
  float u = q.x * fr + 0.55 * sin(a) + 0.28 * sin(b);
  float du = 2.25 * cos(a) + 2.72 * cos(b);
  float id = floor(u), f = u - id, w = px * fr;
  float top = 0.62 + 0.24 * hash11(id + seed);
  float deep = 0.06 + 0.94 * smoothstep(0.30, 0.75, noise1(v * 4.5 + 37.0 * hash11(id + seed + 9.0) - 0.22 * uTime));
  float past = smoothstep(top - w, top + w, f);
  float slope = 0.42 * smoothstep(0.0, 0.5 * top, f) * (1.0 - past) - 1.05 * past * (1.0 - smoothstep(top, 1.0, f));
  return deep * slope * (ax + vec2(-ax.y, ax.x) * du / fr);
}

// how far the free end drops when no wind carries it, and how much its height
// gathers there: the top corner falls a long way, the bottom one stays in frame
float sag(float s) { return 0.170 * gScale * (1.0 - gAir) * s * s; }
float gather(float s) { return 1.0 - 0.24 * (1.0 - gAir) * s * s; }

// x of the worn free edge at height y
float freeEdge(float y) {
  return gP + gL * 0.955 - gTears * gScale * (0.060 * noise1(y * 5.0 + 9.0) + 0.050 * noise1(y * 19.0 + 4.0) + 0.018 * noise1(y * 57.0));
}

// signed distance to the cloth without its threads (>0 inside), in screen heights
float edgeDist(vec2 p) {
  float X = p.x - gP;
  float s = X / gL;
  float y = (p.y + sag(s)) / gather(s);
  float tr = gTears;
  float hw = 0.006 * sin(s * 19.0 + 1.0) + 0.012 * tr * (noise1(s * 26.0) * s);
  float bot = H - hw - 0.010 * tr * noise1(s * 90.0 * gL);
  float d = min(freeEdge(y) - p.x, min(H - 0.004 * sin(s * 11.0) - y, y + bot));
  return min(d, X - gRing * (0.016 + 0.012 * (1.0 - y * y / (H * H))));
}

// signed distance to the line of the flipped corner, >0 on the side that turns
float foldDist(vec2 p) {
  vec2 c = p - gCorner;
  float t = dot(c, vec2(-gFold.y, gFold.x));
  return dot(c, gFold) + gFlip * (0.20 + 0.012 * sin(t * 21.0 + 1.0)) - 1.2 * t * t / (1.0 + 4.0 * t * t);
}

// coverage of the single threads past the free edge, box filtered over the
// pixel: a thread thinner than a pixel fades instead of breaking into dots.
// turned = 1: the threads that went over with the corner, -1: the ones still flying.
// The screen derivatives are undefined only where the result is 0 anyway.
float fringe(vec2 p, float turned) {
  float s = (p.x - gP) / gL;
  if (s < 0.7) return 0.0;
  float y = (p.y + sag(s)) / gather(s);
  float over = p.x - freeEdge(y);
  // the bend is measured from the smooth edge and stays gentle along y: if a row
  // folded over itself, a piece of its thread would float loose past the tip
  float pull = p.x - gP - gL * 0.955 + gTears * gScale * (0.060 * noise1(y * 5.0 + 9.0) + 0.034);
  if (over < -0.02 || over > 0.18) return 0.0;
  // it starts and settles softly: a hard clamp put an elbow in every long thread
  pull = 0.5 * (pull + sqrt(pull * pull + 0.0004));
  pull = 0.09 * (1.0 - exp(-pull / 0.09));
  // tufts: the threads lean together where the cloth was pulled
  float tuft = 0.05 * pull * sin(y * 61.0 + 2.0 * sin(y * 17.0)) + 0.16 * pull * sin(y * 23.0 + 2.0)
             + (3.0 - 1.8 * gAir) * pull * pull;     // and they droop
  float whip = (0.15 + 0.50 * uHigh) * pull * sin(uTime * 9.0 + y * 7.0 + pull * (14.0 + 6.0 * uHigh))
             + (0.10 + 0.60 * uHigh) * pull * sin(uTime * 4.3 + y * 5.0) + tuft;
  float edgeOn = length(vec2(dFdx(over), dFdy(over))) * uResolution.y;   // cloth turned away: the threads close up
  float sum = 0.0;
  // the fine frayed nap, then few long threads of every length and direction
  for (int i = 0; i < 2; i++) {
    float pitch = i == 0 ? 170.0 : 47.0, sd = 37.0 * float(i);
    float ty = (y + whip * (1.0 + 0.2 * float(i))) * pitch;
    float w = clamp(length(vec2(dFdx(ty), dFdy(ty))), 0.02, 3.0);
    float id = floor(ty);
    // a thread belongs to the row it is sewn in: none hangs off the corners
    if (over < -0.01 || abs(id + 0.5) > (H - 0.012) * pitch) continue;
    float h1 = hash11(id + 5.0 + sd), h2 = hash11(id + 71.0 + sd);
    float len = (0.004 + (i == 0 ? 0.070 * h1 * h1 * noise1(id * 0.21 + 3.0) : 0.095 * h1 * h1 * h1)) * gScale * gTears * (1.0 + 0.35 * gWide) + 0.002;
    float k = clamp(over / len, 0.0, 1.0);
    float c = ty - id - 0.5 - (h2 - 0.5) * 0.6 * k;
    float th = (i == 0 ? 0.07 + 0.13 * h2 : 0.024 + 0.040 * h2) * (1.0 - 0.5 * k);
    th *= min(w * uResolution.y / pitch, 1.0);      // where the tuft gathers the rows the threads stay thin
    float cov = max(min(c + 0.5 * w, th) - max(c - 0.5 * w, -th), 0.0) / w;
    // a thread goes where the point it is sewn to goes
    float ry = (id + 0.5) / pitch;
    float root = foldDist(vec2(freeEdge(ry), ry * gather(s) - sag(s)));
    cov *= smoothstep(1.0, 0.8, k) * smoothstep(-0.003, 0.003, root * turned + 0.002);
    if (cov > sum) { sum = cov; gThr = hash11(id + 23.0 + sd) * (1.0 - 0.6 * k); }
  }
  return sum * smoothstep(6.0, 3.0, edgeOn);
}

// three fixed tears: long slits with a worn rim. The nearest one leaves its
// frame behind for the threads: x along it, y from its middle line
float gTear, gOpen, gSeed;
vec2 gTq;
float tearDist(vec2 p, vec2 c, float ang, float l, float w, float lop, float seed) {
  float ca = cos(ang), sa = sin(ang);
  vec2 q = p - c;
  q = vec2(ca * q.x + sa * q.y, -sa * q.x + ca * q.y);
  float u = q.x / l;
  float y = q.y - w * (0.30 * sin(u * 4.0 + seed) + 0.16 * sin(u * 11.0 + seed * 3.0));
  float sd = y > 0.0 ? 1.0 : -1.0;
  float rag = 0.70 + 0.42 * noise1(q.x * 34.0 + seed * 9.0 + 20.0 * sd) + 0.10 * noise1(q.x * 130.0 + seed + 45.0 * sd);
  float k = max(1.0 - u * u, 0.0);
  float open = w * k * sqrt(k) * (0.90 + 0.55 * u * lop) * rag;   // ripped from one end, both ends run out to nothing
  float d = abs(y) - open + max(abs(u) - 1.0, 0.0) * l;
  if (d < gTear) { gTear = d; gTq = vec2(q.x, y); gOpen = open; gSeed = seed; gLip = vec2(-sa, ca) * sd * smoothstep(1.05, 0.75, abs(u)); }
  return d;
}

// threads of the nearest tear: a short nap on both rims, and a few long ones,
// some still across, most broken and hanging. w = pixel width along the tear
float tearThreads(float w) {
  if (gTear > 0.002 || gOpen < 0.0004) return 0.0;
  float o = gOpen, v = clamp(gTq.y / o, -1.0, 1.0), sum = 0.0;
  for (int i = 0; i < 2; i++) {
    float pitch = i == 0 ? 210.0 : 62.0, x = gTq.x * pitch;
    for (int j = -1; j < 2; j++) {
      float id = floor(x) + float(j), key = id + gSeed * 31.0 + 400.0 * float(i);
      float h1 = hash11(key), h2 = hash11(key + 0.37), h3 = hash11(key + 0.71);
      if (i == 1 && h1 < 0.42) continue;
      bool whole = i == 1 && h1 > 0.84;
      float side = i == 0 ? (v > 0.0 ? 1.0 : -1.0) : (h3 > 0.5 ? 1.0 : -1.0);
      float len = i == 0 ? (0.002 + 0.011 * h1 * h1) * gScale : o * (0.5 + 1.1 * h2);
      float k = whole ? 0.0 : clamp((o - side * gTq.y) / len, 0.0, 1.0);
      float sway = (0.10 + 0.35 * uHigh) * sin(uTime * (3.0 + 5.0 * h2) + h1 * 40.0);
      float at = id + 0.5 + 0.5 * (h2 - 0.5)
               + (whole ? 0.7 * (h2 - 0.5) * v + (0.9 * (h3 - 0.5) + 0.3 * sway) * (1.0 - v * v)
                        : (1.2 * (h2 - 0.5) + sway) * k + 1.0 * (h3 - 0.5) * k * k);
      float th = (i == 0 ? 0.0004 + 0.0003 * h3 : 0.0005 + 0.0006 * h2) * (whole ? 0.7 + 0.5 * v * v : 1.0 - 0.6 * k);
      float c = (x - at) / pitch;
      float cov = max(min(c + 0.5 * w, th) - max(c - 0.5 * w, -th), 0.0) / w * smoothstep(1.0, 0.75, k);
      if (cov > sum) { sum = cov; gThr = i == 0 ? 0.45 * h3 : 0.2 + 0.8 * h3 * (1.0 - 0.5 * k); }
    }
  }
  return sum;
}

float holes(vec2 p) {
  float t = gTears * gScale;
  gTear = 1.0; gLip = vec2(0.0); gTq = vec2(0.0); gOpen = 0.0;
  if (t < 0.01 || p.x < gP + gL * 0.26) return 1.0;
  float o = 1.0 + 0.5 * gHit;
  float d = tearDist(p, vec2(gP + gL * 0.66, 0.095), -0.98, 0.215 * t, 0.040 * t * o, -1.0, 1.0);
  d = min(d, tearDist(p, vec2(gP + gL * 0.75, -0.25), 0.30, 0.12 * t, 0.024 * t * o, 1.0, 2.3));
  return min(d, tearDist(p, vec2(gP + gL * 0.37, -0.235), 1.15, 0.085 * t, 0.014 * t * o, 1.0, 4.2));
}

// a rim as wide as the pixel sees it, also where the cloth turns edge on
float cover(float d, float px) {
  float w = 0.75 * clamp(length(vec2(dFdx(d), dFdy(d))), px, 4.0 * px);
  return smoothstep(-w, w, d);
}

// warehouse behind: black air and one dusty beam
vec3 room(vec2 uv, float hw) {
  vec2 src = vec2(hw * 0.72, 0.72);
  vec2 dir = normalize(vec2(-0.62 * min(hw, 1.0), -0.80));
  vec2 q = uv - src;
  float along = dot(q, dir);
  float across = q.x * dir.y - q.y * dir.x;
  float wd = 0.07 + 0.24 * max(along, 0.0);
  float b = exp(-across * across / (wd * wd)) / (0.7 + 1.3 * max(along, 0.0));
  vec2 dq = vec2(along * 2.2 - 0.10 * uTime, across * 6.0);
  float dust = 0.45 + 0.75 * noise2(dq) * (0.5 + noise2(dq * 2.7 + 9.0));
  return mix(uColor2, vec3(1.0), 0.10) * b * dust;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float px = 1.0 / uResolution.y;
  float hw = 0.5 * uResolution.x / uResolution.y;

  gK = smoothstep(0.03, 0.3, uEnergy);
  gWind = knee(wind, 0.35);
  gTears = knee(tears, 0.5);
  gAir = gK * min(gWind, 1.0);           // how much of the cloth the wind carries
  gP = -hw * 0.90;
  gL = hw * 1.76;
  gW = clamp(gL / 1.67, 0.75, 1.7);       // more folds on a wide wall, not wider ones
  gWide = smoothstep(1.9, 2.8, gL);
  gScale = clamp(gL / 1.67, 0.36, 1.15);
  gRing = max(gScale, 0.6);
  gL *= 1.0 - 0.09 * (1.0 - gAir);       // with no wind the free end falls back toward the pole
  float bc = mod(uBeatClock, 64.0);
  gT = mod(bc, 16.0) * TAU / 16.0;
  gPhase = fract(bc);
  gHit = uBassHit * (0.35 + 0.65 * gK);
  float bar = floor(bc / 4.0);
  float turn = smoothstep(0.0, 1.0, bc / 4.0 - bar);
  float slant = mix(hash11(bar + 2.0), hash11(mod(bar + 1.0, 16.0) + 2.0), turn) * 2.0 - 1.0;
  gDiag = vec2(2.6 - 0.8 * abs(slant), 2.4 * slant);

  vec3 ro = vec3(gP + 0.30 * gL, -0.62, 1.9);
  vec2 slide = (ro.xy - uv) / ro.z;      // xy of the ray per unit of z

  gLine = false;
  // ---- the ray against the sheet ----
  // from the front, each step sized by the slope it stands on: 3 or 4 are enough
  // the front of the slab: every fold of sheet() at its crest, the kick on top
  float zh = gScale * (1.05 * gWind * gK * (0.246 + 0.080 * (0.04 + 1.05 * uMid) * knee(folds, 0.25))
                       + 0.046 * (1.0 - gAir) + 0.13 * gHit) + 0.005;
  // left of the pole and under the hem there is only air
  bool off = uv.x < gP - 0.012 || uv.y < -(H + 0.045 + 0.135 * gScale * (1.0 - gAir));
  // and over the hem or past the threads, even at the front of the slab
  off = off || uv.y + slide.y * zh > H + 0.01 || uv.x + slide.x * zh > gP + gL * 0.955 + 0.13 + 0.04 * gWide;
  // the cloth is held at the pole: near it the slab is thin
  zh *= clamp(3.0 * (uv.x + max(slide.x, 0.0) * zh - gP) / gL + 0.1, 0.1, 1.0);
  if (off) zh = 0.0;
  // a step that leaves the stretch where the crossing is known to be halves it
  // instead: on a steep fold the slope alone jumps back and forth and never settles
  float zfar = -1.0, znear = zh;
  for (int i = 0; i < 14; i++) {
    if (off) break;
    vec3 h = sheet(uv + slide * zh);
    float gap = zh - h.x;
    if (gap > 0.0) znear = zh; else zfar = zh;
    zh -= gap / clamp(1.0 - dot(slide, h.yz), 1.15, 2.6);
    if (abs(gap) < 0.004) break;      // the step just made leaves far less than this
    if (zh <= zfar || zh >= znear) zh = 0.5 * (zfar + znear);
  }
  vec2 p = uv + slide * zh;
  gLine = true;
  vec3 f = sheet(p);
  gLine = false;
  // a ray that never settled on the sheet has seen no cloth
  float met = off ? 0.0 : 1.0 - smoothstep(0.004, 0.012, abs(zh - f.x));
  zh = f.x;
  float s = (p.x - gP) / gL, edge = gEdge;

  // ---- the crack: a corner of the free edge flips over on the beat ----
  float snap = max(exp(-4.5 * gPhase) * (1.0 - smoothstep(0.4, 0.6, gPhase)), smoothstep(0.80, 1.0, gPhase));
  float side = mod(floor(bc + 0.4), 2.0) * 2.0 - 1.0;
  gFlip = snap * gK * min(gWind, 1.3) * gScale;
  vec2 fn = normalize(vec2(0.80, 0.60 * side));
  float flip = gFlip;
  float turned = flip / gScale;
  float cy = H * side;
  gFold = fn;
  gCorner = vec2(freeEdge(cy), cy * gather(0.93) - sag(0.93));
  float fd = foldDist(p);
  float ed = edgeDist(p), rag = min(ed, off ? -1.0 : holes(p)), tear = gTear;
  vec2 lip = gLip;
  float body = cover(rag, px);
  // the top hem: how much cloth one pixel sees there, from the slope itself, because
  // the 2x2 derivatives break it into dots. Turned edge on, the last pixel melts away
  vec2 hs = f.yz * slide.y / max(1.0 - dot(slide, f.yz), 0.08) + vec2(0.0, 1.0);
  float hem = (H - 0.004 * sin(s * 11.0)) * gather(s) - p.y - sag(s), hstep = px * length(hs);
  body *= mix(1.0, smoothstep(0.3, 3.0, hem / hstep), smoothstep(2.0, 5.0, length(hs)));
  gThr = 0.0;
  float loose = fringe(p, -1.0), flap = 0.0;
  loose = max(loose, tearThreads(clamp(length(vec2(dFdx(gTq.x), dFdy(gTq.x))), px, 4.0 * px)) * smoothstep(px, -px, fd * step(0.004, flip)));
  float thr = gThr;
  vec2 q = p - 2.0 * fd * fn;            // the cloth that lies folded over p
  if (flip > 0.004 && !off) {
    float keep = smoothstep(px, -px, fd);
    flap = max(cover(min(edgeDist(q), holes(q)), px) * step(-0.4, fd), fringe(q, 1.0)) * keep;
    body *= keep;
  }
  float strand = max(loose - body, 0.0) / max(max(body, loose), 1e-3);   // how much of what shows is thread
  body = max(body, loose);

  // ---- light ----
  vec3 air = room(uv, hw);
  float back = clamp(backlight, 0.0, 2.0);
  vec3 col = air * (0.09 + 0.30 * back) * (0.75 + 0.5 * uBass + 0.5 * gHit);

  float show = max(body, flap) * met;
  if (show > 0.001) {
    // the lamp skims the cloth: only what rises out of the troughs catches it
    float reach = gScale * (0.085 * gK * min(gWind, 1.4) * s * (2.5 - 1.5 * s) + 0.04 * (1.0 - 0.85 * gAir)) + 0.006;
    vec2 bc2 = vec2((s - 0.52) * 2.0, p.y * 2.1);
    float up = (zh - exp(-dot(bc2, bc2)) * gHit * 0.13 * gScale) / reach;
    float ridge = smoothstep(-1.1, 0.9, up);
    ridge = 0.08 + 0.92 * ridge * ridge * ridge;
    float curl = exp(-max(tear, 0.0) / (0.010 * gRing));   // the lip of a tear stands up into the light
    ridge = max(ridge, 0.55 * curl);
    vec2 g = f.yz;
    float ten = folds * (0.55 + 0.45 * gK);
    if (s < 0.4) g += ten * smoothstep(0.4, 0.25, s) * (tension(p - vec2(gP + 0.034 * gRing, H - 0.036 * gRing), 17.0, 1.3) + tension(p - vec2(gP + 0.034 * gRing, 0.024 * gRing - H), 13.0, 4.0));
    // a full crest is stretched: fewer creases there
    g += (0.35 + 0.65 * folds) * (1.0 - 0.25 * smoothstep(0.3, 1.1, up)) * crease(p);
    g += (0.3 + 0.7 * folds) * (pleats(p, vec2(0.90, -0.436), 9.5, 2.0, 2.5 * px) + 0.6 * pleats(p, vec2(0.76, -0.65), 21.0, 7.0, 2.5 * px));
    vec3 l = normalize(vec3(-0.74, 0.60, 0.20 + 0.10 * gHit));
    float bare = max(dot(normalize(vec3(-g, 1.0)), l), 0.0);     // the threads know nothing of the curled lip
    g += lip * (0.9 * exp(-max(tear, 0.0) / (0.030 * gRing)) - 1.9 * curl) * (0.4 + 0.9 * noise2(p * 31.0));
    vec3 n = normalize(vec3(-g, 1.0));
    vec3 v = normalize(ro - vec3(p, zh));

    // short march toward the lamp: folds throw shade on each other
    float sh = 1.0;
    for (int i = 1; i <= 2; i++) {
      if (ridge < 0.10 || dot(n, l) < 0.12) break;      // too dark for a shade to show
      float q = 0.01 + 0.055 * float(i * i);
      vec3 sp = vec3(p, zh + 0.004) + l * q;
      sh = min(sh, 1.0 - smoothstep(0.0, 0.016 + 0.10 * q, sheet(sp.xy).x - sp.z));
    }
    float weave = 1.0;
    float per = uResolution.y / 210.0;     // thread pitch in pixels
    float wf = smoothstep(3.5, 6.0, per);
    if (wf > 0.0) {
      vec2 tq = p * 210.0 * TAU;
      weave += wf * 0.13 * sin(tq.x + tq.y) * (1.0 - smoothstep(0.6, 1.6, length(g)));
    }
    weave *= 0.80 + 0.40 * noise2(p * vec2(14.0, 60.0));

    float lamp = 0.85 + 0.30 * uBass + 0.70 * gHit;
    float dif = max(dot(n, l), 0.0);
    dif = dif * dif * dif * dif * (1.7 - 0.7 * dif);
    vec3 h = normalize(l + v);
    float nh = max(dot(n, h), 0.0);
    float sat = 0.45 * pow(nh, 18.0) + 1.9 * pow(nh, 80.0);
    float fall = mix(1.10, 1.0, s) * ridge;
    vec3 cloth = vec3(0.0035);
    cloth += vec3(0.45) * dif * sh * lamp * weave * fall;
    cloth += uColor1 * sat * sh * lamp * weave * fall * 0.46;
    // the thread at the very crest of a fold catches the lamp whole; on the kick
    // it is a white blade as long as the cloth, that runs out along the fold as
    // the hit dies
    float crestl = smoothstep(0.15, 1.0, edge / reach) * smoothstep(-0.3, 0.7, up);
    // only the face turned to the lamp: cut clean at the crest, creased like the rest
    float face = dot(g, vec2(0.78, -0.63));
    crestl *= smoothstep(0.02, 0.50, face);
    float run = smoothstep(0.0, 0.25, gHit * 1.25 - (0.5 - 0.5 * p.y / H));
    cloth += mix(vec3(1.0), uColor1, 0.35) * 1.1 * crestl * sh * lamp * weave * (0.10 + 0.90 * dif) * fall;
    cloth += mix(vec3(1.0), uColor1, 0.15) * 3.6 * crestl * run * smoothstep(0.35, 0.95, uEnergy) * weave;
    // highs: threads of the weave glint along the crests. They ride over the
    // folds with the cloth, each as long as it stays on the surface
    if (uHigh > 0.02) {
      vec2 cell = vec2(p.x + 0.35 * p.y, p.y - 0.8 * zh) * vec2(52.0, 250.0), ci = floor(cell);
      float hs = hash21(ci), hl = hash21(ci + 19.0), tw = 0.5 + 0.5 * sin(uTime * (7.0 + 9.0 * hs) + hs * 300.0);
      vec2 cd = (cell - ci - vec2(0.5, 0.35 + 0.3 * hl)) / vec2(0.10 + 0.32 * hl * hl, 0.26);
      cloth += mix(vec3(1.0), uColor1, 0.5) * step(0.45, hash21(ci + 7.0)) * tw * tw * tw * tw * (0.25 + hs * hs)
             * exp(-dot(cd, cd)) * uHigh * uHigh * 14.0 * smoothstep(0.25, 0.95, up) * smoothstep(0.35, 0.7, noise2(p * 8.0 + 3.0)) * dif * sh
             * smoothstep(2.4, 1.4, hstep / px);      // cloth seen edge on would crush them into dots
    }
    // and a shimmer runs out over the lit folds near the free edge, wide enough to read from afar
    cloth += mix(vec3(1.0), uColor1, 0.5) * uHigh * uHigh * (1.2 * crestl + 0.9 * max(dot(n, l), 0.0) * fall) * smoothstep(0.35, 0.80, s)
           * smoothstep(0.35, 0.75, noise2(vec2(s * 20.0 - uTime * 4.0, p.y * 6.0))) * weave * sh;
    // the far slopes, skimmed by the beam from the other side
    float lee = max(dot(n, normalize(vec3(0.86, 0.34, 0.08))), 0.0);
    cloth += uColor2 * lee * lee * back * 0.34 * (0.25 + 0.75 * ridge) * weave * (0.7 + 0.6 * uMid);
    // the beam behind: comes through where the cloth is stretched thin
    float thin = pow(clamp(0.5 - 0.5 * dot(n, normalize(vec3(-0.75, -0.45, 0.5))), 0.0, 1.0), 2.0);
    cloth += uColor2 * air * back * (0.02 + 0.5 * thin) * weave * (1.0 - 0.6 * sh * dif);
    // light creeps around the rim of tears and edges
    float rim = 1.0 - smoothstep(0.0, 0.007 * gRing, rag);
    rim *= 1.2 * smoothstep(0.40, 0.85, noise2(p * 23.0));
    cloth += (0.55 * air * back + 0.05 * lamp) * rim * weave;
    // the worn edge is lit like the cloth it belongs to: it goes out in the troughs
    float fray = noise1(p.y * 34.0) * (0.4 + 0.6 * noise1(p.y * 130.0));
    cloth += (0.30 + 0.25 * uHigh) * lamp * (1.0 - smoothstep(0.0, 0.002 + 0.008 * fray, ed)) * smoothstep(0.75, 0.9, s) * weave * fray * (0.10 + 2.2 * bare * sh);
    // the hem along the top always holds a thread of light: it draws the flag
    float hemw = max(0.0035, 1.2 * hstep);
    cloth += mix(vec3(1.0), uColor1, 0.4) * (0.0035 * 0.0035 / (hemw * hemw)) * exp(-max(hem, 0.0) / hemw) * (0.10 + 0.32 * max(dot(n, l), 0.0) + 0.10 * ridge) * lamp * weave;

    vec3 yarn = mix(vec3(1.0), uColor1, 0.4) * lamp * (0.12 + 1.0 * thr * thr) * (0.24 + 0.36 * gWide + 1.3 * bare * sh) + 0.5 * air * back;
    cloth = mix(cloth, yarn, strand);

    // the flipped corner: lining, bright at the crease, and its shade below
    if (flip > 0.004 && fd > -0.4) {
      // its shade: the same outline, moved away from the lamp
      vec2 m = q + vec2(-0.028, 0.034) * min(turned * 1.6, 1.0);
      float shade = smoothstep(-0.030, 0.012, min(freeEdge(m.y) - m.x, H - abs(m.y))) * smoothstep(0.0, -0.02, fd);
      cloth *= 1.0 - 0.88 * shade * smoothstep(0.0, 0.1, turned);
      if (flap > 0.0) {
        // slopes of the sheet as they lie once folded over, plus the roll of the fold
        vec2 gq = sheet(q).yz + crease(q);
        gq = 2.0 * dot(gq, fn) * fn - gq;
        gq -= fn * (1.6 * exp(fd / 0.016) - 0.5 * exp(fd / 0.07));
        vec3 nq = normalize(vec3(-gq, 1.0));
        float ld = max(dot(nq, normalize(vec3(-0.60, 0.55, 0.42))), 0.0);
        float ls = pow(max(dot(nq, normalize(normalize(vec3(-0.60, 0.55, 0.42)) + v)), 0.0), 40.0);
        float far = max(dot(nq, normalize(vec3(0.86, 0.34, 0.25))), 0.0);
        vec3 lining = uColor3 * (0.03 + 0.10 * smoothstep(0.1, 0.6, turned) + 1.05 * ld * ld * ld + 0.35 * back * far * far * far) + mix(uColor3, vec3(1.0), 0.5) * 0.30 * ls;
        cloth = mix(cloth, lining * lamp * weave, flap);
      }
    }
    col = mix(col, cloth, show);
  }

  // ---- the pole, its two eyelets ----
  float pr = 0.0115 * gRing;
  float dx = (uv.x - gP) / pr;
  float pm = smoothstep(pr + px, pr - px, abs(uv.x - gP));
  if (pm > 0.0) {
    float nx = clamp(dx, -1.0, 1.0);
    float steel = 0.018 + 0.55 * pow(max(1.0 - abs(nx + 0.55), 0.0), 5.0) + 0.16 * pow(max(1.0 - abs(nx - 0.8), 0.0), 6.0);
    steel *= (0.8 + 0.4 * noise2(vec2(uv.y * 9.0, nx * 2.0))) * (0.55 + 0.45 * smoothstep(-0.5, 0.4, uv.y));
    col = mix(col, vec3(steel) * (0.75 + 0.8 * gHit + 0.2 * uBass), pm);
  }
  for (int i = 0; i < 2; i++) {
    float ey = i == 0 ? H - 0.03 * gRing : 0.03 * gRing - H;
    vec2 e = (uv - vec2(gP + 0.012 * gRing, ey)) / gRing;
    float ep = px / gRing;
    // the eyelet in the cloth, then the near half of the ring that enters it
    float el = length((e - vec2(0.0225, -0.0056)) * vec2(1.15, 1.0));
    vec3 steel = vec3(0.10 + 0.5 * smoothstep(-0.004, 0.009, e.y + 0.25 * e.x - 0.4 * e.x + 0.009)) * (0.8 + 0.6 * gHit);
    col = mix(col, steel * 0.55 * smoothstep(0.0036 - ep, 0.0036 + ep, el), smoothstep(0.0072 + ep, 0.0072 - ep, el));
    e.y += 0.25 * e.x;
    float m = smoothstep(ep, -ep, abs(length(e * vec2(0.62, 1.0)) - 0.0125) - 0.0026);
    float farh = smoothstep(-0.002, 0.004, e.y);
    m *= smoothstep(ep, -ep, e.y);          // the far half is always hidden: pole, then cloth
    col = mix(col, vec3(0.12 + 0.5 * smoothstep(-0.016, 0.014, e.y) * (1.0 - farh)) * (0.8 + 0.6 * gHit), m);
  }

  // a breath of dust in front, and noise under the step of 8 bits
  col += air * 0.012 * back;
  col += (hash21(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 400.0;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
