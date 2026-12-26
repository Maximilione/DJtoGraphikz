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

uniform float wingspan;
uniform float blot;
uniform float dust;
uniform float backlight;

// Falena: a black moth as big as the wall, drawn to the lamp behind it. Flat
// 2D, folded on abs(x). Each wing is a polar patch seen from its shoulder: a
// leading edge and a trailing edge that bend with the radius, and a margin
// r(angle) between them; the same two numbers (rho along the wing, s across
// it) then carry veins, ink and light. A wing beat is x / cos(angle) plus a
// lift of the tip: raised before the beat, thrown down in its first fifth,
// braked on the way back; the hindwing follows an eighth of a beat later.
// Kick: span and lamp. Mids: the ink creeps. Hats: glints running
// along the margin, antennae, glitter.
// Every fourth beat the ink dissolves into a new blot.

const float PI = 3.14159265;
const float TAU = 6.2831853;

float hash21(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float smax(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return max(a, b) + h * h * k * 0.25;
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// 1 = wings raised, -1 = thrown down
float stroke(float ph) {
  float up = 1.0 - (ph - 0.2) / 0.8;
  return ph < 0.2 ? 1.0 - 2.0 * smoothstep(0.0, 0.2, ph) : 1.0 - 2.0 * pow(max(up, 0.0), 2.3);
}

// Signed distance to a wing, q from the shoulder. w = (rho, s, arc length of s)
float foreWing(vec2 q, out vec3 w) {
  float r = length(q), th = atan(q.y, q.x);
  float hi = 0.41 + 0.42 * exp(-r * 4.2) - 0.10 * smoothstep(0.62, 0.92, r);
  float lo = -0.20 - 0.75 * exp(-r * 5.5);
  float t = clamp((th + 0.22) / 0.60, 0.0, 1.0);
  float s = (th - lo) / (hi - lo);
  float R = 0.50 + 0.35 * t * t * (1.6 - 0.6 * t) + 0.035 * sin(t * PI) * (1.0 - t);
  R += 0.008 * abs(sin(t * PI * 7.0)) + 0.013 * (vnoise(vec2(th * 17.0, 3.0)) - 0.5);
  w = vec3(r / R, s, (hi - lo) * r);
  return smax(smax((r - R) * 0.93, r * (th - hi), 0.025), r * (lo - th), 0.05);
}
float hindWing(vec2 q, out vec3 w) {
  float r = length(q), th = atan(q.y, q.x);
  float hi = 0.30, lo = -1.42 + 0.25 * r;
  float t = clamp((th + 1.42) / 1.72, 0.0, 1.0);
  float s = (th - lo) / (hi - lo);
  float e = (th + 1.02) / 0.13;
  float R = 0.33 + 0.20 * sin(t * PI * 0.72) + 0.075 * exp(-e * e);
  R += 0.013 * abs(sin(t * PI * 7.0)) + 0.014 * (vnoise(vec2(th * 13.0, 9.0)) - 0.5);
  w = vec3(r / R, s, (hi - lo) * r);
  return smax(smax((r - R) * 0.95, r * (th - hi), 0.03), r * (lo - th), 0.05);
}

// The ink field of blot number n: two warps, three octaves
float ink(vec2 q, float n) {
  vec2 o = hash22(vec2(n, 7.0)) * 60.0;
  float a = uTime * 0.13;
  vec2 v = q * 5.2 + o;
  vec2 wv = vec2(vnoise(v + vec2(cos(a), sin(a)) * 0.9), vnoise(v.yx + vec2(17.0, 4.0) - vec2(sin(a * 0.8), cos(a * 0.8)) * 0.9)) - 0.5;
  v += wv * (2.0 + 1.6 * uMid);
  return 0.56 * vnoise(v) + 0.29 * vnoise(v * 2.1 + 11.0) + 0.15 * vnoise(v * 4.3 + 5.0);
}

// One wing scale: a soft sliver of half length R (cell units), long axis along d
float flake(vec2 f, vec2 d, float R, float pc) {
  float W = R * 0.36;
  vec2 h = vec2(max(R, pc), max(W, pc));
  float l = length(vec2(dot(f, d), dot(f, vec2(-d.y, d.x))) / h);
  return smoothstep(1.25, 0.25, l) * min(1.0, W / pc);
}

// One cloud of scales: hashed cells blown outward by its own age 0..1
vec3 cloud(vec2 p, vec2 lamp, float cells, float age, float seed, float px, float glint) {
  float grow = 0.72 + 0.55 * (1.0 - (1.0 - age) * (1.0 - age));
  vec2 v = p + vec2(0.0, 0.10 * age * age);
  v += 0.03 * age * vec2(sin(v.y * 9.0 + seed), cos(v.x * 8.0 + seed));
  v /= grow;
  vec2 g = v * cells, id = floor(g);
  // born along the wings, thinning away from them (per cell: no scale is cut)
  vec2 cc = (id + 0.5) / cells;
  float birth = exp(-5.0 * abs(length(cc * vec2(0.72, 1.15)) - 0.37)) * (0.25 + 0.75 * vnoise(cc * 3.0 + seed * 3.7));
  vec2 h = hash22(id + seed * 19.0);
  float h2 = hash21(id + seed * 7.0 + 3.0);
  vec2 f = fract(g) - 0.5 - (h - 0.5) * 0.52;
  // flies outward, sinks as it ages, and tumbles: edge on it goes dark
  vec2 dir = normalize(cc * (1.0 - age * 0.6) + vec2((h2 - 0.5) * 0.5, -0.22 * age) + 1e-4);
  float R = mix(0.05, 0.24, h2 * h2 * h2);
  float d = flake(f, dir, R, px * cells / grow) * step(h.x, birth);
  float face = abs(sin(age * (3.0 + 5.0 * h.y) + h2 * TAU));
  float near = exp(-3.2 * length(p - lamp));
  float lit = (0.10 + 1.5 * near) * (0.25 + 0.75 * face * face) + glint * step(0.75, h2) * face * (0.2 + near);
  return mix(uColor3, vec3(1.0), 0.15 + 0.6 * near) * d * lit;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float asp = uResolution.x / uResolution.y;
  float k = smoothstep(0.03, 0.3, uEnergy);
  float hit = clamp(uBassHit, 0.0, 1.0) * k;

  // narrow frame: the moth fits the width and grows taller
  float tight = 1.0 - smoothstep(0.6, 1.7, asp);
  float fit = 0.92 * min(1.0, asp / mix(1.72, 1.0, tight));
  vec2 p = uv / fit;
  float px = 1.0 / (uResolution.y * fit);

  float beat = mod(uBeatClock, 256.0);
  float ph = fract(beat);
  float st1 = stroke(ph);
  float st2 = stroke(fract(beat - 0.125));

  // the lamp wanders behind it
  vec2 lamp = vec2(0.20 * sin(uTime * 0.17), 0.06 + 0.07 * sin(uTime * 0.23 + 1.0));
  float lampPow = clamp(backlight, 0.0, 2.0) * (0.62 + 0.25 * k * uBass + 1.25 * hit);
  float ld = length(p - lamp);
  vec3 lampCol = mix(uColor1, vec3(1.0), 0.45);
  float halo = 0.085 / (0.07 + ld * ld * 1.7);
  // smoke in the beam, thicker away from the source
  vec2 dirL = (p - lamp) / max(ld, 1e-3);
  float ray = vnoise(dirL * 5.0 + vec2(uTime * 0.11, 3.0)) * 0.6 + vnoise(dirL * 12.0 - vec2(1.0, uTime * 0.17)) * 0.4;
  float haze = mix(1.0, 0.35 + 1.3 * ray * ray * 1.8, smoothstep(0.08, 0.5, ld));
  vec3 lightBehind = lampCol * halo * haze * lampPow;
  vec3 col = lightBehind * 0.62;

  // the insect hangs in the air: bob on the stroke, slow roll
  vec2 b = rot(0.045 * sin(uTime * 0.31)) * (p - vec2(0.012 * sin(uTime * 0.43), 0.03 + 0.012 * sin(uTime * 0.7) + 0.028 * k * -st1));
  float ax = abs(b.x);
  vec2 m = vec2(ax, b.y);

  // wing angles: a half closed roof at rest, a full stroke in the groove
  float a1 = mix(-0.80, 0.02 + 0.74 * st1, k);
  float a2 = mix(-0.70, 0.02 + 0.62 * st2, k);
  float squeeze = mix(1.0, 0.55, tight);
  // the kick opens the wings up to the frame edge, never past it
  float ws = clamp(wingspan, 0.5, 1.25);
  float room = (0.5 * asp / fit - 0.075) / (0.78 * squeeze);
  float span = max(ws, min(ws * (1.0 + 0.16 * hit), room));
  float c1 = cos(a1) * squeeze, c2 = cos(a2) * squeeze;

  vec2 q1 = m - vec2(0.040, 0.075);
  q1.y -= q1.x * sin(a1) * (a1 > 0.0 ? 0.21 : 0.34);   // raised tips stay in frame
  q1 = vec2(q1.x / c1, q1.y) / span;
  vec2 q2 = m - vec2(0.030, -0.015);
  q2.y -= q2.x * sin(a2) * 0.30;
  q2 = vec2(q2.x / c2, q2.y) / span;

  vec3 w1, w2;
  float d1 = foreWing(q1, w1);
  float d2 = hindWing(q2, w2);
  float e1 = px / (span * c1), e2 = px / (span * c2);
  float in1 = 1.0 - smoothstep(-e1, e1, d1);
  float in2 = 1.0 - smoothstep(-e2, e2, d2);
  float inW = max(in1, in2);

  // ---- far dust, behind the wings ----
  float dk = clamp(dust, 0.0, 2.0);
  float bn = floor(beat);
  float air = (1.0 - ph) * smoothstep(0.0, 0.08, ph);
  if (dk > 0.0) {
    col += cloud(p, lamp, 13.0, ph, mod(bn, 32.0) + 1.0, px * 4.0, 0.0) * air * k * dk * 0.75;
  }

  float veil = 1.0;   // near dust thins over the eyespots and the body
  if (inW > 0.0) {
    bool fore = in1 > 0.5 || in2 <= 0.0;
    vec2 q = fore ? q1 : q2;
    vec3 w = fore ? w1 : w2;
    float dE = fore ? d1 : d2, e = fore ? e1 : e2, ang = fore ? a1 : a2;
    float rho = clamp(w.x, 0.0, 1.05), s = w.y;

    // velvet: scales combed along the wing, and a sheen that crosses it
    float comb = vnoise(vec2(s * 95.0, rho * 13.0)) * 0.6 + vnoise(vec2(s * 70.0 + 9.0, rho * 60.0)) * 0.4;
    // (at rest the lamp's wandering carries the sheen, not the stroke)
    float sw = (rho - 0.52 - mix(0.22 * sin(uTime * 0.37), 0.45 * ang, k)) / 0.30;
    float sheen = exp(-sw * sw);
    float lam = 0.55 + 0.45 * cos(ang - 0.5);
    vec3 grey = mix(vec3(0.050), uColor1 * 0.05, 0.25);
    vec3 wc = grey * (0.35 + 0.9 * comb) * lam * (0.55 + 1.5 * sheen) * mix(1.7, 1.0, k);

    // ink: this bar's blot, dissolving into the next during the last beat
    float n4 = mod(floor(beat * 0.25), 64.0);
    float fade = smoothstep(3.0, 4.0, mod(beat, 4.0));
    vec2 iq = q * (fore ? 1.0 : 1.25) + (fore ? 0.0 : 3.7);
    float f = ink(iq, n4);
    if (fade > 0.0) f = mix(f, ink(iq, mod(n4 + 1.0, 64.0)), fade);
    float bl = clamp(blot, 0.0, 2.0);
    float th = 0.62 - 0.10 * bl;
    float body = smoothstep(th, th + 0.045, f);
    // ink dries darker inside, lighter at its rim
    float rimInk = body * (1.0 - smoothstep(th + 0.03, th + 0.12, f));
    float zone = smoothstep(0.10, 0.28, rho) * (1.0 - smoothstep(0.84, 0.93, rho));
    float inkA = zone * min(bl, 1.0);
    wc = mix(wc, uColor2 * (0.015 + 0.17 * comb * comb + 0.12 * sheen * comb), body * inkA);
    wc += uColor2 * rimInk * inkA * (0.10 + 0.22 * comb + 0.30 * k * uMid);

    // eyespot: uneven rings round a black pupil
    vec2 ec = q - (fore ? vec2(0.455, 0.105) : vec2(0.285, -0.185));
    float ew = atan(ec.y, ec.x);
    float er = length(ec * vec2(0.92, 1.08)) + 0.0009 * sin(ew * 3.0 + 0.7) + 0.0004 * sin(ew * 5.0 + 2.0);
    float E = fore ? 0.074 : 0.066;
    float ea = max(e, 0.0015);
    float x = er / E;
    float disc = 1.0 - smoothstep(E - ea, E + ea, er);
    float eyeA = min(bl * 1.5, 1.0);
    // black surround, pale hoop, iris combed outward, pupil, a crescent of light
    float hoop = smoothstep(0.90 - ea / E, 0.91, x) * disc;
    float hair = vnoise(ec / max(length(ec), 1e-4) * 11.0 + 20.0);
    float iris = smoothstep(0.42, 0.46 + ea / E, x) * (1.0 - smoothstep(0.55, 0.84, x + 0.16 * (hair - 0.5)));
    vec3 eye = vec3(0.004) + mix(uColor1, vec3(1.0), 0.65) * hoop * (0.16 + 0.30 * comb + 0.25 * hit);
    eye += uColor2 * iris * (0.12 + 0.62 * hair * hair + 0.12 * comb + 0.6 * hit * (0.25 + 0.75 * hair));
    vec2 gc = ec / E;
    eye += mix(uColor1, vec3(1.0), 0.6) * 0.26 * smoothstep(0.36, 0.31, length(gc)) * smoothstep(0.31, 0.37, length(gc - vec2(-0.05, 0.05)));
    wc = mix(wc, eye, disc * eyeA);
    veil = 1.0 - 0.85 * disc * eyeA * inW;

    // veins: seven from the shoulder, each forks on its way to the margin
    float c = fract(s * 7.0) - 0.5;
    float fork = 0.25 * smoothstep(0.50, 0.95, rho);
    float vd = abs(abs(c) - fork) / 7.0 * w.z;
    float vw = mix(0.0024, 0.0008, rho);
    float vv = (1.0 - smoothstep(max(vw, e) - e, max(vw, e) + e, vd)) * min(1.0, vw / e + 0.3);
    vv *= smoothstep(0.03, 0.16, rho) * step(0.0, s) * step(s, 1.0) * (1.0 - disc * eyeA);
    vec3 bone = mix(uColor1, vec3(1.0), 0.55);
    wc += bone * vv * (mix(0.13, 0.045, k) + 0.17 * sheen + 0.30 * hit) * (0.6 + 0.8 * comb);

    // hats: two glints run along the outer veins and the margin
    float run = 0.5 + 0.5 * cos(TAU * (s * 2.0 - fract(uTime * 0.9)));
    float hat = uHigh * k * run * run * run;
    wc += bone * vv * hat * 0.55 * smoothstep(0.45, 0.85, rho);

    // margin: a pale line and a fringe, averaged out where it is finer than the pixel
    float m1 = 1.0 - smoothstep(0.004, 0.012, abs(rho - 0.885 - 0.012 * sin(s * 44.0)));
    wc += bone * m1 * (0.10 + 0.10 * comb + 0.45 * hat);
    float fp = 28.0 * e / max(w.z, 1e-3);         // fringe periods per pixel
    float tri = abs(fract(s * 28.0) - 0.5) * 2.0;
    float tuft = mix(smoothstep(0.5 - 2.0 * fp, 0.5 + 2.0 * fp, tri), 0.5, smoothstep(0.25, 0.5, fp));
    float fringe = smoothstep(0.935, 0.99, rho) * (0.4 + 0.6 * tuft);
    wc += bone * fringe * (0.10 + 0.60 * hat);

    // the lamp comes through where the membrane is thin
    float thin = 0.008 + 0.10 * smoothstep(0.80, 1.0, rho) + 0.55 * exp(dE * 75.0);
    wc += lightBehind * thin * (1.0 - 0.75 * body * inkA) * (1.0 - 0.7 * disc);
    // leading edge catches it
    float lead = exp(-abs(dE) * 190.0) * smoothstep(0.80, 1.0, s);
    wc += bone * lead * (0.35 + 0.5 * hit + 0.25 * abs(sin(ang)));

    // the forewing shades the hindwing, the body shades both
    if (!fore) wc *= 0.22 + 0.78 * smoothstep(0.0, 0.085, d1);
    // one colour sample per pixel: a hairline of shadow hides the seam
    wc *= mix(1.0, smoothstep(0.4, 2.6, abs(d1) / e1), in2);
    wc *= 0.35 + 0.65 * smoothstep(0.02, 0.13, ax);
    // wing thrown down turns away from the front light
    wc *= 0.82 + 0.18 * cos(ang);
    col = mix(col, wc, inW);
  }

  // ---- antennae: arc of a circle, comb of teeth on both sides ----
  if (m.y > 0.12 && ax < 0.42) {
    float buzz = uHigh * k * 0.07 * sin(TAU * fract(uTime * 9.0)) + 0.05 * sin(uTime * 0.9) + 0.03 * sin(uTime * 2.3);
    vec2 root = vec2(0.016, 0.165);
    vec2 aq = rot(-0.10 + buzz) * (m - root);
    const float RA = 0.30;
    vec2 cq = aq - vec2(RA, 0.0);
    float arc = atan(cq.y, -cq.x) * RA;           // along, from the head
    float off = length(cq) - RA;                  // across
    float LEN = 0.335;
    float u = arc / LEN;
    float on = smoothstep(-0.01, 0.0, arc) * (1.0 - smoothstep(LEN - 0.004, LEN, arc));
    float len = 0.036 * smoothstep(0.02, 0.35, u) * (1.0 - smoothstep(0.55, 1.02, u)) + 0.002;
    float shaft = 1.0 - smoothstep(-px, px, abs(off) - mix(0.0042, 0.0016, clamp(u, 0.0, 1.0)));
    float pitch = 0.0088;
    float tc = (fract((arc - abs(off) * 0.75) / pitch) - 0.5) * pitch;
    float tw = 0.0013;
    float tooth = (1.0 - smoothstep(max(tw, px) - px, max(tw, px) + px, abs(tc))) * min(1.0, tw / px + 0.35);
    tooth *= 1.0 - smoothstep(len - 2.0 * px, len, abs(off));
    float an = on * max(shaft, tooth * 0.85);
    vec3 ac = mix(uColor1, vec3(1.0), 0.6) * (0.30 + 0.60 * uHigh * k + 0.35 * hit) * (0.5 + 0.5 * smoothstep(0.0, 0.5, u));
    // the plume darkens the beam, so the teeth stand out at full lamp too
    float plume = on * (1.0 - smoothstep(0.80, 0.98, u)) * (1.0 - smoothstep(len, len + 0.012, abs(off)));
    col = mix(col * (1.0 - 0.72 * plume), ac, an);
  }

  // ---- body: head, thorax, abdomen, hair combed down and out ----
  if (ax < 0.10 && abs(b.y + 0.05) < 0.28) {
    vec2 g = m;
    float strand = vnoise(vec2(atan(g.x, 0.30 - g.y) * 80.0, length(g - vec2(0.0, 0.30)) * 24.0));
    float hd = (length((g - vec2(0.0, 0.158)) / vec2(0.034, 0.030)) - 1.0) * 0.030;
    float tr = (length((g - vec2(0.0, 0.072)) / vec2(0.068, 0.088)) - 1.0) * 0.068;
    float ab = (length((g * vec2(1.0 + 0.9 * smoothstep(-0.08, -0.29, g.y), 1.0) - vec2(0.0, -0.130)) / vec2(0.046, 0.165)) - 1.0) * 0.046;
    // hair lies flat where it runs along the outline, stands where it points out
    vec2 nb = tr < min(hd, ab) ? (g - vec2(0.0, 0.072)) / vec2(0.0046, 0.0077)
            : hd < ab ? (g - vec2(0.0, 0.158)) : (g - vec2(0.0, -0.130)) / vec2(0.0021, 0.0272);
    float stand = abs(dot(normalize(nb + 1e-5), normalize(g - vec2(0.0, 0.30))));
    float bd = min(min(hd, tr), ab) - mix(0.0055, 0.011 * strand, stand * stand);
    float inB = 1.0 - smoothstep(-1.75 * px, 1.75 * px, bd);
    // round section: normal from the depth inside the ellipse
    float side = clamp(-min(min(hd, tr), ab) / 0.045, 0.0, 1.0);
    vec3 fur = vec3(0.012) + mix(vec3(0.085), uColor1 * 0.08, 0.3) * strand * strand * (0.4 + 0.6 * side);
    // rings of the abdomen
    float seg = fract((g.y - g.x * g.x * 6.0) / 0.034);
    float belly = smoothstep(-px, px, min(hd, tr) - ab);
    fur *= mix(1.0, 0.35 + 1.1 * smoothstep(0.0, 0.65, seg), belly);
    fur += uColor2 * 0.16 * belly * (1.0 - smoothstep(-0.040, -0.012, g.y)) * smoothstep(0.74, 0.90, seg) * smoothstep(0.0, max(0.05, px / 0.017), 1.0 - seg) * (0.4 + strand) * min(blot, 1.0);
    // collar between head and thorax
    float col1 = 1.0 - smoothstep(0.003, 0.010, abs(g.y - 0.128 + g.x * g.x * 9.0));
    fur += mix(uColor1, vec3(1.0), 0.5) * col1 * 0.16 * strand;
    // the lamp frays the outline
    fur += lightBehind * exp(min(bd, 0.0) * 170.0) * (0.10 + 0.35 * strand);
    // eyes: two wet beads
    vec2 ev = g - vec2(0.025, 0.163);
    float bead = 1.0 - smoothstep(0.0105 - px, 0.0105 + px, length(ev));
    fur = mix(fur, vec3(0.004), bead);
    fur += lightBehind * 0.16 * bead * smoothstep(0.0070, 0.0105, length(ev));
    col = mix(col, fur, max(inB, bead));
    veil *= 1.0 - 0.8 * inB;
  }

  // ---- near dust ----
  if (dk > 0.0) {
    float tw = 2.2 * uHigh * k;
    col += cloud(p * 0.93 + 0.003, lamp, 46.0, ph, mod(bn, 32.0) + 40.0, px, tw) * air * k * dk * 1.3 * veil;
    // a few scales hang in the beam even in silence, turning slowly
    vec2 v = p * 9.0 + vec2(sin(uTime * 0.21) * 0.35, mod(uTime * 0.108, 512.0));
    vec2 id = floor(v);
    id.y = mod(id.y, 512.0);
    vec2 h = hash22(id + 5.0);
    float h2 = hash21(id + 31.0);
    float turn = uTime * (0.25 + 0.3 * h.x) + h.y * TAU;
    float mote = flake(fract(v) - 0.5 - (h - 0.5) * 0.6, vec2(cos(turn), sin(turn)), 0.035 + 0.11 * h.x * h.x * h.x, px * 9.0);
    float face = 0.5 + 0.5 * sin(turn * 2.0 + h2 * 9.0);
    col += mix(uColor3, vec3(1.0), 0.45) * mote * step(0.62, h2) * (0.12 + 0.5 * face + tw * face) * dk * 1.6 * exp(-ld * 3.0) * veil;
  }

  col = col / (1.0 + 0.35 * col);
  // corners fall off, and a grain below one step keeps the halo from banding
  col *= 1.0 - 0.35 * smoothstep(0.55, 1.15, length(uv * vec2(1.0 / max(asp, 1.0), 1.0)) * 1.6);
  col += (hash21(mod(gl_FragCoord.xy, 1024.0) + 0.5) - 0.5) / 255.0 * step(0.002, max(col.r, max(col.g, col.b)));
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
