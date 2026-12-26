precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uBassHit;
uniform float uBassTime;
uniform float uBeatClock;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;

varying vec2 vUv;

uniform float links;
uniform float tilt;
uniform float drops;
uniform float tension;

// Catena: one stud-link anchor chain, links as big as cars, hauled through the
// frame. Unit = the radius of the bar, proportions of a real stud link (12 long,
// 7.2 wide, one link every 8), so neighbours touch exactly and never cross.
// Two families, half a period apart and turned 90 degrees: two distances a step.
// Beat: yanked up by more than half a link, then its weight takes part of it back:
// one link a bar, the same pace as the slow climb at rest, so the two never drift
// apart. A damped sideways wave climbs it. Kick: the contacts flash and throw water. Mids twist
// it, hats light the drops. Every 16th beat the pull eases, the links part, and
// the next kick slams them shut.

const float TAU = 6.2831853;
const float BEND = 2.6;       // centreline radius of the bends
const float HALF = 2.4;       // half length of the straight sides
const float FOC = 1.25;
// takes the noise lattice off the axes of the bars, a different way each octave
const mat3 SKEW = mat3(0.4926, 0.7926, -0.3593, -0.6365, 0.6097, 0.4724, 0.5935, -0.0040, 0.8049);

float gOff;    // how far the chain has been hauled, wrapped on 2 links
float gTurn;   // how many times it wrapped: the links keep their names
float gStep;   // distance between two links (shrinks when slack)
float gSlack;
float gAmp;    // sideways wave: amplitude and height of its front
float gFront;
float gYaw;
float gTwist;
float gPx;     // pixel footprint per unit of distance

float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hash31(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }

float noise3(vec3 p) {
  vec3 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(mix(mix(hash31(i), hash31(i + e.yxx), f.x), mix(hash31(i + e.xyx), hash31(i + e.yyx), f.x), f.y),
             mix(mix(hash31(i + e.xxy), hash31(i + e.yxy), f.x), mix(hash31(i + e.xyy), hash31(i + e.yyy), f.x), f.y), f.z);
}

float noise2(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }

float wave(float y) {
  float e = (y - gFront) * 0.16;
  return gAmp * exp(-e * e) * sin((y - gFront) * 0.55);
}

// one link in its own plane (xy), bar radius 1, with its stud
float link(vec3 q) {
  float ring = length(vec2(length(vec2(q.x, q.y - clamp(q.y, -HALF, HALF))) - BEND, q.z)) - 1.0;
  float ax = abs(q.x);
  float stud = length(vec3(max(ax - BEND, 0.0), q.yz)) - 0.56 - 0.34 * smoothstep(0.0, 1.9, ax);
  float h = max(0.4 - abs(ring - stud), 0.0);
  return min(ring, stud) - h * h * 0.625;
}

// chain space -> the frame of the nearest link of one family
vec3 toLink(vec3 p, float fam, out float id) {
  float y = p.y - gOff - fam * gStep;
  float j = floor(y / (2.0 * gStep) + 0.5);
  id = mod(j - gTurn, 8.0) * 2.0 + fam;
  vec3 q = vec3(p.x, y - j * 2.0 * gStep, p.z);
  if (fam > 0.5) q = vec3(q.z, q.y, -q.x);
  float a = gSlack * 0.13 * sin(id * 2.4 + 1.0);
  q.xy += a * vec2(-q.y, q.x);
  return q;
}

vec3 bend(vec3 p) {
  p.x -= wave(p.y);
  p.xz = rot(gYaw + gTwist * p.y) * p.xz;
  return p;
}

float map(vec3 p) {
  p = bend(p);
  float id;
  float a = link(toLink(p, 0.0, id)), b = link(toLink(p, 1.0, id));
  float h = max(0.32 - abs(a - b), 0.0);   // a tight fillet where the links touch
  return min(a, b) - h * h * 0.78;
}

