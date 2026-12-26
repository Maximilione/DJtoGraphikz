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

uniform float spikes;
uniform float height;
uniform float viscosity;
uniform float orbit;
uniform float orbitClock;

// Ferrofluido: a pool of black gloss on a turned steel plate that the magnet
// pulls up into a hedgehog. The liquid is a height field over the plate, read
// through a point below it (DEEP): every spike is a line from that point, so
// the crown fans out along the dome's normals. Spikes sit on a hexagonal
// lattice; each has one height, taken at its own centre: magnet field * the
// beat's wave, which leaves the magnet and reaches the rim a quarter beat
// later. Everything behind is lit from the back: the spikes are black against
// it and the light only survives on their edges.
//
// No distance steps: drawn together towards DEEP the plate's space maps lines to
// lines, so the ray walks the lattice cell by cell and asks each spike once, at
// the point where it passes closest. A hit is bracketed before it is refined,
// which keeps far spikes whole behind near ones.

const float TAU = 6.2831853;
const float DEEP = 0.95;

float gDens, gAmp, gDome, gPool, gTwist, gVisc, gBeat, gTop;
vec2 gMag, gShake;
mat2 gRot;

float hash21(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1137) + 0.07);
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}

// centre of the hexagonal cell p falls in (neighbours are 1 apart)
vec2 hexCell(vec2 p) {
  const vec2 s = vec2(1.0, 1.7320508);
  vec2 a = s * floor(p / s + 0.5);
  vec2 b = s * (floor(p / s) + 0.5);
  vec2 da = p - a, db = p - b;
  return dot(da, da) < dot(db, db) ? a : b;
}

// one beat of a spike: out fast, a little too far, then back down like honey,
// to a floor: between beats the magnet still holds the crown up against the light.
// Periodic in x, so the wave's delay never opens a seam at the beat
float surge(float x) {
  x = fract(x);
  float up = smoothstep(0.0, 0.11, x);
  float fall = 0.32 + 0.68 * exp(-gVisc * max(x - 0.11, 0.0));
  float tail = 0.32 + 0.68 * exp(-gVisc * 0.89);
  float o = (x - 0.13) / 0.05;
  return mix(tail, fall, up) + 0.2 * exp(-o * o);
}

// the tallest ones give in softly, so the crown stays in the frame
float cap(float s) {
  float over = max(s - 0.5, 0.0);
  return s - over + 0.24 * (1.0 - exp(-over / 0.24));
}

// height of the spike standing on lattice point c
float rise(vec2 c) {
  vec2 cw = (c / gDens) * gRot;          // back to the plate's axes
  vec2 cm = cw - gMag;
  float cd = dot(cm, cm);
  float s = gAmp * exp(-1.9 * cd) * surge(gBeat - 0.22 * sqrt(cd))
          * smoothstep(0.98, 0.72, dot(cw, cw)) * (0.86 + 0.22 * hash21(c));
  return cap(s);
}

// Everything below works in the drawn-together space: P = p * DEEP / (DEEP + p.y)
float lift(float Y) { return Y * DEEP / (DEEP - Y); }

// mids comb the spikes sideways, hats shake the points only
vec2 warp(vec3 P) {
  return P.xz + (gTwist * vec2(-P.z, P.x) + gShake * P.y) * P.y;
}

float pool(vec2 q) {
  vec2 m = q - gMag;
  // round shoulder at the shore, below the plate past it
  float shore = 1.0 - min((1.0 - dot(q, q)) * 2.0, 1.0);
  return (gPool + gDome * exp(-2.2 * dot(m, m))) * (1.0 - shore * shore * shore);
}

// flank of a spike, 1 on the axis .. 0 on the cell's edge; d2 = squared distance
const float ROUND = 0.0016;
float flank(float d2) {
  return clamp(1.0 - (sqrt(4.0 * d2 + ROUND) - 0.04) * 1.0402, 0.0, 1.0);
}

// how fast the profile below climbs with k
float climb(float k) { return 2.0 * k * (k + 2.0) / ((k + 1.0) * (k + 1.0)); }

// height over the liquid, given the spike (centre c, height s) that owns the cell
float field(vec3 P, vec2 c, float s, out float pr) {
  vec2 q = warp(P);
  vec2 v = gRot * q * gDens - c;
  float k = flank(dot(v, v));
  pr = 2.0 * k * k / (k + 1.0);          // a soft foot: a sharper one squeezes the lamps into dots
  return lift(P.y) - pool(q) - s * pr;
}

