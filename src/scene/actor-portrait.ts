import * as THREE from 'three'
import { Tailor, type Point } from './actor-mesh'

/** 人物局部坐标：以颏尖为高度零点，视线朝 -Z。把脸、发饰合批，仅眼睑和口形独立。 */
export function portrait(head: Tailor, skin: number, hair: number, gold: number, jade: number, female: boolean, bun: boolean, seed: number) {
  const line = 0x281d27, hairLight = new THREE.Color(hair).lerp(new THREE.Color(0x71616c), 0.2)
  const jaw = female ? 0.054 : 0.064
  const cheeks = female ? 0.084 : 0.089
  const fringeSide = seed & 8 ? 1 : -1
  const eyelids = new Tailor(), lips = new Tailor(), brows = new Tailor()
  // 单色面盘是「纸扎感」的主要来源：颏与腮透一点血色、额头提亮，脸才像有皮下脂肪。
  const tone = (toward: number, k: number) => new THREE.Color(skin).lerp(new THREE.Color(toward), k).getHex()
  const faceSkin = [
    tone(0xc9886b, 0.1), tone(0xc9886b, 0.05), tone(0xd9826b, 0.09),
    tone(0xd9826b, 0.13), tone(0xd9826b, 0.1), tone(0xffe9d6, 0.05),
    tone(0xffe9d6, 0.07), tone(0xffe9d6, 0.06), tone(0xffe9d6, 0.04), skin,
  ]
  // 圆颅、收颌、颧骨、鼻梁。不再把方下巴、发光眼球叠在面盘上。
  head.loft(faceSkin, [
    [0, 0.006, 0.008, -0.052], [0.005, 0.027, 0.035, -0.048], [0.018, jaw, 0.064, -0.025],
    [0.049, cheeks - 0.012, 0.087, -0.005], [0.085, cheeks, 0.099, 0.002],
    [0.116, 0.087, 0.102, 0.003], [0.151, 0.088, 0.102, 0.003],
    [0.184, 0.081, 0.093, 0.005], [0.209, 0.055, 0.064, 0.007], [0.222, 0, 0, 0.01],
  ], 24)
  head.loft(skin, [[0.066, 0, 0, -0.094], [0.071, 0.011, 0.009, -0.098], [0.078, 0.01, 0.012, -0.101], [0.09, 0.007, 0.009, -0.098], [0.126, 0.004, 0.004, -0.095]], 10)
  const surface = (x: number) => 0.003 - 0.102 * Math.sqrt(1 - (x / 0.087) ** 2)
  const eyeY = 0.115
  for (const s of [-1, 1]) {
    head.bead(faceSkin[3], [s * 0.085, 0.093, -0.002], 0.0155, 0.0265, 0.0135)
    head.bead(0xbc795e, [s * 0.096, 0.094, -0.005], 0.005, 0.016, 0.009)
    head.bead(0x9e6654, [s * 0.007, 0.071, -0.104], 0.003, 0.0014, 0.002, 6)
    // 杏眼沿颧面展开，虹膜和眼线随上下睑一起收合。
    const upper: Point[] = [], lower: Point[] = []
    const narrow = s === fringeSide ? 1 : 0.94 // 双眼大小差一点点，破掉人偶式的镜像对称
    const n = 10, start = eyelids.positions.length / 3
    for (let j = 0; j <= n; j++) {
      const q = j / n, arc = Math.sin(q * Math.PI) ** 0.78
      const x = s * (0.012 + 0.046 * q), z = surface(x) - 0.002
      const mid = eyeY + (q - 0.5) * (female ? 0.006 : 0.003)
      upper.push([x, mid + arc * (female ? 0.0105 : 0.008) * narrow, z - 0.001])
      lower.push([x, mid - arc * 0.008 * narrow, z - 0.001])
      eyelids.vertex([x, upper[j][1], z], 0xe4c9ba)
      eyelids.vertex([x, lower[j][1], z], 0xf4e1d1)
      if (j) {
        const k = start + j * 2
        if (s === 1) eyelids.indices.push(k - 2, k, k - 1, k, k + 1, k - 1)
        else eyelids.indices.push(k - 2, k - 1, k, k, k - 1, k + 1)
      }
    }
    const x = s * 0.033, z = surface(x) - 0.004
    // 虹膜/瞳孔从平贴面盘的「画片」改成有厚度的弧面，并让高光随种子落在内外不同的眼角。
    const glint = seed & 4 ? 0.0022 : -0.0026
    eyelids.bead(line, [x, eyeY, z], 0.0092, 0.0086, 0.005)
    eyelids.bead(seed & 2 ? 0x7e482a : 0x496469, [x, eyeY - 0.0005, z - 0.0022], 0.0077, 0.0072, 0.005)
    eyelids.bead(0x140f18, [x, eyeY + 0.0012, z - 0.0038], 0.0052, 0.0057, 0.0038)
    eyelids.bead(0xfff2d8, [x + s * glint, eyeY + 0.0038 + (seed & 16 ? 0.0008 : -0.0007), z - 0.005], 0.0024, 0.0024, 0.0016, 6)
    upper.push([s * 0.065, eyeY + (female ? 0.008 : 0.004), surface(0.065) - 0.002])
    eyelids.cord(line, upper, upper.map((_, i) => i === n + 1 ? 0 : 0.001 + 0.0021 * Math.sin(i * 0.22)), 0.85, 5)
    eyelids.cord(0x764539, lower, 0.00085, 1, 4)
    brows.cord(hair, [0.012, 0.025, 0.046, 0.061, 0.069].map((u, i) => [u * s, (female ? 0.139 : 0.133) + [0, 0.002, 0.006, 0.005, 0.001][i], surface(u) - 0.002]), [0.002, female ? 0.0034 : 0.0052, 0.0042, 0.0022, 0], 1.15)
    if (female) {
      head.bead(gold, [s * 0.093, 0.069, -0.005], 0.005)
      head.cord(gold, [[s * 0.093, 0.07, -0.005], [s * 0.101, 0.041, -0.01]], 0.0018)
      head.bead(jade, [s * 0.101, 0.036, -0.01], 0.005, 0.01, 0.005)
    }
  }
  // 嘴：上下唇各是一整片贴着脸面起伏的唇面——外缘贴回皮肤、中段前凸成唇脊、唇缝内收；
  // 不再是三根悬空细管（那会被强光打成两道亮线，像贴片）。唇缝两侧各压一排暗色顶点，
  // 闭嘴时并成一道唇缝，张嘴时沿唇缝撕开、露出后面的暗色口腔。
  // 唇缝只留一点点弧度：口腔是沿唇缝整条拉开的，缝弯得太厉害时，暗腔的均匀纵向缩放
  // 在嘴角会塌到唇面下方漏出黑边；浅弧既保住嘴形，也让暗腔始终藏在上/下唇后面。
  const smile = (female ? 0.0009 : 0.0005) + ((seed >>> 4) % 5 - 2) * 0.0005
  const mouthY = 0.0423, mouthW = female ? 0.0228 : 0.0244
  const lipUpper = female ? 0xac4749 : 0x9a5851
  const lipLower = female ? 0xd77568 : 0xc08070
  // 唇线后方几毫米处就是脸面皮肤，唇面/口腔的 z 都以此为基准，才不会插进脸里或浮在脸上。
  const lipSkin = (x: number, y: number) => -0.0912 + (female ? 0.0046 : 0.0051) * (x / 0.0225) ** 2 - 0.09 * (y - mouthY)
  const seamY = (u: number) => mouthY + smile * u * u
  // 嘴角两端收在 u=±0.985，避免两端退化成零面积三角形（那会在嘴角翻出黑面）。
  const lipU = (j: number, n: number) => ((j / n) * 2 - 1) * 0.985
  const lipPoint = (u: number, v: number, up: boolean): Point => {
    const x = u * mouthW
    // 两端收尖：嘴角处上下唇在这里合拢，唇缝与唇外缘同时收到一点。
    const h = Math.max(0.00002, (1 - u * u) ** 0.62)
    const y = up ? seamY(u) + (female ? 0.0032 : 0.0029) * h * v : seamY(u) - (female ? 0.005 : 0.0046) * h * (1 - v)
    // 唇脊别鼓成「鸟喙」：缝最前 1.6mm、脊 2.6mm、外缘只比皮肤高 0.5mm，唇面大部分贴着腮走。
    const bag = up ? 0.0016 + 0.0054 * v - 0.0065 * v * v : 0.0004 + 0.0074 * v - 0.0062 * v * v
    return [x, y, lipSkin(x, y) - bag]
  }
  const morph: number[] = []
  const lipRows = 4, lipCols = 12
  const buildLip = (up: boolean) => {
    const start = lips.positions.length / 3
    // 主光很亮（强度 82），唇脊面朝上会被打到泛白：唇色整体压深两档，靠形体和暗腔内衬拉开关系。
    const shade = up ? [0.2, 0.22, 0.28, 0.22, 0.15] : [0.24, 0.34, 0.44, 0.32, 0.2]
    for (let i = 0; i <= lipRows; i += 1) {
      const v = i / lipRows
      for (let j = 0; j <= lipCols; j += 1) {
        const u = lipU(j, lipCols)
        // 嘴角不动、中间张得最开；位移量放进 morph target，由 dressActor 用口型权重驱动。
        const drift = (up ? 0.0026 : -0.0046) * Math.max(0, 1 - u * u) ** 0.5
        lips.vertex(lipPoint(u, v, up), up ? lipUpper : lipLower, shade[i])
        // morph 是「每顶点 xyz 三通道」的位移，一顶点只沿 y 抬/落。
        morph.push(0, drift, 0)
      }
      if (i) {
        const prev = start + (i - 1) * (lipCols + 1), base = start + i * (lipCols + 1)
        for (let j = 0; j < lipCols; j += 1) lips.indices.push(prev + j, base + j, prev + j + 1, prev + j + 1, base + j, base + j + 1)
      }
    }
  }
  buildLip(true)
  buildLip(false)
  // 口腔：一块藏在唇面之后的暗腔，随 mouthGap.scale.y 拉开才露出来。上浅下深偏暖，别做成纯黑洞。
  const cavity = new Tailor()
  const gapRows = 4, gapCols = 10
  const gapV = [-1, -0.5, 0, 0.5, 1]
  const gapColor = [0x4a1c1c, 0x331216, 0x24100f, 0x1e0b0c, 0x160708]
  for (let i = 0; i <= gapRows; i += 1) {
    const v = gapV[i]
    for (let j = 0; j <= gapCols; j += 1) {
      const u = lipU(j, gapCols)
      const x = u * mouthW * 0.97
      const y = mouthY + v * (v > 0 ? 0.0037 : 0.007) * (1 - u * u)
      cavity.vertex([x, y, lipSkin(x, y) - 0.0012], gapColor[i], 1)
    }
    if (i) {
      const prev = (i - 1) * (gapCols + 1), base = i * (gapCols + 1)
      for (let j = 0; j < gapCols; j += 1) cavity.indices.push(prev + j, base + j, prev + j + 1, prev + j + 1, base + j, base + j + 1)
    }
  }

  // 带后脑弧度的发壳、偏分额发与独立的鬓角；发髻的金箍和横簪沿用 GLB 零件。
  const hairShell = [1.12, 1.06, 1, 0.95, 0.91, 0.89, 0.87, 0.86].map((k) => new THREE.Color(hair).multiplyScalar(k).getHex())
  head.loft(hairShell, [[0.023, 0.045, 0.03, 0.057], [0.069, 0.082, 0.051, 0.061], [0.128, 0.098, 0.074, 0.047], [0.169, 0.097, 0.108, 0.008], [0.198, 0.086, 0.096, 0.011], [0.221, 0.062, 0.072, 0.013], [0.237, 0.025, 0.032, 0.016], [0.238, 0, 0]], 20)
  for (const s of [-1, 1]) {
    const long = s === fringeSide
    const fringe: Point[] = [[-0.019 * fringeSide, 0.219, -0.039], [0, 0.196, -0.084], [s * 0.037, 0.175, -0.091], [s * 0.066, 0.155, -0.071], [s * 0.082, 0.124, -0.046], [s * 0.086, 0.075, -0.039], [s * 0.081, long ? 0.016 : 0.044, -0.045]]
    head.cord(hair, fringe, [0.021, 0.026, long ? 0.024 : 0.017, 0.021, 0.015, 0.011, 0], 0.7, 8)
    head.cord(hairLight, fringe.slice(1, 6).map(([x, y, z], i) => [x + s * 0.004, y + 0.002, z - [0.017, 0.014, 0.015, 0.01, 0.007][i]]), [0, 0.003, 0.002, 0.0015, 0], 0.5, 4)
    head.cord(hair, [[s * 0.057, 0.205, 0.015], [s * 0.084, 0.156, 0.034], [s * 0.08, 0.08, 0.051], [s * 0.069, 0.006, 0.049], [s * 0.058, -0.025, 0.037]], [0.016, 0.023, 0.021, 0.012, 0], 0.9)
  }
  const knotY = bun ? 0.255 : 0.248
  head.bead(hair, [0, knotY, 0.028], bun ? 0.064 : 0.049, bun ? 0.05 : 0.036, 0.05, 12)
  if (bun) {
    const s = -fringeSide
    for (let i = 0; i < 5; i++) {
      const a = 2 * Math.PI * i / 5
      head.bead(i % 2 ? 0xf9dec2 : 0xe69e91, [s * (0.06 + 0.013 * Math.cos(a)), 0.253 + 0.013 * Math.sin(a), -0.018], 0.009, 0.01, 0.008, 6)
    }
    head.bead(gold, [s * 0.06, 0.253, -0.028], 0.009)
    head.cord(gold, [[s * 0.055, 0.25, 0], [s * 0.117, 0.263, 0.002], [s * 0.119, 0.205, -0.01]], 0.0025)
    head.bead(jade, [s * 0.119, 0.202, -0.01], 0.006, 0.013, 0.006)
    head.bead(0xa82e2c, [0, 0.152, -0.1], 0.0029, 0.006, 0.002)
  } else {
    head.loft(jade, [[0.229, 0.053, 0.05, 0.023], [0.246, 0.054, 0.052, 0.023]], 10)
    head.bead(gold, [0, 0.238, -0.03], 0.009, 0.011, 0.005)
    if ((seed >>> 5) % 3 === 0) {
      for (const s of [-1, 1]) head.cord(hair, [[0, 0.056, -0.095], [s * 0.018, 0.053, -0.092], [s * 0.037, 0.035, -0.084]], [0.001, 0.004, 0])
      head.cord(hair, [[0, 0.028, -0.09], [0, 0.011, -0.087], [0, -0.012, -0.074]], [0.012, 0.017, 0], 0.42)
    }
  }
  // 披发：女修长发垂到肩胛，男修（未束发者）只留一截后发，背影不再是一顶圆帽。
  const backRows: Point[][] = []
  const longHair = bun || female
  const hairRows = longHair ? 6 : 4
  for (let i = 0; i <= hairRows; i += 1) {
    const u = i / hairRows
    const y = 0.15 - (longHair ? 0.31 : 0.16) * u
    const half = (longHair ? 0.078 : 0.048) * (1 - 0.3 * u * u)
    const z = 0.088 - 0.026 * u * u + 0.012 * u
    const row: Point[] = []
    for (let j = 0; j < 7; j += 1) {
      const a = (j / 6 - 0.5) * 2
      const fold = Math.cos(j * 2.1) * 0.006 * Math.sin(u * Math.PI)
      row.push([half * a, y, z + (0.024 + fold) * (1 - a * a) - 0.012 * a * a])
    }
    backRows.push(row)
  }
  head.sheet(hair, backRows)
  for (const j of [1, 3, 5]) {
    head.cord(hairLight, backRows.map((row, i) => [row[j][0], row[j][1], row[j][2] + 0.003 + 0.004 * Math.sin(i * 0.8 + j)]), 0.0032, 0.6, 4)
  }
  if (longHair) {
    for (const s of [-1, 1]) {
      head.cord(hair, [[s * 0.086, 0.14, 0.03], [s * 0.094, 0.05, 0.02], [s * 0.084, -0.05, 0.008], [s * 0.068, -0.115, 0.0]], [0.017, 0.019, 0.014, 0], 0.7, 6)
    }
  }
  const face = head.mesh('M_portrait')
  const eyes = eyelids.mesh('M_eyes', [0, eyeY, 0])
  const mouth = lips.mesh('M_lips', [0, mouthY, 0])
  // 唇面自带一档「张嘴」morph：只改上下唇的高度位移，不额外分配几何。
  mouth.geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(morph, 3)]
  mouth.geometry.morphTargetsRelative = true
  mouth.updateMorphTargets()
  const mouthGap = cavity.mesh('M_mouth', [0, mouthY, 0])
  const eyebrow = brows.mesh('M_brows', [0, 0.14, 0])
  eyes.material.roughness = 0.46
  // 唇面不用高光：面孔主光是 82 强度的暖光，唇面一光滑就泛白、看着像贴片。
  mouth.material.roughness = 0.82
  mouth.material.metalness = 0
  mouthGap.material.roughness = 0.96
  mouthGap.material.metalness = 0
  mouthGap.material.side = THREE.DoubleSide
  face.add(eyes, mouthGap, mouth, eyebrow)
  return { face, eyes, mouth, mouthGap, brows: eyebrow }
}
