import * as THREE from 'three'
import { toonGradient } from './build'
import { grainMaps } from './silkSurface'
import { silkFinish } from './silkStalls'
import { addJadeDetail, patchJadePaving } from './jadeSurface'
import type { WorldTextures } from './textures'

/**
 * 材质库（共享单例）：几何按材质桶合并，draw call 才能被压住。
 * 精修材质按木、石、灰泥等区分微表面；屋瓦与铺装是「中灰贴图 × 顶点色」，
 * 因此同一份贴图能染出满街不同的屋顶而不脏。
 */
export type WorldMaterials = Record<string, THREE.Material>

export function createMaterials(tex: WorldTextures): WorldMaterials {
  // 三维受光 N·L = -1..1：背光交给天光托住，避免直射光穿过背面。
  const gradientMap = toonGradient([0.035, 0.065, 0.12, 0.19, 0.29, 0.48, 0.69, 0.83, 0.95])
  gradientMap.minFilter = gradientMap.magFilter = THREE.LinearFilter

  const quayMap = tex.stone.clone()
  quayMap.needsUpdate = true
  quayMap.repeat.set(6, 10)

  const plasterMap = tex.plaster.clone()
  plasterMap.needsUpdate = true

  const walnut = silkFinish ? grainMaps() : null
  const woodMap = walnut?.map ?? tex.wood.clone()
  woodMap.needsUpdate = true

  const surface = (roughness: number, map?: THREE.Texture, bumpMap?: THREE.Texture, scale = 0, double = false, usePbr = true) => {
    const params = { vertexColors: true, map: map ?? null, side: double ? THREE.DoubleSide : THREE.FrontSide }
    const material = silkFinish && usePbr
      ? new THREE.MeshStandardMaterial({ ...params, roughness, bumpMap: bumpMap ?? null, bumpScale: scale })
      : silkFinish ? new THREE.MeshLambertMaterial(params)
      : new THREE.MeshToonMaterial({ gradientMap, ...params })
    material.userData.shared = true
    return material
  }

  const materials: WorldMaterials = {
    // 共用的涂漆构件与人物只施加很轻的微表面，不把石纹套在人物上。
    solid: surface(0.74),
    // 屋面：中性灰筒瓦贴图 + 顶点色染色；DoubleSide 保证从檐下仰视也看得见
    roof: surface(0.63, tex.roofTile, tex.roofTile, 0.0035, true),
    // 台阶 / 台基 / 石构件
    ground: surface(0.88),
    // 地面铺装：程序化石板（世界坐标），不再平铺一张 18×19 的贴图
    paving: surface(0.83),
    // 河岸驳岸与桥面
    quay: surface(0.78, quayMap, quayMap, 0.008),
    // 灰泥粉墙
    plaster: surface(0.94, plasterMap, plasterMap, 0.0015),
    // 木构件（柱、枋、栏杆扶手）
    timber: surface(0.57, woodMap, walnut?.bump, 0.0012),
    // 布幔、招牌、幡旗
    cloth: surface(0.89, tex.clothRed, undefined, 0, true),
    clothTeal: surface(0.87, tex.clothTeal, undefined, 0, true),
    // 树冠与叶片
    leaf: surface(0.86, undefined, undefined, 0, true, false),
    // 灯笼纸与窗纸：带自发光的标准材质——白天受光有体积，夜里由 environment 推高 emissiveIntensity 交给泛光
    lanternPaper: (() => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: tex.paper, vertexColors: true,
        roughness: 0.82, metalness: 0,
        emissive: new THREE.Color(1.0, 0.86, 0.68), emissiveIntensity: 0.7,
      })
      patchEmissiveVertexTint(m, true)
      m.userData.shared = true
      return m
    })(),
    window: (() => {
      const m = new THREE.MeshStandardMaterial({
        color: 0xffffff, vertexColors: true,
        roughness: 0.9, metalness: 0,
        emissive: new THREE.Color(1.0, 0.84, 0.62), emissiveIntensity: 0.5,
      })
      patchEmissiveVertexTint(m)
      m.userData.shared = true
      return m
    })(),
    // 水面之外的透光件（琉璃、铜镜）
    glass: new THREE.MeshStandardMaterial({ color: 0xbfe4e8, roughness: 0.08, metalness: 0.2, transparent: true, opacity: 0.32, vertexColors: true }),
    // 金饰与铜钟
    metal: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.32, metalness: 0.73, vertexColors: true }),
  }
  if (silkFinish) {
    patchJadePaving(materials.paving as THREE.MeshStandardMaterial)
    addJadeDetail(materials.ground, 'stone')
    addJadeDetail(materials.quay, 'stone')
    addJadeDetail(materials.plaster, 'plaster', { relief: 1.2 })
    addJadeDetail(materials.roof, 'roof')
    addJadeDetail(materials.timber, 'wood')
    addJadeDetail(materials.cloth, 'cloth')
    addJadeDetail(materials.clothTeal, 'cloth')
    addJadeDetail(materials.metal, 'metal')
  } else patchStoneGround(materials.paving as THREE.MeshToonMaterial)
  return materials
}