// soft-edged box, 1 inside
float slab(float v, float a, float b, float e) {
  return smoothstep(a - e, a + e, v) * (1.0 - smoothstep(b - e, b + e, v));
}

float gFlash;

// the haze behind: one wide backlight, colour 1 on the left, 2 on the right,
// hanging low so the crown stands against it and the corners stay black
vec3 backdrop(vec3 rd) {
  vec2 w = rd.xy / max(-rd.z, 0.05) - vec2(0.0, -0.085);
  vec3 tint = mix(uColor1, uColor2, smoothstep(-0.38, 0.38, w.x));
  w.y *= w.y > 0.0 ? 1.0 : 1.5;
  float d2 = w.x * w.x * 0.55 + w.y * w.y * 1.3;
  float g = exp(-d2 * 26.0);
  float core = exp(-d2 * 90.0);
  return (tint * (g * 0.34 + core * 0.25) + vec3(0.30) * core) * (0.55 + 0.75 * gFlash) * step(rd.z, 0.0);
}

// what the black liquid mirrors
// blur = how much of the room one pixel sees: thin points melt the lamps together
// low = 0 at the shore, where the plate stands between the liquid and the lamps
vec3 studio(vec3 r, float k, float blur, float low) {
  vec3 c = vec3(0.0);
  float ax = max(abs(r.x), 1e-3);
  vec2 s = r.yz / ax;
  float box = slab(s.x, 0.05, 1.7, 0.12) * slab(s.y, -0.42, 0.06, 0.10 + blur) / (1.0 + blur);
  c += ((r.x < 0.0 ? uColor1 : uColor2) + 0.12) * box * low * (2.4 + 1.8 * gFlash);
  // the high white strip
  vec2 h = r.xz / max(r.y, 1e-3);
  c += vec3(1.0) * slab(h.y, 0.05, 0.40, 0.06 + blur) / (1.0 + blur) * slab(h.x, -1.4, 1.4, 0.2) * step(0.02, r.y) * (1.2 + 2.6 * uHigh) * k;
  // two tubes on the back wall: the still pool draws them as clean lines
  vec2 b = r.xy / max(-r.z, 1e-3);
  float tubes = slab(b.y, 0.255, 0.285, 0.006) + 0.7 * slab(b.y, 0.60, 0.62, 0.006);
  c += vec3(1.0) * tubes * slab(b.x, -0.75, 0.75, 0.05) * step(r.z, 0.0) * 2.2 * (1.0 - k);
  // a narrow lamp over each shoulder of the camera: the shine on the near faces
  vec2 n = r.xy / max(r.z, 1e-3);
  float key = slab(abs(n.x), 0.27, 0.44, 0.09 + blur) / (1.0 + 2.5 * blur) * slab(n.y, -1.6, 2.2, 0.5) * step(0.0, r.z);
  c += ((n.x < 0.0 ? uColor1 : uColor2) + 0.12) * key * low * (2.6 + 1.8 * gFlash);
  // the backlight at grazing angles: this is the white rim
  c += mix(vec3(0.8), mix(uColor1, uColor2, smoothstep(-0.5, 0.5, r.x)), 0.35)
     * smoothstep(0.60, 1.0, -r.z) * exp(-mix(18.0, 5.0, k) * max(r.y, 0.0) * r.y) * (1.0 + 1.4 * gFlash);
  return c;
}

float vnoise(float x) {
  float i = floor(x), f = x - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(hash21(vec2(i, 3.0)), hash21(vec2(i + 1.0, 3.0)), f);
}

