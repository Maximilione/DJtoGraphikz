precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uHighTime;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;
uniform float uLineBoost;
uniform float freqa;
uniform float freqb;
uniform float size;

varying vec2 vUv;

#define PI 3.14159265359
#define TAU 6.28318530718

// Squared distance to a segment: sampling the curve as POINTS left visible
// gaps at higher frequencies (it looked like scattered dots, not a curve).
// Squared because only the minimum is needed: one sqrt after the loop
// instead of one per segment.
float segDist2(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  vec2 q = pa - ba * h;
  return dot(q, q);
}

// The curve being measured, shared by main() and walk()
vec2 gUv, gFr, gSn0, gCs0, gSd, gCd;
float gAmp, gDs, gSegs, gMinD2, gClosest;

// Distance to the segments covering the stretch [s0, s1] of the curve. The
// first vertex comes from the curve's start by angle addition, the rest by the
// recurrence that used to walk the whole curve: 4 trig per stretch instead of
// 2 per segment.
void walk(float s0, float s1) {
  float i0 = clamp(floor(s0 / gDs - 1e-3), 0.0, gSegs - 1.0);
  float i1 = clamp(floor(s1 / gDs + 1e-3), 0.0, gSegs - 1.0);
  vec2 a = gFr * (i0 * gDs);
  vec2 sa = sin(a), ca = cos(a);
  vec2 sn = gSn0 * ca + gCs0 * sa;
  vec2 cs = gCs0 * ca - gSn0 * sa;
  vec2 prev = sn * gAmp;
  for (int j = 0; j < 160; j++) {
    float fi = i0 + float(j);
    if (fi > i1) break;
    vec2 sn2 = sn * gCd + cs * gSd;
    cs = cs * gCd - sn * gSd;
    sn = sn2;
    vec2 cur = sn * gAmp;
    float d2 = segDist2(gUv, prev, cur);
    // on the outer side of a corner the two segments that meet there are at the
    // same distance: the lower index wins, in whatever order the stretches come
    if (d2 < gMinD2 * 0.99999 || (d2 < gMinD2 * 1.00001 && fi + 1.0 < gClosest)) {
      gMinD2 = min(gMinD2, d2);
      gClosest = fi + 1.0;
    }
    prev = cur;
  }
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float t = uTime;
  float lkb = 1.0 + 2.5 * uLineBoost;
  float lminW = (3.0 + 4.0 * uLineBoost) / uResolution.y;
  vec3 color = vec3(0.0);
  // portrait output: shrink the figure so it stays inside the frame
  float fit = min(1.0, uResolution.x / uResolution.y * 0.85);

  // Multiple Lissajous curves with audio-reactive parameters
  for (int curve = 0; curve < 3; curve++) {
    float fc = float(curve);
    // audio stays small on the frequencies (uBass * 2 warped the whole figure on
    // every kick) and enters the phase through a clock, not as a jump per hat
    float freqA = freqa + fc + uBass * 0.35;
    float freqB = freqb + fc * 0.7 + uMid * 0.2;
    float phase = t * (0.3 + fc * 0.1) + uHighTime * 0.15 * fc;
    float amplitude = (size + fc * 0.02 + uBeat * 0.05) * fit;

    // far outside the figure the glow is under 1% of its peak: skip the curve
    if (max(abs(uv.x), abs(uv.y)) > amplitude + 0.25) continue;
    // The curve is a polyline: segments follow the frequency, a fixed 72 showed
    // its corners at the high end, and burned them on the slow default curves
    // for nothing (40 per cycle: at 20 the default 2:3 figure was a visible polygon)
    float segs = clamp(ceil(max(freqA, freqB) * 40.0), 96.0, 160.0);
    float ds = TAU / segs;
    gUv = uv; gAmp = amplitude; gDs = ds; gSegs = segs;
    gFr = vec2(freqA, freqB);
    gSn0 = sin(vec2(phase, phase * 0.7));
    gCs0 = cos(vec2(phase, phase * 0.7));
    gSd = sin(gFr * ds);
    gCd = cos(gFr * ds);
    gMinD2 = 1e4;
    gClosest = 0.0;

    // Measuring every segment for every pixel was the whole cost of this
    // effect (3 x 160 steps, 12 ms a frame at 1080p). The curve is
    // A sin(f s + p) on both axes, so the stretches of s that can hold the
    // nearest segment are found in closed form instead, and only those are
    // measured: same minimum, to 1.5e-5. "1" is the slower axis, "2" the other.
    bool sw = freqB < freqA;
    float f1 = sw ? freqB : freqA, f2 = sw ? freqA : freqB;
    float u1 = sw ? uv.y : uv.x, u2 = sw ? uv.x : uv.y;
    vec2 ph0 = atan(gSn0, gCs0);               // the phases, brought back to -PI..PI
    float p1 = sw ? ph0.y : ph0.x, p2 = sw ? ph0.x : ph0.y;
    float invA = 1.0 / amplitude;
    // a chord is never farther from its arc than this
    float sag = amplitude * ds * ds * 0.125 * length(gFr * gFr);

    // 1) an upper bound: the curve crosses this pixel's line u1 twice per turn
    // of axis 1, and each crossing is a point of the curve at a known distance
    float uc = clamp(u1 * invA, -1.0, 1.0);
    float a0 = asin(uc);
    float e1 = u1 - uc * amplitude;            // pixel beside the figure
    vec2 cross0 = vec2(a0, PI - a0) - p1;
    cross0 += TAU * ceil(-cross0 / TAU);
    float ub2 = 1e4;
    for (int k = 0; k < 16; k++) {
      vec2 sc = (cross0 + TAU * float(k)) / f1;
      if (min(sc.x, sc.y) > TAU) break;
      vec2 dy = amplitude * sin(f2 * sc + p2) - u2;
      vec2 c2 = dy * dy + step(TAU, sc) * 1e4;
      ub2 = min(ub2, min(c2.x, c2.y));
    }
    // 2) a segment that close has its arc inside the square of half side `rr`
    // around the pixel (the two sag: polyline to curve and back; 1e-3: asin).
    // On axis 1 that is two arcs of angle per turn, each a short stretch of s;
    // a stretch is walked only if axis 2 is inside the square somewhere on it.
    float rr = sqrt(ub2 + e1 * e1) + 2.0 * sag + 1e-3;
    vec2 al = asin(clamp((vec2(u1, u2) - rr) * invA, -1.0, 1.0)) - 1e-3;
    vec2 ah = asin(clamp((vec2(u1, u2) + rr) * invA, -1.0, 1.0)) + 1e-3;
    vec2 wd = ah - al;
    vec2 arc0 = vec2(al.x, PI - ah.x) - p1;
    arc0 += TAU * ceil(-(arc0 + wd.x) / TAU);
    vec2 row0 = vec2(al.y, PI - ah.y);
    for (int k = 0; k < 16; k++) {
      vec2 sA = (arc0 + TAU * float(k)) / f1;
      if (min(sA.x, sA.y) > TAU) break;
      vec2 sB = min(sA + wd.x / f1, TAU);
      sA = max(sA, 0.0);
      // axis 2 over the stretch, against its own two arcs
      vec2 tx = mod(f2 * sA.x + p2 - row0, TAU);
      vec2 ty = mod(f2 * sA.y + p2 - row0, TAU);
      vec2 dl = f2 * (sB - sA);
      if (sA.x <= sB.x && (min(tx.x, tx.y) <= wd.y || max(tx.x, tx.y) + dl.x >= TAU)) walk(sA.x, sB.x);
      if (sA.y <= sB.y && (min(ty.x, ty.y) <= wd.y || max(ty.x, ty.y) + dl.y >= TAU)) walk(sA.y, sB.y);
    }
    float minD2 = gMinD2;
    float closestI = gClosest;
    float minDist = sqrt(minD2);
    float closestT = closestI / segs;

    // beam dwell: the CRT spot lingers where the curve turns, so turning points burn hot
    float s = closestT * TAU;
    vec2 vel = vec2(freqA, freqB) * cos(vec2(freqA, freqB) * s + vec2(phase, phase * 0.7));
    float dwell = clamp(1.0 / (0.35 + length(vel) / max(freqA, freqB)), 0.6, 2.2);
    // a comet running each curve: direction of travel, beat accent on the line
    float head = fract(t * 0.25 + fc * 0.33 - closestT);
    float comet = pow(1.0 - head, 8.0);

    // Glow around the curve
    float glow = 0.004 * (1.0 + uLineBoost) / (minDist + 0.002);
    glow = pow(glow, 1.4);
    glow = min(glow, 3.0);

    // Line
    float line = smoothstep(max(max(0.005 * lkb, lminW), min(fwidth(minDist), 0.01) * 1.5), 0.0, minDist);

    // Color varies along curve parameter
    vec3 cColor = curve == 0 ? uColor1 : (curve == 1 ? uColor2 : uColor3);

    // Add rainbow shift along curve
    float hueShift = closestT + t * 0.1;
    // drift toward the next palette colour (all toward colour 3 collapsed the palette)
    vec3 nx = curve == 0 ? uColor2 : (curve == 1 ? uColor3 : uColor1);
    cColor = mix(cColor, nx, sin(hueShift * TAU) * 0.3 + 0.3);

    float opacity = 1.0 - fc * 0.15;
    color += cColor * ((glow * 0.2 + line) * dwell + line * comet * (1.0 + 2.0 * uBeat)) * opacity;
  }

  // Central dot
  float centerDot = 0.005 / (length(uv) + 0.005);
  color += mix(uColor1, uColor2, 0.5) * centerDot * 0.3;

  // Beat flash
  color *= 1.0 + uBeat * 0.5;

  // hue-preserving clip: crossings stay coloured instead of clipping white on RGBA8
  color /= max(1.0, max(color.r, max(color.g, color.b)));
  gl_FragColor = vec4(color, 1.0);
}
