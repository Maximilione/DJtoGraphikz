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
uniform float uLineBoost;

varying vec2 vUv;

uniform float beams;
uniform float scan;
uniform float scanClock;
uniform float haze;

// Beamfield: a stage laser rig seen from the audience, in fog. Movers hang on
// a truss at the back and sit on the floor; every one throws a beam towards
// the camera. There is no marching: for each pixel ray the closest approach to
// each beam line is computed in closed form, and the gaussian beam profile
// (it widens with distance) integrated across the haze gives the glow, boosted
// where the view crosses the beam at a shallow angle, as real fog does. Beams
// sweep in fans to the beat clock and the kick opens and flares them. Each
// mover has a bright lens glow. Colours cycle through the palette.

void main() {
  vec2 uv = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  float kick = clamp(uBassHit, 0.0, 1.0);
  vec3 r = normalize(vec3(uv, 1.2));
  float nb = floor(clamp(beams, 4.0, 12.0) + 0.5);
  float sp = clamp(scan, 0.0, 2.0);
  float hz = clamp(haze, 0.3, 2.0);
  float clk = uBeatClock * 0.2 + scanClock * 0.3 + uTime * 0.15;   // = beat * 0.5 * (0.4 + 0.6 * scan)

  // fog: palette gradient, brighter low where the floor lights scatter
  vec2 lc = uv - vec2(0.0, -0.2);
  vec3 col = mix(uColor1 * 0.055, uColor2 * 0.02, smoothstep(-0.5, 0.5, uv.y)) * hz;
  col += uColor3 * 0.03 * hz / (1.0 + 5.0 * dot(lc, lc));

  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    if (fi >= nb) break;
    float u = (fi + 0.5) / nb;                  // position along the rig
    bool top = mod(fi, 2.0) < 0.5;
    vec3 o = vec3((u - 0.5) * 9.0, top ? 2.4 : -2.0, 7.0 + 2.0 * sin(fi * 1.9));
    // sweeping aim: a fan on the beat clock
    float a = sin(clk * (1.0 + 0.25 * mod(fi, 3.0)) + fi * 0.8) * (0.55 + 0.25 * kick) * (0.4 + 0.6 * sp);
    float e = cos(clk * 0.7 + fi * 1.3) * 0.25 * (0.4 + 0.6 * sp);
    vec3 b = normalize(vec3(-o.x * 0.12 + sin(a), top ? -0.32 + e : 0.3 + e, -1.0));

    vec3 nrm = cross(r, b);
    float nl2 = max(dot(nrm, nrm), 1e-5);
    float inl2 = 1.0 / nl2;
    float s = dot(cross(o, b), nrm) * inl2;     // along the pixel ray
    // along the beam. Solving s*r - t*b = o gives (o x r).n: with the operands
    // swapped t was negated and every beam was drawn backwards, receding from
    // its mover into the distance as a short stick
    float t = dot(cross(o, r), nrm) * inl2;
    float on = dot(o, nrm);                     // dist = |on| / nl
    // beam width: widened, floored at ~lminPx pixels at the pixel ray's distance s (1 px ~ 1/(1.2*uRes.y) rad)
    float w = max(0.05 * (1.0 + 0.12 * max(t, 0.0)) * (1.0 + 0.5 * kick) * (1.0 + 2.5 * uLineBoost),
                  0.5 * (3.0 + 4.0 * uLineBoost) * max(s, 0.0) / (1.2 * uResolution.y));
    // one exp for profile and fade, only in front of the mover and along the
    // beam; past q = 16 the term is under 1e-6, below a level
    float g = 0.0, gc = 0.0;
    if (s > 0.0 && t > 0.0) {
      float q = on * on * inl2 / (w * w) + t * 0.045;
      if (q < 16.0) {
        float inl = 1.0 / max(sqrt(nl2), 0.12);
        g = exp(-q) * inl;
        gc = exp(-q * 5.0) * inl;               // white-hot laser core
      }
    }

    float m = fract(u * 1.5 + fi * 0.17);
    vec3 pc = m < 0.5 ? mix(uColor1, uColor2, m * 2.0) : mix(uColor2, uColor3, m * 2.0 - 1.0);
    pc = mix(pc, uColor3, 0.25);
    // beat chase along the rig + haze shimmer travelling down the beam
    float chase = 0.55 + 0.45 * smoothstep(0.35, 0.0, abs(fract(uBeatClock * 0.5 - u) - 0.5));
    float shim = 1.0 + 0.35 * uHigh * sin(t * 2.2 - uTime * 3.0 + fi);
    col += pc * g * 0.24 * hz * (0.8 + 0.8 * kick + 0.4 * uEnergy) * chase * shim;
    col += mix(pc, vec3(1.0), 0.7) * gc * 0.15 * hz * (0.6 + 1.2 * kick) * chase;

    // lens of the mover
    vec3 od = o / length(o);
    float lens = 0.0007 / (1.0 - dot(r, od) + 0.0007);
    col += mix(pc, vec3(1.0), 0.4) * lens * (0.6 + kick) * 0.5;
  }

  col = 1.0 - exp(-col * 1.35);
  col *= clamp(1.2 - dot(uv, uv) * 0.6, 0.5, 1.0);
  // interleaved-gradient dither: 8-bit target bands the fog gradient
  col += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  gl_FragColor = vec4(col, 1.0);
}
