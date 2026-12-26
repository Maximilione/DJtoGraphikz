precision highp float;
uniform sampler2D tDiffuse;
uniform float uWet;
varying vec2 vUv;

void main() {
  vec4 color = texture2D(tDiffuse, vUv);
  // solarize, not a linear mix: at half wet that is flat grey for any colour
  gl_FragColor = vec4(abs(color.rgb - uWet), 1.0);
}