// lathe-turned disc: the grooves run around, so each lamp smears into a fan
vec3 plate(vec3 p, vec3 rd, float foot) {
  float r = length(p.xz);
  vec2 rad = p.xz / max(r, 1e-4);
  vec3 T = vec3(-rad.y, 0.0, rad.x);
  float fine = clamp(1.0 - foot * 60.0, 0.0, 1.0);
  float groove = 0.62 + 0.38 * mix(0.5, vnoise(r * 34.0), clamp(1.0 - foot * 18.0, 0.0, 1.0))
               + 0.30 * (vnoise(r * 120.0) - 0.5) * fine;
  vec3 c = vec3(0.0);
  vec3 L[3];
  L[0] = normalize(vec3(-1.0, 0.45, -0.25));
  L[1] = normalize(vec3(1.0, 0.45, -0.25));
  L[2] = normalize(vec3(0.0, 0.22, -1.0));
  for (int i = 0; i < 3; i++) {
    vec3 H = normalize(L[i] - rd);
    float th = dot(H, T);
    float a = exp(-th * th * (i == 2 ? 60.0 : 26.0)) * smoothstep(0.45, 1.0, H.y);
    c += (i == 0 ? uColor1 * 0.6 : i == 1 ? uColor2 * 0.6 : vec3(0.42)) * a;
  }
  c = c * groove * (0.55 + 0.75 * gFlash) + vec3(0.034) * groove;
  // the mirrored dome, blurred by the steel: it eats the light in front of it
  vec3 rf = vec3(rd.x, -rd.y, rd.z);
  vec3 e = vec3(1.0 + 0.55 * gTop, gTop + 0.05, 1.0 + 0.55 * gTop);
  vec3 o = p / e, v = rf / e;
  float tb = max(-dot(o, v) / dot(v, v), 0.0);
  float miss = length(o + v * tb);
  c *= mix(0.35, 1.0, smoothstep(0.55, 1.25, miss));
  // contact shadow
  c *= smoothstep(0.97, 1.25, r) * 0.8 + 0.2;
  float px = max(foot, 0.004);
  // the meniscus: where the liquid wets the steel it draws a thread of light,
  // strongest towards the camera. Without it the front is black on black
  float m = (r - 1.012) / (px + 0.004);
  float front = smoothstep(-0.15, 1.0, rad.y);
  c += mix(vec3(0.6), mix(uColor1, uColor2, smoothstep(-0.6, 0.6, rad.x)), 0.35 + 0.45 * abs(rad.x))
     * front * (0.34 + 0.35 * gFlash) * (exp(-m * m) + 0.16 * exp(-max(r - 1.0, 0.0) * 22.0));
  // machined steps and the disc's bright lip
  c *= 1.0 - 0.75 * smoothstep(px + 0.008, 0.0, abs(r - 1.42));
  c += c * 2.2 * smoothstep(px + 0.006, 0.0, abs(r - 1.445));
  c += c * 3.5 * smoothstep(px + 0.012, 0.0, abs(r - 1.86));
  return c * smoothstep(1.88 + px, 1.88 - px, r);
}

