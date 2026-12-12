// 閉じた輪郭の集まり → 塗り用の図形 (外形 + 穴)。文字入れと SVG 読み込みで共用
import { flatten, type PathModel, type Vec } from './pathModel'

export interface Contour {
  model: PathModel // closed: true
  polygon: Vec[] // 包含判定用に折れ線化したもの
  area: number
}

export interface ContourGroups {
  /** 塗り用: 外形 + 穴 */
  fills: PathModel[]
  /** 輪郭用: すべての輪郭 (外形も穴も) */
  outlines: PathModel[]
}

export function signedArea(p: Vec[]): number {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]
    a += p[i].x * q.y - q.x * p[i].y
  }
  return a / 2
}

export function inside(pt: Vec, poly: Vec[]): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) hit = !hit
  }
  return hit
}

/** 閉じた PathModel から輪郭を作る。step は折れ線化の刻み (座標と同じ単位) */
export function makeContour(model: PathModel, step: number): Contour {
  const polygon = flatten(model, step)
  return { model, polygon, area: signedArea(polygon) }
}

/** 入れ子の深さで外形と穴を判定し、穴を一番近い外形に割り当てる */
export function groupContours(contours: Contour[]): ContourGroups {
  const depth = contours.map((c, i) =>
    contours.reduce((d, o, j) => (j !== i && Math.abs(o.area) > Math.abs(c.area) && inside(c.polygon[0], o.polygon) ? d + 1 : d), 0),
  )
  const fills: PathModel[] = []
  const outerIdx: number[] = []
  contours.forEach((c, i) => {
    if (depth[i] % 2 === 0) {
      outerIdx.push(i)
      fills.push({ ...c.model, holes: [] })
    }
  })
  contours.forEach((c, i) => {
    if (depth[i] % 2 === 0) return
    // 自分を含む外形のうち最も小さいもの
    let best = -1
    outerIdx.forEach((oi, k) => {
      const o = contours[oi]
      if (depth[oi] === depth[i] - 1 && inside(c.polygon[0], o.polygon) && (best < 0 || Math.abs(o.area) < Math.abs(contours[outerIdx[best]].area))) best = k
    })
    if (best >= 0) fills[best].holes!.push(c.polygon)
  })
  return {
    fills: fills.map((f) => (f.holes?.length ? f : { closed: f.closed, anchors: f.anchors })),
    outlines: contours.map((c) => c.model),
  }
}
