import * as THREE from 'three'
import { ReflectionPass } from './reflection'
import { gravelBed, rushes } from './jadeReed'

/** 波场直接求导而非有限差分；三组不同方向/流速的格点梯度，远景按像素足迹滤波。 */
const streamFragment = /* glsl */ `
  varying vec3 vWorld;
  varying vec4 vClip;
  uniform float uTime, uFlow, uFoam, uQuality, uHasReflection, uBank;
  uniform vec3 uSunDir, uSunColor, uSkyColor, uDeep, uShallow, uGlowColor;
  uniform sampler2D uReflection, uBed;
  uniform vec4 uBoundary, uHulls[3];
  uniform vec2 uBridge;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  vec3 field(vec2 p) {
    vec2 i = floor(p), f = fract(p), w = f*f*(3.0 - 2.0*f);
    float a = hash(i), b = hash(i + vec2(1,0)), c = hash(i + vec2(0,1));
    float k = a - b - c + hash(i + 1.0);
    vec2 g = vec2(b-a,c-a);
    return vec3(a + dot(g,w) + k*w.x*w.y, 6.0*f*(1.0-f)*(g + k*w.yx));
  }
  void main() {
    vec2 p = vWorld.xz;
    float t = uTime * uFlow;
    vec3 V = normalize(cameraPosition - vWorld);
    float px = max(length(dFdx(p)), length(dFdy(p)));
    float detail = 1.0 - smoothstep(0.025, 0.24, px);
    mat2 a = mat2(0.8,0.6,-0.6,0.8), b = mat2(0.96,-0.28,0.28,0.96);
    vec2 flow = p - vec2(0.0, t * 0.22);
    vec3 eddy = field(a * flow * 1.32);
    vec2 q = b * (flow + eddy.yz * 0.047) * vec2(2.7,4.3);
    vec3 cap = field(q + vec2(t*0.41,t*0.33));
    vec2 slope = (eddy.yz * a) * 0.042 + (cap.yz * b) * vec2(0.025,0.045) * (0.45 + 0.55*detail);
    vec3 fine = field(a * (p + cap.yz * 0.013) * vec2(7.2,11.1) - vec2(0.16,1.35)*t);
    slope += (fine.yz * a) * detail * (0.011 + 0.012*uQuality);
    float boat = 0.0, wash = 0.0, lamp = 0.0;
    for (int i = 0; i < 3; i++) {
      vec2 d = p - uHulls[i].xy;
      vec2 dir = uHulls[i].zw;
      vec2 h = vec2(dot(d,vec2(dir.y,-dir.x)),dot(d,dir));
      float r = length(h * vec2(1.32,0.414));
      boat = max(boat, 1.0 - smoothstep(0.76,1.26,r));
      float front = length(h - vec2(0.0,1.97));
      lamp += 1.0/(1.0 + 7.0 * front*front);
      float ring = r*28.0 - t*4.2 + cap.x;
      float fade = (1.0 - smoothstep(0.74,1.77,r)) * detail;
      slope += sin(ring)*fade*0.048 * d / max(0.01,length(d));
      wash += fade * smoothstep(0.94,1.0,cos(ring)) * fine.x;
    }
    vec3 N = normalize(vec3(-slope.x,1,-slope.y));
    float cosV = clamp(dot(N,V),0.0,1.0);
    float fresnel = 0.066 + 0.84 * pow(1.0-cosV,4.0);
    float sd = uBank - abs(p.x-uBoundary.x);
    vec3 bar = field(p*vec2(0.48,0.25));
    float depth = 0.24 + smoothstep(0.0,3.8,sd + 0.85*(bar.x-0.5)) * (0.98 + 0.62 * bar.x);
    float shoal = exp(-1.8*depth);
    // 水下视线按折射率 1.33 偏移。粗砂、卵石和叶丛都不跟着流速平移。
    vec2 bed = p + refract(-V,N,0.751).xz * depth + N.xz*0.19;
    vec3 pebbles = texture2D(uBed, bed*0.246).rgb;
    float silt = field(bed*vec2(0.85,0.56)).x;
    vec3 scatter = mix(uDeep*vec3(0.77,1.26,0.95),uShallow, min(0.86,shoal*1.25));
    vec3 tint = vec3(0.31,0.98,0.76) + 0.5*uShallow;
    vec3 light = 0.48*uSkyColor + 0.84*uSunColor;
    vec3 col = scatter*(0.7 + 0.4*silt) + (pebbles * tint * light) * (0.092 + 1.33*shoal);
    if (uQuality > 0.5) {
      vec2 c = a*bed*4.5 + 0.56*eddy.yz + 0.32*cap.yz;
      vec2 len = sin(c + vec2(0.21,-0.29)*t + sin(c.yx * 0.83 + 0.18*t));
      float ca = abs(len.x * len.y + 0.18*sin(c.x + c.y + t*0.3));
      col += tint * uSunColor * (0.05 + 0.23*shoal) * (1.0-smoothstep(0.015,0.155,ca)) * detail;
    }
    float span = 1.0 - pow(min(1.0,abs(p.x)/uBank),2.0);
    float under = 1.0-smoothstep(uBridge.y-0.48,uBridge.y+0.73,abs(p.y-uBridge.x));
    float offset = clamp(uSunDir.z / max(0.28,uSunDir.y),-1.8,1.8)*(1.0+span*1.85);
    float shade = 1.0-smoothstep(uBridge.y-0.22,uBridge.y+0.36,abs(p.y-uBridge.x+offset));
    float occlusion = (1.0 - 0.38*under)*(1.0 - 0.46*shade)*(1.0-0.65*boat)*(0.49+0.51*smoothstep(0.0,0.59,sd));
    col *= occlusion;
    // RT 的透明像素是零，线性过滤后已经预乘。裁剪坐标投影不会把画面边缘拉成长丝。
    vec2 uv = 0.5 + 0.5*vClip.xy/vClip.w;
    vec2 wobble = (viewMatrix * vec4(N.x,0.0,N.z,0.0)).xy;
    vec2 shift = vec2(wobble.x*0.077, dot(N.xz,V.xz)*0.236);
    uv += shift * (0.5 + 0.5*detail);
    vec4 rt = vec4(0.0);
    if (uHasReflection > 0.5) {
      rt = texture2D(uReflection,uv);
      if (uQuality > 0.5) {
        vec2 blur = vec2(0.0007,0.0021) + shift*0.12;
        rt = 0.58*rt + 0.21*(texture2D(uReflection,uv + blur) + texture2D(uReflection,uv - blur));
      }
      vec2 margin = min(uv,1.0-uv);
      rt *= smoothstep(0.0,0.018,min(margin.x,margin.y));
    }
    vec3 sky = mix(uSkyColor*vec3(0.82,0.95,0.89),uDeep,0.36+0.34*under);
    vec3 reflectance = rt.rgb + (1.0-rt.a) * sky * (0.48 + 0.52*occlusion);
    col = mix(col,reflectance,clamp(fresnel + 0.11*rt.a,0.0,0.80));
    float nh = clamp(dot(N,normalize(uSunDir+V)),0.0,1.0);
    col += uSunColor * occlusion * (0.081*pow(nh,46.0) + 0.69*pow(nh,620.0));
    col += uGlowColor * lamp * (0.028 + 0.075*cap.x*fine.x);
    float ripple = 0.036 + 0.054*cap.x + 0.044*eddy.x;
    float line = 1.0-smoothstep(0.004,0.052+min(px,0.045),abs(sd-ripple));
    float bubbles = smoothstep(0.59,0.93,fine.x + cap.x*0.22) * (1.0-smoothstep(0.0,0.34,sd)) * smoothstep(0.015,0.095,sd);
    float foam = (line*(0.12+0.36*fine.x) + bubbles*0.37 + wash*0.22) * uFoam;
    col = mix(col,0.45*uSunColor + 0.63*uSkyColor,clamp(foam,0.0,0.74));
    float endFade = smoothstep(0.0,0.45,uBoundary.w - abs(p.y-uBoundary.y));
    float alpha = endFade*(0.99-0.14*shoal);
    gl_FragColor = vec4(col*alpha, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/** 私有纹理及镜像批由水面释放；河岸实体与主场景同生命周期。 */
export class WaterSurface {
  readonly mesh: THREE.Mesh
  private material: THREE.ShaderMaterial
  private readonly reflection = new ReflectionPass()
  private readonly bed = gravelBed()
  private disposed = false

  constructor(width: number, length: number, opts: { flow?: number; foam?: number } = {}) {
    const geo = new THREE.PlaneGeometry(width, length)
    geo.rotateX(-Math.PI / 2)
    geo.computeBoundingBox()
    const bankHalf = Math.max(0.05, width / 2 - 0.6)
    this.material = new THREE.ShaderMaterial({
      name: 'mountain-stream-water',
      transparent: true, depthWrite: false, premultipliedAlpha: true,
      uniforms: {
        uTime: { value: 0 }, uQuality: { value: 1 },
        uSunDir: { value: new THREE.Vector3(0.4, 0.7, -0.5) },
        uSunColor: { value: new THREE.Color(0xfff2d2) },
        uSkyColor: { value: new THREE.Color(0xa8d8f2) },
        uDeep: { value: new THREE.Color(0x1f6f86) },
        uShallow: { value: new THREE.Color(0x6fd0c8) },
        uGlowColor: { value: new THREE.Color(0, 0, 0) },
        uFlow: { value: opts.flow ?? 1.0 }, uFoam: { value: opts.foam ?? 1.0 },
        uHasReflection: { value: 0 }, uReflection: { value: this.reflection.target.texture },
        uBed: { value: this.bed }, uBank: { value: bankHalf },
        uBridge: { value: new THREE.Vector2(1e4, 3.2) },
        uHulls: { value: Array.from({ length: 3 }, () => new THREE.Vector4(1e4, 0, 0, 1)) },
        uBoundary: { value: new THREE.Vector4(0, 0, width / 2, length / 2) },
      },
      vertexShader: `
        varying vec3 vWorld;
        varying vec4 vClip;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vWorld = world.xyz;
          vClip = projectionMatrix * viewMatrix * world;
          gl_Position = vClip;
        }
      `,
      fragmentShader: streamFragment,
    })
    this.mesh = new THREE.Mesh(geo, this.material)
    this.mesh.name = 'mountain-stream-water'
    this.mesh.add(rushes(bankHalf, length))
    this.mesh.renderOrder = 4
    this.mesh.onBeforeRender = (renderer, _scene, camera) => {
      if (this.disposed) return
      this.material.uniforms.uHasReflection.value = this.reflection.draw(renderer, camera) ? 1 : 0
    }
  }

  /** root 全部构件加入并定位之后调用一次。读取桥/塔/石灯/桥灯和临河窗纸、檐灯，不改源网格。 */
  prepare(root: THREE.Group): void {
    if (this.disposed || this.reflection.ready) return
    this.reflection.prepare(root, this.mesh)
    const local = this.mesh.geometry.boundingBox
    if (!local) return
    const box = local.clone().applyMatrix4(this.mesh.matrixWorld)
    const u = this.material.uniforms
    u.uBoundary.value.set((box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2, (box.max.x - box.min.x) / 2, (box.max.z - box.min.z) / 2)
    u.uHasReflection.value = this.reflection.sampleReady ? 1 : 0
    const bridge = root.getObjectByName('bridge')
    if (bridge) u.uBridge.value.x = bridge.getWorldPosition(new THREE.Vector3()).z
    // 直接引用船组各自更新的向量；无需全局注册表，不会跨场景串用。
    for (let i = 0; i < u.uHulls.value.length; i++) {
      const hull = root.getObjectByName('scull-boat-' + i)?.userData.waterFootprint
      if (hull) u.uHulls.value[i] = hull
    }
    this.mesh.userData.reflectionInfo = this.reflection.info
  }

  /** 与主渲染器低配档联动。低配缩到 384×240 上限并关闭焦散和多次倒影抽样；主桥塔倒影仍在。 */
  setQuality(low: boolean): void {
    this.material.uniforms.uQuality.value = low ? 0 : 1
    this.reflection.setQuality(low)
  }

  update(time: number, sunDir: THREE.Vector3, sunColor: THREE.Color, skyColor: THREE.Color, deep: THREE.Color, shallow: THREE.Color, glowColor?: THREE.Color) {
    const u = this.material.uniforms
    if (glowColor) (u.uGlowColor.value as THREE.Color).copy(glowColor)
    u.uTime.value = time
    ;(u.uSunDir.value as THREE.Vector3).copy(sunDir)
    ;(u.uSunColor.value as THREE.Color).copy(sunColor)
    ;(u.uSkyColor.value as THREE.Color).copy(skyColor)
    ;(u.uDeep.value as THREE.Color).copy(deep)
    ;(u.uShallow.value as THREE.Color).copy(shallow)
    this.reflection.syncLighting(sunColor, skyColor)
  }

  /** 只释放私有 RT、代理批和私有着色器；宿主继续负责主 scene 的 mesh.geometry / mesh.material。 */
  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.material.uniforms.uHasReflection.value = 0
    delete (this.mesh as unknown as { onBeforeRender?: unknown }).onBeforeRender
    this.bed.dispose()
    this.reflection.dispose()
  }
}

/** 瀑布：竖向流动的水帘 */
export class Waterfall {
  readonly mesh: THREE.Mesh
  private material: THREE.ShaderMaterial

  constructor(width = 4.2, height = 13, opts: { tilt?: number } = {}) {
    const geo = new THREE.PlaneGeometry(width, height, 12, 24)
    const pos = geo.attributes.position as THREE.BufferAttribute
    const drop = new Float32Array(pos.count)
    for (let i = 0; i < pos.count; i += 1) {
      const y = pos.getY(i)
      const t = (height / 2 - y) / height
      drop[i] = t
      pos.setZ(i, Math.sin(t * 2.2) * 0.9 + Math.pow(t, 2) * 0.6)
      pos.setX(i, pos.getX(i) * (1 - t * 0.18))
    }
    geo.setAttribute('aDrop', new THREE.BufferAttribute(drop, 1))
    geo.computeVertexNormals()
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(0xdff2ff) },
        uIntensity: { value: 1 },
      },
      vertexShader: `
        attribute float aDrop;
        varying vec2 vUv;
        varying float vDrop;
        void main() {
          vUv = uv;
          vDrop = aDrop;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying float vDrop;
        uniform float uTime, uIntensity;
        uniform vec3 uColor;
        float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          float flow = vUv.y * 6.0 + uTime * 3.4;
          float n = vnoise(vec2(vUv.x * 9.0, flow)) * 0.6 + vnoise(vec2(vUv.x * 22.0, flow * 1.8)) * 0.4;
          float streak = smoothstep(0.25, 0.85, n);
          float edge = smoothstep(0.0, 0.16, vUv.x) * smoothstep(1.0, 0.84, vUv.x);
          float topFade = smoothstep(0.0, 0.12, vUv.y);
          float alpha = (0.35 + streak * 0.65) * edge * topFade * uIntensity;
          vec3 col = mix(uColor * 0.75, vec3(1.0), streak);
          gl_FragColor = vec4(col, alpha * 0.85);
        }
      `,
    })
    this.mesh = new THREE.Mesh(geo, this.material)
    this.mesh.renderOrder = 5
    if (opts.tilt) this.mesh.rotation.z = opts.tilt
  }

  update(time: number, color: THREE.Color, intensity: number) {
    this.material.uniforms.uTime.value = time
    ;(this.material.uniforms.uColor.value as THREE.Color).copy(color)
    this.material.uniforms.uIntensity.value = intensity
  }

  dispose() {
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
