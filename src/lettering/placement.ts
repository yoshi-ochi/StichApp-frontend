// 文字のまとまりの配置: レイアウト座標 (mm) → 現在のキャンバス上の位置 を表すアフィン変換
import type { Vec } from '../canvas/pathModel'
import { PX_PER_MM, type ShapeDoc } from '../document'

/** x' = a*x + c*y + e, y' = b*x + d*y + f (mm → mm) */
export interface Affine {
  a: number
  b: number
  c: number
  d: number
  e: number
  f: number
}

export const translate = (e: number, f: number): Affine => ({ a: 1, b: 0, c: 0, d: 1, e, f })

export const applyAffine = (m: Affine, v: Vec): Vec => ({ x: m.a * v.x + m.c * v.y + m.e, y: m.b * v.x + m.d * v.y + m.f })

function solve3(m: number[][], r: number[]): number[] | null {
  // 3x3 の連立方程式 (クラメルの公式)
  const det = (k: number[][]) =>
    k[0][0] * (k[1][1] * k[2][2] - k[1][2] * k[2][1]) -
    k[0][1] * (k[1][0] * k[2][2] - k[1][2] * k[2][0]) +
    k[0][2] * (k[1][0] * k[2][1] - k[1][1] * k[2][0])
  const d = det(m)
  if (Math.abs(d) < 1e-9) return null
  return [0, 1, 2].map((i) => det(m.map((row, j) => row.map((v, k) => (k === i ? r[j] : v)))) / d)
}

/** 最小二乗でアフィン変換を当てはめる (点が 3 つ以上・一直線でないこと) */
export function fitAffine(src: Vec[], dst: Vec[]): Affine | null {
  if (src.length < 3 || src.length !== dst.length) return null
  // 正規方程式 (X^T X) p = X^T y, X = [x, y, 1]
  const xtx = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ]
  const xtX = [0, 0, 0]
  const xtY = [0, 0, 0]
  src.forEach((s, i) => {
    const row = [s.x, s.y, 1]
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) xtx[r][c] += row[r] * row[c]
      xtX[r] += row[r] * dst[i].x
      xtY[r] += row[r] * dst[i].y
    }
  })
  const px = solve3(xtx, xtX)
  const py = solve3(xtx, xtY)
  if (!px || !py) return null
  return { a: px[0], c: px[1], e: px[2], b: py[0], d: py[1], f: py[2] }
}

const toMm = (v: Vec): Vec => ({ x: v.x / PX_PER_MM, y: v.y / PX_PER_MM })

/**
 * 文字のまとまりが今どう置かれているか (移動・拡大・回転を含む) を求める。
 * ノード編集で形が変わった図形は除いて当てはめ、どれも使えなければ中心の平行移動にする。
 */
export function currentPlacement(group: ShapeDoc[]): Affine {
  const usable = group.filter((s) => s.text && s.text.ref.length === s.model.anchors.length)
  const pairs = (shapes: ShapeDoc[]) => ({
    src: shapes.flatMap((s) => s.text!.ref),
    dst: shapes.flatMap((s) => s.model.anchors.map(toMm)),
  })
  let shapes = usable
  for (let round = 0; round < 2 && shapes.length; round++) {
    const { src, dst } = pairs(shapes)
    const m = fitAffine(src, dst)
    if (!m) break
    // 当てはまりの悪い図形 (個別に編集されたもの) を除いてもう一度
    const good = shapes.filter((s) =>
      s.text!.ref.every((r, i) => {
        const p = applyAffine(m, r)
        const q = toMm(s.model.anchors[i])
        return Math.hypot(p.x - q.x, p.y - q.y) < 0.3
      }),
    )
    if (good.length === shapes.length) return m
    shapes = good
  }
  // 平行移動のみ: レイアウトの中心 → 現在の中心
  const center = (pts: Vec[]) => {
    const xs = pts.map((p) => p.x)
    const ys = pts.map((p) => p.y)
    return { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 }
  }
  const src = center(group.flatMap((s) => s.text?.ref ?? []))
  const dst = center(group.flatMap((s) => s.model.anchors.map(toMm)))
  return translate(dst.x - src.x, dst.y - src.y)
}
