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

uniform float modes;   // 0..1, how intricate the figures are
uniform float grain;   // 0.5..2, grain size
uniform float hold;    // 1..4, whole bars per figure
uniform float tilt;    // 38..85, camera elevation over the plate, degrees: lower than that the ridges tear

// Chladni: a square plate of black steel, bolted at its centre, covered in
// white sand. The sound shakes it and the sand walks to the lines that do not
// move: the nodal figure of a square plate, a new one every `hold` bars. No
// raymarching: the plate is one ray-plane hit, refined once for its own bend
// and for the height of the sand. When the figure changes the sand is thrown
// flat over the plate for a beat, then gathers on the new lines before the second.
// Kick: sand leaves its shadow and sprays above the plate, which bends on its
// own mode and flashes white where it swings the most. Mids slide
// the figure between its two signs. Hats fry the grains, on the lines only.

const float PI = 3.14159265;
const float TAU = 6.2831853;
const float THICK = 0.075;
const float FLOOR_Y = -0.75;

vec3 gRo, gRd;
vec3 gNew, gOld;      // (n, m, sign) of this figure and of the one before it
float gOldW;          // how much of the old figure is left
float gTight;         // 0..1, how far the sand has gathered on the new lines

float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec3 hash23(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}

// smooth noise, 0..1
float vnoise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f *= f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), f.x), f.y);
}

// ten modes, simple to intricate: mostly pairs of the same parity, the ones that
// close into rings, stars and crosses instead of running in parallel waves
vec2 modePair(float i) {
  if (i < 0.5) return vec2(1.0, 3.0);
  if (i < 1.5) return vec2(2.0, 4.0);
  if (i < 2.5) return vec2(1.0, 5.0);
  if (i < 3.5) return vec2(2.0, 5.0);
  if (i < 4.5) return vec2(3.0, 5.0);
  if (i < 5.5) return vec2(4.0, 6.0);
  if (i < 6.5) return vec2(3.0, 7.0);
  if (i < 7.5) return vec2(3.0, 6.0);
  if (i < 8.5) return vec2(5.0, 7.0);
  return vec2(4.0, 8.0);
}

// Even figures draw from the even rows of the table, odd ones from the odd
// rows: two in a row are never the same
vec3 figure(float i) {
  float k = mod(i, 512.0);
  float row = floor(hash21(vec2(k, 7.3)) * 2.999 + clamp(modes, 0.0, 1.0) * 2.0);
  return vec3(modePair(min(row, 4.0) * 2.0 + mod(k, 2.0)), hash21(vec2(k, 41.7)) < 0.5 ? -1.0 : 1.0);
}

// the standing wave: x = value, yz = gradient
vec3 field(vec2 p, vec3 md) {
  vec2 s = (p + 1.0) * 0.5 * PI;
  vec4 a = vec4(s, s) * md.xxyy;
  vec4 c = cos(a), n = sin(a);
  float dx = -md.x * n.x * c.w - md.z * md.y * n.z * c.y;
  float dy = -md.y * c.x * n.w - md.z * md.x * c.z * n.y;
  return vec3(c.x * c.w + md.z * c.z * c.y, vec2(dx, dy) * 0.5 * PI);
}

// f^2 / |grad f|^2 is the squared distance from the line: constant width.
// x = sand on the line, yz = its slope
vec3 lineOf(vec3 F, vec3 md, float tight) {
  float g2 = dot(F.yz, F.yz) + 0.35 * md.y;
  float c = tight * md.y / 0.011;                    // busier figures get thinner lines
  float d = exp(-c * F.x * F.x / g2);
  return vec3(d, -2.0 * c * d * F.x / g2 * F.yz);
}

// sand per unit of plate, x = 0..1, yz = slope. F = the wave at p
vec3 sand(vec2 p, out vec3 F) {
  F = field(p, gNew);
  vec3 d = lineOf(F, gNew, gTight * gTight) * mix(0.50, 1.0, gTight);
  if (gOldW > 0.001) {
    vec3 G = field(p, gOld);
    d = mix(d, lineOf(G, gOld, 1.0), gOldW);
    F = mix(F, G, gOldW);
  }
  // the bolt pushes it away, and it does not stay on the very edge
  vec2 a = abs(p);
  d.x *= smoothstep(0.075, 0.11, length(p)) * (1.0 - smoothstep(0.945, 0.975, max(a.x, a.y)));
  return d;
}

