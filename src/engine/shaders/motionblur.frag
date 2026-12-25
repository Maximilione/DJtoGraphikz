precision highp float;

// Temporal motion blur: accumulate the previous output into the current one.
uniform sampler2D tDiffuse;
uniform sampler2D tPrev;
uniform float uAmount;   // 0 = off, 1 = very long smear
varying vec2 vUv;

void main() {
  vec4 curr = texture2D(tDiffuse, vUv);
  vec4 prev = texture2D(tPrev, vUv);
  // uAmount maps to how much of the history survives each frame
  // 8-bit target: a dim trail rounds back to itself and never clears, so the
  // history loses a step every frame, as in feedback.frag
  gl_FragColor = mix(curr, max(prev - 1.5 / 255.0, curr), uAmount);
}
