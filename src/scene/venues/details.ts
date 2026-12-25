import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

export type XYZ = [number, number, number]

/** 一次性小件以顶点色烘到同一网格，单独运动的部件独立成批。 */
export class DetailBatch {
  private parts: THREE.BufferGeometry[] = []

  add(source: THREE.BufferGeometry, color: number, pos: XYZ, rotation: XYZ = [0, 0, 0], scale: XYZ = [1, 1, 1]) {
    const g = source.index ? source.toNonIndexed() : source
    if (g !== source) source.dispose()
    g.deleteAttribute('uv')
    g.scale(...scale); g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)))
    g.translate(...pos)
    const rgb = new Float32Array(g.getAttribute('position').count * 3), tint = new THREE.Color(color)
    for (let i = 0; i < rgb.length; i += 3) tint.toArray(rgb, i)
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3))
    this.parts.push(g)
  }

  box(color: number, size: XYZ, pos: XYZ, rot?: XYZ) { this.add(new THREE.BoxGeometry(...size), color, pos, rot) }
  rod(color: number, radius: number, a: XYZ, b: XYZ) {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b)
    const geo = new THREE.CylinderGeometry(radius, radius, va.distanceTo(vb), 7)
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize()))
    this.add(geo, color, va.lerp(vb, 0.5).toArray())
  }

  build(name: string) {
    const geo = mergeGeometries(this.parts, false)
    for (const part of this.parts) part.dispose()
    this.parts.length = 0
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ name, vertexColors: true, roughness: 0.58, flatShading: true, side: THREE.DoubleSide }))
    mesh.name = name; mesh.receiveShadow = true
    return mesh
  }
}

export interface Halo { pos: XYZ; color: number; size: number; power?: number }

/** 一批面向镜头的软光。沿视线向前推少许，避免灯纸挡住灯芯，同时保留墙体深度测试。 */
export function createHalos(entries: Halo[]) {
  const pos: number[] = [], colors: number[] = [], corners: number[] = []
  for (const { pos: origin, size, color, power } of entries) {
    const c = new THREE.Color(color).multiplyScalar(power ?? 1)
    for (const [x, y] of [[-1,-1],[1,-1],[1,1],[-1,-1],[1,1],[-1,1]]) {
      pos.push(...origin); colors.push(c.r, c.g, c.b); corners.push(x, y, size)
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3))
  geo.setAttribute('corner', new THREE.Float32BufferAttribute(corners, 3))
  const material = new THREE.ShaderMaterial({
    name: 'venue-halos', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uStrength: { value: 0.45 } },
    vertexShader: [
      'attribute vec3 corner, aColor; uniform float uTime; varying vec2 vCorner; varying vec3 vColor;',
      'void main() {',
      '  vec4 p = modelViewMatrix * vec4(position, 1.0);',
      '  float pulse = sin(uTime * 2.1 + position.x * 3.8 + position.z);',
      '  vColor = aColor * (1.0 + 0.06*pulse) * smoothstep(0.6, 2.2, -p.z);',
      '  vCorner = corner.xy; p.xy += vCorner * corner.z * (0.50 + 0.012 * pulse);',
      '  p.z += min(0.32, corner.z * 0.15); gl_Position = projectionMatrix * p;',
      '}',
    ].join('\n'),
    fragmentShader: [
      'varying vec2 vCorner; varying vec3 vColor; uniform float uStrength;',
      'void main() {',
      '  float r = dot(vCorner, vCorner);',
      '  float soft = max(0.0, 1.0 - r);',
      '  gl_FragColor = vec4(vColor, uStrength * (0.65 * exp(-9.0*r) + 0.35 * soft*soft*soft));',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  })
  const mesh = new THREE.Mesh(geo, material)
  mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.name = material.name
  return mesh
}

