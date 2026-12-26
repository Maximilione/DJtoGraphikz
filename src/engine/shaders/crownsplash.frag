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

uniform float points;
uniform float height;
uniform float visc;
uniform float lean;

// Corona: the strobe photograph of a drop falling into black oil. Every beat
// is one impact and its age is fract(uBeatClock): the crown shoots up in the
// first fifth, hangs there as if the flash had caught it, collapses into a
// central jet on the offbeat, and the next drop falls in the last 0.15. At both
// ends of the beat the surface is flat, so nothing snaps when the age wraps or
// when a new bar moves the impact point. The crown is a thin flared sheet of
// revolution with a thick rim; the rim breaks into N lobes, each one throwing a
// bead on a closed-form parabola, tied to it by a thread until it snaps.
// The oil itself is black: what is seen is two softboxes reflected in it and a
// backlight coming through where the sheet is thin.
// Kick: height and flash. Mids: flare and lean of the rim. Highs: extra beads
// and fine ripples.

const float TAU = 6.2831853;

float gAge, gN, gSeed, gUp, gH, gR, gFlare, gT, gBead, gFree, gWave, gCav, gJet, gTop, gRad, gDropY, gDropR, gSpray, gThick, gOut, gLow, gShear, gLamp, gRag, gSink, gFine, gRest, gPix;
vec4 gW, gWall, gBeads, gDust;   // boxes round the ring as (r, y): centre, half size
vec2 gC, gLean, gDropC;
// written by map() for the shading: height along the sheet, bead-ness, distance to the crown alone
float gSheet, gBall, gObj, gStep, gCurv;

// no sine: it runs several times per step of the march
float hash11(float n) {
  n = fract(n * 0.1031 + 0.137);
  n *= n + 33.33;
  return fract(n * (n + n));
}

// distance to a box of the (r, y) half plane
float box(vec2 p, vec4 b) {
  return length(max(abs(p - b.xy) - b.zw, 0.0));
}
vec4 span(vec2 lo, vec2 hi) { return vec4(lo + hi, hi - lo) * 0.5; }

float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

// impact point of a bar
vec2 centre(float bar) {
  float b = mod(bar, 977.0);
  return vec2(0.34 * min(uResolution.x / uResolution.y / 1.78, 1.0), 0.22) * (vec2(hash11(b), hash11(b + 41.3)) * 2.0 - 1.0);
}

// liquid surface: height and slope along r, both analytic
vec2 surface(float r) {
  vec2 s = vec2(0.0);
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float x = (r - (gR + 0.18 + (0.55 + 0.42 * fi) * gAge * 1.5)) / 0.11;
    float b = max(1.0 - x * x * 0.3333, 0.0);
    float w = gWave * (1.0 - 0.25 * fi) * b * b;
    s += w * vec2(b, -2.0 * x / 0.11);
  }
  // hats: fine rings, a whole number of turns per beat
  float f = gFine * exp(-0.35 * r * r);
  float ph = r * 30.0 - gAge * TAU * 3.0;
  s += f * vec2(sin(ph), 30.0 * cos(ph));
  // the crater the crown stands around
  float c = gCav * exp(-r * r * 3.2 / (gR * gR));
  return s + vec2(-c, 6.4 * r / (gR * gR) * c);
}

