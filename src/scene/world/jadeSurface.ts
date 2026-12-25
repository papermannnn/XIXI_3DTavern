import * as THREE from 'three'

/** 近景材质微表面：按真实材质区分的色差、粗糙度与屏幕导数法线，不新增逐物件贴图。 */
const NOISE = [
  'float jh31(vec3 p){ p=fract(p*0.1031); p+=dot(p,p.yzx+33.33); return fract((p.x+p.y)*p.z); }',
  'float jn31(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);',
  '  return mix(mix(mix(jh31(i),jh31(i+vec3(1,0,0)),f.x), mix(jh31(i+vec3(0,1,0)),jh31(i+vec3(1,1,0)),f.x), f.y),',
  '             mix(mix(jh31(i+vec3(0,0,1)),jh31(i+vec3(1,0,1)),f.x), mix(jh31(i+vec3(0,1,1)),jh31(i+vec3(1,1,1)),f.x), f.y), f.z); }',
  'float jfbm3(vec3 p){ float s=0.0, a=0.5; for(int i=0;i<3;i++){ s+=jn31(p)*a; p=p*2.03+vec3(5.1,7.7,3.3); a*=0.5; } return s; }',
].join('\n')

export type JadeKind = 'stone' | 'wood' | 'plaster' | 'roof' | 'cloth' | 'metal'

interface DetailOptions { strength?: number; relief?: number; rough?: number }

function detailCode(kind: JadeKind, strength: number, relief: number) {
  const S = strength.toFixed(3), R = relief.toFixed(4)
  switch (kind) {
    case 'stone': return {
      color: [
        'float jn1 = jfbm3(vJadeP * 2.8); float jn2 = jfbm3(vJadeP * 14.0 + 9.1);',
        'float jPore = smoothstep(0.63, 0.76, jn31(vJadeP * 53.0));',
        'float jVein = pow(1.0 - abs(jn1 * 2.0 - 1.0), 14.0);',
        'vec3 jTint = mix(vec3(0.81, 0.86, 0.89), vec3(1.09, 1.045, 0.98), smoothstep(0.24, 0.8, jn1));',
        'diffuseColor.rgb *= mix(vec3(1.0), jTint * (0.83 + 0.25 * jn1 + 0.12 * jn2) * (1.0 - 0.22 * jPore) * (1.0 - 0.15 * jVein), ' + S + ');',
      ].join('\n'),
      height: 'float jHeight = ((jn1 - 0.5) * 0.010 + (jn2 - 0.5) * 0.0028 - jPore * 0.0012) * ' + R + ';',
      rough: 'roughnessFactor = clamp(roughnessFactor * (0.79 + 0.34 * jn1 - 0.17 * jPore), 0.28, 1.0);',
    }
    case 'wood': return {
      color: [
        'vec3 jw = vJadeP * vec3(9.0, 1.6, 9.0); float jG = jfbm3(jw);',
        'float jS = jfbm3(vec3(vJadeP.x * 38.0 + vJadeP.z * 38.0, vJadeP.y * 2.8, vJadeP.x * 8.0 - vJadeP.z * 8.0) + 3.7);',
        'float jPore = smoothstep(0.6, 0.8, jn31(vec3(vJadeP.x * 70.0, vJadeP.y * 9.0, vJadeP.z * 70.0)));',
        'diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.83, 0.82, 0.81), vec3(1.11, 1.04, 0.93), jG) * (0.86 + 0.22 * jS) * (1.0 - 0.13 * jPore), ' + S + ');',
      ].join('\n'),
      height: 'float jHeight = ((jG - 0.5) * 0.004 + (jS - 0.5) * 0.0012 - jPore * 0.0006) * ' + R + ';',
      rough: 'roughnessFactor = clamp(roughnessFactor * (0.82 + 0.3 * jS), 0.26, 0.95);',
    }
    case 'plaster': return {
      color: [
        'float jp1 = jfbm3(vJadeP * 1.15); float jp2 = jfbm3(vJadeP * 8.0 + 11.0); float jp3 = jn31(vJadeP * 44.0);',
        'float jCrack = (1.0 - smoothstep(0.0, 0.025, abs(jfbm3(vJadeP * 2.1 + 4.7) - 0.5))) * smoothstep(0.3, 0.8, jp2);',
        'float jDamp = 1.0 - smoothstep(0.05, 0.95, vJadeP.y);',
        'float jMoss = smoothstep(0.56, 0.8, jp2) * jDamp;',
        'vec3 jTint = mix(vec3(0.87, 0.85, 0.8), vec3(1.055, 1.04, 0.99), jp1) * (0.94 + 0.1 * jp2);',
        'jTint *= 1.0 - 0.28 * jCrack; jTint *= mix(vec3(1.0), vec3(0.62, 0.71, 0.62), jDamp * 0.65);',
        'jTint = mix(jTint, vec3(0.3, 0.37, 0.2), jMoss * 0.46);',
        'diffuseColor.rgb *= mix(vec3(1.0), jTint, ' + S + ');',
      ].join('\n'),
      height: 'float jHeight = ((jp1 - 0.5) * 0.002 + (jp2 - 0.5) * 0.0007 - jCrack * 0.0012 + (jp3 - 0.5) * 0.00018) * ' + R + ';',
      rough: 'roughnessFactor = clamp(roughnessFactor * (0.87 + 0.22 * jp2) * mix(1.0, 0.66, jDamp), 0.3, 1.0);',
    }
    case 'roof': return {
      color: [
        'float jr1 = jfbm3(vJadeP * 3.4); float jr2 = jn31(vJadeP * 31.0);',
        'float jStreak = jfbm3(vec3(vJadeP.x * 6.0, vJadeP.y * 0.5, vJadeP.z * 6.0));',
        'float jRoofMoss = smoothstep(0.59, 0.78, jr1) * 0.32;',
        'vec3 jrTint = mix(vec3(0.8, 0.88, 0.9), vec3(1.12, 1.08, 0.98), jr1) * (0.88 + 0.16 * jStreak);',
        'jrTint = mix(jrTint, vec3(0.28, 0.37, 0.22), jRoofMoss);',
        'diffuseColor.rgb *= mix(vec3(1.0), jrTint, ' + S + ');',
      ].join('\n'),
      height: 'float jHeight = ((jr1 - 0.5) * 0.0025 + (jr2 - 0.5) * 0.0008) * ' + R + ';',
      rough: 'roughnessFactor = clamp(roughnessFactor * (0.86 + 0.23 * jr1), 0.32, 1.0);',
    }
    case 'cloth': return {
      color: [
        'float jc1 = jfbm3(vJadeP * 7.0);',
        'float jWeave = (0.5 + 0.25 * sin(vJadeP.x * 340.0) + 0.25 * sin(vJadeP.y * 290.0 + vJadeP.z * 190.0)) * (1.0 - smoothstep(6.0, 22.0, length(vViewPosition)));',
        'diffuseColor.rgb *= mix(vec3(1.0), (0.86 + 0.22 * jc1 + 0.09 * jWeave) * vec3(1.02, 1.0, 0.97), ' + S + ');',
      ].join('\n'),
      height: 'float jHeight = ((jWeave - 0.5) * 0.0007 + (jc1 - 0.5) * 0.0018) * ' + R + ';',
      rough: 'roughnessFactor = clamp(roughnessFactor * (0.9 + 0.08 * jWeave), 0.48, 0.97);',
    }
    case 'metal': return {
      color: [
        'float jm1 = jfbm3(vJadeP * 11.0); float jPatina = smoothstep(0.58, 0.8, jm1);',
        'diffuseColor.rgb *= mix(vec3(1.04, 1.01, 0.94), vec3(0.58, 0.74, 0.64), jPatina * 0.4);',
      ].join('\n'),
      height: 'float jHeight = (jm1 - 0.5) * 0.0005 * ' + R + ';',
      rough: 'roughnessFactor = clamp(roughnessFactor * (0.8 + 0.4 * jm1), 0.18, 0.82);',
    }
  }
}

