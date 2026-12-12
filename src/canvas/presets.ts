// 図形プリセット。0..100 の箱に収まる SVG パス (閉じた 1 本) として定義し、ドラッグした矩形に合わせて伸縮する。
import { toSubpaths } from '../svgimport/svg'
import { mapModel, modelBounds, type PathModel } from './pathModel'

export interface Preset {
  id: string
  label: string
  d: string
}

const f = (v: number) => +v.toFixed(2)

/** 正多角形 / 星 (inner = 内側の頂点の半径比) */
function poly(sides: number, inner?: number): string {
  const n = inner ? sides * 2 : sides
  const pts = Array.from({ length: n }, (_, i) => {
    const r = inner && i % 2 === 1 ? 50 * inner : 50
    const t = -Math.PI / 2 + (i * 2 * Math.PI) / n
    return `${f(50 + r * Math.cos(t))} ${f(50 + r * Math.sin(t))}`
  })
  return `M${pts.join(' L')} Z`
}

/** 花びら・雲などの丸い凸を n 個並べた形 (r0 = くびれの半径, r1 = 膨らみの半径) */
function bumps(n: number, r0: number, r1: number): string {
  const pt = (r: number, t: number) => `${f(50 + r * Math.cos(t))} ${f(50 + r * Math.sin(t))}`
  const step = (2 * Math.PI) / n
  const t0 = -Math.PI / 2 - step / 2
  let d = `M${pt(r0, t0)}`
  for (let i = 0; i < n; i++) {
    const a = t0 + i * step, b = a + step
    d += ` C${pt(r1, a + step * 0.05)} ${pt(r1, b - step * 0.05)} ${pt(r0, b)}`
  }
  return `${d} Z`
}

export const PRESETS: Preset[] = [
  { id: 'heart', label: 'ハート', d: 'M50 92 C22 72 0 54 0 30 C0 12 13 0 28 0 C38 0 46 6 50 15 C54 6 62 0 72 0 C87 0 100 12 100 30 C100 54 78 72 50 92 Z' },
  { id: 'diamond', label: 'ひし形', d: 'M50 0 L82 50 L50 100 L18 50 Z' },
  { id: 'star4', label: '四芒星', d: poly(4, 0.35) },
  { id: 'star5', label: '星', d: poly(5, 0.45) },
  { id: 'star6', label: '六芒星', d: poly(6, 0.58) },
  { id: 'star8', label: '八芒星', d: poly(8, 0.7) },
  { id: 'triangle', label: '三角形', d: poly(3) },
  { id: 'pentagon', label: '五角形', d: poly(5) },
  { id: 'hexagon', label: '六角形', d: poly(6) },
  { id: 'octagon', label: '八角形', d: poly(8) },
  { id: 'shield', label: '盾', d: 'M8 0 L92 0 L92 45 C92 74 72 90 50 100 C28 90 8 74 8 45 Z' },
  { id: 'banner', label: '旗', d: 'M0 12 C20 0 32 24 50 12 C68 0 80 24 100 12 L100 88 C80 100 68 76 50 88 C32 100 20 76 0 88 Z' },
  { id: 'moon', label: '三日月', d: 'M62 0 C30 4 6 26 6 52 C6 80 30 100 60 100 C76 100 89 93 97 82 C89 86 80 88 71 88 C47 88 28 70 28 46 C28 24 42 8 62 0 Z' },
  { id: 'egg', label: 'たまご', d: 'M50 0 C76 0 92 36 92 60 C92 84 74 100 50 100 C26 100 8 84 8 60 C8 36 24 0 50 0 Z' },
  { id: 'drop', label: 'しずく', d: 'M50 0 C58 16 84 44 84 66 C84 86 69 100 50 100 C31 100 16 86 16 66 C16 44 42 16 50 0 Z' },
  { id: 'flower', label: '花', d: bumps(5, 24, 64) },
  { id: 'cloud', label: '雲形', d: bumps(9, 40, 56) },
  { id: 'burst', label: 'ギザギザ', d: poly(12, 0.78) },
  { id: 'leaf', label: '葉', d: 'M4 96 C4 40 40 4 96 4 C96 60 60 96 4 96 Z' },
]

const unitCache = new Map<string, PathModel>()

/** プリセットを矩形 (x0,y0)-(x1,y1) に合わせたモデル */
export function presetModel(id: string, x0: number, y0: number, x1: number, y1: number): PathModel | null {
  let unit = unitCache.get(id)
  if (!unit) {
    const p = PRESETS.find((q) => q.id === id)
    const sub = p && toSubpaths(p.d)[0]
    if (!sub) return null
    unit = { anchors: sub.anchors, closed: true }
    unitCache.set(id, unit)
  }
  const b = modelBounds(unit)
  const sx = (x1 - x0) / (b.x1 - b.x0 || 1), sy = (y1 - y0) / (b.y1 - b.y0 || 1)
  return mapModel(unit, (v) => ({ x: x0 + (v.x - b.x0) * sx, y: y0 + (v.y - b.y0) * sy }))
}