float map(vec3 p) {
  vec3 q = vec3(p.x - gC.x, p.y, p.z - gC.y);
  float r = length(q.xz);
  // the rings are too low to move a hit: here the oil is flat but for the crater
  float d = q.y + gCav * exp(-r * r * 3.2 / (gR * gR));
  float obj = 1e3;
  gBall = 1e3;
  gSheet = 0.0;
  gStep = 1e3;

  q.y += gSink;                             // the crown is born from under the surface and goes back there
  vec2 a = q.xz - gLean * max(q.y, 0.0);
  r = length(a);
  // sheet, beads and spray each have their own box: away from all three, hollow
  // of the crown included, the nearest box is a cheap lower bound
  vec2 ry = vec2(r, q.y);
  float dust = box(ry, gDust);
  float far = min(box(ry, gWall), min(box(ry, gBeads), dust));
  // (close to the oil a bound under 0.16 would raise a fillet of its own)
  if (gUp > 0.004 && far > (d < 0.2 ? 0.21 : 0.05)) obj = far;
  else if (gUp > 0.004) {
    float s = clamp(q.y / gH, 0.0, 1.3);
    if (s < 0.48 && q.y < gLow - 0.16) {
      // the body of the crown is a plain sheet of revolution: no lobes, no angle
      float sl = 2.0 * gR * gFlare * s / gH;
      float b = (r - gR * (0.92 + gFlare * s * s)) / sqrt(1.0 + sl * sl);
      obj = min(length(vec2(b, min(q.y, 0.0))) - gThick * mix(1.5, 0.55, s), gLow - q.y);
      gSheet = s;
    } else {
      // uneven spacing: the angle is warped, still N lobes round the ring.
      // Harmonics 2 and 3 of the angle come from the unit vector, not from sines.
      vec2 e1 = a / max(r, 1e-4);
      vec2 e2 = vec2(e1.x * e1.x - e1.y * e1.y, 2.0 * e1.x * e1.y);
      vec2 e3 = vec2(e2.x * e1.x - e2.y * e1.y, e2.y * e1.x + e2.x * e1.y);
      float u = gN * (atan(a.y, a.x) / TAU + 0.014 * dot(e2, gW.yx) + 0.009 * dot(e3, gW.wz));
      float lat = r / (gN * (1.0 / TAU + 0.028 * dot(e2, vec2(gW.x, -gW.y)) + 0.027 * dot(e3, vec2(gW.z, -gW.w))));   // world width of one lobe here
      float id = floor(u);
      float f = u - id - 0.5;
      float sd = f < 0.0 ? -1.0 : 1.0;
      float h0 = hash11(mod(id, gN) + gSeed);
      float h1 = hash11(mod(id + sd, gN) + gSeed);
      float af = 2.0 * abs(f);
      float c = 1.0 - af * af * (3.0 - 2.0 * af);
      gStep = max((0.5 + abs(f)) * lat - 0.03, 0.06);   // lobes past the two looked at may be this close
      float hl = mix(h0, h1, abs(f));
      float hr = gH * (0.74 + gRag * (0.17 * c * c + 0.34 * (hl - 0.5)));
      float y = min(q.y, hr);
      s = clamp(y / gH, 0.0, 1.3);
      float rw = gR * (0.92 + gFlare * s * s) + 0.030 * gUp * (c - 0.5) * smoothstep(0.48, 1.0, s);
      float sl = 2.0 * gR * gFlare * s / gH;
      float thk = gThick * mix(1.5, 0.55, min(s, 1.0));
      // the rim climbs steeply between lobes: scale by its slope, and above a
      // valley by the slope of the peaks beside it, or the march overshoots
      float ss = gH * gRag * 0.17 * TAU / lat;
      float dh = ss * c * 4.0 * af * (1.0 - af);
      float pk = ss * (1.2 - c) * smoothstep(0.0, 0.06, q.y - hr);
      float cs = 1.0 / sqrt(1.0 + dh * dh + pk * pk);
      // well above the rim only the highest peak counts
      float gap = max((q.y - hr) * cs, q.y - hr - 0.27 * gH);
      float wall = length(vec2((r - rw) / sqrt(1.0 + sl * sl), max(gap, 0.0))) - thk;
      obj = smin(wall, length(vec2(r - rw, gap)) - gThick * (1.15 + 0.55 * c), 0.05);
      gSheet = s;

      // threads and beads: this lobe and the nearest neighbour
      if (q.y < gLow - 0.16) obj = min(obj, gLow - q.y);   // nothing but the sheet down here
      else for (int i = 0; i < 2; i++) {
        // the neighbour cannot be closer than this: outside a strip between the two it is not looked at
        float nb = (1.0 - abs(f)) * lat - 0.05 - 1.4 * gBead;
        if (i == 1 && nb > (d < 0.2 ? 0.21 : 0.07)) { obj = min(obj, nb); break; }
        float o = i == 0 ? 0.0 : sd;
        float h = i == 0 ? h0 : h1;
        float g = fract(h * 17.3);
        float hc = gH * (0.68 + gRag * (0.17 + 0.34 * (h - 0.5)));   // a little under the rim, inside the wall
        float sc = hc / gH;
        vec3 v = vec3((f - o) * lat, r, q.y);
        vec3 root = vec3(0.0, gR * (0.92 + gFlare * sc * sc), hc);
        float br = gBead * (0.65 + 0.75 * g);
        float up = 4.0 * gT * (1.0 - gT);
        vec3 b = vec3(0.10 * (g - 0.5), gR * (0.75 + (0.75 + 0.35 * g) * gT + gFlare * 0.6), (gRad * (0.92 + 0.62 * h) + 0.12) * up - 0.16 * gT);
        float cut = smoothstep(0.0, 0.16, gAge - 0.17 - 0.33 * g - 0.12 * visc);
        vec3 tip = mix(b, root + vec3(0.0, 0.05, 0.10) * gUp, cut);
        vec3 ab = tip - root;
        // it leaves the rim along the wall and curves up, no elbow
        float kz = clamp((v.z - root.z) / max(ab.z, 0.02), 0.0, 1.0);
        v.y -= clamp(2.0 * gR * gFlare * sc / gH * ab.z - ab.y, 0.0, 0.4) * kz * (1.0 - kz);
        float k = clamp(dot(v - root, ab) / max(dot(ab, ab), 1e-5), 0.0, 1.0);
        float thr = 0.9 * length(v - root - ab * k) - gThick * mix(1.45, mix(0.5, 0.95, cut), k * (2.0 - k)) - gPix;
        obj = smin(obj, thr, 0.12);
        float ball = length(vec3(v.x, r, q.y) - b) - br;
        gBall = min(gBall, ball);
        obj = smin(obj, ball, 0.045 * (1.0 - cut) + 0.001);
      }
      // hats: a finer spray between the lobes
      if (gSpray > 0.002 && dust < obj && q.y >= gLow - 0.16) {
        float e = hash11(mod(id + 0.5 + 0.5 * sd, gN) * 3.1 + gSeed);
        float up = 4.0 * gT * (1.0 - gT);
        float sr = gSpray * smoothstep(0.3, 1.0, e);
        vec3 v = vec3((abs(f) - 0.5) * lat, r, q.y);
        float ball = length(v - vec3(0.0, gR * (0.8 + (1.0 + 0.5 * e) * gT), (gRad * (1.2 + 0.65 * e) + 0.1) * up - 0.12 * gT)) - sr;
        if (sr < 0.007) ball = 1e3;               // under a pixel or two it only sparkles
        gBall = min(gBall, ball);
        obj = min(obj, ball);
      }
    }
  }

  // central jet, with the drop it pinches off
  if (gJet > 0.004) {
    float r0 = length(p.xz - gC);
    float k = clamp(p.y / gJet, 0.0, 1.0);
    float w = min(gJet, 1.0) * (0.035 + 0.13 * (1.0 - k) * (1.0 - k));
    float col = length(vec2(max(r0 - w, 0.0), max(p.y - gJet, 0.0))) - 0.01 + min(max(w - r0, 0.0), 0.02) * -1.0;
    float ball = length(vec2(r0, p.y - gJet)) - 0.105 * min(gJet * 1.6, 1.0);
    gBall = min(gBall, ball);
    obj = min(obj, smin(col, ball, 0.09));
  }
  // the next drop, already over the next impact point
  if (gDropY < 50.0) {
    vec3 e = p - vec3(gDropC.x, gDropY, gDropC.y);
    e.y *= 0.92;
    float ball = length(e) - gDropR;
    gBall = min(gBall, ball);
    obj = min(obj, ball);
  }
  gObj = obj;
  return smin(d, obj * gShear, 0.16);
}