export function addJadeDetail(material: THREE.Material, kind: JadeKind, options: DetailOptions = {}) {
  if (material.userData.jadeDetail) return material
  const strength = options.strength ?? 1, relief = options.relief ?? 1
  const code = detailCode(kind, strength, relief)
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vJadeP; varying vec3 vJadeN;')
      .replace('#include <project_vertex>', [
        '#include <project_vertex>',
        '#ifdef USE_INSTANCING',
        '  vec4 jadeWorld = modelMatrix * instanceMatrix * vec4(position, 1.0);',
        '#else',
        '  vec4 jadeWorld = modelMatrix * vec4(position, 1.0);',
        '#endif',
        'vJadeP = jadeWorld.xyz; vJadeN = normalize(mat3(modelMatrix) * normal);',
      ].join('\n'))
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vJadeP; varying vec3 vJadeN;\n' + NOISE)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + code.color)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + code.rough)
      .replace('#include <normal_fragment_maps>', [
        '#include <normal_fragment_maps>',
        code.height,
        'vec3 jDx = dFdx(-vViewPosition), jDy = dFdy(-vViewPosition);',
        'vec3 jRx = cross(jDy, normal), jRy = cross(normal, jDx);',
        'float jDet = dot(jDx, jRx);',
        'normal = normalize(normal - sign(jDet) * (dFdx(jHeight) * jRx + dFdy(jHeight) * jRy) / max(abs(jDet), 1e-8));',
      ].join('\n'))
  }
  material.customProgramCacheKey = () => 'jade-detail:' + kind + ':' + strength + ':' + relief
  material.userData.jadeDetail = true
  material.needsUpdate = true
  return material
}

