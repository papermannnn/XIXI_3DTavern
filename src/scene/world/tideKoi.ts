import * as THREE from 'three'

export interface TideKoiAsset {
  readonly group: THREE.Group
  update(time: number, lantern?: number, lowQuality?: boolean, player?: { x: number; z: number }): void
  dispose(): void
}

type Point = [number, number, number]
type Route = { points: Point[]; speed: number; size: number; jade: number; fin: number; light: number }

// 洄光：出生点朝北望，领鲤横掠桥后，两尾小鲤分别走低处与后景。速度单位为米/秒。
const ROUTES: Route[] = [
  {
    // 西侧桥肩上方横游，回程从塔前掠过；把东岸近幡与山门正中留空。
    points: [[0.3, 7.5, 5.8], [-2.6, 7.8, 6.6], [-4.7, 8.5, 4.8], [-4.9, 9.1, 0.3],
      [-3.6, 8.5, -4.6], [-1.8, 7.8, -4.1], [-0.7, 8.4, 0.1], [0.6, 8, 3.5]],
    speed: 1.43, size: 1.88, jade: 0x087e83, fin: 0x10a99c, light: 0xffd382,
  },
  {
    // 朱鲤由桥南向北挑起，低点也在桥栏和船棚之上。
    points: [[-2.3, 5.6, 16.8], [0.4, 6.1, 17.6], [2.2, 6, 15.5], [1.6, 5.6, 11.8],
      [-0.6, 5.4, 9.4], [-3.2, 5.8, 10.5], [-4.1, 5.25, 14.3]],
    speed: 1.26, size: 1.06, jade: 0xd23a1b, fin: 0xeb6332, light: 0xffab65,
  },
  {
    points: [[-3.6, 6.3, -8], [-1.7, 5.9, -5.2], [1.9, 5.2, -7], [3.2, 5.5, -13.1],
      [1.3, 6.5, -19], [-1.8, 6.7, -20.8], [-4.2, 6.1, -15]],
    speed: 1.48, size: 1.19, jade: 0x275b94, fin: 0x37a7bb, light: 0x80f8fa,
  },
]

const TAU = 2 * Math.PI
const { smoothstep, euclideanModulo } = THREE.MathUtils
const gold = new THREE.Color(0xffbb47), pearl = new THREE.Color(0xfff2d6)
const ink = new THREE.Color(0x102732), red = new THREE.Color(0xd42819)

// 鼻尖指向 +Z。体段 t=0..1 从吻端到尾柄；角度从侧线向背部增加。
function flank(t: number, angle: number, lift = 0) {
  const width = Math.max(0, Math.sin(t * Math.PI)) ** 0.62 * (0.49 - 0.39 * t) + lift
  const height = width * (1.14 + 0.18 * Math.sin(angle) + 0.13 * t)
  return new THREE.Vector3(width * Math.cos(angle), height * Math.sin(angle) - 0.04 * Math.sin(TAU * t), 1.04 - 2.06 * t)
}