// value noise with its gradient: one fetch of the 8 corners instead of four
vec4 noised(vec3 p) {
  vec3 i = floor(p), f = p - i;
  vec3 u = f * f * (3.0 - 2.0 * f), du = 6.0 * f * (1.0 - f);
  vec2 e = vec2(0.0, 1.0);
  float a = hash31(i), b = hash31(i + e.yxx), c = hash31(i + e.xyx), d = hash31(i + e.yyx);
  float g = hash31(i + e.xxy), h = hash31(i + e.yxy), k = hash31(i + e.xyy), l = hash31(i + e.yyy);
  vec4 x0 = vec4(a, c, g, k), x1 = vec4(b, d, h, l);
  vec4 x = mix(x0, x1, u.x), dx = x1 - x0;
  vec2 y = mix(x.xz, x.yw, u.y);
  return vec4(du * vec3(mix(mix(dx.x, dx.y, u.y), mix(dx.z, dx.w, u.y), u.z),
                        mix(x.y - x.x, x.w - x.z, u.z), y.y - y.x), mix(y.x, y.y, u.z));
}

// casting grain, xyz = slope, w = height; the fine octave goes before it
// shrinks under a pixel
vec4 grain(vec3 q, float fine) {
  q = SKEW * q;
  vec4 n = noised(q * 3.1) * vec4(0.078, 0.078, 0.078, 0.5);
  if (fine > 0.01) {
    vec4 m = noised(SKEW * q * 9.7);
    n += mix(vec4(0.0, 0.0, 0.0, 0.25), vec4(m.xyz * SKEW * 0.18, m.w * 0.5), fine);
  } else n.w += 0.25;
  return vec4(n.xyz * SKEW, n.w);
}

// a tall light: azimuth, half width, softness of what mirrors it
float strip(float az, float at, float w, float soft) {
  float d = abs(mod(az - at + 0.5 * TAU, TAU) - 0.5 * TAU);
  return 1.0 - smoothstep(w - soft, w + soft, d);
}