/** 自发光随纸色走，关闭的窗/灯保持暗；灯笼正对镜头透出灯芯，侧面留红晕与纸纹。 */
function patchEmissiveVertexTint(mat: THREE.MeshStandardMaterial, lantern = false) {
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      [
        '#include <emissivemap_fragment>',
        '#if defined( USE_COLOR_ALPHA ) || defined( USE_COLOR )',
        '  vec3 tint = vColor.rgb;',
        '  float lit = smoothstep(0.08, 0.58, max(tint.r, tint.g));',
        '  totalEmissiveRadiance *= tint * mix(0.12, 1.0, lit);',
        ...(lantern ? [
          '  float front = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);',
          '  totalEmissiveRadiance *= (0.42 + 0.76 * front * front) * (0.66 + 0.38 * sampledDiffuseColor.rgb);',
        ] : []),
        '#endif',
      ].join('\n'),
    )
  }
  mat.customProgramCacheKey = () => lantern ? 'market-lantern' : 'market-window'
}

/** 地面程序化石板：世界坐标驱动，无贴图平铺（干掉棋盘格），带石缝、湿痕、苔痕 */
export function patchStoneGround(mat: THREE.MeshToonMaterial | THREE.MeshStandardMaterial, scale = 1.15) {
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
        'varying vec3 vGroundPos;',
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
        '  vec2 gp = vGroundPos.xz;',
        '  float ax = abs(gp.x);',
        '  float band = abs(ax - 9.10);',
        '  float aa = clamp(fwidth(gp.x), 0.002, 0.09);',
        '  float lane = 1.0 - smoothstep(2.05-aa, 2.05+aa, band);',
        '  float border = 1.0 - smoothstep(0.074-aa, 0.074+aa, abs(band-2.06));',
        '  float grain = gf2(gp * 1.32);',
        '  float damp = 1.0 - smoothstep(6.6, 10.1, ax);',
        '  float moss = smoothstep(0.53, 0.82, grain) * (0.28 + damp);',
        '  float edge = gSlab(gp, ' + scale.toFixed(2) + ');',
        '  float jointAA = min(0.12, fwidth(edge)*0.6);',
        '  float mortar = 1.0-smoothstep(0.01-jointAA, 0.065+jointAA, edge);',
        '  vec3 fieldStone = vec3(0.87,0.89,0.88)*(1.0-0.24*mortar);',
        '  vec2 q = vec2((ax-7.05)/0.70, gp.y/1.28);',
        '  q.y += 0.5 * mod(floor(q.x), 2.0);',
        '  float variation = gh2(floor(q));',
        '  vec2 f = fract(q);',
        '  vec2 d = min(f,1.0-f)*vec2(0.70,1.28);',
        '  float gap = min(d.x,d.y) + (grain-0.5)*0.013;',
        '  float w = clamp(0.55*max(fwidth(gp.x),fwidth(gp.y)),0.002,0.18);',
        '  float seam = (1.0-smoothstep(0.009-w,0.009+w,gap))*min(1.0,0.018/w);',
        '  float lip = (1.0-smoothstep(0.026-w,0.026+w,gap))*min(1.0,0.035/w);',
        '  vec3 slab = mix(vec3(0.70,0.78,0.79),vec3(0.96,0.99,0.98),variation);',
        '  slab *= 1.0 + 0.14*lip - 0.49*seam;',
        '  vec3 tint = mix(fieldStone,slab,lane);',
        '  tint = mix(tint,vec3(0.47,0.55,0.53)*(1.0-0.22*seam),border);',
        '  tint *= mix(vec3(1.0),vec3(0.76,0.87,0.92),damp);',
        '  tint *= mix(vec3(1.0),vec3(0.70,0.82,0.55),moss*(1.0-0.8*lane));',
        '  diffuseColor.rgb *= tint * (0.69 + 0.29*grain);',
        '}',
      ].join('\n'))
    if (mat instanceof THREE.MeshStandardMaterial) {
      // Derive short-range relief from the actual irregular mortar lines, including in rain.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_fragment>', '#include <map_fragment>\nfloat stoneLift; float stonePolish;')
        .replace('diffuseColor.rgb *= tint', [
          'float wear = gf2(gp * 17.0);',
          'stoneLift = (0.0009 * wear - 0.005 * mix(mortar, seam, lane) + 0.0005 * lip) * (1.0 - smoothstep(6.0, 19.0, length(vViewPosition)));',
          'stonePolish = clamp(0.99 - 0.21*damp - 0.17*wear + 0.16*mortar, 0.6, 1.0);',
          'tint *= (0.82 + 0.23 * wear) * mix(0.97, 1.0, lane);',
          'diffuseColor.rgb *= tint',
        ].join('\n'))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= stonePolish;')
        .replace('#include <normal_fragment_maps>', [
          '#include <normal_fragment_maps>',
          'vec3 dpX = dFdx(-vViewPosition), dpY = dFdy(-vViewPosition);',
          'vec3 rx = cross(dpY, normal), ry = cross(normal, dpX);',
          'float detStone = dot(dpX, rx);',
          'normal = normalize(normal - sign(detStone) * (dFdx(stoneLift)*rx + dFdy(stoneLift)*ry) / max(abs(detStone), 1e-8));',
        ].join('\n'))
    }
  }
  mat.customProgramCacheKey = () => 'stone-ground-' + scale.toFixed(2)
  mat.needsUpdate = true
}

export function disposeMaterials(materials: WorldMaterials, textures: WorldTextures) {
  const owned = new Set<THREE.Texture>(Object.values(textures))
  for (const material of Object.values(materials)) {
    for (const value of Object.values(material)) if (value instanceof THREE.Texture) owned.add(value)
    material.dispose()
  }
  for (const texture of owned) texture.dispose()
}
