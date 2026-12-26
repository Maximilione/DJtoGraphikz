precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uBeatPhase;
uniform float uBarPhase;
uniform float uBeatClock;
uniform float uBassHit;
uniform float uMidHit;
uniform float uHighHit;
uniform float uBassTime;
uniform float uHighTime;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;
uniform float uLineBoost;

varying vec2 vUv;

#define PI 3.14159265359
#define TAU 6.28318530718

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
uniform float bodies;
uniform float orbitr;
uniform float trail;

// Orbital system: glowing bodies on nested orbits, comet trails, the kick
// widens the orbits, hats twinkle the small ones.
void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float t = uTime;
  vec3 color = vec3(0.0);

  float rad = length(uv);

  // deep space: two parallax star layers drifting slowly, hats twinkle them
  for (int L = 0; L < 2; L++) {
    float fl = float(L);
    vec2 sp = uv * (9.0 + fl * 7.0) + vec2(t * (0.03 + fl * 0.05), fl * 13.0);
    vec2 sc = floor(sp);
    vec2 sf = fract(sp) - 0.5;
    float sh = hash(sc + fl * 3.1);
    // one cell in five holds a star; the cells are ~120px, the branch coherent
    if (sh >= 0.8) {
      vec2 off = (vec2(hash(sc + 1.7), hash(sc + 5.3)) - 0.5) * 0.6;
      float sd = length(sf - off);
      float tw = 0.5 + 0.5 * sin(uHighTime * 6.0 + sh * TAU);
      color += mix(uColor3, vec3(1.0), 0.5) * (0.0025 / (sd * sd + 0.003)) * (0.35 + tw * (0.3 + uHigh * 0.6)) * (0.6 - fl * 0.25);
    }
  }
  color += uColor1 * 0.03 * (1.0 - rad * 0.6) + uColor2 * 0.012;

  float lkb = 1.0 + 2.5 * uLineBoost;
  float lminW = (3.0 + 4.0 * uLineBoost) / uResolution.y;
  // orbit rings with a kick shockwave running through them
  for (int k = 0; k < 3; k++) {
    float rr = orbitr * (0.45 + float(k) * 0.35) * (1.0 + uBass * 0.15);
    float d = abs(rad - rr);
    float wv = smoothstep(0.1, 0.0, abs(rad - (1.0 - uBassHit) * 1.1)) * uBassHit;
    color += uColor3 * (smoothstep(max(0.004 * lkb, lminW), 0.0, d - fwidth(d)) * (0.22 * (1.0 + uLineBoost) + wv * 1.2) + 0.0012 * (1.0 + uLineBoost) / (d + 0.01) * (0.4 + uBass));
  }

  // trail length: 5 steps of trA radians behind the body (continuous arc)
  float trA = 0.09 * (0.5 + trail);
  float pa = atan(uv.y, uv.x);

  for (float i = 0.0; i < 16.0; i++) {
    if (i >= bodies) break;
    float h = hash(vec2(i, 7.0));
    float ring = mod(i, 3.0);
    float rr = orbitr * (0.45 + ring * 0.35) * (1.0 + uBass * 0.15);
    float speed = (0.4 + h * 0.9) * (ring == 0.0 ? 1.6 : ring == 1.0 ? 1.0 : 0.65);
    float dir = mod(i, 2.0) < 1.0 ? 1.0 : -1.0;
    float ang = t * speed * dir + h * TAU + uBeatClock * 0.25 * TAU * 0.1;
    vec2 dv = vec2(cos(ang), sin(ang));
    vec2 pos = dv * rr;

    float d = length(uv - pos);
    float size = 0.010 + h * 0.014 + (ring == 2.0 ? uBassHit * 0.02 : 0.0);
    vec3 c = mix(uColor1, uColor2, h);
    float tw = ring == 0.0 ? (0.6 + 0.4 * step(0.6, fract(uHighTime * 3.0 + h))) : 1.0;
    float core = (size * size) / (d * d + size * size * 0.25);
    color += (c + vec3(0.35) * core * core) * core * tw * (1.0 + uBassHit * 0.8);

    // comet trail: a continuous arc behind the body, fading and tapering
    // (was 5 discrete samples that read as a row of beads on the outer ring)
    if (trail > 0.0) {
      float back = mod(dir * (ang - pa), TAU);
      float tb = back / (trA * 5.0);
      float tl = exp(-tb) * step(back, 3.14159);
      float rw = (rad - rr) / (size * (1.0 - 0.6 * min(tb, 1.0)));
      color += c * tl * exp(-rw * rw) * 0.45 * trail;
    }
  }

  // gravity well: bright star core breathing with the bar, flares on kick
  float cd = rad;
  vec3 wc = mix(uColor3, uColor1, uBarPhase);
  color += wc * 0.015 / (cd * cd + 0.02) * exp(-cd * 2.5) * (0.6 + uBass * 1.2 + uBassHit);
  color += mix(wc, vec3(1.0), 0.6) * 0.0025 / (cd * cd + 0.0025) * (0.5 + uBassHit * 1.5);

  color *= 1.0 + uBeat * 0.3;

  // soft knee: body cores roll off instead of clipping to flat discs
  vec3 kn = max(color - 0.8, 0.0);
  color = min(color, 0.8) + 0.2 * (1.0 - exp(-kn * 2.0));
  gl_FragColor = vec4(color, 1.0);
}
