import * as THREE from 'three'

export type Point = [number, number, number]
export type Paint = number | THREE.Color
export type Ring = [y: number, radiusX: number, radiusZ: number, z?: number, x?: number]

/** 每个活动部位只生成一个顶点着色网格；衣褶、袖摆、发束都走同一套放样/布片工具。 */
export class Tailor {
  readonly positions: number[] = []
  readonly colors: number[] = []
  readonly indices: number[] = []
  private tint = new THREE.Color()

  vertex(p: Point, color: Paint, value = 1) {
    this.positions.push(...p)
    this.tint.set(color).multiplyScalar(value)
    this.colors.push(this.tint.r, this.tint.g, this.tint.b)
    return this.positions.length / 3 - 1
  }

  // 顺序为下至上。正面沿 -Z，首尾收尖的环可直接封口。color 可传每环一色，做肤色/发色的柔和渐变。
  loft(color: Paint | Paint[], rings: Ring[], sides = 16, pleats = 0) {
    const start = this.positions.length / 3
    for (const [i, [y, rx, rz, z = 0, x = 0]] of rings.entries()) {
      const ringColor = Array.isArray(color) ? color[i % color.length] : color
      for (let j = 0; j < sides; j++) {
        const a = j * 2 * Math.PI / sides
        const fold = pleats * Math.cos(8 * a + y * 2)
        this.vertex([x + Math.sin(a) * rx * (1 + fold), y, z - Math.cos(a) * rz * (1 + fold)], ringColor, 1 + fold * 2.3)
      }
      if (i) this.stitch(start + (i - 1) * sides, sides)
    }
  }

  bead(color: Paint, center: Point, rx: number, ry = rx, rz = rx, sides = 8) {
    const rows: Ring[] = []
    const n = Math.max(4, Math.round(sides * 0.6))
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * (i / n - 0.5)
      rows.push([center[1] + ry * Math.sin(a), rx * Math.cos(a), rz * Math.cos(a), center[2], center[0]])
    }
    this.loft(color, rows, sides)
  }

  /** 沿路径做可变半径截面，扁发束、绣线、衣袖都走这一条路径。 */
  cord(color: Paint, path: Point[], width: number | number[], depth = 1, sides = 6) {
    const start = this.positions.length / 3
    const points = path.map(p => new THREE.Vector3(...p))
    const tangent = new THREE.Vector3(), normal = new THREE.Vector3(), binormal = new THREE.Vector3()
    for (let i = 0; i < points.length; i++) {
      tangent.subVectors(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]).normalize()
      if (i === 0) {
        if (Math.abs(tangent.z) > 0.94) normal.set(1, 0, 0)
        else normal.set(0, 0, 1).cross(tangent).normalize()
      }
      binormal.crossVectors(normal, tangent).normalize()
      normal.crossVectors(tangent, binormal).normalize()
      const r = typeof width === 'number' ? width : width[i]
      const p = points[i]
      for (let j = 0; j < sides; j++) {
        const a = j * 2 * Math.PI / sides, dx = r * Math.cos(a), dz = r * depth * Math.sin(a)
        this.vertex([p.x + dx * normal.x + dz * binormal.x, p.y + dx * normal.y + dz * binormal.y, p.z + dx * normal.z + dz * binormal.z], color)
      }
      if (i) this.stitch(start + (i - 1) * sides, sides)
    }
  }

  /** 网格布片：每行等宽，用于开襟下摆、后拖尾。与管状放样共用顶点色材质。 */
  sheet(color: Paint, rows: Point[][]) {
    const start = this.positions.length / 3
    rows.forEach((row, i) => {
      for (const p of row) this.vertex(p, color)
      if (!i) return
      const prev = start + (i - 1) * row.length
      for (let j = 0; j < row.length - 1; j++) {
        this.indices.push(prev + j, prev + j + row.length, prev + j + 1, prev + j + 1, prev + j + row.length, prev + j + row.length + 1)
      }
    })
  }

  private stitch(base: number, sides: number) {
    for (let j = 0; j < sides; j++) {
      const a = base + j, b = base + (j + 1) % sides
      this.indices.push(a, a + sides, b, b, a + sides, b + sides)
    }
  }

  mesh(name: string, pivot: Point = [0, 0, 0], material?: THREE.MeshStandardMaterial) {
    const geometry = new THREE.BufferGeometry()
    geometry.setIndex(this.indices)
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3))
    geometry.translate(-pivot[0], -pivot[1], -pivot[2])
    geometry.computeVertexNormals()
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>(
      geometry,
      material ?? new THREE.MeshStandardMaterial({ name, vertexColors: true, roughness: 0.77, metalness: 0.025 }),
    )
    mesh.name = name
    mesh.position.set(...pivot)
    mesh.castShadow = mesh.receiveShadow = true
    return mesh
  }
}