/** 炉膛炎舌、泉口落水都用单片局部特效，宽度做软衰减，保留石沿遮挡。 */
export function createFlow(kind: 'flame' | 'fall', width: number, height: number, phase = 0) {
  const fire = kind === 'flame'
  const material = new THREE.ShaderMaterial({
    name: `venue-${kind}`, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uTime: { value: 0 }, uPhase: { value: phase } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: [
      'varying vec2 vUv; uniform float uTime, uPhase;',
      'void main(){',
      '  float t = uTime + uPhase, x = vUv.x * 2.0 - 1.0, y = vUv.y;',
      ...(fire ? [
        '  x += y * (0.23*sin(y*7.0+t*3.1) + 0.09*sin(y*13.0-t*4.5));',
        '  float w = 1.0 - y * 0.94;',
        '  float f = 1.0 - smoothstep(w*0.4,w,abs(x));',
        '  float h = 0.64 + 0.17*sin(x*9.0 + t*4.5) + 0.12*sin(x*16.0 - t*3.1);',
        '  float a = f * smoothstep(0.0,0.12,y) * (1.0-smoothstep(h-0.23,h+0.16,y));',
        '  gl_FragColor = vec4(mix(vec3(1.0,0.09,0.008),vec3(1.0,0.78,0.19),a*(1.0-y)),a);',
      ] : [
        '  float f = sin(37.0*x+sin(t*3.0+y*14.0+6.0*x));',
        '  float s = sin(9.0*x + sin(y*25.0+t*7.0+7.0*x));',
        '  float a = (1.0-smoothstep(0.48,1.0,abs(x))) * (0.45+0.12*f+0.14*s);',
        '  gl_FragColor = vec4(mix(vec3(0.14,0.48,0.56),vec3(0.8,1.0,0.95),0.5+0.5*s),a);',
      ]),
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  })
  material.forceSinglePass = true
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material)
  mesh.renderOrder = 4; mesh.name = material.name
  return mesh
}

/** 场景内可读的实体木牌：直接画在 CanvasTexture 上，不依赖额外字体资源或 DOM 图片。 */
export function createSign(title: string, subtitle: string, width = 2.8, height = 0.8, vertical = false) {
  const canvas = document.createElement('canvas')
  canvas.width = vertical ? 192 : 512; canvas.height = vertical ? 512 : 192
  const ctx = canvas.getContext('2d')!
  const grad = ctx.createLinearGradient(0, 0, vertical ? canvas.width : 0, vertical ? 0 : canvas.height)
  grad.addColorStop(0, '#211a15'); grad.addColorStop(.55, '#4b2e22'); grad.addColorStop(1, '#211914')
  ctx.fillStyle = grad; ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.strokeStyle = '#b8883b'; ctx.lineWidth = 8; ctx.strokeRect(8, 8, canvas.width - 16, canvas.height - 16)
  ctx.strokeStyle = '#6e4d2c'; ctx.lineWidth = 3; ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40)
  ctx.fillStyle = '#f3d69a'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  if (vertical) {
    ctx.font = '700 72px serif'; const chars = [...title], gap = canvas.height / (chars.length + 1)
    chars.forEach((ch, i) => ctx.fillText(ch, canvas.width / 2, gap * (i + 1)))
  } else {
    const words = title.split(/\s+/).filter(Boolean)
    let lines = [title]
    let fs = 74
    ctx.font = `700 ${fs}px serif`
    let maxW = ctx.measureText(title).width
    let fitX = Math.min(1, 430 / maxW)
    if (fs * fitX < 48 && words.length > 1) {
      let split = 1
      let best = Infinity
      for (let i = 1; i < words.length; i += 1) {
        const a = words.slice(0, i).join(' ')
        const b = words.slice(i).join(' ')
        const diff = Math.abs(a.length - b.length)
        if (diff < best) { best = diff; split = i }
      }
      lines = [words.slice(0, split).join(' '), words.slice(split).join(' ')]
      fs = 46
      ctx.font = `700 ${fs}px serif`
      maxW = Math.max(...lines.map((line) => ctx.measureText(line).width))
      fitX = Math.min(1, 430 / maxW)
    }
    if (fs * fitX < 40) {
      fs = 40
      ctx.font = `700 ${fs}px serif`
      maxW = Math.max(...lines.map((line) => ctx.measureText(line).width))
      fitX = Math.min(1, 430 / maxW)
    }
    ctx.save()
    ctx.translate(canvas.width / 2, canvas.height * .43)
    ctx.scale(fitX, 1)
    lines.forEach((line, i) => ctx.fillText(line, 0, (i - (lines.length - 1) / 2) * fs * 0.62))
    ctx.restore()
    ctx.font = '500 24px serif'; ctx.fillStyle = '#d5b57e'
    ctx.fillText(subtitle, canvas.width * 0.46, canvas.height * 0.77, 384)
  }
  ctx.fillStyle = '#a94332'; const seal = vertical ? 34 : 23; ctx.fillRect(canvas.width - seal * 2.5, canvas.height - seal * 2.4, seal * 1.9, seal * 1.9)
  ctx.fillStyle = '#f1d8a1'; ctx.font = `${seal * 1.2}px serif`; ctx.fillText(title[0], canvas.width - seal * 1.55, canvas.height - seal * 1.44)
  const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = 2; texture.userData.owned = true
  const material = new THREE.MeshStandardMaterial({ name: 'venue-sign', map: texture, color: 0xffffff, roughness: .6, metalness: .1, emissive: 0x21150c, emissiveMap: texture, emissiveIntensity: .13, side: THREE.DoubleSide })
  material.userData.owned = true
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material)
  mesh.name = 'venue-sign'; mesh.castShadow = true; mesh.receiveShadow = true; return mesh
}