/** 只用于反射与高光的程序天空；比逐帧立方体贴图便宜，保留日轮、天穹和地面反照。 */
export function jadeSky(sunAzim = -53, sunElev = 36): THREE.Texture {
  const width = 512, height = 256
  const data = new Uint8Array(width * height * 4)
  const az = THREE.MathUtils.degToRad(sunAzim), el = THREE.MathUtils.degToRad(sunElev)
  const sx = Math.cos(el) * Math.sin(az), sy = Math.sin(el), sz = Math.cos(el) * Math.cos(az)
  const top = [22, 78, 146], mid = [91, 166, 220], hor = [232, 225, 203]
  const ground = [111, 106, 89], deep = [55, 69, 77]
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = (x + 0.5) / width * Math.PI * 2 - Math.PI
    const v = (y + 0.5) / height * Math.PI - Math.PI / 2
    const dx = Math.cos(v) * Math.cos(u), dy = Math.sin(v), dz = Math.cos(v) * Math.sin(u)
    let c: number[]
    if (dy >= 0) {
      const t = Math.pow(dy, 0.52)
      const a = t < 0.42 ? hor.map((h, i) => h + (mid[i] - h) * t / 0.42) : mid.map((h, i) => h + (top[i] - h) * (t - 0.42) / 0.58)
      c = a
      const sun = Math.max(0, dx * sx + dy * sy + dz * sz)
      const halo = Math.pow(sun, 7) * 0.38 + Math.pow(sun, 80) * 0.9
      c = c.map((h, i) => Math.min(255, h + [255, 232, 192][i] * halo))
    } else {
      const t = Math.min(1, -dy * 2.3)
      c = ground.map((h, i) => h + (deep[i] - h) * t)
    }
    const i = (y * width + x) * 4
    data[i] = Math.max(0, Math.min(255, c[0])); data[i + 1] = Math.max(0, Math.min(255, c[1])); data[i + 2] = Math.max(0, Math.min(255, c[2])); data[i + 3] = 255
  }
  const map = new THREE.DataTexture(data, width, height)
  map.mapping = THREE.EquirectangularReflectionMapping
  map.colorSpace = THREE.SRGBColorSpace
  map.magFilter = map.minFilter = THREE.LinearFilter
  map.needsUpdate = true
  return map
}