// tetrahedron gradient, as a loop so the compiler keeps one copy of map().
// The same samples minus the centre, d0, give the curvature, for shadeObj().
vec3 normalAt(vec3 p, float e, float d0) {
  vec3 n = vec3(0.0);
  float s = -4.0 * d0;
  for (int i = 0; i < 4; i++) {
    vec3 k = i == 0 ? vec3(1.0, -1.0, -1.0) : i == 1 ? vec3(-1.0, -1.0, 1.0) : i == 2 ? vec3(-1.0, 1.0, -1.0) : vec3(1.0);
    float d = map(p + k * e);
    n += k * d;
    s += d;
  }
  gCurv = abs(s) / (2.0 * e * e);   // a crease breaks a reflection as much as a ridge does
  return normalize(n);
}

// upright softbox seen in direction d: h its bearing on the floor, half_ its half
// width and the sine of its top. Measured round the vertical axis, so the sides
// meet their own image in the oil without a kink; it stands on the horizon
float softbox(vec3 d, vec2 h, vec2 half_, float edge) {
  float z = dot(d.xz, h);
  if (z <= 0.02) return 0.0;
  vec2 q = vec2(abs(d.x * h.y - d.z * h.x) / z, d.y);
  // hotter in the middle, like the diffuser of a real one
  vec2 m = vec2(q.x / half_.x, d.y * 1.6 - 0.5);
  q -= half_;
  return (1.0 - smoothstep(-edge, edge, q.x)) * (1.0 - smoothstep(-edge, edge, q.y)) * (0.45 + 0.75 * exp(-1.1 * dot(m, m)));
}

