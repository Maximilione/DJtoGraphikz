precision highp float;

// Always-on final stage: colour grade + master brightness.
// This is the pass that makes the output look graded instead of raw.
uniform sampler2D tDiffuse;
uniform float uBrightness;   // master fader / blackout
uniform float uContrast;     // 1 = neutral
uniform float uSaturation;   // 1 = neutral
uniform float uVignette;     // 0 = off
uniform float uPresence;     // projector presence macro, 0 = off (identical output)
uniform float uLift;         // shadow lift, 0 = neutral
uniform float uExposure;     // 1 = neutral
// Keystone / quad-warp (projection mapping): inverse homography screen→source
uniform bool uWarpOn;
uniform mat3 uWarpInv;
// Slice: which rectangle of the composition this output shows (0,0,1,1 = all).
// Two projectors split the canvas; a LED wall takes a strip of it.
uniform vec2 uSrcOff;
uniform vec2 uSrcScale;
// Per-output trim. A LED wall crushes blacks and runs hot at full white, so it
// needs its own gamma and ceiling — the master grade is the show, this is the
// wall.
uniform float uGamma;
uniform float uOutBright;
// Flash limiter: 1 only while it has flashes to hold down. r = light allowed, g = light there is
uniform float uLimitAmt;
uniform sampler2D tLimit;
varying vec2 vUv;

// interleaved gradient noise, static per pixel (no time term: nothing shimmers on a LED wall or in a recording)
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }

void main() {
  vec2 uv = vUv;
  if (uWarpOn) {
    vec3 h = uWarpInv * vec3(vUv, 1.0);
    uv = h.xy / h.z;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
      return;
    }
  }
  vec3 c = texture2D(tDiffuse, uSrcOff + uv * uSrcScale).rgb;
  c *= uExposure;

  // Lift (shadows) then contrast around mid grey
  c += uLift * (1.0 - c);
  c = (c - 0.5) * uContrast + 0.5;

  // Saturation
  float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(luma), c, uSaturation);

  // Projector presence (smoke / house lights): raise the darks, a touch more
  // colour, soft bloom on the highlights, capped so it never clips to white.
  if (uPresence > 0.0) {
    c = pow(max(c, vec3(0.0)), vec3(1.0 - 0.3 * uPresence));
    float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = mix(vec3(l2), c, 1.0 + 0.25 * uPresence);
    c += c * 0.18 * uPresence * smoothstep(0.55, 1.0, l2);
    c = mix(c, min(c, vec3(0.96)), uPresence);
  }

  // Vignette, on the composition: two walls side by side had a dark band on the seam
  vec2 d = uSrcOff + uv * uSrcScale - 0.5;
  float vig = 1.0 - dot(d, d) * uVignette * 2.0;
  c *= max(vig, 0.0);

  // cut to 1 before scaling and the output's ceiling last: exposure, contrast
  // and gamma must not climb over it
  c = clamp(c, 0.0, 1.0) * uBrightness;

  // gamma is 1 on every output but a trimmed LED wall: skip the three pow
  // (log2 + exp2 each) on every pixel of every frame when it is
  if (uGamma != 1.0) c = pow(c, vec3(1.0 / uGamma));
  c *= uOutBright;

  // on the screen's own uv: the field was measured there, after crop and keystone
  if (uLimitAmt > 0.0) {
    vec2 lim = texture2D(tLimit, vUv).rg;
    if (lim.r < lim.g) c *= pow(lim.r / lim.g, 1.0 / 2.2);
  }

  // the grade (vignette, exposure, presence, gamma) makes gradients finer than
  // 8 bit: dither them. Under half a step, so black stays exactly black and a
  // value already on an 8-bit level is written back unchanged.
  c += (ign(gl_FragCoord.xy + vec2(31.0, 17.0)) - 0.5) / 256.0;

  gl_FragColor = vec4(c, 1.0);
}
