import * as THREE from 'three'
import { Rng, smoothstep } from './noise'

// 松冠不是实体锥体：先画层次相叠的松针团与虬枝，保留倒垂枝之间的空隙。
export function pineAtlas() {
  const cv = document.createElement('canvas')
  cv.width = cv.height = 512
  const c = cv.getContext('2d')!
  const rng = new Rng(4419)
  c.lineCap = 'round'
  for (let k = 0; k < 4; k++) {
    c.save()
    c.translate(256 * (k % 2), 256 * (k >> 1))
    const lean = [0.34, -0.62, 0.09, -0.21][k]
    const stem = (t: number) => 128 + (t - 0.38) * lean * 102 + Math.sin(t * 11 + k) * 7
    function stroke(x: number, y: number, a: number, b: number, w: number) {
      c.strokeStyle = '#493d32'
      c.lineWidth = w
      c.beginPath(); c.moveTo(x, y); c.lineTo(a, b); c.stroke()
    }
    for (let i = 1; i <= 14; i++) {
      const t = i / 14
      stroke(stem(t - 1 / 14), 248 - 214 * (t - 1 / 14), stem(t), 248 - 214 * t, 10 - 7 * t)
    }
    for (let i = 0; i < 12; i++) {
      const t = 0.23 + i * 0.067, hand = i % 2 ? 1 : -1
      const x = stem(t), y = 248 - t * 214
      const ex = x + hand * (1 - t) * rng.range(50, 99), ey = y - rng.range(5, 23)
      stroke(x, y, ex - 8 * hand, ey + 12, 4.4 - 2 * t)
      stroke(ex - 8 * hand, ey + 12, ex, ey, 3)
      const radius = Math.min(116 - Math.abs(ex - 128), rng.range(37, 55) * (1 - 0.41 * t))
      for (let j = 0; j < 10; j++) {
        const u = rng.range(-0.78, 0.78), w = rng.range(0.26, 0.52) * radius
        const cx = ex + u * radius, cy = ey + Math.abs(u) * 10 - j * 1.17
        for (let s = 0; s < 24; s++) {
          const a = rng.range(-1, 1), h = rng.range(0.1, 0.52) * w * (1 - a * a)
          const bx = cx + a * w, by = cy - h
          c.fillStyle = s < 12 ? '#102f30' : j < 5 ? rng.pick(['#183f39', '#285849']) : rng.pick(['#31684c', '#4b8057', '#75944d'])
          c.beginPath(); c.ellipse(bx, by, 4.6, 6, a * 0.9, 0, Math.PI * 2); c.fill()
        }
      }
    }
    c.restore()
  }
  const tex = new THREE.CanvasTexture(cv)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

// 两片交错，斜视与绕行仍有厚度。法线随树冠弯曲，针叶暗部过渡到受光的梢部。
function crown(kind: number) {
  const p: number[] = [], n: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = []
  for (let j = 0; j < 2; j++) {
    const k = (kind + j) % 4, a = j * Math.PI * 0.5, x = Math.cos(a), z = Math.sin(a)
    for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      p.push((s - 0.5) * x, t * 1.12 - 0.10, (s - 0.5) * z)
      n.push((s - 0.5) * x - z * 0.4, 0.62 + 0.38 * t, (s - 0.5) * z + x * 0.4)
      uv.push((k % 2 + 0.012 + s * 0.976) / 2, (1 - (k >> 1) + 0.012 + t * 0.976) / 2)
      const l = 0.58 + 0.65 * t
      col.push(l, l, l)
    }
    const b = 4 * j
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.setIndex(idx)
  return geo
}

export function buildPines(material: THREE.Material, floor: (x: number, z: number) => number | null) {
  const rng = new Rng(90210)
  const group = new THREE.Group()
  group.name = 'pines'
  const matrix = new THREE.Matrix4(), color = new THREE.Color()
  const trees: { x: number; y: number; z: number; size: number; kind: number }[] = []
  const used = new Set<number>()
  function plant(x: number, z: number, hero = false) {
    const k = Math.round(x * 0.86) * 512 + Math.round(z * 0.86)
    if (used.has(k)) return
    const y = floor(x, z)
    if (y === null) return
    const exposure = smoothstep(38, 120, y)
    const size = (hero ? rng.range(6.2, 8) : rng.range(2.6, 6.7)) * (1 - 0.5 * exposure)
    used.add(k)
    trees.push({ x, y, z, size, kind: rng.int(0, 3) })
  }
  // 岩肩与峰顶多试几次，避开陡到无法扎根的岩壁；殿址和廊桥禁种区由地形统一裁切。
  for (const [x, z] of [[-51,-79],[-64,-96],[-43,-132],[-48,-126],[-32,-129],[-85,-162],[-77,-170],
    [-36,-73],[-50,-81],[-35,-95],[9.3,-68.8],[16,-68],[24,-73],[33,-69],[47,-80],[56,-74],
    [-27,-104],[22,-112],[51,-124],[65,-161],[54,-80],[66,-92],[-94,-42],[-138,27],[-101,77],
    [-61,121],[54,129],[94,62],[129,-62],[93,-38]]) {
    plant(x, z, true)
    for (let i = 0; i < 90; i++) plant(x + rng.range(-11, 11), z + rng.range(-10, 10))
  }
  for (let i = 0; i < 265 && trees.length < 3650; i++) {
    const x = rng.range(-152, 152), z = rng.range(-174, 142)
    for (let j = 0; j < 25; j++) plant(x + rng.range(-14, 14), z + rng.range(-8, 8))
  }
  for (let kind = 0; kind < 4; kind++) {
    const spots = trees.filter(t => t.kind === kind)
    if (!spots.length) continue
    const mesh = new THREE.InstancedMesh(crown(kind), material, spots.length)
    mesh.name = 'valley-pines-' + kind
    spots.forEach(({ x, y, z, size }, i) => {
      const width = size * rng.range(0.56, 0.84)
      matrix.makeRotationY(rng.range(0, Math.PI * 2))
      matrix.scale(new THREE.Vector3(width, size, width)).setPosition(x, y, z)
      mesh.setMatrixAt(i, matrix)
      const tone = rng.range(0.66, 1.36), warm = rng.range(0.86, 1.12)
      mesh.setColorAt(i, color.setRGB(tone * warm, tone, tone / warm))
    })
    mesh.computeBoundingSphere()
    group.add(mesh)
  }
  return group
}
