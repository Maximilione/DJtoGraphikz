precision highp float;

uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uHigh;
uniform float uEnergy;
uniform float uBeat;
uniform float uBassHit;
uniform float uBassTime;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;
uniform float uBeatPhase;
uniform float uBarPhase;
uniform float sides;
uniform float ringdensity;
uniform float twist;
uniform float twistClock;

varying vec2 vUv;

#define PI 3.14159265359
#define TAU 6.28318530718

mat2 rot(float a) { float c=cos(a),s=sin(a); return mat2(c,-s,s,c); }

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;

  // Audio-reactive warp: the vanishing point sways and the kick shoves the camera
  float warp = uBass * 0.3 + uBeat * 0.15;
  uv *= rot(twistClock + uMid * 0.5);
  uv += vec2(sin(uTime * 0.3) * warp, cos(uTime * 0.4) * warp);
  uv *= 1.0 - 0.06 * uBassHit;

  float r = length(uv);
  float a = atan(uv.y, uv.x + 1e-6);

  // Infinite tunnel. Travel is integrated (uBassTime, uTime) so speed changes
  // never teleport the pattern; the kick adds an instant lurch forward.
  float build = uBarPhase * uBarPhase;
  // bar surge: offset is 0 at both ends of the bar, so position stays continuous and
  // only speed changes (slow early, surging into the downbeat); always forward at club BPM
  float travel = uTime * 2.0 + 2.4 * uBarPhase * (uBarPhase - 1.0) + uBassTime * 1.6 + uBassHit * 0.7;
  float depth = 1.0 / (r + 0.05) + travel;

  // Wall panels: sectors around, slabs along the depth
  float sg = max(floor(sides + uMid * 3.0), 3.0);
  float lane = a / TAU * sg;
  float li = floor(lane);
  float ap = fract(lane);
  float ea = min(ap, 1.0 - ap);                 // distance to the sector edge
  // ringdensity spaces the slabs, it does not scale the travel: (depth * ringdensity)
  // moved every ring by travel * delta when the slider moved, 380 slabs after ten
  // minutes. The rings pass at the rate they have at the default 12, whatever the density
  float zc = ringdensity / (PI * (r + 0.05)) + travel * (12.0 / PI);
  float fz = fract(zc);
  float ez = min(fz, 1.0 - fz);                 // distance to the slab edge
  float zi = mod(floor(zc), 64.0);

  float h = hash(vec2(mod(li, 32.0), zi));
  // lines melt into the vanishing point: past a certain depth they are closer
  // than a pixel and only add up to a white disc
  float nr = smoothstep(0.02, 0.14, r) * (0.25 + 0.75 * smoothstep(0.05, 0.4, r));

  // Slab rings and sector seams, thin in depth space so they shrink with distance
  float rings = (smoothstep(0.1, 0.0, ez) + 0.3 * exp(-ez * 9.0)) * nr;
  float segs = (exp(-ea * (r + 0.03) * 70.0) + 0.2 * exp(-ea * 6.0)) * nr;

  // Lit panels flicker on with the kick and the highs
  float litThr = 0.82 - 0.14 * uBassHit - 0.08 * uHigh;
  float lit = step(litThr, h) * smoothstep(0.02, 0.14, ea) * smoothstep(0.02, 0.12, ez) * nr;
  lit *= 0.7 + 0.3 * sin(uTime * 6.0 + h * TAU);
  lit *= 0.45 + 0.55 * fz;                      // bright leading edge, dark tail: speed and depth

  // Soft wall texture, keeps the tube readable between the lines
  float p1 = sin(depth * 4.0 + a * sg) * 0.5 + 0.5;
  float p2 = sin(depth * 8.0 - uTime * 3.0) * 0.5 + 0.5;

  // Sparks flying past the camera
  float sl = a / TAU * 24.0;
  float sh = hash(vec2(floor(sl), 7.0));
  float sf = fract(depth * (0.25 + 0.35 * sh) + sh * 10.0);
  float across = abs(fract(sl) - 0.5) * (r + 0.02);
  float spark = exp(-across * 200.0) * exp(-sf * 9.0) * step(0.55, sh) * nr;

  // Colour cycling with depth
  float cs = depth * 0.1 + uTime * 0.2 + uHigh * 2.0;
  vec3 c1 = uColor1 * (sin(cs) * 0.4 + 0.6);
  vec3 c2 = uColor2 * (sin(cs + TAU / 3.0) * 0.4 + 0.6);
  vec3 c3 = uColor3 * (sin(cs + TAU * 2.0 / 3.0) * 0.4 + 0.6);

  vec3 color = vec3(0.0);
  color += c1 * rings * (1.3 + 0.8 * uBassHit);
  color += c2 * segs * 1.1;
  color += c3 * lit * 1.2;
  color += c3 * p1 * p2 * 0.3 * (0.4 + 0.6 * step(0.5, h)); // dark slabs between textured ones
  color += mix(c1, vec3(1.0), 0.7) * spark * (0.8 + uHigh);

  // Floor of light: never black even in silence
  color += mix(uColor1, uColor2, 0.5) * 0.04 * (0.5 + p1);

  // Vanishing point: halo, white-hot core and a ring that races out on the kick
  // one palette hue at a time for the halo: the sum of two went white and,
  // with the beat gain, burned a blank disc over the rings on every kick
  float centerGlow = exp(-r * 6.0) * (0.45 + uBeat * 0.7);
  color += mix(uColor2, uColor3, 0.5 + 0.5 * sin(uTime * 0.2)) * centerGlow;
  color += vec3(1.0) * exp(-r * r * 500.0) * (0.3 + 1.0 * uBassHit);
  float sw = (r - (0.04 + 0.9 * (1.0 - uBassHit))) * 20.0;
  color += mix(uColor3, vec3(1.0), 0.3) * exp(-sw * sw) * uBassHit * min((1.0 - uBassHit) * 5.0, 1.0) * 1.3;   // born faint at the core, the core flash covers the hit itself

  // Depth fog: bright at the vanishing point, dim near the lens
  float fog = mix(0.35, 1.0, exp(-r * 1.5));
  float pulse = 1.0 + uBeat * 0.6 + build * 0.3;
  color *= fog * pulse;

  color = vec3(1.0) - exp(-color * 1.3);
  color += (hash(gl_FragCoord.xy) - 0.5) / 255.0;   // dither: the fog gradient does not band
  gl_FragColor = vec4(color, 1.0);
}
