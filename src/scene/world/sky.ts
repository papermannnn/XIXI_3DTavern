import * as THREE from 'three'
import { jadeWash } from './jadeGrove'

export interface SkyState {
  sunDir: THREE.Vector3
  /** 正值为太阳，负值为月亮，零为阴天。主光、云边和水面共用一个方向。 */
  disc: number
  top: THREE.Color
  mid: THREE.Color
  horizon: THREE.Color
  sun: THREE.Color
  cloud: THREE.Color
  cloudShade: THREE.Color
  cloudAmount: number
  starAmount: number
  haze: number
  time: number
}

const VERT = `
varying vec3 vDir;
void main() {
  // 用本次绘制的相机反投影，避免转身时读到上一帧的 matrixWorld。
  vec2 slope = (position.xy + projectionMatrix[2].xy) / vec2(projectionMatrix[0].x, projectionMatrix[1].y);
  vDir = vec3(slope, -1.0) * mat3(viewMatrix);
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`

const FRAG = `
precision highp float;
varying vec3 vDir;
uniform vec3 uTop, uMid, uHorizon, uSunColor, uCloud, uCloudShade;
uniform vec3 uSunDir;
uniform float uTime, uCloudAmount, uStarAmount, uHaze, uDisc;
uniform sampler2D uWash;

float hash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// 云层只叠 4 层无缝烘焙噪声：大团决定云体，小团做花椰菜状隆起，比逐像素哈希轻。
float cloudBody(vec2 p) {
  float a = texture2D(uWash, p * 0.23).r;
  float b = texture2D(uWash, p * 0.47 + vec2(0.31, 0.63)).g;
  float c = texture2D(uWash, p * 0.97 + vec2(0.61, 0.17)).r;
  return a * 0.54 + b * 0.31 + c * 0.15;
}
float cloudBillow(vec2 p) {
  return texture2D(uWash, p * 0.31 + vec2(0.19, 0.71)).b;
}

vec3 stars(vec3 dir) {
  // 半球立体投影没有经线接缝。星心在格内抖动，按屏幕像素羽化，避免转头时出现方块。
  vec2 p = dir.xz * (153.0 / (1.0 + max(dir.y, 0.0)));
  vec2 id = floor(p);
  float seed = hash2(id);
  vec2 center = 0.18 + 0.64 * vec2(hash2(id + 12.4), hash2(id + 65.8));
  float d = length(fract(p) - center);
  float px = max(length(dFdx(p)), length(dFdy(p)));
  float bright = smoothstep(0.994, 1.0, seed);
  float r = 0.038 + 0.06 * bright;
  float pin = 1.0 - smoothstep(0.0, r + px * 0.8, d);
  float halo = 1.0 - smoothstep(0.0, 0.24, d);
  float flicker = 0.86 + 0.14 * sin(uTime * 1.65 + seed * 241.0);
  vec3 tint = mix(vec3(0.64, 0.78, 1.0), vec3(1.0, 0.88, 0.68), hash2(id + 5.9));
  return tint * (pin * (0.46 + bright * 1.35) + halo * halo * bright * 0.14)
       * smoothstep(0.962, 0.977, seed) * flicker;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  // 两段缓入缓出在中天同色、同切线；雾越厚，地平线的浅色带越宽。
  float shoulder = 0.245 + 0.10 * uHaze;
  vec3 col = mix(uHorizon, uMid, smoothstep(-0.035, shoulder, h));
  col = mix(col, uTop, smoothstep(shoulder, 0.87, h));
  float facing = clamp(dot(dir, uSunDir), 0.0, 1.0);
  float sun = max(uDisc, 0.0);
  float moon = max(-uDisc, 0.0);
  vec3 moonTint = vec3(0.68, 0.82, 1.0);
  if (uStarAmount > 0.001) {
    col += stars(dir) * uStarAmount * smoothstep(0.055, 0.37, h) * (1.0 - pow(facing, 110.0));
  }
  // 低日角时把暖色散射铺在太阳一侧，与冷蓝的背光天空分开。
  float lowSun = (1.0 - smoothstep(0.04, 0.44, uSunDir.y)) * (1.0 - uStarAmount);
  float horizonGlow = exp(-max(h, 0.0) * 5.4) * pow(facing, 2.2);
  col += uSunColor * lowSun * (0.20 * horizonGlow + 0.09 * pow(facing, 8.0));
  // 共用光盘，过渡穿过零亮度；雨天不留白日，夜空不会同时出现日月。
  float angle = length(dir - uSunDir);
  float feather = max(fwidth(angle), 0.0006);
  float radius = 0.023 + 0.006 * moon;
  float disk = 1.0 - smoothstep(radius - feather, radius + feather, angle);
  col += uSunColor * sun * (0.20 * pow(facing, 6.0) + 0.78 * pow(facing, 62.0) + 5.8 * disk);
  col += moonTint * moon * (0.058 * pow(facing, 18.0) + 0.23 * pow(facing, 260.0) + 2.3 * disk);

  if (h > 0.0) {
    float overcast = smoothstep(0.53, 0.91, uCloudAmount);
    // 近地平线云底压低、云团被透视拉宽；天顶保留开阔的蓝。
    float dome = 1.0 / (h + 0.15);
    vec2 p = dir.xz * dome;
    vec2 drift = vec2(0.012, -0.0045) * uTime;
    vec2 q = p + drift;
    vec2 warp = vec2(texture2D(uWash, q * 0.055 + 0.2).r, texture2D(uWash, q * 0.055 + vec2(0.57, 0.34)).g) - 0.5;
    q += warp * 0.72;
    float n = cloudBody(q);
    // 向太阳在云层上的投影偏移取样：亮侧密度低、背侧密度高，得到统一受光的阴阳面。
    vec2 lightStep = normalize(uSunDir.xz + vec2(1e-4)) * (0.075 + 0.045 * (1.0 - uSunDir.y));
    float nSun = cloudBody(q + lightStep);
    float nAway = texture2D(uWash, (q - lightStep) * 0.23).r;
    float billow = cloudBillow(q);
    float edge = 0.59 - 0.255 * uCloudAmount - 0.035 * uHaze;
    float dense = smoothstep(edge - 0.039, edge + 0.145, n + (billow - 0.5) * 0.105);
    // 只有晴到多云的天气才有高空薄纱卷云，不把阴雨天糊成一片。
    float veil = smoothstep(0.53, 0.83, texture2D(uWash, q * vec2(0.055, 0.24) + 0.41).r)
      * (1.0 - overcast) * smoothstep(0.13, 0.42, h);
    float horizonCut = smoothstep(0.01, 0.115, h);
    float zenithFade = 1.0 - 0.72 * smoothstep(0.38, 0.94, h) * (1.0 - overcast);
    float cover = max(dense, veil * 0.64) * horizonCut * zenithFade;
    // 云心厚而暗，边缘与迎光薄处透亮；billow 小尺度起伏在边缘带出花椰菜状轮廓。
    float litSide = smoothstep(-0.055, 0.10, n - nSun);
    float rim = (1.0 - smoothstep(0.0, 0.22, n - edge)) * smoothstep(edge - 0.13, edge + 0.01, n);
    float topLight = clamp(0.16 + 0.58 * litSide + 0.34 * billow * (0.45 + 0.55 * litSide), 0.0, 1.0);
    topLight *= mix(1.0, 0.62, smoothstep(0.34, 0.78, n));
    topLight += 0.16 * (nAway - nSun);
    topLight = mix(topLight, 0.18 + 0.48 * (1.0 - n) + 0.18 * billow, overcast);
    vec3 litCloud = mix(uCloudShade, uCloud, clamp(topLight, 0.0, 1.0));
    // 金边：只在靠近日轮的低空薄云上出现，阴天收掉。
    float silver = rim * (0.34 + 0.66 * pow(facing, 4.0)) * (1.0 - overcast * 0.82);
    litCloud += (sun * uSunColor * 0.95 + moon * moonTint * 0.17) * silver * (0.45 + 0.55 * billow);
    litCloud += uSunColor * lowSun * silver * 0.42 * pow(facing, 2.0);
    litCloud = mix(litCloud, uCloudShade * 0.9 + uCloud * 0.26, smoothstep(0.52, 0.82, n) * (0.22 + 0.25 * overcast));
    col = mix(col, litCloud, clamp(cover * 0.97 + veil * 0.25, 0.0, 1.0));
  }
  float hazeBand = 1.0 - smoothstep(0.0, shoulder, abs(h));
  col = mix(col, uHorizon, hazeBand * uHaze * 0.82);
  gl_FragColor = vec4(col, 1.0);
}
`

