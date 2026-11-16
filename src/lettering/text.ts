// 文字入れ: フォントの字形 → PathModel (ベジェ曲線 + 穴)。
// フォント座標は y 上向き・em 単位。ここで mm (y 下向き) に変換する。
import * as fontkit from 'fontkit'
import type { Font, FontCollection, PathCommand } from 'fontkit'
import { flatten, type Anchor, type PathModel, type Vec } from '../canvas/pathModel'

export type { Font }

export function isCollection(f: Font | FontCollection): f is FontCollection {
  return 'fonts' in f
}

/** フォントファイル (TTF / OTF / TTC / WOFF / WOFF2) を読む。コレクションなら postscriptName で選ぶ */
export function openFont(data: ArrayBuffer, postscriptName?: string): Font[] {
  const bytes = new Uint8Array(data)
  const f = postscriptName ? fontkit.create(bytes, postscriptName) : fontkit.create(bytes)
  return isCollection(f) ? f.fonts : [f]
}

/** フォントの参照 (本体は保存しない: サイズ・ライセンスのため) */
export interface FontRef {
  postscriptName: string
  label: string
  /** local = PC にインストール済み (Local Font Access) / file = ファイルから */
  origin: 'local' | 'file'
  fileName?: string
}

export type LetteringStitch = 'satin_auto' | 'fill_tatami' | 'fill_satin' | 'satin_line' | 'running' | 'triple_running'

/** 文字入れの元情報。打ち直し編集で使う */
export interface TextSource {
  text: string
  font: FontRef
  opt: LetteringOptions
  stitch: LetteringStitch
  color: string
  angle: number
  satinWidth: number
}

export interface LetteringOptions {
  /** 全角 (em) の高さ (mm) */
  sizeMm: number
  /** 文字間の追加 (mm、負で詰める) */
  spacingMm: number
  /** 行送り (em の倍数) */
  lineHeight: number
  align: 'left' | 'center' | 'right'
}

export interface Contour {
  model: PathModel // closed: true
  polygon: Vec[] // 包含判定用に折れ線化したもの
  area: number
}

export interface GlyphShapes {
  /** 塗り用: 外形 + 穴 */
  fills: PathModel[]
  /** 輪郭用: すべての輪郭 (外形も穴も) */
  outlines: PathModel[]
}

export interface LetteringResult {
  fills: PathModel[]
  outlines: PathModel[]
  /** フォントに無い文字 */
  missing: string[]
  widthMm: number
  heightMm: number
}

const FLAT_STEP = 0.2 // mm

function signedArea(p: Vec[]): number {
  let a = 0
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length]
    a += p[i].x * q.y - q.x * p[i].y
  }
  return a / 2
}

function inside(pt: Vec, poly: Vec[]): boolean {
  let hit = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) hit = !hit
  }
  return hit
}

/** パスコマンド列 → 閉じた輪郭 (mm)。tx: フォント座標 → mm */
function toContours(cmds: PathCommand[], tx: (x: number, y: number) => Vec): Contour[] {
  const out: Contour[] = []
  let cur: Anchor[] = []
  const finish = () => {
    if (cur.length >= 2) {
      // 終点が始点と同じ位置なら 1 点にまとめる (入りハンドルを引き継ぐ)
      const first = cur[0], last = cur[cur.length - 1]
      if (cur.length > 2 && Math.hypot(first.x - last.x, first.y - last.y) < 1e-6) {
        if (last.hin) first.hin = last.hin
        cur.pop()
      }
      if (cur.length >= 3 || cur.some((a) => a.hin || a.hout)) {
        const model: PathModel = { closed: true, anchors: cur }
        const polygon = flatten(model, FLAT_STEP)
        out.push({ model, polygon, area: signedArea(polygon) })
      }
    }
    cur = []
  }
  for (const c of cmds) {
    const a = c.args
    const prev = cur[cur.length - 1]
    switch (c.command) {
      case 'moveTo':
        finish()
        cur.push(tx(a[0], a[1]))
        break
      case 'lineTo':
        cur.push(tx(a[0], a[1]))
        break
      case 'quadraticCurveTo': {
        // 2 次ベジェ → 3 次ベジェ (制御点を 2/3 ずつ寄せる)
        const q = tx(a[0], a[1]), p = tx(a[2], a[3])
        if (prev) prev.hout = { x: prev.x + (2 / 3) * (q.x - prev.x), y: prev.y + (2 / 3) * (q.y - prev.y) }
        cur.push({ ...p, hin: { x: p.x + (2 / 3) * (q.x - p.x), y: p.y + (2 / 3) * (q.y - p.y) } })
        break
      }
      case 'bezierCurveTo': {
        const c1 = tx(a[0], a[1]), c2 = tx(a[2], a[3]), p = tx(a[4], a[5])
        if (prev) prev.hout = c1
        cur.push({ ...p, hin: c2 })
        break
      }
      case 'closePath':
        finish()
        break
    }
  }
  finish()
  return out.filter((c) => Math.abs(c.area) > 1e-4)
}

/** 入れ子の深さで外形と穴を判定し、穴を一番近い外形に割り当てる */
function groupContours(contours: Contour[]): GlyphShapes {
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

/** 文字列をレイアウトして図形化する。座標は文字ブロック左上を原点とする mm */
export function layoutText(font: Font, text: string, opt: LetteringOptions): LetteringResult {
  const s = opt.sizeMm / font.unitsPerEm
  const lineAdvance = opt.sizeMm * opt.lineHeight
  const lines = text.replace(/\r/g, '').split('\n')
  const missing = new Set<string>()

  // 1 パス目: 各行の幅
  const runs = lines.map((line) => {
    const run = font.layout(line)
    let w = 0
    run.positions.forEach((p, i) => {
      w += p.xAdvance * s + (i < run.positions.length - 1 ? opt.spacingMm : 0)
    })
    return { run, width: w }
  })
  const blockW = Math.max(0, ...runs.map((r) => r.width))

  const fills: PathModel[] = []
  const outlines: PathModel[] = []
  runs.forEach(({ run, width }, li) => {
    const baseline = li * lineAdvance + font.ascent * s
    let pen = opt.align === 'center' ? (blockW - width) / 2 : opt.align === 'right' ? blockW - width : 0
    run.glyphs.forEach((g, i) => {
      const p = run.positions[i]
      const ch = String.fromCodePoint(...g.codePoints)
      if (g.id === 0 && ch.trim()) missing.add(ch)
      const ox = pen + p.xOffset * s
      const oy = baseline - p.yOffset * s
      const tx = (x: number, y: number): Vec => ({ x: ox + x * s, y: oy - y * s })
      const shapes = groupContours(toContours(g.path.commands, tx))
      fills.push(...shapes.fills)
      outlines.push(...shapes.outlines)
      pen += p.xAdvance * s + opt.spacingMm
    })
  })

  const all = outlines.flatMap((m) => m.anchors)
  const minY = all.length ? Math.min(...all.map((a) => a.y)) : 0
  const maxY = all.length ? Math.max(...all.map((a) => a.y)) : 0
  return { fills, outlines, missing: [...missing], widthMm: blockW, heightMm: maxY - minY }
}