vec2 at(float y) { return gRo.xz + gRd.xz * (y - gRo.y) / gRd.y; }

// one grain per cell. x = cover, y = its own tone, zw = where on the grain
vec4 grains(vec2 p, float cell, float seed, float d, float fw, float fry) {
  if (d < 0.004) return vec4(0.0);
  vec2 g = p / cell;
  vec2 id = floor(g);
  vec3 h = hash23(id + seed);
  vec2 o = (h.xy - 0.5) * 0.36;
  if (fry > 0.0) o += (hash23(id + seed + 61.0 * mod(floor(uTime * 24.0), 32.0)).xy - 0.5) * 0.45 * fry;
  float r = 0.24 + 0.13 * h.y;
  vec2 q = g - id - 0.5 - clamp(o, r - 0.5, 0.5 - r);     // never past its own cell: it would be cut straight
  r *= smoothstep(h.z * 0.92, h.z * 0.92 + 0.16, d);
  float aa = fw / cell * 0.75;
  float c = (1.0 - smoothstep(r - aa, r + aa, length(q))) * step(0.001, r);
  return vec4(c, h.y, q / 0.35);
}

float plateSd(vec2 p) {
  vec2 q = abs(p) - (1.0 - 0.05);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.05;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  float asp = uResolution.x / uResolution.y;
  float k = smoothstep(0.03, 0.3, uEnergy);
  float hit = clamp(uBassHit, 0.0, 1.0) * k;
  float high = clamp(uHigh, 0.0, 1.0) * k;

  // ---- which figure, and how far the sand has got ----
  float nb = floor(clamp(hold, 1.0, 4.0) + 0.5);
  float len = nb * 4.0;
  float fig = floor(uBeatClock / len);
  float b = uBeatClock - fig * len;               // beats into this figure
  gNew = figure(fig);
  gOld = figure(fig - 1.0 + 512.0);
  // mids: part of the way toward the other sign, the crossings open and close
  float slide = 1.0 - 0.45 * clamp(uMid, 0.0, 1.0) * k;
  gNew.z *= slide;
  gOld.z *= slide;
  // with sound it is thrown and gathers; in silence one figure fades into the next
  gTight = mix(1.0, smoothstep(0.2, 1.4, b), k);
  gOldW = 1.0 - mix(smoothstep(0.0, 1.9, b), smoothstep(0.0, 0.3, b), k);
  float chaos = k * smoothstep(0.0, 0.12, b) * (1.0 - smoothstep(0.5, 1.4, b));

  // ---- camera: over the plate, swinging slowly around it ----
  float port = clamp((1.0 - asp) * 2.0, 0.0, 1.0);
  float el = radians(mix(clamp(tilt, 38.0, 85.0), 76.0, 0.75 * port));     // upright: seen from higher up
  // upright: turned to show a side, its corners would leave the screen
  float yaw = mix(0.62, 0.0, port) + mix(0.30, 0.16, port) * sin(mod(uTime * 0.045, TAU));
  float dist = 5.0;
  vec3 back = vec3(cos(el) * sin(yaw), sin(el), cos(el) * cos(yaw));
  vec3 right = vec3(cos(yaw), 0.0, -sin(yaw));
  vec3 up = cross(back, right);
  // upright screens fit the plate's width instead of its height
  float foc = 1.92 * (1.0 - 0.13 * smoothstep(0.87, 1.4, el) * (1.0 - port)) * min(1.0, asp * mix(0.95, 1.0, port));
  // few pixels on the plate: fewer, bigger grains
  float coarse = clamp(1800.0 / (foc * uResolution.y), 1.0, 2.5);
  foc *= 1.0 + 0.018 * hit;
  gRo = back * dist;
  gRd = normalize(uv.x * right + (uv.y - 0.03 * (1.0 - port)) * up - foc * back);

  float tp = -gRo.y / gRd.y;
  float fw = tp / (foc * uResolution.y) / sqrt(max(-gRd.y, 0.2));   // one pixel on the plate

  // the raking light walks around the plate
  float la = mod(uTime * 0.11, TAU) + 2.3;
  vec3 L = normalize(vec3(cos(la), 0.42, sin(la)));

  // ---- the plate bends on its own mode ----
  float swing = cos(fract(uBeatClock) * TAU * 3.0);
  float flex = 0.023 * hit * swing;
  vec2 p0 = at(0.0);
  vec3 F;
  float d0 = 0.0, bend = 0.0;
  F = vec3(0.0);
  if (max(abs(p0.x), abs(p0.y)) < 1.15) {
    d0 = sand(p0, F).x;
    bend = flex * F.x;
    d0 = mix(d0, sand(at(bend + 0.030 * d0), F).x, 0.5);     // again where the ray lands: the crests stretch without it
    bend = flex * F.x;
  }
  vec2 pp = at(bend);
  float sdTop = plateSd(pp);

  vec3 col = vec3(0.0);

  // ---- the floor, far below: the plate's shadow and a pool of light ----
  float top = 1.0 - smoothstep(-0.5 * fw, 0.5 * fw, sdTop);
  if (top < 1.0) {
    vec2 q = at(FLOOR_Y);
    float shade = smoothstep(-0.35, 0.55, plateSd(q + L.xz / L.y * FLOOR_Y * 0.35));
    float pool = 1.0 / (1.0 + 0.28 * dot(q, q) + 0.03 * dot(q, q) * dot(q, q));
    col = (uColor1 * 0.09 + vec3(0.022)) * pool * shade * (1.0 + 1.6 * hit);
    // sand that fell off
    float sp = exp(-3.2 * max(plateSd(q), 0.0)) * 0.16;
    vec4 g = grains(q, 0.0135 * coarse * clamp(grain, 0.5, 2.0), 517.0, sp, fw * 1.15, 0.0);
    col += vec3(0.30) * g.x * shade * (0.4 + 0.6 * g.y);
  }

  // ---- the side of the plate ----
  float sdSide = 1.0;
  float sIn = 1.0, prev = sdTop;      // how far down the side the ray goes in, 0..1
  if (top < 1.0) for (int i = 1; i < 9; i++) {
    float s = plateSd(at(bend - THICK * float(i) * 0.125));
    if (prev > 0.0 && s <= 0.0) sIn = (float(i) - s / (s - prev)) * 0.125;
    prev = s;
    sdSide = min(sdSide, s);
  }
  float side = 1.0 - smoothstep(-0.5 * fw, 0.5 * fw, sdSide);
  if (side > 0.0) {
    vec2 q = at(bend - THICK * sIn);
    vec2 rc = max(abs(q) - 0.95, 0.0);                            // the corners are round
    vec3 sn = dot(rc, rc) > 1e-8 ? vec3(normalize(rc) * sign(q), 0.0).xzy : abs(q.x) > abs(q.y) ? vec3(sign(q.x), 0.0, 0.0) : vec3(0.0, 0.0, sign(q.y));
    float hgt = clamp(sdTop / (THICK * 0.8), 0.0, 1.0);          // 0 at the top edge, 1 at the bottom
    float dl = 0.30 + 0.9 * max(dot(sn, normalize(vec3(L.x, 0.0, L.z))), 0.0);
    vec3 e = uColor2 * dl * mix(0.62, 0.10, smoothstep(0.0, 1.0, hgt)) * (1.0 + 0.9 * hit) + vec3(0.02);
    col = mix(col, e, side);
  }

  // ---- the top ----
  float cell = 0.0185 * coarse * clamp(grain, 0.5, 2.0);
  if (top > 0.0) {
    // black steel, brushed along x; the wave tilts it, so the glare flows with the figure
    vec3 V = -gRd;
    vec2 sl = F.yz * (0.010 + 0.022 * hit * swing);
    vec3 N = normalize(vec3(-sl.x, 1.0, -sl.y));
    float br = hash21(vec2(floor(pp.y * 420.0), floor(pp.x * 3.0 + hash21(vec2(floor(pp.y * 420.0), 3.0)) * 9.0)));
    br = mix(0.5, br, 1.0 - smoothstep(0.8, 2.2, fw * 420.0));
    vec3 H = normalize(L + V);
    vec3 T = normalize(vec3(1.0, sl.x, 0.0));
    float th = dot(T, H), nh = max(dot(N, H), 0.0);
    float aniso = pow(sqrt(max(1.0 - th * th, 0.0)), 60.0) * pow(nh, 5.0);
    vec3 steel = vec3(0.010) + uColor1 * 0.012;
    steel += (uColor1 * 0.21 + vec3(0.04)) * aniso * (0.55 + 0.9 * br) * (1.0 + 0.8 * hit);
    // a soft box overhead, broken by the domes of the wave
    vec3 R = reflect(-V, N);
    steel += vec3(0.045) * smoothstep(0.25, 0.75, dot(R, normalize(-back * vec3(1.0, 0.0, 1.0) + vec3(0.0, 0.9, 0.0)))) * (0.7 + 0.6 * br);

    // kick: the bellies of the wave catch the strobe, the still lines stay dark
    float belly = smoothstep(0.25, 1.7, F.x * swing);
    steel += (vec3(0.42) + uColor1 * 0.22) * belly * hit * hit * (0.65 + 0.7 * br);

    // -- sand --
    float fry = high * smoothstep(0.35, 0.8, d0);
    float ph = fract(uBeatClock);
    float arc = max(4.0 * ph * 1.6 * (1.0 - ph * 1.6), 0.0);     // thrown on the beat, down before the next
    float hop = k * 0.012 * arc + 0.055 * hit + 0.05 * chaos * (0.5 + 0.5 * arc);
    float ridge = 0.030 * d0;

    // two sheets of grains: the coarse one jumps higher
    vec3 Fa;
    vec2 pa = at(bend + ridge + hop);
    vec3 S = sand(pa, Fa);
    float da = S.x;
    vec2 pb = at(bend + ridge * 0.7 + hop * 0.45);
    float pxa = cell * 0.30 / fw, pxb = cell * 0.62 * 0.30 / fw;
    vec4 ga = grains(pa, cell, 11.0, da, fw, fry);
    vec4 gb = grains(pb, cell * 0.62, 203.0, da * 0.95, fw, fry);

    // their shadows stay on the steel
    vec2 off = L.xz / L.y;
    vec3 Fs;
    vec2 ps = pp + off * (hop + 0.006);
    float ds = sand(ps, Fs).x;
    float sa = grains(ps, cell, 11.0, ds, fw * (1.0 + 30.0 * hop), fry).x;
    float body = smoothstep(0.35, 0.95, ds);
    float shadow = max(sa, body * 0.85);
    steel *= 1.0 - 0.85 * shadow;

    vec2 gd = S.yz;
    vec3 n = normalize(vec3(-gd.x * 0.034, 1.0, -gd.y * 0.034));

    float clump = vnoise(pb / cell * 0.9);
    float mean = da * (0.32 + 0.6 * clump);                             // grains too small to draw
    float ca = mix(mean, ga.x, smoothstep(0.30, 0.90, pxa));
    float cb = mix(mean, gb.x, smoothstep(0.30, 0.90, pxb));
    // where it is deep no steel shows; loose sand has no bed under it
    float crumb = vnoise(pb / cell * 2.6 + 37.0);                       // breaks the bed's edge at the size of a grain
    float pile = smoothstep(0.70, 0.88, da + (clump - 0.5) * 0.4 + (crumb - 0.5) * 0.55) * max(smoothstep(0.6, 0.95, gTight), gOldW);
    float cover = max(max(ca, cb), pile);
    vec2 gn = ga.x > gb.x ? ga.zw : gb.zw;
    float isG = max(ga.x, gb.x);
    float tone = mix(0.38 + 0.15 * clump + 0.30 * crumb, 0.80 + 0.35 * (ga.x > gb.x ? ga.y : gb.y), isG);
    n = normalize(n + vec3(gn.x, 0.0, gn.y) * 0.55 * isG);
    float rake = max(dot(n, L), 0.0);
    float sky = 0.5 + 0.5 * n.y;
    vec3 lit = vec3(0.46) * sky * sky + (vec3(0.80) + uColor1 * 0.55) * rake;
    lit *= tone * (1.0 + 1.1 * hit);
    // hats: single grains catch the light while they fry
    float spark = step(0.90, hash21(floor(pa / cell) + 7.0 * mod(floor(uTime * 24.0), 64.0))) * ga.x;
    lit += vec3(1.3) * spark * fry;

    vec3 t = mix(steel, lit, cover);
    // bevel
    t += (uColor2 * 0.55 + vec3(0.16)) * smoothstep(-0.020, -0.006, sdTop) * (0.5 + 1.8 * hit);

    // the bolt
    float r = length(pp);
    float nut = 1.0 - smoothstep(0.062 - fw, 0.062 + fw, r);
    float a = atan(pp.y, pp.x);
    float hexr = r * cos(mod(a + PI / 6.0, PI / 3.0) - PI / 6.0);
    float hex = 1.0 - smoothstep(0.034 - fw, 0.034 + fw, hexr);
    float ringl = 0.5 + 0.5 * dot(pp / max(r, 1e-3), normalize(L.xz)) * (1.0 - 2.0 * hex);
    t = mix(t, vec3(0.03) + (uColor2 * 0.18 + vec3(0.16)) * ringl * ringl * (0.6 + 0.6 * smoothstep(0.045, 0.06, r) + 0.5 * hex), nut);
    col = mix(col, t, top);
  }

  // ---- grains in the air, over the lines they left: drawn last, past the plate's own outline ----
  float air = max(smoothstep(0.08, 0.8, hit), chaos * 0.8);
  if (air > 0.01) {
    // a dark third colour still has to read against black: keep the hue, lift the level
    vec3 airc = uColor3 / max(max(uColor3.r, max(uColor3.g, uColor3.b)), 0.05) * 1.15 + vec3(0.12);
    // the grid faces the screen, so a grain is round from any tilt; each cell has a height of its
    // own and looks down its own ray for the line its grain came from
    float cs = cell * 0.9 * foc / dist;
    vec2 ld = normalize(vec2(dot(L, right), dot(L, up)) + 1e-4);
    for (int i = 0; i < 4; i++) {
      float fi = float(i);
      float seed = 311.0 + 97.0 * fi;
      float lift = (0.09 + 0.15 * fi) * (0.15 + 0.85 * air);
      vec2 rise = vec2(0.0, lift * cos(el) * foc / dist);     // the whole layer goes up and comes down
      float ra = 0.5 + 0.8 * fi;                              // each layer's grid turned its own way
      mat2 rot = mat2(cos(ra), -sin(ra), sin(ra), cos(ra));
      vec2 w = rot * (uv - rise);
      vec2 id = floor(w / cs);
      float y = lift * (0.6 + 1.2 * hash23(id + seed).z);
      vec2 c = ((id + 0.5) * cs) * rot + rise;
      vec3 rd = c.x * right + (c.y - 0.03 * (1.0 - port)) * up - foc * back;
      vec2 q = (gRo.xz + rd.xz * (y - gRo.y) / rd.y) / (1.0 + 0.30 * y);    // it opens out as it climbs
      if (plateSd(q) > 0.0) continue;
      vec3 Fq;
      float dq = sand(q, Fq).x * air * (0.62 - 0.12 * fi);
      vec4 g = grains(w, cs, seed, dq, 1.0 / uResolution.y, 0.0);
      float gl = 0.35 + 0.95 * max(dot(g.zw, rot * ld) * 0.6 + 0.4, 0.0);
      col = mix(col, mix(vec3(1.0), airc, step(0.5, fract(g.y * 7.0))) * gl, g.x);
    }
  }

  col *= 1.0 - 0.35 * smoothstep(0.35, 1.0, length(uv / vec2(max(asp, 1.0), max(1.0 / asp, 1.0)) * 1.4));
  col += (hash21(gl_FragCoord.xy) - 0.5) / 255.0 * smoothstep(0.0, 0.01, col.r + col.g + col.b);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