const vec2 L1 = vec2(-0.8872, 0.4614);
const vec2 L2 = vec2(0.9637, -0.2669);
float gFlash, gEdge, gSpec;   // gSpec 0: no pin-point in the image on the oil, it would only sparkle

vec3 env(vec3 d) {
  // below the horizon there is only the oil, which mirrors the same lamps
  // (wide, or a softbox breaks in two where the wall turns into the fillet)
  float below = smoothstep(0.5, -0.5, d.y);
  d.y = abs(d.y);
  vec3 c = gLamp * uColor1 * 2.6 * softbox(d, L1, vec2(0.48, 0.90), 0.10 + gEdge);
  c += gLamp * uColor2 * 2.4 * softbox(d, L2, vec2(0.26, 0.86), 0.08 + gEdge);
  // backlight wrapping from behind
  float b = max(dot(d, vec3(0.0, 0.32, -0.9474)), 0.0);
  b *= b; b *= b;
  c += uColor3 * (0.16 * b + 0.75 * b * b * b * b);
  c *= gFlash * (1.0 - 0.22 * below);
  return c;
}

// the room: a low glow behind the crown, seen only in the liquid; looked at
// straight it was a second band hanging over the horizon in portrait
vec3 room(vec3 d) {
  vec2 g = vec2(d.x * 1.1, (d.y + 0.10) * 2.6);
  return uColor3 * 0.17 * (0.5 + 0.5 * gFlash) * exp(-5.0 * dot(g, g)) * smoothstep(-0.5, 0.0, -d.z);
}