vec3 shade(vec3 p, vec3 rd, float t, float k, vec3 behind) {
  vec2 e = vec2(1.0, -1.0);
  float h = 0.006 + gPx * t * 0.5;
  vec3 n = normalize(e.xyy * map(p + e.xyy * h) + e.yyx * map(p + e.yyx * h) +
                     e.yxy * map(p + e.yxy * h) + e.xxx * map(p + e.xxx * h));
  vec3 bp = bend(p);
  float ia, ib;
  vec3 qa = toLink(bp, 0.0, ia), qb = toLink(bp, 1.0, ib);
  float la = link(qa), lb = link(qb);
  bool first = la < lb;
  float seam = smoothstep(0.0, 0.30, abs(la - lb));   // 0 where one link turns into the other
  vec3 q = first ? qa : qb;
  float id = first ? ia : ib;

  // cast iron: pits and scale, fixed to the link
  vec3 s = q + id * 7.3;
  float fine = 1.0 - smoothstep(0.03, 0.09, gPx * t);
  // seen on edge the grain would stretch into hair: it lies down first
  float face0 = dot(n, -rd), lay = smoothstep(0.10, 0.65, face0);
  vec4 gr = grain(s, fine * lay);
  gr = vec4(gr.xyz * lay, mix(0.5, gr.w, 0.3 + 0.7 * lay));
  float h0 = gr.w;
  vec3 g = gr.xyz;
  if (!first) g = vec3(-g.z, g.y, g.x);   // back from the turned family
  g.xz = g.xz * rot(gYaw + gTwist * p.y);
  float rust = smoothstep(0.50, 0.95, noise3(SKEW * s * 0.8) + 0.55 * (h0 - 0.5));
  float wet = 1.0 - 0.75 * rust;

  // water running down the bars: columns around the bar, beads at their own pace
  float side = q.x < 0.0 ? -1.0 : 1.0;
  float around = atan(q.z, abs(q.x) - BEND) / TAU * 11.0;
  float colm = floor(around);
  float hc = hash21(vec2(colm + side * 23.0, id));
  float run = q.y * 0.55 + uTime * (0.22 + 0.5 * hc) + hc * 17.0;
  float hb = hash21(vec2(floor(run), colm + side * 31.0 + id * 3.0));
  float hs = fract(hb * 91.7), hx = fract(hb * 317.3);
  float vert = 1.0 - smoothstep(HALF, HALF + 1.4, abs(q.y));
  float live = step(1.0 - 0.42 * clamp(drops, 0.0, 2.0), hb) * vert * smoothstep(1.1, 1.5, abs(q.x));
  // seen edge on a bead is a one pixel dash: gone before the silhouette
  live *= smoothstep(0.15, 0.42, face0);
  // on the surface, in bar units: a heavy foot, a tail drawn out above it
  vec2 bc = vec2((around - colm - 0.5 - 0.44 * (hx - 0.5)) * 0.571, (fract(run) - 0.3) * 1.82);
  bc.x += 0.03 * sin(q.y * 5.0 + hx * 40.0) * smoothstep(0.0, 0.3, bc.y);
  float size = 0.05 + 0.12 * hs * hs;
  vec2 bq = bc / size;
  if (bq.y > 0.0) bq = vec2(bq.x * (1.0 + 0.35 * bq.y), bq.y * (0.30 + 0.25 * hx));
  float br = length(bq);
  float bead = (1.0 - smoothstep(0.55, 1.15, br)) * live;
  float trail = smoothstep(size * 0.8, 0.0, abs(bc.x)) * smoothstep(0.0, 0.1, bc.y) * smoothstep(1.2, 0.1, bc.y) * live;

  vec3 n0 = n;
  n = normalize(n - g * seam * (0.20 + 0.35 * rust) * (1.0 - 0.8 * max(bead, trail)));
  // the skin the slow blade slides on: a third of the grain
  vec3 ns = normalize(n0 - g * seam * 0.07);
  // the drop is a dome: it turns the normal, so it mirrors its own small lights
  vec3 across0 = normalize(vec3(n0.z, 0.0, -n0.x) + vec3(1e-4, 0.0, 0.0)) * -side;
  n = normalize(n + (across0 * bq.x + vec3(0.0, bq.y, 0.0)) * 0.55 * bead);

  float ndv = clamp(dot(n, -rd), 0.0, 1.0);
  vec3 r = reflect(rd, n);
  float fres = 0.32 + 0.68 * pow(1.0 - ndv, 4.0);

  // what the ray cannot see: the crook of the links stays black
  float ao = clamp(0.35 + 0.65 * map(p + n * 0.9) / 0.9, 0.0, 1.0) * clamp(0.25 + 0.75 * map(p + n * 2.2) / 2.2, 0.0, 1.0);
  float ro_ = smoothstep(-0.4, 1.0, map(p + r * 1.3)) * smoothstep(-1.0, 2.0, map(p + r * 3.0));

  float az = atan(r.x, -r.z);
  float el = 1.0 - smoothstep(0.55, 0.98, abs(r.y));
  float slide = 0.22 * uHigh * sin(p.y * 0.35 + uTime * 1.7);
  float soft = mix(0.13, 0.55, max(rust, 1.0 - smoothstep(1.0, 1.9, abs(q.x))));   // the saddle of the stud would draw rings
  // a hot core inside a wide diffuser: the bar rolls off, it does not clip
  float key = (0.28 * strip(az, -1.10 + slide, 0.42, 0.40) + 2.8 * strip(az, -1.15 + slide, 0.13, soft)) * el;
  float kick = uBassHit;
  float side2 = (0.40 * strip(az, 1.85 - slide, 0.60, 0.45) + 1.5 * strip(az, 2.0 - slide, 0.22, soft)) * el;
  // the blade that walks along the flank when nothing plays
  vec3 rs = reflect(rd, ns);
  float azs = atan(rs.x, -rs.z), blAt = 1.5 * sin(uTime * 0.31);
  float bl = (0.30 * strip(azs, blAt, 0.30, 0.30) + 0.85 * strip(azs, blAt, 0.13, 0.15)) * (1.0 - smoothstep(0.55, 0.98, abs(rs.y)));
  bl *= 1.0 - 0.85 * min(side2 + 0.4 * key, 1.0);   // never a second outline beside the other two

  float dif1 = max(dot(n, normalize(vec3(-0.85, 0.35, -0.55))), 0.0);
  float dif2 = max(dot(n, normalize(vec3(0.95, 0.10, 0.15))), 0.0);
  float top = max(r.y, 0.0);

  vec3 iron = mix(vec3(0.030), vec3(0.018) + 0.060 * uColor3, rust) * (0.45 + 1.1 * h0);
  vec3 w1 = mix(uColor1, vec3(1.0), 0.35);
  float lvl = 0.75 + 0.35 * uEnergy + 0.5 * kick * k;
  vec3 c = iron * (dif1 * uColor1 * 2.6 + dif2 * uColor2 * 2.0 + 0.12) * lvl;
  c += fres * wet * ro_ * lvl * (w1 * key * 1.25 + mix(uColor2, vec3(1.0), 0.12) * side2 * 0.95);
  c += fres * wet * ro_ * vec3(0.9) * bl * mix(1.0, 0.25, k);
  c += fres * wet * (0.10 * top * top * mix(uColor1, vec3(1.0), 0.5) + 0.02 * uColor2);
  // each drop holds one small light, high on its left shoulder
  vec2 gq = (bq - vec2(sign(across0.x + 1e-4) * -0.28, 0.24)) * vec2(3.4, 2.6);
  float glint = exp(-dot(gq, gq)) * bead * (0.55 + 2.6 * uHigh);
  c *= 1.0 - 0.45 * smoothstep(0.05, 0.6, bead) * smoothstep(0.2, 1.0, br);
  c += (w1 * glint + trail * 0.05 * w1 * (1.0 + 2.0 * uHigh)) * step(0.001, drops);
  c *= ao;

  // the contacts: friction light, white-hot at the kick
  float yc = p.y - gOff - 0.5 * gStep;
  yc -= floor(yc / gStep + 0.5) * gStep;
  vec3 toC = vec3(wave(p.y) - p.x, -yc, -p.z);
  float dc = length(toC);
  toC /= max(dc, 1e-3);
  // it is a small hot light: the wet skin mirrors it, the black iron hardly takes it
  // and dies in the crevice itself, where the front bar would cut it into steps
  float face = mix(0.32, 0.04 + 0.22 * max(dot(n, toC), 0.0) + 3.0 * wet * ro_ * pow(max(dot(r, toC), 0.0), 14.0), seam);
  float fire = 0.10 + (0.25 * uBass + 2.8 * kick) * k;
  c *= 0.45 + 0.55 * seam;
  c += mix(uColor1, vec3(1.0), 0.45 * kick) * fire * (0.15 + 2.0 * mix(0.25, h0 * h0, seam)) * face * 1.4 * exp(-2.2 * max(dc - 1.0, 0.0));
  // on edge, wet iron mirrors the fog right behind it: no black outline
  float graze = 1.0 - clamp(face0, 0.0, 1.0);
  c += behind * 0.9 * graze * graze * graze * graze;
  return c;
}