/** 同批次扫出鱼身、鳃、眼、须、背鳍、两对翅鳍和分叉长尾。鳞片与鳍条按曲面坐标着色。 */
function carve(route: Route, low: boolean) {
  const xyz: number[] = [], rgb: number[] = [], uv: number[] = [], part: number[] = [], indices: number[] = []
  const jade = new THREE.Color(route.jade), fin = new THREE.Color(route.fin)
  // 区域：0 头饰、1 胴体、2 薄绢鳍；不按部件增加绘制次数。
  function patch(kind: number, rows: number, cols: number, point: (u: number, v: number) => [THREE.Vector3, THREE.Color]) {
    if (low) { rows = Math.max(3, Math.ceil(rows / 2)); cols = Math.max(4, Math.ceil(cols / 2)) }
    for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
      const u = i / rows, v = j / cols, [p, c] = point(u, v)
      const a = part.length, b = a + cols + 1
      xyz.push(p.x, p.y, p.z); rgb.push(c.r, c.g, c.b); uv.push(u, v); part.push(kind)
      if (i < rows && j < cols) indices.push(a, b, a + 1, a + 1, b, b + 1)
    }
  }
  patch(1, 54, 32, (t, v) => {
    const a = TAU * (v - 0.25), y = Math.sin(a)
    const band = Math.sin(20 * t + 1.5 * Math.cos(3 * a + route.size)) + Math.sin(8 * a - t * 29) * 0.27
    const c = pearl.clone().lerp(jade, smoothstep(y + 0.25 * band, -0.48, 0.36))
    c.lerp(gold, smoothstep(band + y * 0.33, 0.61, 1.22) * smoothstep(t, 0.07, 0.25))
    c.lerp(red, smoothstep(y, 0.68, 0.94) * (1 - smoothstep(Math.abs(t - 0.13), 0.042, 0.087)))
    return [flank(t, a), c]
  })

  function thread(points: THREE.Vector3[], radius: number, start: THREE.Color, end: THREE.Color) {
    const curve = new THREE.CatmullRomCurve3(points), steps = 16
    const frame = curve.computeFrenetFrames(steps, false)
    patch(0, steps, 6, (u, v) => {
      const r = radius * (1 - 0.87 * u ** 2), i = Math.round(u * steps)
      const p = curve.getPointAt(u).addScaledVector(frame.normals[i], r * Math.cos(v * TAU))
      p.addScaledVector(frame.binormals[i], r * Math.sin(v * TAU))
      return [p, start.clone().lerp(end, u)]
    })
  }
  for (const s of [-1, 1]) {
    const side = (t: number, a: number, lift = 0) => flank(t, s === 1 ? a : Math.PI - a, lift)
    // 眼眶不是贴纸：金边、瞳仁与眼内反光共用一片凸透镜。
    const center = side(0.141, 0.19, 0.014)
    const axis = new THREE.Vector3(s * 0.87, 0.19, 0.49).normalize()
    const right = new THREE.Vector3(axis.z, 0, -axis.x).normalize()
    const up = new THREE.Vector3().crossVectors(axis, right)
    patch(0, 10, 16, (u, v) => {
      const x = Math.cos(v * TAU) * u, y = Math.sin(v * TAU) * u
      const p = center.clone().addScaledVector(right, x * 0.073).addScaledVector(up, y * 0.065)
      p.addScaledVector(axis, 0.043 - 0.058 * u * u)
      const c = ink.clone().lerp(gold, smoothstep(u, 0.43, 0.61) * (1 - smoothstep(u, 0.8, 0.94)))
      c.lerp(pearl, 1 - smoothstep(Math.hypot(x + 0.19, y - 0.25), 0.09, 0.24))
      return [p, c]
    })
    thread(Array.from({ length: 10 }, (_, i) => side(0.265 - 0.0032 * (i - 4) ** 2, 0.97 - i * 0.22, 0.003)), 0.013, gold, red)
    thread([side(0.025, -0.23), new THREE.Vector3(s * 0.17, -0.072, 1.05),
      new THREE.Vector3(s * 0.36, -0.21, 0.91), new THREE.Vector3(s * 0.48, -0.2, 0.54),
      new THREE.Vector3(s * 0.57, -0.07, 0.4)], 0.014, gold, red)
    thread([side(0.004, 0), side(0.019, -0.12, 0.002), side(0.04, -0.18, 0.002), side(0.061, -0.13, 0.002)], 0.012, red, ink)
  }

  function silk(rows: number, span: (u: number, v: number) => THREE.Vector3) {
    patch(2, rows, 24, (u, v) => {
      const c = fin.clone().lerp(pearl, 0.11 + 0.72 * u ** 2 + 0.11 * Math.cos(14 * v))
      c.lerp(gold, 1 - smoothstep(Math.min(1 - u, v, 1 - v), 0.008, 0.064))
      return [span(u, v), c]
    })
  }
  for (const s of [-1, 1]) {
    // 两对带褶的胸腹鳍：从鱼腹向外翻、末梢向后收，边缘顺鳍条起伏。
    for (const [t, length] of [[0.295, 1.03], [0.612, 0.49]]) silk(14, (u, v) => {
      const p = flank(t + 0.12 * v, s === 1 ? -0.28 : Math.PI + 0.28, -0.015)
      const k = length * u, fan = Math.sin(v * Math.PI)
      p.x += s * k * (0.58 - 0.53 * v + 0.15 * fan)
      p.y += k * (0.52 - v * 0.68 + 0.023 * Math.cos(v * TAU * 8)) - 0.21 * Math.sin(u * Math.PI)
      p.z -= k * (0.96 - 0.76 * v + 0.25 * fan + 0.03 * Math.cos(v * TAU * 8))
      return p
    })
    // 双叶燕尾向两侧扭开，从下方和侧面都能看见分叉。
    silk(22, (u, v) => {
      const reach = 1.24 - 0.64 * v + 0.13 * Math.sin(Math.PI * v) + 0.024 * Math.cos(8 * TAU * v)
      const x = u * (0.21 * s * (1 - v) + 0.16 * Math.sin(5 * u + v) + 0.023 * Math.cos(8 * TAU * v))
      const y = s * ((1 - v) * (0.065 + 0.58 * u + 0.16 * Math.sin(u * Math.PI)) + 0.012 * u)
      return new THREE.Vector3(x, y, -0.846 - reach * u)
    })
  }
  silk(10, (u, v) => {
    const p = flank(0.315 + 0.55 * v, Math.PI / 2, -0.02)
    p.x += 0.025 * u * Math.sin(v * TAU * 5)
    p.y += u * (0.075 + 0.36 * Math.sin(Math.PI * Math.sqrt(v)) ** 2 + 0.015 * Math.cos(v * TAU * 8))
    p.z -= u * (0.29 + 0.21 * v)
    return p
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('koiPart', new THREE.Float32BufferAttribute(part, 1))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  geo.computeBoundingSphere()
  geo.boundingSphere!.radius += 0.62
  return geo
}

// 每条鱼一个不透明批次。鱼鳞的暗缝、金唇和鳍丝都随表皮运动，远景按像素足迹衰减。
function lacquer() {
  const beat = { value: 0 }, night = { value: 0 }
  const material = new THREE.MeshStandardMaterial({
    name: 'tide-koi-nacre', vertexColors: true, roughness: 0.31, metalness: 0.17, side: THREE.DoubleSide,
  })
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBeat = beat; shader.uniforms.uGlow = night
    shader.vertexShader = 'attribute float koiPart; varying vec3 vSkin; uniform float uBeat;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      vSkin = vec3(uv, koiPart);
      float flex = 1.0 - smoothstep(-2.46, 0.63, position.z);
      transformed.x += (0.015 + 0.44 * flex * flex) * sin(uBeat + 3.3 * position.z);
      if (koiPart > 1.5) transformed.y += 0.056 * uv.x * sin(1.2 * uBeat + 2.9 * position.z);
    `)
    shader.fragmentShader = 'varying vec3 vSkin; uniform float uGlow;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', /* glsl */ `
      #include <color_fragment>
      vec2 q = vSkin.xy * vec2(18.0, 24.0);
      float aa = 1.0 - smoothstep(0.23, 0.91, max(fwidth(q.x), fwidth(q.y)));
      float edge = 0.0;
      if (vSkin.z > 1.5) {
        float rib = 0.5 + 0.5 * cos(q.y * 2.0944);
        edge = rib * rib * rib * aa * 0.72;
      } else if (vSkin.z > 0.5) {
        float row = fract(q.y) - 0.5;
        float arc = fract(q.x + 0.5 * floor(q.y) + row * row * 1.9);
        float mask = aa * smoothstep(0.215, 0.32, vSkin.x) * (1.0 - smoothstep(0.79, 0.95, vSkin.x));
        diffuseColor.rgb *= 1.0 - mask * 0.44 * (1.0 - smoothstep(0.0, 0.24, arc));
        edge = mask * smoothstep(0.76, 1.0, arc) * 0.66;
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.72, 0.27), edge);
      totalEmissiveRadiance += diffuseColor.rgb * (uGlow + 0.22 * edge);
    `)
  }
  return { material, beat, night }
}

// 用历史航迹而非刚性跟随的光圈。分段雾纱朝向观察者，以免转弯时侧对镜头消失。
function makeWake(route: Route, path: THREE.CatmullRomCurve3, length: number) {
  const n = 28, geo = new THREE.PlaneGeometry(1, 1, 1, n)
  const points = geo.attributes.position as THREE.BufferAttribute
  points.setUsage(THREE.DynamicDrawUsage)
  const material = new THREE.ShaderMaterial({
    name: 'tide-koi-mist', transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    uniforms: { uTint: { value: new THREE.Color(route.light) }, uSize: { value: route.size }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      uniform float uSize;
      varying vec2 vTrail;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.0);
        vTrail = vec2(2.0 * uv.x - 1.0, 1.0 - uv.y);
        p.y += uSize * vTrail.x * (0.31 + 0.28 * vTrail.y);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      varying vec2 vTrail;
      uniform vec3 uTint;
      uniform float uTime;
      void main() {
        float t = vTrail.y, phase = 15.0 * t - 1.7 * uTime;
        float wave = sin(phase + 1.2 * cos(0.65 * phase));
        float d = vTrail.x - 0.19 * wave;
        float veil = 1.0 - smoothstep(0.01, 0.76, abs(d));
        float wisp = 1.0 - smoothstep(0.0, 0.095, abs(abs(d) - 0.17 - 0.09 * sin(phase)));
        float alpha = smoothstep(0.0, 0.11, t) * (1.0 - smoothstep(0.13, 1.0, t));
        gl_FragColor = vec4(mix(vec3(0.31, 0.84, 0.77), uTint, wisp), (veil * 0.18 + wisp * 0.48) * alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new THREE.Mesh(geo, material)
  mesh.name = 'tide-koi-wake'; mesh.userData.skipReflection = true
  mesh.renderOrder = 6
  const p = new THREE.Vector3()
  geo.boundingSphere = new THREE.Sphere(p, route.size * 4.8)
  function update(time: number, u: number) {
    material.uniforms.uTime.value = time
    for (let i = n; i >= 0; i--) {
      path.getPointAt(euclideanModulo(u - (0.89 + 3.7 * i / n) * route.size / length, 1), p)
      points.setXYZ(2 * i, p.x, p.y, p.z)
      points.setXYZ(2 * i + 1, p.x, p.y, p.z)
    }
    points.needsUpdate = true
  }
  return { mesh, update }
}

/** 领鲤常驻主镜头。低档保留三条鱼的完整剪影，降细分、关闭动态雾纱。 */
export function buildTideKoi(): TideKoiAsset {
  const group = new THREE.Group()
  group.name = 'tide-koi-landmark'; group.userData.skipReflection = true
  const direction = new THREE.Vector3()
  const rigs = ROUTES.map((route, i) => {
    const path = new THREE.CatmullRomCurve3(route.points.map(p => new THREE.Vector3(...p)), true)
    const length = path.getLength(), wake = makeWake(route, path, length)
    const fine = carve(route, false), coarse = carve(route, true), skin = lacquer()
    const fish = new THREE.Mesh(fine, skin.material)
    fish.name = 'tide-koi-' + i; fish.userData.skipReflection = true
    fish.scale.setScalar(route.size)
    group.add(fish, wake.mesh)
    return { fish, path, length, route, fine, coarse, skin, wake }
  })
  let disposed = false
  let entryTime: number | undefined
  function update(time: number, lantern = 0.11, lowQuality = false, player?: { x: number; z: number }) {
    if (disposed) return
    // 从入场起游，避免玩家在其他场景的停留时间打乱首个横掠镜头。
    entryTime ??= time
    time -= entryTime
    for (const { fish, path, length, route, fine, coarse, skin, wake } of rigs) {
      const u = euclideanModulo(time * route.speed / length, 1)
      path.getPointAt(u, fish.position)
      const dist = player ? Math.hypot(player.x - fish.position.x, player.z - fish.position.z) : 0
      fish.visible = dist < 90
      wake.mesh.visible = !lowQuality && dist < 48
      if (!fish.visible) continue
      fish.geometry = lowQuality || dist > 47 ? coarse : fine
      path.getTangentAt(u, direction)
      fish.rotation.set(-Math.asin(direction.y), Math.atan2(direction.x, direction.z), 0.17 * Math.sin(3 * TAU * u), 'YXZ')
      skin.beat.value = time * (3.35 - 0.49 * route.size) + route.size * 3
      skin.night.value = 0.09 + 0.105 * smoothstep(lantern, 0.1, 1.43)
      if (wake.mesh.visible) wake.update(time, u)
    }
  }
  update(0)
  entryTime = undefined
  function dispose() {
    if (disposed) return
    disposed = true
    for (const { fine, coarse, skin, wake } of rigs) {
      fine.dispose(); coarse.dispose(); skin.material.dispose()
      wake.mesh.geometry.dispose(); wake.mesh.material.dispose()
    }
    group.clear()
  }
  return { group, update, dispose }
}
