import * as THREE from 'three'
import { Rng } from './noise'

/**
 * 环境动态层：飘落花瓣、萤火、飞鸟、云海、谷雾、细雨。
 * 全部是「一次 draw call」的实例化/点精灵，不随场景物件数量增长。
 */

const QUAD = new THREE.PlaneGeometry(1, 1)

function instancedQuadGeometry(count: number, seed: number, spread: number): { geometry: THREE.InstancedBufferGeometry; seeds: Float32Array } {
  const geo = new THREE.InstancedBufferGeometry()
  geo.index = QUAD.index
  geo.attributes.position = QUAD.attributes.position
  geo.attributes.uv = QUAD.attributes.uv
  const rng = new Rng(seed)
  const seeds = new Float32Array(count * 4)
  for (let i = 0; i < count; i += 1) {
    seeds[i * 4] = rng.float()
    seeds[i * 4 + 1] = rng.float()
    seeds[i * 4 + 2] = rng.float()
    seeds[i * 4 + 3] = rng.float()
  }
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4))
  geo.instanceCount = count
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), spread)
  return { geometry: geo, seeds }
}

/** 花瓣：顶点着色器里循环飘落，CPU 零开销；按树冠锚点撒点，不再铺满天空 */
export type CanopySpec = [number, number, number, number] // x, 树冠中心高, z, 半径

export class PetalField {
  readonly mesh: THREE.Mesh
  readonly total: number
  private material: THREE.ShaderMaterial
  private geometry: THREE.InstancedBufferGeometry
  private fraction = 1

