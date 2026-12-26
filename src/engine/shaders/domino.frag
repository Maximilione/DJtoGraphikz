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

uniform float slabs;
uniform float thick;
uniform float hold;
uniform float backrow;

// Domino: a row of very tall slabs seen side on, falling one onto the next.
// The collapse crosses the wall a quarter of the row per beat (at one bar per
// collapse), then in the last 0.4 beat everything snaps upright and the next
// one runs the other way.
// No simulation: the contact is solved. A slab leaning by a rests its top
// corner on the back of the next one, leaning by b, when
//   H sin(a - b) = P cos(b) - T        (P pitch, T thickness, H height)
// so the whole row follows from the slab at the front, walking backwards, and
// settles by itself at acos(T / P): parallel slabs, face on face. Nothing can
// ever pass through its neighbour.
// The slabs have depth: the far end is the near one shrunk toward the
// vanishing point, so a pixel looks along one short segment and takes the
// first slab the segment enters. The back row is the same row, further away.

const float PI = 3.14159265;
const float TAU = 6.2831853;
const float H = 0.64;       // slab height, screen heights
const float EYE = 0.17;     // camera height over the floor
const float DEPTH = 0.15;   // how much the far end of a slab shrinks
const float FLOOR_Y = -0.29;

float P, T, K, gUp, gStart, gFlash, gSnap;
vec3 gLight;    // light seen behind the last row: the gaps and the halo

float hash11(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}

// how far a slab leans when it rests on one that leans by b
float restOn(float b) {
  float d = max(P * cos(b) - T, 0.0) / H;
  return b + d + d * d * d / 6.0;   // asin, d < 0.3
}

// slabs still standing shiver on the mids, more the closer the front is
float shiver(float i, float front) {
  float w = 0.5 + 0.5 * sin(uTime * 8.0 + i * 1.9);
  return 0.88 * uMid * (P - T) / H * w * (0.5 + 0.5 * exp(-0.35 * max(i - front, 0.0))) * gStart;
}

// lean on screen: the collapse, faded by the energy into a slow swell that
// travels along the row. dir keeps the swell going one way across a turn
float swell(float i, float dir) {
  float w = 0.5 + 0.5 * cos(dir * i * P * 3.6 - mod(uTime * 1.1, TAU));
  return w * w * w;
}
float lean(float a, float i, float dir) {
  return K * a * gUp + (1.0 - K) * dir * 0.13 * swell(i, dir);
}

vec2 topCorner(float i, float a) {
  return vec2(i * P + 0.5 * T, 0.0) + H * vec2(sin(a), cos(a));
}