export class Sky {
  readonly mesh: THREE.Mesh
  private readonly material: THREE.ShaderMaterial
  private readonly wash = jadeWash()

  constructor() {
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      depthWrite: false,
      depthTest: true,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x2f86d8) },
        uMid: { value: new THREE.Color(0x8fcaf0) },
        uHorizon: { value: new THREE.Color(0xdfeef6) },
        uSunColor: { value: new THREE.Color(0xfff2d2) },
        uCloud: { value: new THREE.Color(0xffffff) },
        uCloudShade: { value: new THREE.Color(0xa9b8c8) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5).normalize() },
        uDisc: { value: 1 },
        uTime: { value: 0 },
        uCloudAmount: { value: 0.45 },
        uStarAmount: { value: 0 },
        uHaze: { value: 0.4 },
        uWash: { value: this.wash },
      },
    })
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material)
    this.mesh.name = 'sky'
    this.mesh.frustumCulled = false
    // 最后一层不透明物：被屋瓦/山体挡住的像素可提前做深度剔除，水和雾仍在其后混合。
    this.mesh.renderOrder = 1000
  }

  update(state: SkyState) {
    const u = this.material.uniforms
    u.uTop.value.copy(state.top)
    u.uMid.value.copy(state.mid)
    u.uHorizon.value.copy(state.horizon)
    u.uSunColor.value.copy(state.sun)
    u.uCloud.value.copy(state.cloud)
    u.uCloudShade.value.copy(state.cloudShade)
    u.uSunDir.value.copy(state.sunDir)
    u.uDisc.value = state.disc
    u.uCloudAmount.value = state.cloudAmount
    u.uStarAmount.value = state.starAmount
    u.uHaze.value = state.haze
    u.uTime.value = state.time
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.material.dispose()
    this.wash.dispose()
  }
}