  constructor(count = 420, spread = 78, seed = 21, canopies: CanopySpec[] = []) {
    const { geometry } = instancedQuadGeometry(count, seed, spread)
    this.geometry = geometry
    this.total = count
    const canopyMode = canopies.length > 0
    if (canopyMode) {
      const rng = new Rng(seed + 7)
      const canopy = new Float32Array(count * 4)
      for (let i = 0; i < count; i += 1) {
        const c = canopies[Math.floor(rng.float() * canopies.length) % canopies.length]
        canopy[i * 4] = c[0]
        canopy[i * 4 + 1] = c[1]
        canopy[i * 4 + 2] = c[2]
        canopy[i * 4 + 3] = c[3]
      }
      geometry.setAttribute('aCanopy', new THREE.InstancedBufferAttribute(canopy, 4))
    }
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uWind: { value: new THREE.Vector2(0.35, -0.15) },
        uIntensity: { value: 1 },
        uTint: { value: new THREE.Color(0xf4a8c2) },
        uSpread: { value: spread },
        uCanopyMode: { value: canopyMode ? 1 : 0 },
      },
      vertexShader: `
        attribute vec4 aSeed;
        attribute vec4 aCanopy;
        uniform float uTime;
        uniform vec3 uCenter;
        uniform vec2 uWind;
        uniform float uSpread;
        uniform float uCanopyMode;
        varying vec2 vUv;
        varying float vFade;
        varying float vTone;

        vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
        vec3 rotX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }

        void main() {
          vUv = uv;
          float speed = 0.5 + aSeed.x * 0.5;
          float t = fract(uTime * speed * 0.12 + aSeed.y);
          vec3 base;
          if (uCanopyMode > 0.5) {
            // 从树冠上方向树根附近飘落，横向只做小范围打旋
            base.x = aCanopy.x + (aSeed.x - 0.5) * aCanopy.w * 2.0;
            base.z = aCanopy.z + (aSeed.z - 0.5) * aCanopy.w * 2.0;
            base.y = mix(aCanopy.y + 1.8, 0.06, t);
          } else {
            base.x = (aSeed.x - 0.5) * uSpread;
            base.z = (aSeed.z - 0.5) * uSpread;
            base.y = mix(20.0, 0.05, t);
          }
          float ph = aSeed.z * 31.0 + aSeed.w * 7.0;
          float sway = uCanopyMode > 0.5 ? 1.2 : 2.4;
          float drift = uCanopyMode > 0.5 ? 3.2 : 12.0;
          base.x += sin(uTime * (0.6 + aSeed.x) + ph) * sway + uWind.x * t * drift;
          base.z += cos(uTime * (0.5 + aSeed.w) + ph) * sway * 0.85 + uWind.y * t * drift;
          float ang = uTime * (1.0 + aSeed.y * 1.5) + aSeed.x * 12.0;
          // 单瓣略放大（0.22 → 0.3），让 SDF 花瓣轮廓在中等距离也读得出
          vec3 local = rotY(position * 0.3, ang);
          local = rotX(local, ang * 0.7 + aSeed.w * 6.0);
          local *= 0.9 + aSeed.y * 0.85;
          vec3 world = base + local + vec3(uCenter.x, 0.0, uCenter.z);
          vFade = smoothstep(0.0, 0.1, t) * smoothstep(1.0, 0.82, t);
          vTone = aSeed.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uIntensity;
        uniform vec3 uTint;
        varying vec2 vUv;
        varying float vFade;
        varying float vTone;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          // 樱花瓣：两片圆瓣 + 心形缺口，不是雪花点
          vec2 q = p;
          q.y += 0.1;
          float lobe1 = length(q - vec2(-0.3, 0.22)) - 0.46;
          float lobe2 = length(q - vec2(0.3, 0.22)) - 0.46;
          float body = length(vec2(p.x * 0.62, p.y + 0.6)) - 0.72;
          float d = min(min(lobe1, lobe2), body);
          if (d > 0.0) discard;
          float edge = smoothstep(0.06, -0.16, d);
          vec3 col = mix(uTint, vec3(1.0, 0.93, 0.92), vTone * 0.3);
          col *= 0.9 + 0.22 * smoothstep(0.1, -0.3, d);
          float alpha = edge * vFade * uIntensity * 0.95;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
  }

  /** 按比例显示花瓣（夜里/细雨/低画质减量），保持实例顺序不跳变 */
  setDensity(fraction: number) {
    const f = Math.max(0.05, Math.min(1, fraction))
    if (Math.abs(f - this.fraction) < 0.01) return
    this.fraction = f
    this.geometry.instanceCount = Math.max(1, Math.round(this.total * f))
  }

  update(time: number, center: THREE.Vector3, intensity: number, wind: THREE.Vector2) {
    this.material.uniforms.uTime.value = time
    ;(this.material.uniforms.uCenter.value as THREE.Vector3).copy(center)
    this.material.uniforms.uIntensity.value = intensity
    ;(this.material.uniforms.uWind.value as THREE.Vector2).copy(wind)
  }
}

/** 萤火：夜里在草丛与水面上漂浮的暖色光点 */
export class FireflyField {
  readonly points: THREE.Points
  private material: THREE.ShaderMaterial

  constructor(count = 260, spread = 90, seed = 33) {
    const positions = new Float32Array(count * 3)
    const seeds = new Float32Array(count * 3)
    const rng = new Rng(seed)
    for (let i = 0; i < count; i += 1) {
      positions[i * 3] = (rng.float() - 0.5) * spread
      positions[i * 3 + 1] = rng.range(0.4, 7)
      positions[i * 3 + 2] = (rng.float() - 0.5) * spread
      seeds[i * 3] = rng.float()
      seeds[i * 3 + 1] = rng.float()
      seeds[i * 3 + 2] = rng.float()
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3))
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uIntensity: { value: 0 },
        uPixelRatio: { value: 1 },
        uCenter: { value: new THREE.Vector3() },
      },
      vertexShader: `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform float uPixelRatio;
        uniform vec3 uCenter;
        varying float vAlpha;
        void main() {
          vec3 p = position;
          float ph = aSeed.x * 40.0;
          p.x += sin(uTime * (0.5 + aSeed.y) + ph) * 1.8;
          p.z += cos(uTime * (0.4 + aSeed.z) + ph) * 1.8;
          p.y += sin(uTime * (0.7 + aSeed.x) + ph) * 0.7;
          p.xz += uCenter.xz;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float twinkle = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (1.6 + aSeed.y * 2.0) + ph), 2.0);
          vAlpha = twinkle;
          gl_PointSize = (14.0 + aSeed.z * 12.0) * uPixelRatio / max(-mv.z, 1.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uIntensity;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d) * 2.0;
          if (r > 1.0) discard;
          float glow = pow(1.0 - r, 2.2);
          vec3 col = mix(vec3(1.0, 0.92, 0.55), vec3(0.7, 1.0, 0.6), vAlpha);
          gl_FragColor = vec4(col * 2.2, glow * vAlpha * uIntensity);
        }
      `,
    })
    this.points = new THREE.Points(geo, this.material)
    this.points.frustumCulled = false
    this.points.renderOrder = 5
  }

  update(time: number, center: THREE.Vector3, intensity: number, pixelRatio: number) {
    this.material.uniforms.uTime.value = time
    this.material.uniforms.uIntensity.value = intensity
    this.material.uniforms.uPixelRatio.value = pixelRatio
    ;(this.material.uniforms.uCenter.value as THREE.Vector3).copy(center)
    this.points.visible = intensity > 0.01
  }
}

/** 仙鹤：绕塔盘旋的白鸟，翅膀在顶点着色器里扇动；可指定一小群绕宝塔近圈盘旋 */
export class BirdFlock {
  readonly mesh: THREE.InstancedMesh
  private material: THREE.ShaderMaterial
  private birds: { radius: number; height: number; speed: number; phase: number; offset: THREE.Vector3 }[] = []
  private dummy = new THREE.Object3D()

  constructor(count = 12, center: THREE.Vector3 = new THREE.Vector3(0, 26, -30), seed = 55, spire?: { center: THREE.Vector3; count: number }) {
    const rng = new Rng(seed)
    const spireCount = Math.min(count, spire?.count ?? 0)
    const { positions, colors, wings } = craneGeometry()
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
    geo.setAttribute('aWing', new THREE.Float32BufferAttribute(wings, 1))
    geo.computeVertexNormals()

    this.material = new THREE.ShaderMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 } },
      vertexShader: `
        attribute float aWing;
        uniform float uTime;
        varying vec3 vColor;
        varying float vShade;
        void main() {
          vColor = color;
          vec3 p = position;
          #ifdef USE_INSTANCING
            float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.45;
          #else
            float ph = 0.0;
          #endif
          float flap = sin(uTime * 6.5 + ph) * 0.95;
          if (aWing > 0.5) {
            float side = aWing > 1.5 ? -1.0 : 1.0;
            float ang = flap * side;
            float c = cos(ang), s = sin(ang);
            p.yz = vec2(c * p.y - s * p.z, s * p.y + c * p.z);
          }
          vShade = 0.75 + 0.25 * aWing;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vColor;
        varying float vShade;
        void main() {
          gl_FragColor = vec4(vColor * vShade, 1.0);
        }
      `,
    })
    const mesh = new THREE.InstancedMesh(geo, this.material, count)
    mesh.frustumCulled = false
    this.mesh = mesh
    for (let i = 0; i < count; i += 1) {
      if (i < spireCount && spire) {
        // 绕塔近圈：贴着塔身上半段与塔刹，从坊市主街望向山门时读得出「飞鸟绕塔」
        this.birds.push({
          radius: rng.range(7, 15),
          height: rng.range(23, 35),
          speed: rng.range(0.13, 0.21) * (i % 2 === 0 ? 1 : -1),
          phase: rng.range(0, Math.PI * 2),
          offset: new THREE.Vector3(spire.center.x + rng.range(-2.5, 2.5), 0, spire.center.z + rng.range(-2.5, 2.5)),
        })
      } else {
        this.birds.push({
          radius: rng.range(38, 96),
          height: rng.range(14, 40),
          speed: rng.range(0.045, 0.11) * (rng.chance(0.5) ? 1 : -1),
          phase: rng.range(0, Math.PI * 2),
          offset: new THREE.Vector3(center.x + rng.range(-30, 30), 0, center.z + rng.range(-20, 20)),
        })
      }
    }
  }

  update(time: number) {
    this.material.uniforms.uTime.value = time
    this.birds.forEach((bird, i) => {
      const a = time * bird.speed + bird.phase
      const x = bird.offset.x + Math.cos(a) * bird.radius
      const z = bird.offset.z + Math.sin(a) * bird.radius * 0.72
      const y = bird.height + Math.sin(a * 2.3) * 2.2
      this.dummy.position.set(x, y, z)
      this.dummy.rotation.set(0, -a + (bird.speed > 0 ? -Math.PI / 2 : Math.PI / 2), Math.sin(a * 2.0) * 0.12)
      const s = 0.9 + (bird.radius % 7) * 0.06
      this.dummy.scale.setScalar(s)
      this.dummy.updateMatrix()
      this.mesh.setMatrixAt(i, this.dummy.matrix)
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
}

function craneGeometry() {
  const positions: number[] = []
  const colors: number[] = []
  const wings: number[] = []
  const push = (p: number[], c: number[], w: number) => {
    positions.push(...p)
    colors.push(...c)
    wings.push(w, w, w)
  }
  const white = [0.96, 0.96, 0.93]
  const grey = [0.72, 0.76, 0.8]
  const dark = [0.2, 0.22, 0.26]
  const nose = [0, 0, 0.42]
  const tail = [0, 0, -0.46]
  const left = [-0.09, 0, 0]
  const right = [0.09, 0, 0]
  const top = [0, 0.07, -0.05]
  const bottom = [0, -0.05, -0.05]
  push([...nose, ...left, ...top], [...white, ...grey, ...white], 0)
  push([...nose, ...top, ...right], [...white, ...white, ...grey], 0)
  push([...nose, ...right, ...bottom], [...white, ...grey, ...white], 0)
  push([...nose, ...bottom, ...left], [...white, ...white, ...grey], 0)
  push([...tail, ...top, ...left], [...grey, ...white, ...grey], 0)
  push([...tail, ...right, ...top], [...grey, ...grey, ...white], 0)
  push([...tail, ...bottom, ...right], [...grey, ...white, ...grey], 0)
  push([...tail, ...left, ...bottom], [...grey, ...grey, ...white], 0)
  for (const side of [1, -1]) {
    const w = side > 0 ? 1 : 2
    push([side * 0.06, 0.02, 0.08, side * 0.72, 0.16, -0.06, side * 0.05, 0.02, -0.18], [...white, ...grey, ...white], w)
    push([side * 0.72, 0.16, -0.06, side * 1.02, 0.06, -0.34, side * 0.05, 0.02, -0.18], [...grey, ...dark, ...white], w)
  }
  return { positions, colors, wings }
}

/** 云海：远处山腰的几层柔雾，缓慢横移 */
export class CloudSea {
  readonly group = new THREE.Group()
  private planes: { mesh: THREE.Mesh; speed: number; base: number }[] = []

  constructor(texture: THREE.Texture, color: number) {
    const configs = [
      { y: 30, z: -230, w: 620, h: 210, opacity: 0.34, speed: 0.9 },
      { y: 46, z: -330, w: 820, h: 280, opacity: 0.28, speed: 0.55 },
      { y: 20, z: -150, w: 460, h: 140, opacity: 0.2, speed: 1.3 },
      // 横切山腰的薄雾带：把整片山壁切成几层，远景才有纵深
      { y: 64, z: -258, w: 700, h: 120, opacity: 0.17, speed: 0.42 },
      { y: 90, z: -300, w: 640, h: 92, opacity: 0.12, speed: 0.3 },
    ]
    configs.forEach((cfg, i) => {
      const mat = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        opacity: cfg.opacity,
        depthWrite: false,
        color,
        fog: false,
        side: THREE.DoubleSide,
      })
      mat.userData.shared = true
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(cfg.w, cfg.h), mat)
      mesh.position.set(0, cfg.y, cfg.z)
      mesh.rotation.x = -Math.PI / 2.35
      mesh.renderOrder = 2
      this.group.add(mesh)
      this.planes.push({ mesh, speed: cfg.speed, base: i * 1.7 })
    })
  }

  update(time: number, color: THREE.Color, opacity: number) {
    this.planes.forEach((p, i) => {
      p.mesh.position.x = Math.sin(time * 0.01 * p.speed + p.base) * 24
      const mat = p.mesh.material as THREE.MeshBasicMaterial
      mat.color.copy(color)
      mat.opacity = opacity * (i === 2 ? 0.55 : 1)
    })
  }
}

/** 御剑修士：夜里绕坊市上空盘旋，剑后拖着灵气尾迹；偶有一道剑光划过星河 */
export class SwordRiders {
  readonly group = new THREE.Group()
  private riders: { root: THREE.Group; trail: THREE.Mesh; radius: number; height: number; speed: number; phase: number }[] = []
  private streak: THREE.Mesh
  private streakMat: THREE.MeshBasicMaterial
  private streakT = 9
  private nextStreak = 6

  constructor(count = 3) {
    const blade = new THREE.MeshBasicMaterial({ color: 0xaee8ff, transparent: true, opacity: 0.95, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false })
    const robe = new THREE.MeshBasicMaterial({ color: 0x9fb8d8, toneMapped: false })
    const skin = new THREE.MeshBasicMaterial({ color: 0xe8f0f8, toneMapped: false })
    for (let i = 0; i < count; i += 1) {
      const root = new THREE.Group()
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.2, 0.62, 6), robe)
      body.position.y = 0.31
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.115, 8, 6), skin)
      head.position.y = 0.72
      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.055, 0.5, 5), robe)
      sleeve.position.set(0.2, 0.34, 0.06)
      sleeve.rotation.z = -0.5
      const sword = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.03, 1.15), blade)
      sword.position.set(0, 0.62, 0.78)
      sword.rotation.x = -0.22
      root.add(body, head, sleeve, sword)
      // 灵气尾迹：渐隐的柔光带
      const trailGeo = new THREE.PlaneGeometry(3.4, 0.14, 1, 1)
      trailGeo.rotateY(Math.PI / 2)
      const trailMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { uColor: { value: new THREE.Color(0x9fe0ff) }, uOpacity: { value: 0.7 } },
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: [
          'uniform vec3 uColor; uniform float uOpacity; varying vec2 vUv;',
          'void main(){',
          // 插值在 MSAA 边缘可能略超出 [0,1]，负底数 pow 会产出 NaN，经 Bloom 扩散成黑块
          '  float fade = pow(clamp(1.0 - vUv.x, 0.0, 1.0), 1.7);',
          '  float width = smoothstep(0.0, 0.45, 1.0 - abs(vUv.y - 0.5) * 2.0);',
          '  gl_FragColor = vec4(uColor * (0.6 + fade * 0.9), fade * width * uOpacity);',
          '}',
        ].join('\n'),
      })
      const trail = new THREE.Mesh(trailGeo, trailMat)
      trail.position.z = -1.9
      root.add(trail)
      const radius = 46 + i * 16
      const height = 26 + i * 7 + (i % 2) * 5
      const speed = (0.16 + i * 0.035) * (i % 2 === 0 ? 1 : -1)
      this.group.add(root)
      this.riders.push({ root, trail, radius, height, speed, phase: (i / count) * Math.PI * 2 })
    }
    const streakGeo = new THREE.PlaneGeometry(34, 0.12, 1, 1)
    this.streakMat = new THREE.MeshBasicMaterial({
      color: 0xcdf2ff, transparent: true, opacity: 0, toneMapped: false,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    })
    this.streak = new THREE.Mesh(streakGeo, this.streakMat)
    this.streak.visible = false
    this.group.add(this.streak)
    this.group.name = 'sword-riders'
  }

  update(dt: number, time: number, visible: boolean) {
    this.group.visible = visible
    if (!visible) return
    for (let i = 0; i < this.riders.length; i += 1) {
      const r = this.riders[i]
      const a = time * r.speed + r.phase
      const x = Math.cos(a) * r.radius
      const z = Math.sin(a) * r.radius - 30
      const y = r.height + Math.sin(time * 0.8 + r.phase * 3) * 1.6
      const sgn = Math.sign(r.speed)
      const nx = Math.cos(a + 0.05 * sgn) * r.radius
      const nz = Math.sin(a + 0.05 * sgn) * r.radius - 30
      r.root.position.set(x, y, z)
      r.root.lookAt(nx, y - 0.12, nz)
      const mat = r.trail.material as THREE.ShaderMaterial
      mat.uniforms.uOpacity.value = 0.5 + 0.28 * Math.sin(time * 2.6 + r.phase * 5)
    }
    this.nextStreak -= dt
    if (this.nextStreak <= 0 && this.streakT >= 1.9) {
      this.streakT = 0
      this.nextStreak = 14 + Math.random() * 18
      const sx = (Math.random() - 0.5) * 150
      const sz = -60 - Math.random() * 90
      const dir = new THREE.Vector3(Math.random() - 0.5, -0.18 - Math.random() * 0.2, Math.random() - 0.3).normalize()
      const start = new THREE.Vector3(sx, 52 + Math.random() * 18, sz)
      this.streak.userData.dir = dir
      this.streak.userData.start = start
      this.streak.visible = true
    }
    if (this.streakT < 1.9) {
      this.streakT += dt
      const t = this.streakT / 1.9
      if (t >= 1) {
        this.streak.visible = false
        this.streakMat.opacity = 0
      } else {
        const dir = this.streak.userData.dir as THREE.Vector3
        const start = this.streak.userData.start as THREE.Vector3
        const e = t * t
        this.streak.position.copy(start).addScaledVector(dir, e * 95)
        this.streak.lookAt(this.streak.position.clone().add(dir))
        this.streakMat.opacity = Math.sin(Math.PI * t) * 0.9
      }
    }
  }
}

/** 谷雾：贴地大团柔雾，横向漂移，负责把远山「吃掉」 */
export class ValleyMist {
  readonly group = new THREE.Group()
  private sprites: { mesh: THREE.Mesh; speed: number; phase: number; y: number }[] = []

  constructor(texture: THREE.Texture, count = 26, seed = 77) {
    const rng = new Rng(seed)
    const mat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
      color: 0xdfeaf2,
      fog: true,
      side: THREE.DoubleSide,
    })
    mat.userData.shared = true
    for (let i = 0; i < count; i += 1) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(rng.range(24, 62), rng.range(10, 24)), mat)
      const angle = rng.range(0, Math.PI * 2)
      const radius = rng.range(70, 200)
      mesh.position.set(Math.cos(angle) * radius, rng.range(1.2, 8), Math.sin(angle) * radius - 30)
      mesh.renderOrder = 3
      this.group.add(mesh)
      this.sprites.push({ mesh, speed: rng.range(0.3, 0.9), phase: rng.range(0, 10), y: mesh.position.y })
    }
  }

  update(time: number, camera: THREE.Camera) {
    this.sprites.forEach((s) => {
      s.mesh.position.x += Math.sin(time * 0.05 * s.speed + s.phase) * 0.012
      s.mesh.position.y = s.y + Math.sin(time * 0.2 + s.phase) * 0.4
      s.mesh.quaternion.copy(camera.quaternion)
    })
  }
}

/** 细雨：跟随相机的下落雨丝 */
export class RainField {
  readonly mesh: THREE.Mesh
  private material: THREE.ShaderMaterial

  constructor(count = 2600, seed = 91) {
    const { geometry } = instancedQuadGeometry(count, seed, 60)
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uIntensity: { value: 0 },
      },
      vertexShader: `
        attribute vec4 aSeed;
        uniform float uTime;
        uniform vec3 uCenter;
        varying vec2 vUv;
        varying float vFade;
        void main() {
          vUv = uv;
          float speed = 14.0 + aSeed.x * 10.0;
          float t = fract(uTime * speed * 0.06 + aSeed.y);
          vec3 base;
          base.x = (aSeed.x - 0.5) * 52.0;
          base.z = (aSeed.z - 0.5) * 52.0;
          base.y = mix(24.0, -1.0, t);
          base.x += t * 3.0;
          vec3 local = vec3(position.x * 0.02, position.y * 0.9, position.z);
          vec3 world = base + local + vec3(uCenter.x, 0.0, uCenter.z);
          vFade = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.7, t);
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uIntensity;
        varying vec2 vUv;
        varying float vFade;
        void main() {
          float a = smoothstep(0.5, 0.0, abs(vUv.x - 0.5) * 2.0) * vFade * uIntensity * 0.35;
          if (a < 0.01) discard;
          gl_FragColor = vec4(0.78, 0.88, 0.98, a);
        }
      `,
    })
    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 7
  }

  update(time: number, center: THREE.Vector3, intensity: number) {
    this.material.uniforms.uTime.value = time
    ;(this.material.uniforms.uCenter.value as THREE.Vector3).copy(center)
    this.material.uniforms.uIntensity.value = intensity
    this.mesh.visible = intensity > 0.01
  }
}
/**
 * P2 烟 / 蒸汽：一个 draw call 的实例化公告板粒子。
 * 每个烟口按固定种子分到若干粒子，位置、扩散、卷曲、明灭全在顶点着色器里由 uTime 驱动，
 * CPU 每帧只更新 3 个 uniform；低画质按轮转顺序裁掉一半实例，每个烟口都保留。
 */
export interface SmokeEmitter {
  x: number
  y: number
  z: number
  /** 粒子数 */
  count: number
  /** 上升总高度（米） */
  rise: number
  /** 每秒完成的生命周期数（越小越慢） */
  speed: number
  /** 初始 / 终态尺寸（米） */
  size0: number
  size1: number
  /** 横向扩散半径（米） */
  spread: number
  /** 受风漂移权重 */
  wind: number
  /** 卷曲扰动幅度（米） */
  curl: number
  /** 不透明度系数 */
  density: number
  /** 基础色（sRGB） */
  color: number
}

export class SmokeField {
  readonly mesh: THREE.Mesh
  readonly total: number
  readonly lowCount: number
  readonly emitterCount: number
  private material: THREE.ShaderMaterial
  private geometry: THREE.InstancedBufferGeometry
  private low = false

  constructor(emitters: SmokeEmitter[], seed = 131) {
    // 轮转分配：先每个烟口第 1 粒，再第 2 粒……低画质截断尾部时各烟口等比减少
    const origins: number[] = []
    const shapes: number[] = []
    const motions: number[] = []
    const seeds: number[] = []
    const colors: number[] = []
    const rng = new Rng(seed)
    const left = emitters.map((e) => Math.max(0, Math.floor(e.count)))
    const col = new THREE.Color()
    let remaining = left.reduce((s, n) => s + n, 0)
    while (remaining > 0) {
      for (let i = 0; i < emitters.length; i += 1) {
        if (left[i] <= 0) continue
        left[i] -= 1
        remaining -= 1
        const e = emitters[i]
        origins.push(e.x, e.y, e.z)
        shapes.push(e.rise, e.speed, e.size0, e.size1)
        motions.push(e.spread, e.wind, e.curl, e.density)
        seeds.push(rng.float(), rng.float(), rng.float(), rng.float())
        col.set(e.color)
        colors.push(col.r, col.g, col.b)
      }
    }
    this.total = origins.length / 3
    this.lowCount = Math.max(1, Math.ceil(this.total * 0.5))
    this.emitterCount = emitters.length

    const geo = new THREE.InstancedBufferGeometry()
    geo.index = QUAD.index
    geo.attributes.position = QUAD.attributes.position
    geo.attributes.uv = QUAD.attributes.uv
    geo.setAttribute('aOrigin', new THREE.InstancedBufferAttribute(new Float32Array(origins), 3))
    geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(new Float32Array(shapes), 4))
    geo.setAttribute('aMotion', new THREE.InstancedBufferAttribute(new Float32Array(motions), 4))
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(seeds), 4))
    geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(new Float32Array(colors), 3))
    geo.instanceCount = this.total
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4)
    this.geometry = geo

    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: true,
      uniforms: {
        uTime: { value: 0 },
        uWind: { value: new THREE.Vector2(0.45, -0.22) },
        uTint: { value: new THREE.Color(1, 1, 1) },
      },
      vertexShader: `
        attribute vec3 aOrigin;
        attribute vec4 aShape;
        attribute vec4 aMotion;
        attribute vec4 aSeed;
        attribute vec3 aColor;
        uniform float uTime;
        uniform vec2 uWind;
        uniform vec3 uTint;
        varying vec2 vUv;
        varying float vAlpha;
        varying vec3 vColor;
        varying float vSeed;

        void main() {
          vUv = uv;
          float t = fract(uTime * aShape.y + aSeed.x);
          // 上升先快后慢
          float lift = aShape.x * (1.0 - pow(1.0 - t, 1.55));
          vec3 p = aOrigin;
          p.y += lift;
          // 横向扩散 + 风漂 + 卷曲
          float ang = aSeed.y * 6.2831853 + t * (1.2 + aSeed.z * 2.4);
          float rad = aMotion.x * (0.08 + pow(t, 0.85));
          p.x += cos(ang) * rad + uWind.x * aMotion.y * t * t * 2.6;
          p.z += sin(ang) * rad + uWind.y * aMotion.y * t * t * 2.6;
          p.x += sin(t * 5.0 + aSeed.w * 19.0 + aOrigin.z) * aMotion.z * t;
          p.z += cos(t * 4.2 + aSeed.z * 17.0 + aOrigin.x) * aMotion.z * t;
          float size = mix(aShape.z, aShape.w, pow(t, 0.72)) * (0.85 + aSeed.w * 0.3);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          // 视空间广告牌，避免每帧 CPU 重写矩阵
          float rot = aSeed.z * 6.2831853 + t * (aSeed.y - 0.5) * 1.4;
          float c = cos(rot), s = sin(rot);
          vec2 q = vec2(c * position.x - s * position.y, s * position.x + c * position.y);
          mv.xy += q * size;
          gl_Position = projectionMatrix * mv;
          float fadeIn = smoothstep(0.0, 0.045, t);
          float fadeOut = 1.0 - smoothstep(0.45, 1.0, t);
          vAlpha = fadeIn * fadeOut * aMotion.w;
          vColor = aColor * uTint;
          vSeed = aSeed.w;
        }
      `,
      fragmentShader: `
        varying vec2 vUv;
        varying float vAlpha;
        varying vec3 vColor;
        varying float vSeed;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          float r = length(p);
          if (r > 1.0) discard;
          float soft = 1.0 - r;
          soft = soft * soft * (3.0 - 2.0 * soft);
          // 轻微团块起伏，避免纯圆点
          float lump = 0.7 + 0.3 * sin(p.x * (2.6 + vSeed * 2.2) + vSeed * 23.0) * cos(p.y * (2.4 + vSeed * 1.8) - vSeed * 11.0);
          float a = soft * (0.55 + 0.45 * soft) * lump * vAlpha;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vColor, a);
        }
      `,
    })
    this.mesh = new THREE.Mesh(geo, this.material)
    this.mesh.name = 'smoke-field'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 4
    this.mesh.userData.smoke = { emitters: emitters.length, particles: this.total, lowParticles: this.lowCount }
  }

  update(time: number, wind: THREE.Vector2, tint: THREE.Color) {
    this.material.uniforms.uTime.value = time
    ;(this.material.uniforms.uWind.value as THREE.Vector2).copy(wind)
    ;(this.material.uniforms.uTint.value as THREE.Color).copy(tint)
  }

  setLowQuality(low: boolean) {
    if (low === this.low) return
    this.low = low
    this.geometry.instanceCount = low ? this.lowCount : this.total
  }

  dispose() {
    this.geometry.dispose()
    this.material.dispose()
  }
}

/** 落叶：街巷与树梢之间零星飘落的叶片，和花瓣错开高度与色调 */
export class LeafField {
  readonly mesh: THREE.Mesh
  private material: THREE.ShaderMaterial
  private geometry: THREE.InstancedBufferGeometry
  private total: number
  private lowCount: number

  constructor(count = 72, spread = 72, seed = 47) {
    const { geometry } = instancedQuadGeometry(count, seed, spread)
    this.geometry = geometry
    this.total = count
    this.lowCount = Math.max(1, Math.ceil(count * 0.5))
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uCenter: { value: new THREE.Vector3() },
        uWind: { value: new THREE.Vector2(0.35, -0.15) },
        uIntensity: { value: 0.85 },
        uLeafA: { value: new THREE.Color(0x8fae52) },
        uLeafB: { value: new THREE.Color(0xd6a84a) },
        uSpread: { value: spread },
      },
      vertexShader: `
        attribute vec4 aSeed;
        uniform float uTime;
        uniform vec3 uCenter;
        uniform vec2 uWind;
        uniform float uSpread;
        varying vec2 vUv;
        varying float vFade;
        varying float vTone;

        vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z); }
        vec3 rotX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }

        void main() {
          vUv = uv;
          float speed = 0.22 + aSeed.x * 0.3;
          float t = fract(uTime * speed * 0.075 + aSeed.y);
          vec3 base;
          base.x = (aSeed.x - 0.5) * uSpread;
          base.z = (aSeed.z - 0.5) * uSpread;
          base.y = mix(9.5, 0.06, t);
          float ph = aSeed.z * 29.0 + aSeed.w * 5.0;
          // 叶片比花瓣更贴地、横向打旋更明显
          base.x += sin(uTime * (0.8 + aSeed.x) + ph) * 3.0 + uWind.x * t * 11.0;
          base.z += cos(uTime * (0.7 + aSeed.w) + ph) * 2.6 + uWind.y * t * 11.0;
          float ang = uTime * (1.4 + aSeed.y * 1.8) + aSeed.x * 14.0;
          vec3 local = rotY(position * 0.2, ang);
          local = rotX(local, ang * 0.9 + aSeed.w * 7.0);
          local *= 0.95 + aSeed.y * 0.75;
          vec3 world = base + local + vec3(uCenter.x, 0.0, uCenter.z);
          vFade = smoothstep(0.0, 0.12, t) * smoothstep(1.0, 0.86, t);
          vTone = aSeed.w;
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uIntensity;
        uniform vec3 uLeafA;
        uniform vec3 uLeafB;
        varying vec2 vUv;
        varying float vFade;
        varying float vTone;
        void main() {
          vec2 p = vUv * 2.0 - 1.0;
          // 柳叶形：细长椭圆 + 两端收尖
          float d = length(vec2(p.x * 2.1, p.y * 0.95)) - 0.62;
          if (d > 0.0) discard;
          float edge = smoothstep(0.08, -0.18, d);
          vec3 col = mix(uLeafA, uLeafB, vTone);
          col *= 0.82 + 0.24 * (0.5 + 0.5 * p.x);
          float alpha = edge * vFade * uIntensity * 0.92;
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }
      `,
    })
    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.name = 'leaf-field'
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 6
  }

  update(time: number, center: THREE.Vector3, intensity: number, wind: THREE.Vector2) {
    this.material.uniforms.uTime.value = time
    ;(this.material.uniforms.uCenter.value as THREE.Vector3).copy(center)
    this.material.uniforms.uIntensity.value = intensity
    ;(this.material.uniforms.uWind.value as THREE.Vector2).copy(wind)
    this.mesh.visible = intensity > 0.01
  }

  setLowQuality(low: boolean) {
    this.geometry.instanceCount = low ? this.lowCount : this.total
  }

  dispose() {
    this.geometry.dispose()
    this.material.dispose()
  }
}