/** 炉火/月色的地面反照：软边椭圆，仅加法混合，不改变碰撞或遮挡。 */
export function createRadialDecal(color: number, width: number, depth: number, opacity: number) {
  const material = new THREE.ShaderMaterial({
    name: 'venue-light-pool', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity }, uTime: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: [
      'uniform vec3 uColor; uniform float uOpacity,uTime; varying vec2 vUv;',
      'void main(){',
      '  vec2 p = vUv*2.0-1.0; float d = dot(p,p);',
      '  float a = pow(max(0.0,1.0-d),2.3)*(0.92+0.08*sin(uTime*1.7));',
      '  gl_FragColor = vec4(uColor,a*uOpacity);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  })
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), material)
  mesh.rotation.x = -Math.PI / 2; mesh.name = 'venue-light-pool'; mesh.renderOrder = 1; return mesh
}

/** 合批前只取落地的座位、家具和石灯，不从重复的桌组标记、池沿或挂件推断阴影。 */
export function createContactShadows(root: THREE.Object3D) {
  const entries: { x: number; z: number; width: number; depth: number; opacity: number; y: number; rotation: number }[] = []
  const base = new THREE.Box3(), v = new THREE.Vector3(), worldToBase = new THREE.Matrix4()
  const local = new THREE.Matrix4()
  root.updateWorldMatrix(true, true)
  for (const item of root.children) {
    const seat = Boolean(item.userData.seatKey)
    if (!seat && !/^SM_(?:table_pair|table_round|tea_table_long|tea_table_round|work_\w+|barrel|jar|spring_stone_lantern)_L0$/.test(item.name)) continue
    if (Math.abs(item.position.y) > 0.04) continue
    // 从底部 15 cm 的实际顶点计算支脚范围，避免把灯檐、桌面或床帐当成底座。
    base.makeEmpty()
    worldToBase.copy(item.matrixWorld).invert()
    item.traverse(node => {
      if (!(node instanceof THREE.Mesh)) return
      const points = node.geometry.getAttribute('position')
      if (!points) return
      local.multiplyMatrices(worldToBase, node.matrixWorld)
      for (let i = 0; i < points.count; i++) {
        v.fromBufferAttribute(points, i).applyMatrix4(local)
        if (v.y >= -0.04 && v.y <= 0.15) base.expandByPoint(v)
      }
    })
    if (base.isEmpty()) continue
    const size = base.getSize(new THREE.Vector3())
    const center = base.getCenter(v).applyMatrix4(item.matrix)
    const pad = seat ? 0.24 : 0.34
    entries.push({ x: center.x, z: center.z, width: size.x * 1.18 + pad, depth: size.z * 1.18 + pad,
      rotation: -item.rotation.y, y: item.position.y + (root.name === 'tea_house' ? 0.032 : 0.012),
      opacity: seat ? 0.34 : 0.27 })
  }
  if (!entries.length) return null
  const pos: number[] = [], uv: number[] = [], strength: number[] = [], index: number[] = []
  entries.forEach((e, n) => {
    const c = Math.cos(e.rotation), s = Math.sin(e.rotation), hw = e.width / 2, hd = e.depth / 2, y = e.y, at = n * 4
    for (const [x, z] of [[-hw,-hd],[hw,-hd],[hw,hd],[-hw,hd]] as [number,number][]) {
      pos.push(e.x + x * c - z * s, y, e.z + x * s + z * c); uv.push(x / hw, z / hd); strength.push(e.opacity)
    }
    // XZ 平面朝 +Y，保持单面绘制。
    index.push(at, at + 2, at + 1, at, at + 3, at + 2)
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('aStrength', new THREE.Float32BufferAttribute(strength, 1))
  geo.setIndex(index)
  const mat = new THREE.ShaderMaterial({
    name: 'venue-contact-shadows', transparent: true, depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color(0x100e0b) } },
    vertexShader: [
      'attribute float aStrength; varying vec2 vP; varying float vStrength;',
      'void main(){ vP = uv; vStrength = aStrength; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    ].join('\n'),
    fragmentShader: [
      'uniform vec3 uColor; varying vec2 vP; varying float vStrength;',
      'void main(){',
      '  vec2 p = abs(vP); float d = max(p.x, p.y) * 0.72 + length(p) * 0.28;',
      '  float a = (1.0 - smoothstep(0.26, 1.0, d));',
      '  a = a * a * (3.0 - 2.0 * a) * vStrength;',
      '  gl_FragColor = vec4(uColor, a);',
      '  #include <colorspace_fragment>',
      '}',
    ].join('\n'),
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'venue-contact-shadows'; mesh.renderOrder = 1
  mesh.raycast = () => {}
  return mesh
}