void main() {
  float unit = min(uResolution.y, uResolution.x / 1.6);
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / unit;

  float k = smoothstep(0.03, 0.3, uEnergy);
  float hit = uBassHit * k;
  gFlash = hit;
  gDens = clamp(spikes, 3.0, 14.0);
  gVisc = mix(4.2, 0.7, clamp(viscosity, 0.0, 1.0));
  gBeat = mod(uBeatClock, 1024.0);
  float breath = 0.5 + 0.5 * sin(mod(uTime * 0.7, TAU));
  float hgt = clamp(height, 0.0, 1.6);
  gAmp = hgt * k * (0.38 + 0.10 * uBass + 0.14 * hit);
  gDome = 0.05 + 0.07 * breath * (1.0 - k) + k * (0.10 + 0.20 * uBass + 0.08 * hit);
  gPool = 0.05;
  gTop = gPool + gDome + cap(gAmp * 1.30);
  float tt = mod(uTime, TAU);
  gTwist = 0.60 * k * uMid * sin(mod(uTime * 0.9, TAU));
  gShake = 0.50 * k * uHigh * vec2(sin(tt * 47.0), cos(tt * 39.0));

  // the magnet hops between four places, once a bar, and the liquid runs after it
  float bar = floor(gBeat / 4.0);
  float go = clamp(gBeat - bar * 4.0, 0.0, 1.0);
  go = 1.0 - (1.0 - go) * (1.0 - go) * (1.0 - go);
  float a0 = (bar - 1.0) * TAU * 0.25 * 3.0 + 0.6, a1 = bar * TAU * 0.25 * 3.0 + 0.6;
  gMag = mix(vec2(cos(a0), sin(a0)), vec2(cos(a1), sin(a1)), go) * mix(0.12, 0.30, k);
  float ang = mod(orbitClock * 0.15, TAU);
  gRot = mat2(cos(ang), sin(ang), -sin(ang), cos(ang));

  // upright frames have no room at the sides: lean after the magnet
  uv.x += gMag.x * 0.6 * k * smoothstep(1.5, 0.9, uResolution.x / uResolution.y);

  vec3 ro = vec3(0.0, 0.92, 4.0);
  vec3 fw = normalize(vec3(0.0, 0.35, 0.0) - ro);
  vec3 up = vec3(0.0, -fw.z, fw.y);
  const float F = 2.05;
  vec3 rd = normalize(vec3(uv.x, 0.0, 0.0) + up * uv.y + fw * F);
  float px = 1.0 / (unit * F);

  // ---- plate and wall ----
  vec3 col = backdrop(rd);
  if (rd.y < 0.0) {
    float tp = -ro.y / rd.y;
    vec3 P = ro + rd * tp;
    float foot = px * tp / max(-rd.y, 0.02);
    float r = length(P.xz);
    float on = smoothstep(1.89 + foot, 1.89 - foot, r);
    col = mix(col * smoothstep(1.7, 2.6, r), plate(P, rd, foot), on);
  }

  // ---- the liquid ----
  // two points of the ray, drawn together: the line through them is the ray
  float tb = rd.y < 0.0 ? min(6.5, -ro.y / rd.y) : 6.5;
  vec3 A = ro + rd * 2.0, D = ro + rd * tb;
  A *= DEEP / (DEEP + A.y);
  D = D * DEEP / (DEEP + D.y) - A;
  D /= max(length(D.xz), 1e-4);          // one unit of l = one unit on the plate
  float B = dot(A.xz, D.xz), C = B * B - dot(A.xz, A.xz) + 1.04;
  if (tb > 2.0 && C > 0.0) {
    C = sqrt(C);
    float l = -B - C, l1 = -B + C;
    float roof = gTop * DEEP / (DEEP + gTop);
    if (D.y < 0.0) { l = max(l, (roof - A.y) / D.y); l1 = min(l1, -A.y / D.y); }
    else l1 = min(l1, (roof - A.y) / max(D.y, 1e-4));
    float a = 0.0, b = 0.0, s = 0.0, pr, line = 0.0, inner = 0.0, gap = 1.0, point = 0.0;
    vec2 c = vec2(0.0);
    bool found = false;
    float Fl = field(A + D * l, vec2(99.0), 0.0, pr), dump;
    for (int i = 0; i < 40; i++) {
      if (l >= l1) break;
      vec3 P = A + D * l;
      vec2 q = warp(P);
      vec2 dq = D.xz + gTwist * vec2(-D.z, D.x) * P.y + (gTwist * vec2(-P.z, P.x) + 2.0 * gShake * P.y) * D.y;
      vec2 g = gRot * q * gDens, dg = gRot * dq * gDens;
      c = hexCell(g + dg * 0.0005);
      g -= c;
      // way out of the hexagon
      vec3 gn = vec3(g.x, 0.5 * g.x + 0.8660254 * g.y, -0.5 * g.x + 0.8660254 * g.y);
      vec3 dn = vec3(dg.x, 0.5 * dg.x + 0.8660254 * dg.y, -0.5 * dg.x + 0.8660254 * dg.y);
      vec3 w = (0.5 - gn * sign(dn)) / max(abs(dn), 1e-4);
      float ex = min(l + max(min(w.x, min(w.y, w.z)), 0.0) + 0.001, l1);
      s = rise(c);
      // passes over everything in this cell
      float Yl = P.y + min(D.y * (ex - l), 0.0);
      if (lift(Yl) > gPool + gDome + s + 0.02) {
        P = A + D * ex;
        Fl = lift(P.y) - pool(warp(P));
        gap = 1.0;
        l = ex;
        continue;
      }
      // where the ray comes closest to the flank: past the axis if it is falling
      float g2 = dot(dg, dg), lc = -dot(g, dg) / g2;
      vec2 v = g + dg * lc;
      float d2 = dot(v, v), k = flank(d2), R = sqrt(4.0 * d2 + ROUND);
      float yd = D.y * 1.3;
      float lm = clamp(l + lc - yd * R / max(4.16 * s * climb(k) * g2, 0.02 * g2), l, ex);
      vec3 M = A + D * lm;
      float Fm = field(M, c, s, pr), y = lift(M.y);
      float slope = s * 4.16 * climb(k) * sqrt(d2) / R * gDens * DEEP / (DEEP + y);
      float off = Fm / (sqrt(1.0 + slope * slope) * px * 4.0);     // in pixels
      if (Fm < 0.0) { a = l; b = lm; inner = (1.0 - smoothstep(0.3, 1.3, -off)) * smoothstep(0.015, 0.09, s * pr); found = true; break; }
      float Fe = field(A + D * ex, c, s, dump);
      if (Fe < 0.0) { a = lm; b = ex; found = true; break; }
      // low over the smooth skin the lowest pass is not the spike's: take the
      // bottom of the parabola through the three heights
      if (s * pr < 0.05 && y < 0.35 && min(Fl, Fe) < 0.6 * (ex - l)) {
        float u = 0.5 * (ex - l), Fc = field(A + D * (l + u), c, s, dump);
        float lv = clamp(l + u - 0.5 * u * (Fe - Fl) / max(Fe + Fl - 2.0 * Fc, 1e-6), l, ex);
        float Fv = field(A + D * lv, c, s, dump);
        // once more, on the slope there
        if (Fv < 0.02) {
        float hv = 0.02 / gDens, F0 = field(A + D * (lv - hv), c, s, dump), F1 = field(A + D * (lv + hv), c, s, dump);
        float lw = clamp(lv - 0.5 * hv * (F1 - F0) / max(F1 + F0 - 2.0 * Fv, 1e-6), l, ex);
        float Fw = field(A + D * lw, c, s, dump);
        if (Fw < Fv) { lv = lw; Fv = Fw; }
        }
        if (Fv < 0.0) { a = l; b = lv; found = true; break; }
        off = min(off, Fv / (px * 4.0));
      }
      Fl = Fe;
      float near = 1.0 - smoothstep(0.3, 1.3, off);
      if (near > line) { line = near; gap = 0.0; point = pr * smoothstep(0.0, 0.12, s); }
      gap = max(gap, Fe);
      l = ex;
    }
    vec3 rimc = mix(vec3(0.8), mix(uColor1, uColor2, smoothstep(-0.5, 0.5, uv.x)), 0.3) * (0.70 + 0.75 * gFlash);
    // it never rose off the skin after the near miss, or ran down into the shore: no edge there
    line *= smoothstep(1.4, 3.5, gap / (px * 4.0));
    if (found) {
      for (int i = 0; i < 9; i++) {
        float m = 0.5 * (a + b);
        if (field(A + D * m, c, s, pr) < 0.0) b = m; else a = m;
      }
      vec3 P = A + D * b;
      vec3 p = P * DEEP / (DEEP - P.y);
      float t = dot(p - ro, rd);
      vec2 h = vec2(1.0, -1.0) * px * t * 0.5;
      vec3 n = vec3(0.0), e;
      float tip;
      for (int i = 0; i < 4; i++) {
        e = i == 0 ? h.xyy : i == 1 ? h.yyx : i == 2 ? h.yxy : h.xxx;
        vec3 E = p + e;
        n += e * field(E * DEEP / (DEEP + E.y), c, s, tip);
      }
      n = normalize(n);
      n -= rd * max(dot(n, rd), 0.0);
      n /= max(length(n), 1e-3);
      tip = pr * smoothstep(0.0, 0.12, s);
      // down in the valleys a grazing edge is narrower than a pixel: unlit, or it breaks into dots
      float nv = clamp(dot(n, -rd), 0.35 * k * (1.0 - smoothstep(0.02, 0.10, tip)), 1.0);
      float f = 1.0 - nv; f = 0.09 + 0.91 * f * f * f * sqrt(f);
      vec3 r = reflect(rd, n);
      // the valleys see mostly other spikes
      float open = mix(1.0, 0.28 + 0.72 * smoothstep(0.02, 0.55, tip), k);
      // the spike's half width here, in pixels
      float wide = (1.0 - pow(pr, 0.6667) + 0.04) * 0.5 / gDens * (DEEP + p.y) / DEEP / (px * t);
      vec3 liq = studio(r, k, min(1.6 / wide, 2.0) * smoothstep(0.02, 0.10, s), smoothstep(0.0, 0.10, p.y)) * f * open;
      // light bleeding round the flanks: keeps the white edge whole where the
      // mirrored one is thinner than a pixel
      liq += mix(vec3(0.8), mix(uColor1, uColor2, smoothstep(-0.7, 0.7, n.x)), 0.35)
           * smoothstep(0.42, 0.0, nv) * (1.0 - n.y * n.y) * (0.32 + 0.35 * gFlash) * open * k;
      // hats light the points, not the ones aimed at the camera
      liq += uColor3 * pow(tip, mix(22.0, 5.0, uHigh)) * (0.4 + 2.4 * uHigh + 1.0 * hit) * smoothstep(0.8, 0.4, nv) * k;
      liq = mix(liq, rimc, inner * smoothstep(0.6, 0.3, nv) * 0.6);
      col = mix(col, liq + 0.002, smoothstep(0.0, 2.0 * px * t, p.y));
    }
    col = mix(col, rimc + uColor3 * 2.0 * uHigh * k * smoothstep(0.45, 0.95, point), line * 0.6);
  }

  // half a step of noise: the haze is one long gradient
  col += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) * 0.006 * smoothstep(0.0, 0.02, col);
  gl_FragColor = vec4(col, 1.0);
}
