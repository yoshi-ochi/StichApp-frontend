// ベジェパスの共通モデル。ペンツール・基本図形・ノード編集はすべてこの形で扱う。
// 座標はキャンバスのシーン座標 (px)。

export interface Vec {
  x: number
  y: number
}

export interface Anchor extends Vec {
  /** 入りハンドル (絶対座標)。無ければ角 */
  hin?: Vec
  /** 出ハンドル (絶対座標)。無ければ角 */
  hout?: Vec
}

export interface PathModel {
  anchors: Anchor[]
  closed: boolean
  /** 穴 (閉パスのみ・角のみの折れ線)。ノード編集の対象外 */
  holes?: Vec[][]
}

const KAPPA = 0.5522847498 // 円を4本の3次ベジェで近似する係数

const fmt = (v: Vec) => `${v.x.toFixed(3)} ${v.y.toFixed(3)}`

function segments(m: PathModel): [Anchor, Anchor][] {
  const a = m.anchors
  const segs: [Anchor, Anchor][] = []
  for (let i = 1; i < a.length; i++) segs.push([a[i - 1], a[i]])
  if (m.closed && a.length > 2) segs.push([a[a.length - 1], a[0]])
  return segs
}

export function toSvgPath(m: PathModel): string {
  if (!m.anchors.length) return ''
  let d = `M ${fmt(m.anchors[0])}`
  for (const [a, b] of segments(m)) {
    d += a.hout || b.hin ? ` C ${fmt(a.hout ?? a)} ${fmt(b.hin ?? b)} ${fmt(b)}` : ` L ${fmt(b)}`
  }
  d = m.closed ? `${d} Z` : d
  for (const h of m.holes ?? []) {
    if (h.length >= 3) d += ` M ${h.map(fmt).join(' L ')} Z`
  }
  return d
}

function cubic(p0: Vec, p1: Vec, p2: Vec, p3: Vec, t: number): Vec {
  const u = 1 - t
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t
  return { x: a * p0.x + b * p1.x + c * p2.x + d * p3.x, y: a * p0.y + b * p1.y + c * p2.y + d * p3.y }
}

const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y)

/** 曲線を折れ線に分解する。step は目安の分割長 (px)。閉パスの終点(=始点)は含めない */
export function flatten(m: PathModel, step: number): Vec[] {
  if (!m.anchors.length) return []
  const out: Vec[] = [{ x: m.anchors[0].x, y: m.anchors[0].y }]
  for (const [a, b] of segments(m)) {
    if (!a.hout && !b.hin) {
      out.push({ x: b.x, y: b.y })
      continue
    }
    const p1 = a.hout ?? a, p2 = b.hin ?? b
    const approxLen = dist(a, p1) + dist(p1, p2) + dist(p2, b) // 制御多角形長 ≥ 曲線長
    const n = Math.max(4, Math.ceil(approxLen / step))
    for (let k = 1; k <= n; k++) out.push(cubic(a, p1, p2, b, k / n))
  }
  if (m.closed && out.length > 1 && dist(out[0], out[out.length - 1]) < 1e-6) out.pop()
  return out
}

export function mapModel(m: PathModel, f: (v: Vec) => Vec): PathModel {
  return {
    closed: m.closed,
    ...(m.holes?.length ? { holes: m.holes.map((h) => h.map(f)) } : {}),
    anchors: m.anchors.map((a) => ({
      ...f(a),
      ...(a.hin ? { hin: f(a.hin) } : {}),
      ...(a.hout ? { hout: f(a.hout) } : {}),
    })),
  }
}

// ---- 基本図形 (2.2) ----

export function rectModel(x0: number, y0: number, x1: number, y1: number): PathModel {
  return {
    closed: true,
    anchors: [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ],
  }
}

export function ellipseModel(cx: number, cy: number, rx: number, ry: number): PathModel {
  const kx = rx * KAPPA, ky = ry * KAPPA
  return {
    closed: true,
    anchors: [
      { x: cx, y: cy - ry, hin: { x: cx - kx, y: cy - ry }, hout: { x: cx + kx, y: cy - ry } },
      { x: cx + rx, y: cy, hin: { x: cx + rx, y: cy - ky }, hout: { x: cx + rx, y: cy + ky } },
      { x: cx, y: cy + ry, hin: { x: cx + kx, y: cy + ry }, hout: { x: cx - kx, y: cy + ry } },
      { x: cx - rx, y: cy, hin: { x: cx - rx, y: cy + ky }, hout: { x: cx - rx, y: cy - ky } },
    ],
  }
}