// One row. p: point on the plane of the near edges, floor at y = 0; vp:
// vanishing point; front: slab the collapse has reached, in slabs; c: contact
// point; veil: how much of the light still shows over the slabs (the floor is
// not a perfect mirror). Returns premultiplied slabs and coverage; the light
// behind them goes in gLight.
vec4 row(vec2 p, vec2 vp, float px, float front, float dir, vec2 c, float lit, vec3 glow, vec3 white, float veil) {
  vec2 sd = (p - vp) * (DEPTH / (1.0 - DEPTH));
  float x0 = min(p.x, p.x + sd.x), x1 = max(p.x, p.x + sd.x);
  float m = floor(front), s = front - m;
  float hi = floor(x1 / P + 0.5) + 1.0;
  // at this height no slab can lean further than this
  float y0 = max(min(p.y, p.y + sd.y), 0.0);
  float lo = floor((x0 - sqrt(max(H * H - y0 * y0, 0.0)) - T) / P);
  float i = max(m, hi);
  float a = 0.0;
  vec3 col = vec3(0.0);
  float cov = 0.0, near = 1e3;
  float wedge = 0.0;
  float next = 0.0;           // how far the pixel is past the slab on the right, 0..1

  for (int n = 0; n < 72; n++) {
    if (i < lo || y0 > H + 0.02) break;
    if (i > m + 2.0 && x0 - i * P - T > 0.15 * H) {   // standing slabs well behind the pixel: skip to the front
      i = m + 1.0;
      next = 1.0;
      if (i < lo) break;
    }
    if (i > m) a = shiver(i, front);
    else if (i == m) a = mix(shiver(i, front), restOn(shiver(i + 1.0, front)), s * s);
    else a = restOn(a);

    if (i <= hi) {
      float th = lean(a, i, dir);
      float sg = th < 0.0 ? -1.0 : 1.0;
      float sn = sin(th), cs = cos(th);
      vec2 r = p - vec2(i * P + sg * 0.5 * T, 0.0);
      // slab frame: x across the thickness, y along the height, box centred
      vec2 q = vec2(cs * r.x - sn * r.y + sg * 0.5 * T, sn * r.x + cs * r.y - 0.5 * H);
      vec2 d = vec2(cs * sd.x - sn * sd.y, sn * sd.x + cs * sd.y) + 1e-6;
      vec2 b = vec2(0.5 * T, 0.5 * H);

      // the gap ahead of this slab, up to the next one: where the light sits
      float df = front - 0.5 - i;
      // one gap melts into the next across the thickness of the slab, so no seam
      // shows where the light crosses it: in the floor, and under a lifted foot
      float past = smoothstep(-b.x, b.x, q.x);
      wedge += past * (1.0 - next) * exp(-0.8 * df * df) * smoothstep(0.0, 0.36, b.y - q.y);
      next = past;

      vec2 id = 1.0 / (abs(d) + 1e-5);
      vec2 sgn = vec2(d.x < 0.0 ? -1.0 : 1.0, d.y < 0.0 ? -1.0 : 1.0);
      vec2 tn = (-sgn * q - b) * id;
      float t0 = max(tn.x, tn.y);
      vec2 e = abs(q) - b;
      float face = clamp(0.5 - max(e.x, e.y) / px, 0.0, 1.0);
      // outline of the whole slab: the box swept along the segment is a convex
      // hexagon, so its distance is exact and the rim stays one clean ramp
      vec2 hx = abs(q + 0.5 * d) - b - 0.5 * abs(d);
      float hs = (abs(q.x * d.y - q.y * d.x) - b.x * abs(d.y) - b.y * abs(d.x)) / length(d);
      float ca = max(face, clamp(0.5 - max(max(hx.x, hx.y), hs) / px, 0.0, 1.0));
      if (ca > 0.0) {
        float up = q.y / H + 0.5;                    // 0 foot, 1 top
        float t = clamp(t0, 0.0, 1.0);
        vec2 w = p + sd * t;                          // where the segment lands
        float fall = exp(-7.0 * length(w - c));       // light of the impact
        // the wide side: dark steel, brushed, brighter where it turns up
        vec2 nw = tn.x > tn.y ? -sgn.x * vec2(cs, -sn) : -sgn.y * vec2(sn, cs);
        float ql = up + d.y * t / H;
        float sky = max(dot(nw, vec2(0.25 * dir, 0.97)), 0.0);
        vec3 steel = vec3(0.80, 0.90, 1.0) * (0.030 + 0.085 * ql * ql + 0.24 * sky) * (1.0 - 0.55 * t);
        steel += glow * lit * fall * (0.25 + 0.75 * max(dot(nw, normalize(c - w + 1e-4)), 0.0));
        float idle = (1.0 - K) * swell(i, dir);       // at rest a slow light rides the swell
        steel += glow * 0.30 * idle * ql * (1.0 - 0.6 * t);
        // top cap, and the wire that runs along it
        float spark = 0.22 + 1.7 * uHigh * (0.35 + 0.65 * step(0.45, hash11(i + 7.0 * mod(floor(uBeatClock * 4.0), 64.0))));
        if (tn.y >= tn.x && q.y > 0.0) steel += uColor3 * spark * 0.55 * (1.0 - 0.6 * t);
        // the hats: a reflection that shoots up some of the slabs, once a beat
        float gy = 1.5 * fract(uBeatClock + 0.37 * i) - 0.25, ge = (up - gy) / 0.09, gs = (ql + 0.45 * t - gy) / 0.05;
        float glint = uHigh * step(0.35, hash11(i + 7.0 * mod(floor(uBeatClock + 0.37 * i), 64.0)));
        steel += mix(uColor3, vec3(1.0), 0.3) * 0.40 * glint * exp(-gs * gs) * (1.0 - 0.7 * t);
        // all of them landing upright: light bursts from under their feet
        steel += glow * gSnap * (0.10 + 0.9 * exp(-5.0 * up)) * (1.0 - 0.5 * t);
        // the near edge: white, a chamfer on both sides, darker at the foot
        float cham = smoothstep(0.0, 0.16, -e.x / T);
        float hot = lit * exp(-0.8 * abs(df));
        float hit = exp(-0.35 * df * df);             // the two or three slabs at the front
        vec3 edge = white * mix(0.30, 1.0, smoothstep(0.0, 0.75, up)) * mix(0.45, 1.0, cham);
        // brushed along the height, and no two slabs quite the same white
        if (face > 0.0) {
          vec2 gr = vec2(q.x * dir, q.y + 3.0 * i * dir);
          float grain = (vnoise(gr * vec2(260.0, 5.0)) - 0.5) * clamp(1.4 - 416.0 * px, 0.0, 1.0);
          edge *= 1.0 + 0.16 * grain + 0.16 * (vnoise(gr * vec2(60.0, 7.0)) - 0.5) - 0.16 * hash11(i * dir + 40.0);
        }
        edge *= 1.0 + 0.35 * hot + mix(-0.55, 1.6, hit) * gFlash;
        edge *= mix(1.0, 0.5, 1.0 - K) + 0.8 * idle;
        edge *= 1.0 + 1.4 * gSnap;
        edge += glow * lit * fall * 0.5 + white * 1.2 * glint * exp(-ge * ge);
        float wire = clamp(0.5 + (q.y - b.y + 0.013) / px, 0.0, 1.0);
        edge = mix(edge, uColor3 * (0.35 + spark) + 0.25 * spark, wire);
        vec3 cc = mix(steel, edge, face / ca);
        float z = face > 0.5 ? -1.0 : t;
        // nearest wins; an antialiased rim lets the one behind through
        if (z < near) { col = cc * ca + col * (1.0 - ca); near = z; }
        else col += (1.0 - cov) * cc * ca;
        cov = ca + cov * (1.0 - ca);
        if (face > 0.99) break;                       // nothing stands before a near edge
      }
    }
    i -= 1.0;
  }
  float fl = length(p - c);
  // the halo carries on where the light in the gap ends, so the two melt
  float gap = wedge * 1.3 * exp(-3.5 * fl), halo = 0.75 * exp(-11.0 * fl);
  // on the wall only: from the far feet down it is floor, lit by its reflection
  float wall = veil > 0.0 ? 1.0 : smoothstep(0.0, EYE * DEPTH, p.y);
  gLight = wall * (1.0 - cov * (1.0 - veil)) * (glow * lit * (gap + halo) + gFlash * (1.6 * wedge * exp(-9.0 * fl) + 0.8 * halo * halo));
  return vec4(col, cov);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float asp = uResolution.x / uResolution.y;
  float px = 1.0 / uResolution.y;

  K = smoothstep(0.03, 0.3, uEnergy);
  P = clamp(asp, 0.95, 2.1) / floor(clamp(slabs, 8.0, 24.0) + 0.5);
  T = P * clamp(thick, 0.1, 0.5);

  // the bar: where the collapse is, and which way it runs
  float nb = 4.0 * floor(clamp(hold, 1.0, 4.0) + 0.5);
  float ph = mod(uBeatClock, nb);
  float dir = mod(floor(uBeatClock / nb), 2.0) < 0.5 ? 1.0 : -1.0;
  float f = fract(ph);
  float g = 1.0 - f;
  float run = (floor(ph) + mix(f, 1.0 - g * g * g, 0.7)) / nb;    // shoved on the beat, on screen until the last one
  float rise = clamp((ph - nb + 0.4) / 0.4, 0.0, 1.0);
  gUp = 1.0 - rise * rise * (3.0 - 2.0 * rise) * mix(rise, 1.0, 0.4);
  gStart = smoothstep(0.0, 0.6, ph);
  float clack = exp(-5.0 * ph) * K;                               // everything lands upright

  // the kick lifts floor and slabs together
  uv *= 1.0 - 0.018 * uBassHit * K;
  uv.y -= 0.014 * uBassHit * K;
  vec2 p = vec2(uv.x, uv.y - FLOOR_Y);
  float lit = K * (0.30 + 0.25 * uBass + 1.5 * uBassHit) * gUp * smoothstep(0.0, 0.15, ph);

  // a hard kick at full energy: the front goes white, the rest of the row drops
  gFlash = uBassHit * uBassHit * smoothstep(0.55, 0.9, uEnergy) * gUp * smoothstep(0.0, 0.15, ph);
  // the first kick of the bar belongs to the whole row, just landed upright
  gSnap = K * uBassHit * (1.0 - smoothstep(0.35, 0.9, ph));

  vec3 white = vec3(0.94, 0.97, 1.0) * (0.62 + 0.25 * K + 0.25 * uBassHit * K + 0.5 * clack);

  vec3 col = vec3(0.0);
  vec3 light = vec3(0.0);
  float cov = 0.0, contact = 0.0;
  float rows = backrow > 0.02 ? 2.0 : 1.0;
  for (int j = 0; j < 2; j++) {
    if (float(j) >= rows || cov > 0.995) break;
    // the back row is the front one moved away along the lines to the
    // vanishing point: smaller, running the other way
    float sc = j == 0 ? 1.0 : 0.56;
    float dr = j == 0 ? dir : -dir;
    vec2 vp = vec2(0.0, EYE);
    vec2 q = vp + (p - vp) / sc;
    q.x *= dr;
    float half_ = 0.5 * asp / sc;
    float front = mix(-half_ - P, half_ + P, run) / P;
    float m = floor(front), s = front - m;
    // contact point: slides from one hit to the next, never jumps
    float a0 = mix(shiver(m, front), restOn(shiver(m + 1.0, front)), s * s);
    vec2 c = mix(topCorner(m - 1.0, lean(restOn(a0), m - 1.0, dr)), topCorner(m, lean(a0, m, dr)), s);
    vec3 glow = j == 0 ? uColor1 : uColor2;
    float l = j == 0 ? lit : lit * 0.7 * backrow;
    vec3 wh = j == 0 ? white : mix(uColor2, vec3(1.0), 0.12) * 0.42 * backrow * (0.7 + 0.5 * uBassHit);

    vec4 r = vec4(0.0);
    if (q.y > -px / sc) r = row(q, vp, px / sc, front, dr, c, l, glow, wh, 0.0);
    if (j == 0) { light = q.y > -px / sc ? gLight : vec3(0.0); contact = c.x; }
    // polished floor: the same row upside down, softer the deeper it goes
    if (j == 0 && q.y < EYE * DEPTH + 0.01 && r.a < 0.995) {
      vec2 qm = vec2(q.x, -q.y);
      float dp = max(qm.y, 0.0);
      vec4 k = row(qm, -vp, px / sc + 0.035 * dp, front, dr, c, l, glow, wh, 0.55);
      float fade = 0.42 * exp(-5.5 * dp) * smoothstep(EYE * DEPTH + 0.01, 0.0, q.y);
      r.rgb += (1.0 - r.a) * (k.rgb + gLight) * fade;
      // light of the impact spilled on the floor
      float fx = (q.x - c.x) * 2.6;
      r.rgb += (1.0 - r.a) * glow * l * 0.10 * exp(-fx * fx - 9.0 * dp) * smoothstep(EYE * DEPTH, 0.0, q.y);
      r.a += (1.0 - r.a) * k.a * step(0.0, qm.y);
    }
    if (j == 0) gFlash = 0.0;                         // the white hit belongs to the front row
    else {
      // the far row goes dark behind the front: nothing competes with the gap
      float open = smoothstep(2.0 * P, 4.0 * P, abs(p.x * dir - contact));
      float burn = smoothstep(0.0, 0.10, max(light.r, max(light.g, light.b)));
      r.rgb = (r.rgb + gLight) * (1.0 - burn) * mix(1.0, open, K * gUp * gStart) * smoothstep(0.085, 0.42, p.y);
    }
    col += (1.0 - cov) * r.rgb;
    cov += (1.0 - cov) * r.a;
  }

  col += light;

  // edges of the picture fall into the room
  float vx = abs(uv.x) / (0.5 * asp);
  col *= 1.0 - 0.35 * smoothstep(0.65, 1.0, vx);
  // one 8-bit step of dither on the halo, true blacks stay black
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  col = max(col + (n - 0.5) * 0.007 * smoothstep(0.0, 0.012, max(col.r, max(col.g, col.b))), 0.0);
  gl_FragColor = vec4(col, 1.0);
}
