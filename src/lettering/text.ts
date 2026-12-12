// 文字入れ: フォントの字形 → PathModel (ベジェ曲線 + 穴)。
// フォント座標は y 上向き・em 単位。ここで mm (y 下向き) に変換する。
import * as fontkit from 'fontkit'
import type { Font, FontCollection, PathCommand } from 'fontkit'
import { type Anchor, type PathModel, type Vec } from '../canvas/pathModel'
import { groupContours, makeContour, type Contour } from '../canvas/contours'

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
  /** local = PC にインストール済み (Local Font Access) / file = ファイルから / bundled = アプリ同梱 (fileName に public/fonts のファイル名) */
  origin: 'local' | 'file' | 'bundled'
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

export interface LetteringResult {
  fills: PathModel[]
  outlines: PathModel[]
  /** フォントに無い文字 */
  missing: string[]
  widthMm: number
  heightMm: number
}

const FLAT_STEP = 0.2 // mm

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
        out.push(makeContour({ closed: true, anchors: cur }, FLAT_STEP))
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