/** 正多角形 (頂点が真上)。inner を指定すると星形 */
export function polygonModel(cx: number, cy: number, r: number, sides: number, inner?: number): PathModel {
  const n = inner ? sides * 2 : sides
  return {
    closed: true,
    anchors: Array.from({ length: n }, (_, i) => {
      const rr = inner && i % 2 === 1 ? r * inner : r
      const t = -Math.PI / 2 + (i * 2 * Math.PI) / n
      return { x: cx + rr * Math.cos(t), y: cy + rr * Math.sin(t) }
    }),
  }
}

/** 角 ⇔ スムーズ の切り替え。スムーズ化は前後の点からハンドルを推定する */
export function toggleSmooth(m: PathModel, i: number): PathModel {
  const anchors = m.anchors.map((a) => ({ ...a }))
  const a = anchors[i]
  if (a.hin || a.hout) {
    delete a.hin
    delete a.hout
  } else {
    const n = anchors.length
    const prev = anchors[i - 1] ?? (m.closed ? anchors[n - 1] : undefined)
    const next = anchors[i + 1] ?? (m.closed ? anchors[0] : undefined)
    const from = prev ?? a, to = next ?? a
    let tx = to.x - from.x, ty = to.y - from.y
    const len = Math.hypot(tx, ty) || 1
    tx /= len
    ty /= len
    const lin = prev ? dist(prev, a) / 3 : 0
    const lout = next ? dist(next, a) / 3 : 0
    if (lin) a.hin = { x: a.x - tx * lin, y: a.y - ty * lin }
    if (lout) a.hout = { x: a.x + tx * lout, y: a.y + ty * lout }
  }
  return { ...m, anchors }
}

/** 角丸長方形 (r = 角の半径) */
export function roundRectModel(x0: number, y0: number, x1: number, y1: number, r: number): PathModel {
  const k = r * (1 - KAPPA)
  return {
    closed: true,
    anchors: [
      { x: x0 + r, y: y0, hin: { x: x0 + k, y: y0 } },
      { x: x1 - r, y: y0, hout: { x: x1 - k, y: y0 } },
      { x: x1, y: y0 + r, hin: { x: x1, y: y0 + k } },
      { x: x1, y: y1 - r, hout: { x: x1, y: y1 - k } },
      { x: x1 - r, y: y1, hin: { x: x1 - k, y: y1 } },
      { x: x0 + r, y: y1, hout: { x: x0 + k, y: y1 } },
      { x: x0, y: y1 - r, hin: { x: x0, y: y1 - k } },
      { x: x0, y: y0 + r, hout: { x: x0, y: y0 + k } },
    ],
  }
}

/** 円弧 (楕円の上半分・開いた線) */
export function arcModel(x0: number, y0: number, x1: number, y1: number): PathModel {
  const cx = (x0 + x1) / 2, rx = (x1 - x0) / 2, ry = y1 - y0
  const kx = rx * KAPPA, ky = ry * KAPPA
  return {
    closed: false,
    anchors: [
      { x: x0, y: y1, hout: { x: x0, y: y1 - ky } },
      { x: cx, y: y0, hin: { x: cx - kx, y: y0 }, hout: { x: cx + kx, y: y0 } },
      { x: x1, y: y1, hin: { x: x1, y: y1 - ky } },
    ],
  }
}

/** 点列を滑らかな曲線 (Catmull-Rom 相当のハンドル) にする。フリーハンド用 */
export function smoothModel(pts: Vec[], closed: boolean): PathModel {
  const n = pts.length
  const at = (i: number) => (closed ? pts[(i + n) % n] : pts[Math.min(n - 1, Math.max(0, i))])
  return {
    closed,
    anchors: pts.map((p, i) => {
      const a = at(i - 1), b = at(i + 1)
      const t = { x: (b.x - a.x) / 6, y: (b.y - a.y) / 6 }
      return { x: p.x, y: p.y, hin: { x: p.x - t.x, y: p.y - t.y }, hout: { x: p.x + t.x, y: p.y + t.y } }
    }),
  }
}

/** 外接矩形 (アンカーとハンドル) */
export function modelBounds(m: PathModel): { x0: number; y0: number; x1: number; y1: number } {
  const pts = m.anchors.flatMap((a) => [a, ...(a.hin ? [a.hin] : []), ...(a.hout ? [a.hout] : [])])
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y)
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) }
}