vec3 shadeObj(vec3 p, vec3 rd, float e, float d0, bool hit) {
  // one step closer: the march stops at uneven depths, and creased reflections show it as a comb
  if (hit) { p += rd * d0; d0 = map(p); }
  vec3 n = normalAt(p, e, d0);   // leaves the material globals of p behind
  float sheet = gSheet, isBall = 1.0 - smoothstep(0.0, 0.03, gBall);
  float isObj = 1.0 - smoothstep(0.0, 0.07, gObj);
  float ndv = clamp(dot(n, -rd), 0.0, 1.0);
  // mean of ndv over the pixel: where the surface turns away within one, the rim light would break into dashes
  ndv = min(sqrt(ndv * ndv + 0.7 * e * gCurv), 1.0);
  float fr = 0.16 + 0.84 * pow(1.0 - ndv, 4.0);
  vec3 rf = reflect(rd, n);
  // what one pixel sees of the lamps widens with the curvature: thin threads and the lip blur instead of sparkling
  gEdge = min(1.3 * e * gCurv / max(ndv, 0.15), 1.5);
  // the lamps die in the fillet, which would drag them sideways into a hook
  gLamp = max(smoothstep(0.09, 0.28, p.y / min(gH * 1.4 + 0.05, 1.0)), isBall);
  vec3 c = env(rf) * fr * 1.7;
  c += room(rf) * fr;
  // light through the sheet: only where it is thin, strongest looking at the back wall
  float thin = smoothstep(0.25, 1.0, sheet) * isObj * (1.0 - isBall);
  c += uColor3 * gFlash * thin * (0.10 + 0.42 * pow(1.0 - ndv, 2.0));
  // the falling drop is alone in the frame: a wide backlight holds it from afar
  if (gDropY < 50.0) c += uColor3 * isBall * isObj * 1.1 * (1.0 - ndv) * (1.0 - ndv);
  // beads: the point of the flash itself
  float sp = pow(max(dot(rf, normalize(vec3(-0.35, 0.75, 0.56))), 0.0), 180.0);
  c += vec3(1.0) * sp * gFlash * 3.1 * isBall * isObj * gSpec;
  return c;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float asp = uResolution.x / uResolution.y;
  float fit = max(1.0, 1.22 / asp);
  uv *= fit;
  uv.y -= 0.14 * min(fit - 1.0, 1.0);        // tall frames: the crown stands a little above the middle, its image fills the foot
  float px = fit / uResolution.y;

  gPix = max(3.6 * px - 0.0033, 0.0);        // threads keep their width in pixels on a small frame

  // ---- the event ----
  float beat = floor(uBeatClock);
  float a = fract(uBeatClock);
  float bar = floor(beat / 4.0);
  float k = smoothstep(0.03, 0.3, uEnergy);
  float vs = clamp(visc, 0.0, 1.0);
  gAge = a;
  gSeed = mod(beat, 811.0) * 1.37;
  gN = floor(clamp(points, 8.0, 24.0) + 0.5);
  gSink = 0.24 * (1.0 - smoothstep(0.0, 0.05, a)) + 0.30 * smoothstep(0.70, 0.86, a);
  gRag = min(12.0 / gN, 1.0) * (1.1 - 0.35 * vs);      // how torn the rim is: many lobes or thick oil, less
  gW = vec4(cos(gSeed), sin(gSeed), cos(gSeed * 1.7), -sin(gSeed * 1.7));
  gC = centre(bar);
  float rise = 1.0 - pow(1.0 - clamp(a / 0.2, 0.0, 1.0), 3.0);
  float fall = smoothstep(0.5, 0.80, a);
  float amp = mix(0.24, 1.0, k) * (0.86 + 0.24 * hash11(gSeed));
  float kick = clamp(uBassHit, 0.0, 1.0);
  gUp = rise * (1.0 - fall);
  gRad = clamp(height, 0.3, 1.8) * amp * (0.74 + 0.30 * kick);      // height at full rise
  gH = max(gRad * gUp, 0.004);
  gRag *= 1.15 / max(gRad, 1.15);                                   // very tall: a deeper tear would only be splinters
  gR = mix(0.55, 0.84, k) * (0.30 + 0.70 * rise + 0.14 * a);
  gFlare = (0.20 + 0.34 * uMid) * gUp;
  gThick = mix(0.020, 0.040, vs) * mix(0.7, 1.0, k) * smoothstep(0.0, 0.25, gUp);
  float ld = TAU * hash11(mod(bar, 977.0) + 7.7);
  gLean = vec2(cos(ld), sin(ld)) * clamp(lean, 0.0, 1.0) * (0.10 + 0.34 * uMid) * gUp;
  gShear = 1.0 / (1.0 + 0.6 * length(gLean));
  // the beads' own time: fast, frozen by the flash, fast again
  gT = 0.42 * rise + 0.12 * clamp((a - 0.1) / 0.4, 0.0, 1.0) + 0.46 * smoothstep(0.46, 0.86, a);
  gBead = sqrt(min(14.0 / gN, 1.0)) * mix(0.034, 0.062, k) * mix(0.85, 1.25, vs) * smoothstep(0.0, 0.1, a) * (1.0 - smoothstep(0.8, 0.86, a));
  gSpray = 0.052 * clamp(uHigh * 1.3, 0.0, 1.0) * k * smoothstep(0.0, 0.1, a) * (1.0 - smoothstep(0.76, 0.84, a));
  if (a > 0.86) gUp = 0.0;
  else gUp = max(gUp, a > 0.02 ? 0.005 : 0.0);
  gFine = 0.0035 * uHigh * smoothstep(0.0, 0.12, a) * (1.0 - smoothstep(0.85, 1.0, a));
  gWave = 0.034 * mix(0.35, 1.0, k) * smoothstep(0.0, 0.18, a) * (1.0 - smoothstep(0.70, 1.0, a));
  gCav = 0.20 * mix(0.3, 1.0, k) * rise * (1.0 - smoothstep(0.42, 0.62, a));
  gRest = mix(0.16, 0.24, k) * max(smoothstep(0.72, 0.98, a), 1.0 - smoothstep(0.0, 0.22, a));
  gJet = clamp(height, 0.3, 1.8) * mix(0.30, 1.05, k) * smoothstep(0.5, 0.72, a) * (1.0 - smoothstep(0.76, 0.95, a));
  float fd = (a - 0.85) / 0.15;
  gDropR = mix(0.09, 0.19, k);
  gDropC = centre(floor((beat + 1.0) / 4.0));
  gDropY = fd > 0.0 ? mix(2.5, -gDropR - 0.17, fd * (0.6 + 0.4 * fd)) : 99.0;
  float arch = 4.0 * gT * (1.0 - gT);
  gLow = min(gH * 0.70, (gRad * 0.92 + 0.12) * arch - 0.16 * gT - gBead * 1.4);
  gTop = max(max(gH * 1.2, (gRad * 1.56 + 0.12) * arch) + 0.16, gJet + 0.16);
  if (gSpray > 0.002) gTop = max(gTop, (gRad * 1.86 + 0.1) * arch + 0.1);
  float br = gBead * 1.4 + 0.012;
  gBeads = span(vec2(gR * (0.75 + 0.75 * gT + 0.6 * gFlare) - br, (gRad * 0.92 + 0.12) * arch - 0.16 * gT - br),
                vec2(gR * (0.75 + 1.10 * gT + 0.6 * gFlare) + br, (gRad * 1.54 + 0.12) * arch - 0.16 * gT + br));
  gWall = span(vec2(gR * 0.92 - gThick * 1.7 - 0.045, -1.0),
               vec2(gR * (0.92 + 1.2 * gFlare) + gThick * 1.7 + 0.10, gH * 1.1 + 0.16));
  // until the last thread has snapped the two are one body
  if (a < 0.67 + 0.12 * vs) gWall = span(min(gWall.xy - gWall.zw, gBeads.xy - gBeads.zw), max(gWall.xy + gWall.zw, gBeads.xy + gBeads.zw));
  gDust = gSpray > 0.002 ? span(vec2(gR * (0.8 + gT), (gRad * 1.2 + 0.1) * arch - 0.12 * gT) - gSpray, vec2(gR * (0.8 + 1.5 * gT), (gRad * 1.85 + 0.1) * arch - 0.12 * gT) + gSpray) : gWall;
  float lt = length(gLean) * gTop;
  float in_ = max(max(gWall.x + gWall.z, gBeads.x + gBeads.z), gR * 0.92 + 0.22) + lt;   // all but the spray
  gOut = max(in_, gDust.x + gDust.z + lt);
  if (gUp <= 0.0) gOut = in_ = 0.5;
  if (gDropY < 50.0) gTop = max(gTop, gDropY + 0.2);
  // the kick fires the flash; between kicks the modelling lights stay on
  gFlash = 0.60 + 0.75 * kick + 0.12 * k;

  // the room goes dark while the drop falls: the impact lights it again.
  // Less so in silence, where it would be all but off
  float lull = 1.0 - mix(0.10, 0.28, k) * max(smoothstep(0.80, 0.93, a), (1.0 - kick) * (1.0 - smoothstep(0.0, 0.03, a)));

  // ---- camera: three quarters from above, breathing over sixteen bars ----
  float el = 0.36 + 0.10 * sin(mod(uBeatClock, 64.0) * TAU / 64.0);
  // steps back for a tall crown; never follows the kick, or the frame would pump
  float tall = clamp(height, 0.3, 1.8) * mix(0.24, 1.0, k);
  float dist = 4.9 + 0.75 * tall + 1.6 * max(tall - 1.0, 0.0);
  vec3 tgt = vec3(0.0, 0.55 + 0.20 * tall + 0.35 * max(tall - 1.0, 0.0), 0.0);
  vec3 ro = tgt + dist * vec3(0.0, sin(el), cos(el));
  vec3 fw = -vec3(0.0, sin(el), cos(el));
  vec3 upv = vec3(0.0, cos(el), -sin(el));
  vec3 rd = normalize(fw * 1.75 + vec3(uv.x, 0.0, 0.0) + upv * uv.y);

  // ---- bounds: a capped cylinder around the splash ----
  float RB = gDropY < 50.0 ? max(gOut, 0.45 + length(gDropC - gC)) : gOut;
  vec2 oc = ro.xz - gC;
  float tp = rd.y < -1e-4 ? -ro.y / rd.y : 1e5;     // flat surface
  float qa = dot(rd.xz, rd.xz), qb = dot(oc, rd.xz), qc = dot(oc, oc) - RB * RB;
  float dc = qb * qb - qa * qc;
  float t0 = 0.0, t1 = -1.0;
  if (dc > 0.0) {
    dc = sqrt(dc);
    t0 = (-qb - dc) / qa;
    t1 = (-qb + dc) / qa;
    if (rd.y < 0.0) { t0 = max(t0, (gTop - ro.y) / rd.y); t1 = min(t1, (-0.3 - ro.y) / rd.y); }
    if (t0 > tp) t1 = -1.0;      // enters under the oil: open surface
  }

  // One loop walks both legs, first the view ray, then its bounce off the open
  // oil: neighbouring pixels on different legs share the same map().
  // Up to two layers to shade: A what is hit, B a silhouette grazed on the way.
  float ppx = px / 1.75;
  vec3 col = vec3(0.0);
  vec3 pA = vec3(0.0), dA = rd, pB = vec3(0.0);
  float wA = 0.0, eA = 0.0, sA = 0.0, wB = 0.0, eB = 0.0, sB = 0.0;   // weight, step of the normal, distance there
  float cA = 0.0;                           // coverage of A
  bool bounce = false;
  vec3 o = ro, dir = rd;
  float t = t0;
  int left = 14;                            // steps the bounce may take
  // 72 steps for the view: few pixels get past 40, those just over the lip, but there it shows
  for (int i = 0; i < 88; i++) {
    float d = 1e3;
    float w = ppx * t;
    bool leave = t > t1 || (i == 71 && !bounce);
    if (i == 71 && !bounce && t <= t1 && length(o.xz + dir.xz * t - gC) < 0.8 * gR) break;   // out of steps inside the crown: its wall is black, the oil outside is not
    if (!leave) {
      vec3 p = o + dir * t;
      d = map(p);
      if (bounce) {
        if (--left < 0) break;
        // the far half of the ring has no steps left to be resolved: it dissolves, or it shows as scraps
        float cv = gDropY < 50.0 ? 1.0 : 1.0 - smoothstep(0.0, 0.30, dot(p.xz - gC - gLean * p.y, dir.xz));
        if (cv <= 0.0) break;
        cv *= 1.0 - smoothstep(0.0, 6.0, (gObj - 0.012) / (ppx * (tp + t)));
        if (cv > cA) { cA = cv; pA = p + dir * gObj * 0.85; eA = 0.016; }
        if (gObj < 0.012) break;
        t += max(min(gObj * gShear, gStep), 0.012);   // the lean and the lobes not looked at shorten the step
        continue;
      }
      if (d < (i == 70 ? 6.0 : 0.75) * w) {   // last step: skimming the wall is touching it
        if (gObj < 0.08) { pA = p; eA = max(2.1 * w, 0.0015); sA = d; wA = cA = 1.0; break; }
        // the skirt of the fillet, which ends at 0.16: dissolve it into the oil
        float cv = 1.0 - smoothstep(0.08, 0.15, gObj);
        if (cv > wB) { wB = cv; pB = p; eB = max(w, 0.0015); sB = d; }
        leave = true;
      } else {
        // grazing the silhouette: remember it, blend it over what lies behind
        if (d < 2.1 * w && gObj < 0.1) {
          float cv = 1.0 - clamp((d / w - 0.75) / 1.35, 0.0, 1.0);
          if (cv > wB) { wB = cv; pB = p; eB = 2.1 * w; sB = d; }
        }
        // the oil is met at tp, no need to creep down to it where no fillet can reach
        t += max(clamp(d * 0.9, (0.8 + 0.06 * min(float(i), 40.0)) * w, gStep), min(min(gObj * gShear, gStep) * 0.9 - 0.16, tp - t));
      }
    }
    if (leave) {
      wA = 0.0;
      if (bounce || tp > 1e4) break;
      // open oil: analytic normal
      vec3 p = ro + rd * (d < 0.75 * w ? t : tp);
      p.y = 0.0;
      vec2 v = p.xz - gC;
      float r = max(length(v), 1e-3);
      vec2 sf = surface(r);
      // what the last impact leaves: a swell and slow rings on the still axis, there
      // when the age wraps, so between two crowns the eye has something to hold
      float r0 = max(length(p.xz), 1e-3);
      float rs = gRest * (smoothstep(0.0, 0.3, r0) * exp(-0.5 * r0 * r0) * cos(r0 * 13.0 - mod(uBeatClock, 64.0) * TAU * 0.25) - 5.0 * r0 * exp(-r0 * r0 * 9.0));
      vec3 n = normalize(vec3(-sf.y * v / r - rs * p.xz / r0, 1.0).xzy);
      vec3 rf = reflect(rd, n);
      rf.y = abs(rf.y);
      float fr = 0.16 + 0.84 * pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 4.0);
      float far = exp(-0.10 * max(r - 1.2, 0.0) * max(r - 1.2, 0.0));
      gLamp = 1.0;
      gEdge = 0.0;
      col = env(rf) * 1.5 * far * fr;
      col *= lull;
      // the image of the crown rides calmer waves than the lamps do, or it shreds
      // (and without the spray, too fine to be missed there)
      gSpray = 0.0; gDust = gWall;
      if (gDropY > 50.0) RB = in_;
      dir = reflect(rd, normalize(vec3(n.x * 0.05, n.y, n.z * 0.05)));
      dir.y = max(dir.y, 0.05);
      float side = abs(v.x * dir.z - v.y * dir.x) / max(length(dir.xz), 1e-3);
      if (side > RB || (r > RB && dot(v, dir.xz) > 0.0)) break;
      bounce = true;
      o = p; dA = dir;
      wA = min(fr * 1.7, 0.8);
      t = max(0.06, r - RB);
      t1 = min(gTop / dir.y, r + RB);
    }
  }
  if (bounce) wA *= exp(-0.5 * dot(pA - o, dir));
  if (cA <= 0.0) wA = 0.0;                 // the bounce met nothing

  bool two = wB > 0.04 && (wA == 0.0 || bounce || dot(pA - pB, rd) > 0.08);
  for (int i = 0; i < 2; i++) {
    bool first = i == 0;
    if (first ? wA * cA < 0.004 || (two && wB > 0.96) : !two) continue;
    gSpec = first && bounce ? 0.0 : 1.0;
    vec3 c = shadeObj(first ? pA : pB, first ? dA : rd, first ? eA : eB, first ? sA : sB, first);
    // the image in the oil is dimmed as a whole and hides the glow behind it
    if (first) col = mix(col, c * wA, cA);
    else {
      // edges are blended as the eye sees them after the tone curve, or a bright rim stays a staircase
      c = mix(col / (1.0 + col), c / (1.0 + c), wB);
      col = c / (1.0 - c);
    }
  }

  // no banding in the glow, no channel past the shoulder
  col += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 400.0 * smoothstep(0.0, 0.01, dot(col, vec3(1.0)));
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
