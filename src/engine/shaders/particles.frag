precision highp float;

uniform float uTime;
uniform float uEnergy;
uniform float uBeat;
uniform vec3 uColor1;
uniform vec3 uColor2;
uniform vec3 uColor3;
uniform vec2 uResolution;
uniform sampler2D tBufferP;
uniform float count;
uniform float size;

varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uResolution * 0.5) / uResolution.y;
  float t = uTime;
  // a LED strip is six times wider than tall: stretch the particle field
  // sideways so it is not a small cluster in the middle (the glow stays round)
  float stretch = max(1.0, uResolution.x / uResolution.y * 0.56);
  // deep backdrop: palette-tinted radial haze, alive in silence
  float r0 = length(uv / vec2(stretch, 1.0));
  vec3 color = mix(uColor3, uColor1, 0.4) * (0.035 + 0.05 * exp(-r0 * 2.2) + 0.05 * uEnergy * exp(-r0 * 1.5));

  // One texel pair per particle, computed once a frame by particles.sim.frag:
  // position (a coarse part and its rest), then colour and weight. Nothing in
  // them depends on the pixel, and this loop runs 80 times on each one.
  float haloA = 0.35 + 0.5 * uBeat;
  int n = int(ceil(clamp(count, 0.0, 40.0)));
  // Multiple particle layers
  for (int layer = 0; layer < 2; layer++) {
    // Guard: beat shrink must not push small sizes negative (pow(neg) = NaN)
    // layer 1 is the near plane: larger, softer, a little dimmer
    float pSize = max(size + float(layer) * 0.004 - uBeat * 0.003, 0.001) * (layer == 0 ? 1.0 : 1.6);
    float haloK = 1.0 / (pSize * pSize * 60.0 + 0.0004);
    for (int i = 0; i < n; i++) {
      vec4 c = texelFetch(tBufferP, ivec2(i, layer * 2 + 1), 0);
      if (c.a <= 0.0) continue;   // faded out
      vec4 pp = texelFetch(tBufferP, ivec2(i, layer * 2), 0);
      // Particle glow
      vec2 dv = uv - (pp.xy + pp.zw);
      float d2 = dot(dv, dv);
      float glow = pSize / (sqrt(d2) + 0.001);
      glow *= sqrt(glow); // ^1.5
      glow = min(glow, 2.0);
      // soft halo around every spark, swells on the kick (exp(-9) ~ 0: skipped)
      if (d2 * haloK < 9.0) glow += exp(-d2 * haloK) * haloA;
      // hot white-ish core on the brightest sparks, kept for the bloom
      vec3 pColor = mix(c.rgb, vec3(1.0), clamp(glow - 1.0, 0.0, 1.0) * 0.35);
      color += pColor * glow * c.a;
    }
  }

  float centerDist = length(uv);

  // shockwave ring: a physical event on every kick
  float ringR = (1.0 - uBeat) * 0.9;
  float ring = exp(-abs(r0 - ringR) * 14.0) * uBeat;
  color += mix(uColor2, uColor3, 0.5) * ring * 0.9;

  // Central glow
  color += mix(uColor1, uColor2, 0.5) * exp(-centerDist * 5.0) * (0.3 + uBeat * 0.9);

  // Subtle radial streaks — idle floor so the hub keeps turning in silence
  float angle = atan(uv.y, uv.x + 1e-6);   // atan(0,0) is undefined: a dead pixel in the centre on some GPUs
  float streaks = abs(sin(angle * 8.0 + t));
  float s2 = streaks * streaks; float s4 = s2 * s2; streaks = s4 * s4; // ^8
  color += uColor3 * streaks * exp(-centerDist * 4.0) * (0.4 + 0.6 * uEnergy) * 0.18;

  // soft shoulder: highlights stay clean for the bloom, never flat white
  color = vec3(1.0) - exp(-color * 1.4);
  color += (hash(gl_FragCoord.xy) - 0.5) / 255.0;   // dither the dark radial haze

  gl_FragColor = vec4(color, 1.0);
}