// far chains, lost in the fog. x = metal, y = how much of it turns to the left light
vec2 farChain(vec2 p, float off, float px) {
  if (abs(p.x) > 5.0) return vec2(0.0);
  float y = p.y - off;
  float j = floor(y / 8.0 + 0.5);
  y -= j * 8.0;
  float d = 1e3, nx = 0.0;
  for (int i = -1; i <= 1; i++) {
    vec2 q = vec2(p.x, y - 8.0 * float(i));
    float e, m = 0.0;
    if (mod(j + float(i), 2.0) < 0.5) {
      vec2 c = vec2(q.x, q.y - clamp(q.y, -HALF, HALF));
      float l = max(length(c), 1e-3), ring = abs(l - BEND) - 1.0;
      e = min(ring, length(vec2(max(abs(q.x) - BEND, 0.0), q.y)) - 0.7);
      m = ring < 0.0 ? (l - BEND) * c.x / l : 0.0;
      if (e < d && d > 0.0) nx = m;   // the link seen on edge passes in front
    } else {
      e = length(vec2(q.x, q.y - clamp(q.y, -HALF - BEND, HALF + BEND))) - 1.0;
      if (e < d || e < 0.0) nx = q.x;
    }
    d = min(d, e);
  }
  float in_ = 1.0 - smoothstep(-px, px, d), lit = clamp(0.15 - nx, 0.0, 1.0);
  return vec2(in_, in_ * lit * lit * (1.0 - 0.55 * smoothstep(0.8, 1.1, lit)));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  vec2 uv0 = uv;
  float k = smoothstep(0.03, 0.3, uEnergy);
  float lax = 1.0 - clamp(tension, 0.0, 1.0);
  gPx = 1.0 / (uResolution.y * FOC);

  // ---- the haul ----
  float b = floor(uBeatClock), ph = uBeatClock - b;
  float b16 = mod(b, 16.0);
  float snap = 1.0 - exp(-ph * 22.0) * cos(ph * TAU * 2.6);
  float pull = mix(ph, snap * (1.0 + 1.6 * (1.0 - smoothstep(0.1, 0.9, ph))), k);
  float ease = b16 > 14.5 ? smoothstep(0.05, 0.7, ph) : b16 < 0.5 ? 1.0 - smoothstep(0.0, 0.10, ph) : 0.0;
  gSlack = ease * mix(0.35, 1.0, k) * mix(0.45, 1.0, lax);
  gStep = 8.0 - 0.85 * gSlack;
  float hauled = 0.25 * (mod(b, 64.0) + pull);   // 64 beats, 16 links: the names wrap too
  gTurn = floor(hauled * 0.5);
  gOff = gStep * (hauled - 2.0 * gTurn);
  gAmp = k * mix(0.25, 1.1, lax) * exp(-2.2 * ph) * (1.0 - ph) * (0.5 + 0.5 * uBass) * (mod(b, 2.0) < 0.5 ? 1.0 : -1.0);
  gFront = -20.0 + 46.0 * ph;
  gYaw = 0.42 + 0.16 * sin(uTime * 0.17) + 0.10 * sin(uBassTime * 0.31);
  gTwist = 0.055 * uMid * sin(uTime * 0.43 + 0.8);

  // the ground shakes with the kick, a new way each beat
  float sa = hash21(vec2(b16, 3.0)) * TAU;
  uv += 0.007 * uBassHit * k * vec2(cos(sa), sin(sa));

  // ---- camera: low, looking up, the chain leaning across ----
  float dist = 24.0 / clamp(links, 0.5, 1.8);
  mat2 lean = rot(radians(clamp(tilt, -35.0, 35.0)));
  mat2 pitch = rot(0.24);
  vec3 ro = vec3(0.0, 0.0, -dist);
  vec3 rd = normalize(vec3(uv, FOC));
  ro.yz = pitch * ro.yz; rd.yz = pitch * rd.yz;
  ro.xy = lean * ro.xy;  rd.xy = lean * rd.xy;

  // ---- behind: wet fog lit from below, two more chains lost in it ----
  // each octave on its own axes, bent by the first: no lattice shows
  vec2 fp = rot(0.65) * uv0;
  vec2 fw = vec2(noise2(fp * 1.7 + vec2(uTime * 0.04, 3.0)), noise2(rot(1.2) * fp * 1.9 + vec2(7.0, -uTime * 0.03))) - 0.5;
  float fogN = 0.50 * noise2(fp * 2.3 + fw * 1.8 + vec2(uTime * 0.05, -uTime * 0.035))
             + 0.32 * noise2(rot(0.9) * fp * 4.9 + fw * 2.6 - vec2(uTime * 0.07, uTime * 0.05))
             + 0.18 * noise2(rot(2.1) * fp * 10.3 + fw * 3.4 + vec2(uTime * 0.06, 0.0));
  fogN = smoothstep(0.05, 0.95, fogN);
  float wide = max(uResolution.x / uResolution.y / 1.7778, 1.0);   // past 16:9 the fog and the chains spread
  vec2 gl = (uv0 - vec2(0.10, -0.12)) * vec2(0.85 / wide, 1.0);
  float glow = exp(-3.6 * dot(gl, gl)) * (0.35 + 0.95 * fogN);
  vec3 fogC = mix(uColor2, uColor1, smoothstep(0.35, -0.35, uv0.x));
  float fogL = 0.14 + 0.05 * uEnergy + 0.20 * uBassHit * k;
  vec3 col = fogC * glow * fogL;
  vec2 fuv = lean * uv;
  float far = mod(uBeatClock, 32.0);
  vec2 f1 = farChain(vec2(fuv.x + 0.50 * mix(1.0, wide, 0.25), fuv.y) * 36.0, -far * 1.0, 36.0 * 1.5 / uResolution.y);
  vec2 f2 = farChain((rot(-0.30) * uv - vec2(0.42 * mix(1.0, wide, 0.25), 0.0)) * 58.0, far * 0.5, 58.0 * 1.5 / uResolution.y);
  float farL = 1.0 + 2.0 * uBassHit * k;
  if (wide > 1.15) {
    // one more each side, or the outer thirds stay empty
    vec2 f3 = farChain((rot(-0.12) * uv + vec2(0.62 * wide, 0.0)) * 50.0, far * 0.5 + 3.0, 50.0 * 1.5 / uResolution.y);
    vec2 f4 = farChain((rot(0.16) * uv - vec2(0.64 * wide, 0.0)) * 40.0, -far * 1.0 + 5.0, 40.0 * 1.5 / uResolution.y);
    col = mix(col, col * 0.40, f3.x) + uColor1 * f3.y * 0.022 * farL;
    col = mix(col, col * 0.25, f4.x) + mix(uColor2, uColor1, 0.3) * f4.y * 0.040 * farL;
  }
  col = mix(col, col * 0.45, f2.x) + fogC * f2.y * 0.030 * farL;
  col = mix(col, col * 0.12, f1.x) + uColor1 * f1.y * 0.045 * farL;

  // ---- the chain ----
  float R = 3.75 + abs(gAmp);
  float solid = 0.0;   // how much of the pixel is iron
  float qa = dot(rd.xz, rd.xz), qb = dot(ro.xz, rd.xz), qc = dot(ro.xz, ro.xz) - R * R;
  float disc = qb * qb - qa * qc;
  if (disc > 0.0) {
    disc = sqrt(disc);
    float t = (-qb - disc) / qa, tEnd = (-qb + disc) / qa;
    float tHit = -1.0, tEdge = -1.0, rEdge = 1.0;
    float tMin = 0.0, rMin = 1.0;
    for (int i = 0; i < 56; i++) {
      float d = map(ro + rd * t);
      float px = gPx * t;
      float rr = d / px;
      if (rr < 0.12) { tHit = t; break; }
      if (rr < rMin) { rMin = rr; tMin = t; }
      // grazed a silhouette and left it: keep it, blended on what lies behind
      if (rMin < 1.0 && rr > 2.0) {
        if (tEdge < 0.0) { tEdge = tMin; rEdge = rMin; }
        rMin = 1.0;
      }
      t += max(d * 0.94, 1.2 * px);
      if (t > tEnd) break;
    }
    // left the bounds, or ran out of steps, while still grazing
    if (tHit < 0.0 && tEdge < 0.0 && rMin < 1.0) { tEdge = tMin; rEdge = rMin; }
    vec3 behind = col;
    if (tHit > 0.0) { col = shade(ro + rd * tHit, rd, tHit, k, behind); solid = 1.0; }
    if (tEdge > 0.0) {
      col = mix(col, shade(ro + rd * tEdge, rd, tEdge, k, behind), 1.0 - rEdge);
      solid = max(solid, 1.0 - rEdge);
    }
  }

  // ---- in front: halo of the contacts, water thrown by the kick ----
  float age = 1.0 - exp(-6.5 * ph);   // thrown hard, stopped by the air
  vec3 w = mix(uColor1, vec3(1.0), 0.55);
  float veil = 1.0 - 0.85 * solid;   // the lit air hangs behind the iron, or it turns to chalk
  float base = mod(gOff + 0.5 * gStep, gStep);
  for (int i = -2; i <= 1; i++) {
    float y = base + gStep * float(i);
    vec3 c = vec3(wave(y), y, 0.0) - ro;
    float along = dot(c, rd);
    vec3 off = c - rd * along;
    float d2 = dot(off, off);
    // the sliver between two bars that touch shows their shadow, not the fog
    col *= mix(smoothstep(0.6, 1.5, sqrt(d2)), 1.0, max(min(gSlack * 3.0, 1.0), solid));
    col += uColor1 * (0.012 + 0.30 * uBassHit * k) / (1.0 + 1.1 * d2) * exp(-0.05 * d2) * veil;
    float hit = uBassHit * k * (1.0 - ph) * clamp(drops, 0.0, 2.0);
    if (hit > 0.004) {
      // seen from the contact, the ray's foot point; the water falls as it flies
      vec2 s = vec2(dot(off, vec3(lean * vec2(-1.0, 0.0), 0.0)), dot(off, vec3(lean * vec2(0.0, -1.0), 0.0)));
      s.y += 5.0 * ph * ph;
      float rad = length(s);
      if (rad < 0.9 || rad > 4.6 + 7.5 * age) continue;   // no water out here
      float ang = atan(s.y, s.x) / TAU + 0.5;
      // squeezed out of the joint: further to the sides than up and down
      float wid = 0.45 + 0.55 * abs(s.x) / max(rad, 1e-3);
      float born = 0.35 + 0.65 * smoothstep(0.0, 0.10, ph);
      for (int l = 0; l < 3; l++) {
        // three shells of beads, each with its own angles and speeds
        float na = 67.0 + 26.0 * float(l);
        float a = ang * na;
        float ia = floor(a);
        // torn into jets, never a ring; read at the cell centre, or the jump at 0.5 cuts a bead in half
        float ac = (ia + 0.5) / na;
        float jet = smoothstep(0.30, 0.75, noise2(vec2(abs(ac - 0.5) * 17.0, b16 * 5.0 + float(i) * 3.0 + step(0.5, ac) * 9.0)));
        float h1 = hash21(vec2(ia + float(l) * 71.0, b16 * 4.0 + float(i)));
        float h2 = fract(h1 * 57.3), h3 = fract(h1 * 913.7);
        float r0 = 0.9 + 3.2 * h2 * h3 + (0.6 + 6.9 * h1 * h1) * age * wid;
        float across = (a - ia - 0.5 + 0.4 * (h2 - 0.5)) / na * TAU * rad;
        float sz = min(max(0.016 + 0.05 * h3 * h3 * h3, 0.7 * gPx * along), 1.0 / na * rad);
        float dr = (rad - r0) / (sz * (1.2 + 5.0 * exp(-3.0 * ph) * h1));
        col += w * hit * (0.12 + jet) * (0.3 + 0.7 * born) * (0.5 + 2.2 * h3) * exp(-across * across / (sz * sz)) * exp(-dr * dr) * step(0.35, h2);
      }
      // and the mist it leaves
      float mr = (rad - 1.2 - 3.2 * age * wid) / (0.7 + 1.6 * age);
      if (abs(mr) < 2.2) {
        vec2 ms = rot(0.6 + float(i)) * s + vec2(b16 * 7.0, float(i) * 5.0);
        float mist = 0.55 * noise2(ms * 0.7) + 0.3 * noise2(rot(1.1) * ms * 1.7) + 0.15 * noise2(rot(2.3) * ms * 3.9);
        mist = smoothstep(0.2, 0.8, mist);
        col += w * hit * 0.17 * smoothstep(0.9, 2.0, rad) * mist * (exp(-mr * mr) - 0.008) * veil;
      }
    }
  }

  // drips off the links: thin, falling, a few at a time
  vec2 dv = uv0 * vec2(26.0, 1.0);
  float dc = floor(dv.x), hd = hash21(vec2(dc, 9.0));
  float dt = uTime * (0.45 + 0.3 * hd) + hd * 11.0;
  float dn = floor(dt), dp = dt - dn;
  float dl = hash21(vec2(dc, mod(dn, 512.0)));
  float dx = (dv.x - dc - 0.5 + 0.6 * (dl - 0.5)) / 26.0;
  float dy = uv0.y - (0.55 - 1.4 * dp * dp);
  float nearC = exp(-45.0 * uv0.x * uv0.x);
  // a round bead with a faint tail: a bare line reads as a scratch
  float dw = max(0.0014, 0.8 / uResolution.y), dh = dy - 0.004;
  float drip = 0.35 * exp(-dx * dx / (dw * dw)) * smoothstep(0.0, 0.006, dy) * smoothstep(0.02 + 0.07 * dp, 0.0, dy)
             + exp(-(dx * dx + 0.5 * dh * dh) / (4.0 * dw * dw));
  col += w * drip * nearC * step(1.0 - 0.38 * clamp(drops, 0.0, 2.0), dl) * (0.35 + 0.5 * uHigh);

  col *= 1.0 - 0.45 * smoothstep(0.25, 0.75, length(uv0 * vec2(0.7 / wide, 1.0)));
  col = col / (1.0 + 0.25 * col);
  // the fog is dark enough to band on a projector
  col += (hash21(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0 * step(0.0005, glow);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
