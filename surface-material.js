import * as THREE from './vendor/three.module.js';
// Both original Space Center water materials use the black Default_BrushMap
// in this atlas slot. Their visible detail comes from the separate ripple map.
export const WATER_SURFACE = 1;

export async function loadSurfaceMaterial(layout, layers, downloader) {
  const loader = new THREE.TextureLoader();
  async function loadTexture(name) {
    const data = await downloader.read('surfaces/' + name);
    const type = name.endsWith('.png') ? 'image/png' : 'image/webp';
    const url = URL.createObjectURL(data.slice(0, data.size, type));
    try {
      return await loader.loadAsync(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  const [atlasA, atlasB, control, ripples, paintedMetal] = await Promise.all(
    [...layout.pages, 'ground-control.png', 'water-ripples.png', 'painted-metal.webp'].map(loadTexture)
  );
  for (const map of [atlasA, atlasB]) {
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
  }
  // Control channels contain packed layer IDs and three-bit blend weights.
  control.flipY = false;
  control.minFilter = control.magFilter = THREE.NearestFilter;
  control.generateMipmaps = false;
  ripples.flipY = false;
  ripples.wrapS = ripples.wrapT = THREE.RepeatWrapping;
  paintedMetal.flipY = false;
  paintedMetal.colorSpace = THREE.SRGBColorSpace;
  paintedMetal.wrapS = paintedMetal.wrapT = THREE.RepeatWrapping;
  paintedMetal.anisotropy = 8;

  const material = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
  const waterTime = {value: 0};
  material.onBeforeRender = () => { waterTime.value = performance.now() / 1000; };
  material.customProgramCacheKey = () => 'facility-original-surfaces';
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      atlasA: {value: atlasA}, atlasB: {value: atlasB}, groundControl: {value: control},
      waterRipples: {value: ripples}, waterTime, waterColor: {value: new THREE.Color(0x3d6e7c)},
      paintedMetal: {value: paintedMetal}
    });
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `
      #include <common>
      attribute vec2 surfaceUV;
      attribute float surfaceId;
      varying vec2 modelUV;
      varying vec2 groundXZ;
      varying float exposedMetal;
      flat varying float tileId;
    `).replace('#include <begin_vertex>', `
      #include <begin_vertex>
      modelUV = surfaceUV;
      groundXZ = position.xz;
      #ifdef USE_INSTANCING
        groundXZ = (instanceMatrix * vec4(position, 1.0)).xz;
      #endif
      tileId = surfaceId;
      exposedMetal = clamp((surfaceId - 32768.0) / 255.0, 0.0, 1.0);
    `);
    const columns = layout.columns.toFixed(1);
    const stride = layout.tileSize + 2 * layout.border;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `
      #include <common>
      uniform sampler2D atlasA, atlasB, groundControl;
      uniform sampler2D waterRipples;
      uniform sampler2D paintedMetal;
      uniform float waterTime;
      uniform vec3 waterColor;
      varying vec2 modelUV;
      varying vec2 groundXZ;
      varying float exposedMetal;
      flat varying float tileId;
      const float columns = ${columns};
      const float pagesize = columns * columns;
      vec4 sampleSurface(float tile, vec2 uv, vec2 dx, vec2 dy) {
        vec2 cell = vec2(mod(tile, columns), mod(floor(tile / columns), columns));
        vec2 at = (cell + (${layout.border.toFixed(1)} + fract(uv) * ${layout.tileSize.toFixed(1)}) / ${stride.toFixed(1)}) / columns;
        // Use unwrapped derivatives at UV seams. Limit mip size to the wrap padding.
        const float atlasScale = ${layout.tileSize.toFixed(1)} / (${stride.toFixed(1)} * columns);
        float maxFootprint = max(length(dx), length(dy)) * ${layout.tileSize.toFixed(1)};
        float scale = atlasScale * min(1.0, ${(layout.border * 2).toFixed(1)} / max(0.0001, maxFootprint));
        if (tile < pagesize) return textureGrad(atlasA, at, dx * scale, dy * scale);
        return textureGrad(atlasB, at, dx * scale, dy * scale);
      }
      const float terrainTiles[5] = float[5](${layers.map(i => i.toFixed(1)).join(', ')});
      const float terrainScales[5] = float[5](0.25, 0.25, 0.15, 0.15, 0.15);
    `).replace('#include <color_fragment>', `
      vec2 modelDx = dFdx(modelUV), modelDy = dFdy(modelUV);
      vec2 groundDx = dFdx(groundXZ), groundDy = dFdy(groundXZ);
      if (tileId == 65535.0) {
        vec2 source = groundXZ + vec2(6800.0, -4550.0);
        vec2 controlUV = (groundXZ + vec2(3020.0, 1498.0) + 0.5) / vec2(textureSize(groundControl, 0));
        ivec2 packedLayers = ivec2(texture(groundControl, controlUV).rg * 255.0 + 0.5);
        int a = min(4, packedLayers.x >> 3), b = min(4, packedLayers.y >> 3);
        float t = float(packedLayers.x & 7) / 7.0;
        float sa = terrainScales[a], sb = terrainScales[b];
        vec3 ca = sampleSurface(terrainTiles[a], source * sa, groundDx * sa, groundDy * sa).rgb;
        vec3 cb = sampleSurface(terrainTiles[b], source * sb, groundDx * sb, groundDy * sb).rgb;
        diffuseColor.rgb *= mix(cb, ca, t);
      } else if (tileId == ${WATER_SURFACE.toFixed(1)}) {
        vec2 rippleUV = groundXZ * 0.12;
        vec2 waves = texture(waterRipples, rippleUV + waterTime * vec2(.009, -.005)).rg - .5;
        waves += texture(waterRipples, rippleUV.yx * .48 + waterTime * vec2(-.004, .007)).gr - .5;
        vec3 waterNormal = normalize(mat3(viewMatrix) * vec3(waves.x * .25, 1., waves.y * .25));
        float facing = abs(dot(waterNormal, normalize(vViewPosition)));
        float reflection = pow(1. - clamp(facing, 0., 1.), 4.);
        diffuseColor.rgb *= mix(waterColor * (1. + .12 * waves.x), vec3(.37, .54, .62), reflection * .72);
      } else if (tileId >= 32768.0 && tileId <= 33023.0) {
        // The sentry box carries its paint colour and wear mask on the original mesh.
        vec3 rust = textureGrad(paintedMetal, modelUV, modelDx, modelDy).rgb;
        diffuseColor.rgb *= mix(vColor.rgb, rust, exposedMetal);
      } else if (tileId > 0.0) {
        vec4 surface = sampleSurface(tileId - 1.0, modelUV, modelDx, modelDy);
        if (surface.a < 0.5) discard;
        diffuseColor.rgb *= surface.rgb;
      } else {
        #include <color_fragment>
      }
    `);
  };
  material.addEventListener('dispose', () => {
    for (const map of [atlasA, atlasB, control, ripples, paintedMetal]) map.dispose();
  });
  return material;
}

export function readSurfaceAttributes(stream, geometry) {
  const count = geometry.attributes.position.count;
  const coords = new Uint16Array(stream.bytes, stream.offset, count * 2);
  stream.offset += coords.byteLength;
  const ids = new Uint16Array(stream.bytes, stream.offset, count);
  stream.offset += ids.byteLength;
  geometry.setAttribute('surfaceUV', new THREE.Float16BufferAttribute(coords, 2));
  geometry.setAttribute('surfaceId', new THREE.BufferAttribute(ids, 1));
}
