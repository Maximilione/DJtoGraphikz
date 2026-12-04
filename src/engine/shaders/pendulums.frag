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

uniform float bobs;
uniform float amp;
uniform float trail;
uniform float swing;
uniform float swingClock;

// Pendoli: a pendulum wave. A rack of pendulums, each a little shorter and a
// little faster than the one before: pendulum i makes 8 + i swings in 64 beats
// (at swing = 1), so the row drifts from a straight line into a travelling
// snake, into two and three interleaved rows, into noise, and falls back into
// line every 64 beats. Nothing is random and nothing is driven by the kick:
// the music only breathes on it (bob size on the bass, thread on the mids,
// strings on the hats), which is what a break wants. A dark floor mirrors it.

const float TAU = 6.2831853;
const float TOP = 0.40;
const float FLOOR = -0.41;

float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}

// the palette along the rack: 1 at one end, 2 in the middle, 3 at the other
vec3 rackCol(float u) {
  return u < 0.5 ? mix(uColor1, uColor2, smoothstep(0.1, 0.5, u))
                 : mix(uColor2, uColor3, smoothstep(0.5, 0.9, u));
}

vec2 bob(float i, float n, float clk, float A, out vec2 piv) {
  float u = i / max(n - 1.0, 1.0);
  piv = vec2(mix(-0.62, 0.62, u), TOP);
  float L = 0.74 * 8.0 / (8.0 + 0.62 * i * 20.0 / max(n - 1.0, 1.0));
  float th = A * cos(TAU * (8.0 + i) * clk / 64.0);
  return piv + L * vec2(sin(th), -cos(th));
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float px = 1.0 / uResolution.y;

  // below the floor line the picture is its own reflection, dimmer with depth
  float refl = step(uv.y, FLOOR);
  float depth = max(FLOOR - uv.y, 0.0);
  vec2 p = vec2(uv.x, mix(uv.y, 2.0 * FLOOR - uv.y, refl));
  // the reflection ripples a little with the bass
  p.x += refl * 0.006 * sin(depth * 140.0 - uTime * 2.0) * (0.3 + uBass);

  float n = floor(clamp(bobs, 3.0, 21.0) + 0.5);
  float A = clamp(amp, 0.0, 1.0) * 0.55 * (0.9 + 0.2 * uEnergy);
  float tr = clamp(trail, 0.0, 1.0);
  float R = 0.4 / (n + 5.0) * (1.0 + 0.22 * uBassHit + 0.12 * uBass);

  vec3 col = vec3(0.0);
  vec2 prev = vec2(0.0);
  vec3 prevC = vec3(0.0);
  for (int k = 0; k < 21; k++) {
    float i = float(k);
    if (i >= n) break;
    vec2 piv;
    vec2 b = bob(i, n, swingClock, A, piv);
    vec3 c = rackCol(i / max(n - 1.0, 1.0));

    // string: thin, dim, lit by the hats
    float ds = seg(p, piv, b);
    col += c * (0.10 + 0.35 * uHigh) * (1.0 - smoothstep(0.0, 1.5 * px + 0.0008, ds));

    // the thread through the bobs is what makes the wave readable from far
    if (k > 0) {
      float dt = seg(p, prev, b);
      col += 0.5 * (c + prevC) * (0.16 + 0.5 * uMid) * (1.0 - smoothstep(0.0, 2.0 * px + 0.0012, dt));
    }

    float d = length(p - b);
    // where the bob just was: four fading ghosts (never further than 0.2 from it)
    if (d < 0.22) for (int j = 1; j <= 4; j++) {
      vec2 q;
      vec2 g = bob(i, n, swingClock - float(j) * 0.07, A, q);
      float f = 1.0 - float(j) * 0.2;
      col += c * tr * 0.5 * f * f * (1.0 - smoothstep(R * f - px, R * f + px, length(p - g)));
    }

    float disc = 1.0 - smoothstep(R - px, R + px, d);
    // a lit sphere, not a flat dot: hot spot up and to the left
    float hot = 1.0 - smoothstep(0.0, R * 0.9, length(p - b - vec2(-0.3, 0.3) * R));
    col = mix(col, c * (0.75 + 0.9 * hot) + 0.35 * hot * hot, disc);
    col += c * (0.00045 + 0.0004 * uBass) / (d * d + 0.0005) * (1.0 - disc);

    prev = b;
    prevC = c;
  }

  // the rack: a bar and its pivots
  float bar = 1.0 - smoothstep(0.004, 0.004 + 1.5 * px, abs(p.y - TOP));
  bar *= 1.0 - smoothstep(0.65, 0.66, abs(p.x));
  col += rackCol(p.x / 1.24 + 0.5) * 0.3 * bar;

  // floor: reflection fades out, plus the line where the two meet
  col *= mix(1.0, 0.34 * exp(-depth * 9.0), refl);
  float line = 1.0 - smoothstep(0.0, 1.5 * px, abs(uv.y - FLOOR));
  col += rackCol(uv.x / 1.24 + 0.5) * 0.10 * line * (1.0 - smoothstep(0.5, 0.88, abs(uv.x)));

  gl_FragColor = vec4(col, 1.0);
}
