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

uniform float cats;
uniform float wave;
uniform float canon;
uniform float flicker;

// Gatti: maneki-neko as neon signs, the lucky cats of every shop window, in a
// row on a dark wall. The raised paw beckons once a beat: it drops on the kick
// and floats back up. The eyes are two happy arcs that snap open on the kick,
// the bell swings and rings on the hats, the coin lights on the first beat of
// the bar. `canon` delays each cat on its neighbour, so the wave runs down the
// row. Every stroke is a glass tube: colour 1 the body, colour 2 collar, bell,
// ears and nose, colour 3 eyes, whiskers and coin. `flicker` is the tired
// transformer: tubes that drop out for a frame on the hats.

const float PI = 3.14159265;

float hash11(float n) { return fract(sin(n * 91.3458) * 47453.5453); }

float sdEll(vec2 p, vec2 r) {
  float k = length(p / r);
  return (k - 1.0) * min(r.x, r.y) * (0.6 + 0.4 * min(k, 1.0));
}
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
// iq
float sdTri(vec2 p, vec2 p0, vec2 p1, vec2 p2) {
  vec2 e0 = p1 - p0, e1 = p2 - p1, e2 = p0 - p2;
  vec2 v0 = p - p0, v1 = p - p1, v2 = p - p2;
  vec2 pq0 = v0 - e0 * clamp(dot(v0, e0) / dot(e0, e0), 0.0, 1.0);
  vec2 pq1 = v1 - e1 * clamp(dot(v1, e1) / dot(e1, e1), 0.0, 1.0);
  vec2 pq2 = v2 - e2 * clamp(dot(v2, e2) / dot(e2, e2), 0.0, 1.0);
  float s = sign(e0.x * e2.y - e0.y * e2.x);
  vec2 d = min(min(vec2(dot(pq0, pq0), s * (v0.x * e0.y - v0.y * e0.x)),
                   vec2(dot(pq1, pq1), s * (v1.x * e1.y - v1.y * e1.x))),
               vec2(dot(pq2, pq2), s * (v2.x * e2.y - v2.y * e2.x)));
  return -sqrt(d.x) * sign(d.y);
}
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
// arc of a circle: only the half on the side of `up`
float sdArc(vec2 p, float r, float up) {
  return p.y * up > 0.0 ? abs(length(p) - r) : min(length(p - vec2(r, 0.0)), length(p + vec2(r, 0.0)));
}
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x - s * p.y, s * p.x + c * p.y); }