/** 青石板街面：真实石板缝、磨损路径、近水湿痕与薄水反光；继续支持夜间世界空间暖光池。 */
export function patchJadePaving(mat: THREE.MeshStandardMaterial | THREE.MeshToonMaterial, scale = 1.15) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundPos;')
      .replace('#include <begin_vertex>', [
        '#include <begin_vertex>',
        'vGroundPos = (modelMatrix * vec4(transformed, 1.0)).xyz;',
        '#ifdef USE_LIGHTMAP',
        '  vLightMapUv = (lightMapTransform * vec3(vGroundPos.xz, 1.0)).xy;',
        '#endif',
      ].join('\n'))
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', [
        '#include <common>',
        'varying vec3 vGroundPos; float stoneLift; float stonePolish; float stonePuddle;',
        'float gh2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'float gn2(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);',
        '  return mix(mix(gh2(i), gh2(i+vec2(1.0,0.0)), f.x), mix(gh2(i+vec2(0.0,1.0)), gh2(i+vec2(1.0,1.0)), f.x), f.y); }',
        'float gf2(vec2 p){ float s=0.0, a=0.5; for(int i=0;i<4;i++){ s+=gn2(p)*a; p=p*2.03+vec2(5.1,7.7); a*=0.5; } return s; }',
        'float gSlab(vec2 p, float sc) {',
        '  vec2 q = p * sc; vec2 cell = floor(q); float b1 = 9.0, b2 = 9.0;',
        '  for (int y = -1; y <= 1; y++) { for (int x = -1; x <= 1; x++) {',
        '    vec2 c = cell + vec2(float(x), float(y));',
        '    vec2 j = vec2(gh2(c), gh2(c + 17.3)) * 0.62 + 0.19;',
        '    vec2 d = q - (c + j); float dd = dot(d, d);',
        '    if (dd < b1) { b2 = b1; b1 = dd; } else if (dd < b2) { b2 = dd; }',
        '  } }',
        '  return sqrt(b2) - sqrt(b1);',
        '}',
      ].join('\n'))
      .replace('#include <map_fragment>', [
        '#include <map_fragment>',
        '{',
        '  vec2 gp = vGroundPos.xz; float ax = abs(gp.x);',
        '  float band = abs(ax - 9.10); float aa = clamp(fwidth(gp.x), 0.002, 0.09);',
        '  float lane = 1.0 - smoothstep(2.05 - aa, 2.05 + aa, band);',
        '  float border = 1.0 - smoothstep(0.082 - aa, 0.082 + aa, abs(band - 2.07));',
        '  float grain = gf2(gp * 1.32); float grain2 = gf2(gp * 7.7 + 9.2); float grain3 = gf2(gp * 31.0);',
        '  float damp = 1.0 - smoothstep(6.4, 10.3, ax);',
        '  float moss = smoothstep(0.54, 0.82, grain) * (0.24 + damp);',
        '  float edge = gSlab(gp, ' + scale.toFixed(2) + ');',
        '  float jointAA = min(0.12, fwidth(edge) * 0.6);',
        '  float mortar = 1.0 - smoothstep(0.01 - jointAA, 0.065 + jointAA, edge);',
        '  vec3 fieldStone = vec3(0.84, 0.86, 0.84) * (1.0 - 0.32 * mortar);',
        '  vec2 q = vec2((ax - 7.05) / 0.78, gp.y / 1.02);',
        '  q.x += 0.35 * mod(floor(q.y), 2.0);',
        '  float variation = gh2(floor(q)); float variation2 = gh2(floor(q) + 8.7);',
        '  vec2 f = fract(q); vec2 d = min(f, 1.0 - f) * vec2(0.78, 1.02);',
        '  float gap = min(d.x, d.y) + (grain - 0.5) * 0.014;',
        '  float w = clamp(0.55 * max(fwidth(gp.x), fwidth(gp.y)), 0.002, 0.18);',
        '  float seam = (1.0 - smoothstep(0.012 - w, 0.012 + w, gap)) * min(1.0, 0.021 / w);',
        '  float lip = (1.0 - smoothstep(0.033 - w, 0.033 + w, gap)) * min(1.0, 0.036 / w);',
        '  vec3 slab = mix(vec3(0.55, 0.62, 0.64), vec3(0.92, 0.94, 0.9), variation);',
        '  slab = mix(slab, vec3(0.72, 0.77, 0.74), variation2 * 0.5);',
        '  slab *= 1.0 + 0.16 * lip - 0.62 * seam;',
        '  vec3 tint = mix(fieldStone, slab, lane);',
        '  tint = mix(tint, vec3(0.38, 0.46, 0.45) * (1.0 - 0.28 * seam), border);',
        '  tint *= mix(vec3(1.0), vec3(0.78, 0.86, 0.9), damp);',
        '  tint *= mix(vec3(1.0), vec3(0.67, 0.79, 0.53), moss * (1.0 - 0.82 * lane));',
        '  tint *= 0.78 + 0.26 * grain + 0.08 * grain2;',
        '  float puddleMask = smoothstep(0.52, 0.68, gf2(gp * 0.42 + vec2(3.1, 1.7))) * smoothstep(0.5, 1.9, band) * (1.0 - border);',
        '  tint *= mix(vec3(1.0), vec3(0.46, 0.56, 0.63), puddleMask * 0.8);',
        '  diffuseColor.rgb *= tint;',
        '}',
      ].join('\n'))
      .replace('diffuseColor.rgb *= tint;', [
        'float wear = gf2(gp * 17.0);',
        'float pathWear = smoothstep(0.45, 0.95, lane) * smoothstep(1.15, 0.1, abs(ax - 9.3));',
        'stonePuddle = puddleMask;',
        'stoneLift = (0.0032 * wear - 0.011 * mix(mortar, seam, lane) + 0.0022 * lip + 0.0026 * (grain - 0.5)) * (1.0 - 0.86 * puddleMask);',
        'stoneLift *= 1.0 - 0.45 * smoothstep(18.0, 52.0, length(vViewPosition));',
        'stonePolish = clamp(0.95 - 0.22 * damp - 0.18 * wear + 0.22 * mortar - 0.2 * pathWear, 0.56, 1.0);',
        'stonePolish = mix(stonePolish, 0.12 + 0.08 * grain2, puddleMask * 0.92);',
        'tint *= (0.79 + 0.27 * wear) * mix(0.965, 1.04, pathWear) * (0.94 + 0.12 * grain2);',
        'diffuseColor.rgb *= tint;',
      ].join('\n'))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= stonePolish;')
      .replace('#include <normal_fragment_maps>', [
        '#include <normal_fragment_maps>',
        'vec3 dpX = dFdx(-vViewPosition), dpY = dFdy(-vViewPosition);',
        'vec3 rx = cross(dpY, normal), ry = cross(normal, dpX);',
        'float detStone = dot(dpX, rx);',
        'normal = normalize(normal - sign(detStone) * (dFdx(stoneLift) * rx + dFdy(stoneLift) * ry) / max(abs(detStone), 1e-8));',
      ].join('\n'))
  }
  mat.customProgramCacheKey = () => 'jade-paving-' + scale.toFixed(2)
  mat.needsUpdate = true
}