// one tube: a hot core and the glow it throws on the wall. x = core, y = glow
vec2 tube(float d, float w, float px) {
  d = abs(d);
  return vec2(1.0 - smoothstep(w - px, w + px, d), 0.00035 / (d * d + 0.0009));
}
vec3 lit(vec3 c, vec2 t, float k) {
  return (mix(c, vec3(1.0), 0.45 * t.x * t.x) * t.x * 1.15 + c * t.y * 0.55) * k;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float asp = uResolution.x / uResolution.y;

  float n = floor(clamp(cats, 1.0, 7.0) + 0.5);
  float cellW = asp / n;
  float sc = min(cellW / 1.08, 0.80);
  float gx = uv.x / cellW + n * 0.5;
  float id = clamp(floor(gx), 0.0, n - 1.0);
  // cat space: about 1.1 tall, feet at -0.56, ear tips at +0.52
  vec2 p = vec2((gx - id - 0.5) * cellW, uv.y + 0.01) / sc + vec2(0.07, 0.0);
  float px = 1.0 / (uResolution.y * sc);
  float w = 0.0085;

  // this cat's own beat: the canon delays it on the one before
  float bc = uBeatClock - id * 0.25 * clamp(canon, 0.0, 1.0);
  float ph = fract(bc);
  float hit = exp(-5.0 * ph) * (0.35 + 0.65 * max(uBassHit, uBass));
  float down = exp(-3.2 * ph);
  float wv = clamp(wave, 0.0, 2.0);

  // tired transformer: a tube drops out for a frame, more often on the hats
  float fk = clamp(flicker, 0.0, 1.0);
  float fr = mod(floor(uTime * 24.0), 997.0);
  float f1 = 1.0 - 0.75 * fk * step(1.0 - 0.10 * (0.4 + uHigh), hash11(fr + id * 7.0));
  float f2 = 1.0 - 0.75 * fk * step(1.0 - 0.14 * (0.4 + uHigh), hash11(fr * 1.7 + id * 3.0 + 5.0));
  float f3 = 1.0 - 0.75 * fk * step(1.0 - 0.12 * (0.4 + uHigh), hash11(fr * 2.3 + id * 11.0 + 9.0));

  // a little bounce of the whole cat on the kick
  p.y -= 0.012 * hit * wv;

  // ---- silhouette: head, body, ears, feet ----
  float head = sdEll(p - vec2(0.0, 0.17), vec2(0.30, 0.235));
  float body = sdEll(p - vec2(0.0, -0.25), vec2(0.285, 0.30));
  vec2 pe = vec2(abs(p.x), p.y);
  float ear = sdTri(pe, vec2(0.085, 0.36), vec2(0.285, 0.26), vec2(0.265, 0.52)) - 0.012;
  float feet = sdEll(pe - vec2(0.15, -0.525), vec2(0.115, 0.05));
  float sil = smin(smin(head, body, 0.03), ear, 0.02);
  sil = smin(sil, feet, 0.02);

  // ---- raised paw: swings from the shoulder ----
  vec2 sh = vec2(0.25, -0.07);
  float ang = 0.30 + 0.42 * down * wv;
  vec2 pa = rot(p - sh, ang);
  float arm = sdSeg(pa, vec2(0.0), vec2(0.0, 0.30)) - 0.078;
  float paw = length(pa - vec2(0.0, 0.335)) - 0.098;
  float limb = smin(arm, paw, 0.03);
  // two toe lines on the paw
  float toes = min(sdSeg(pa, vec2(-0.03, 0.37), vec2(-0.03, 0.42)), sdSeg(pa, vec2(0.03, 0.37), vec2(0.03, 0.42)));

  // ---- coin held on the belly, and the paw that holds it ----
  vec2 pcn = rot(p - vec2(-0.105, -0.30), 0.12);
  float coin = sdEll(pcn, vec2(0.095, 0.155));
  float coinIn = min(sdSeg(pcn, vec2(0.0, -0.07), vec2(0.0, 0.07)), sdSeg(pcn, vec2(-0.035, 0.0), vec2(0.035, 0.0)));
  float hold = length(p - vec2(-0.215, -0.17)) - 0.075;

  // the body line is hidden where a paw or the coin is in front of it
  float front = min(min(limb, coin), hold);
  vec3 col = vec3(0.0);

  // faint fill so the cat reads as a body and not only as a wire
  float fill = 1.0 - smoothstep(-px, px, min(sil, front));
  col += uColor1 * 0.035 * fill;

  float vis = smoothstep(0.0, 0.012, front);
  float visL = smoothstep(0.0, 0.012, limb);
  col += lit(uColor1, tube(sil, w, px), f1) * vis;
  col += lit(uColor1, tube(limb, w, px), f1 * (1.0 + 0.6 * hit));
  col += lit(uColor1, tube(hold, w, px), f1) * smoothstep(0.0, 0.012, coin);
  float inPaw = 1.0 - smoothstep(-0.02, -0.01, paw);
  col += lit(uColor1, tube(toes, w * 0.7, px), f1) * inPaw;

  // ---- colour 2: collar, bell, inner ears, nose ----
  float neck = abs(p.y - (-0.035 - 0.055 * (1.0 - p.x * p.x / 0.066))) ;
  float collar = max(neck, abs(p.x) - 0.225);
  // the bell swings on the hats
  vec2 pb = rot(p - vec2(0.0, -0.085), 0.5 * sin(uTime * 9.0) * uHigh) - vec2(0.0, -0.065);
  float bell = length(pb) - 0.052;
  float slit = sdSeg(pb, vec2(-0.03, -0.012), vec2(0.03, -0.012));
  float inner = sdTri(pe, vec2(0.15, 0.37), vec2(0.25, 0.32), vec2(0.245, 0.45));
  float nose = sdTri(p, vec2(-0.022, 0.125), vec2(0.022, 0.125), vec2(0.0, 0.102)) - 0.004;
  float k2 = f2 * (1.0 + 1.2 * uHigh);
  col += lit(uColor2, tube(collar, w, px), f2) * vis;
  col += lit(uColor2, tube(bell, w, px), k2) * vis;
  col += lit(uColor2, tube(slit, w * 0.7, px), k2) * vis * (1.0 - smoothstep(-0.012, -0.004, bell));
  col += lit(uColor2, tube(inner, w * 0.8, px), f2) * visL;
  col += lit(uColor2, tube(nose, w * 0.7, px), f2);

  // ---- colour 3: eyes, mouth, whiskers, coin ----
  vec2 ey = pe - vec2(0.125, 0.205);
  float open = smoothstep(0.35, 0.7, hit);
  float happy = sdArc(ey, 0.052, 1.0);
  float wide = abs(length(ey) - 0.055);
  float pupil = sdSeg(ey, vec2(0.0, -0.03), vec2(0.0, 0.03));
  float eye = mix(happy, min(wide, pupil), open);
  float mouth = sdArc(pe - vec2(0.036, 0.098), 0.036, -1.0);
  float wh = min(sdSeg(pe, vec2(0.185, 0.135), vec2(0.36, 0.165)), sdSeg(pe, vec2(0.185, 0.105), vec2(0.36, 0.085)));
  col += lit(uColor3, tube(eye, w, px), f3 * (1.0 + 0.8 * open));
  col += lit(uColor3, tube(mouth, w * 0.8, px), f3);
  col += lit(uColor3, tube(wh, w * 0.7, px), f3 * (0.7 + 0.6 * uMid)) * visL;
  // the coin pays on the first beat of the bar
  float one = step(mod(floor(bc), 4.0), 0.5) * exp(-2.5 * ph);
  float kc = f3 * (0.8 + 1.6 * one);
  col += lit(uColor3, tube(coin, w, px), kc);
  col += lit(uColor3, tube(coinIn, w * 0.8, px), kc) * (1.0 - smoothstep(-0.02, -0.01, coin));
  col += uColor3 * 0.22 * one * (1.0 - smoothstep(-px, px, coin));

  // the shelf they sit on, and the wall taking a little of the light
  float shelf = abs(uv.y + 0.01 + 0.585 * sc);
  col += mix(uColor2, uColor1, 0.5) * 0.25 * (1.0 - smoothstep(0.002, 0.002 + 2.0 / uResolution.y, shelf));
  col += uColor1 * 0.03 * exp(-3.0 * dot(p, p)) * (0.6 + 0.8 * uBass);

  gl_FragColor = vec4(col, 1.0);
}
