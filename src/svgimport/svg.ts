// SVG 読み込み: SVG のベクター図形 → 刺繍用の輪郭 (mm)。
// 安全のため SVG は DOM に挿入せず DOMParser の結果を読むだけ (script やイベント属性は実行されない)。
import svgpath from 'svgpath'
import type { Anchor, PathModel } from '../canvas/pathModel'
import { groupContours, makeContour } from '../canvas/contours'

export interface SvgSubpath {
  anchors: Anchor[]
  closed: boolean
}

export interface SvgItem {
  subpaths: SvgSubpath[]
  fill: string | null // #rrggbb
  stroke: string | null
  strokeWidthMm: number
}

export interface SvgParseResult {
  items: SvgItem[]
  /** 文書の大きさ (mm) */
  widthMm: number
  heightMm: number
  warnings: string[]
}

const PX_MM = 25.4 / 96
const UNIT_MM: Record<string, number> = { '': PX_MM, px: PX_MM, mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6 }
const SKIP = new Set(['defs', 'clipPath', 'mask', 'symbol', 'pattern', 'marker', 'style', 'title', 'desc', 'metadata', 'linearGradient', 'radialGradient', 'filter', 'script', 'foreignObject'])
const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff', yellow: '#ffff00',
  orange: '#ffa500', purple: '#800080', pink: '#ffc0cb', gray: '#808080', grey: '#808080', brown: '#a52a2a',
  navy: '#000080', lime: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', silver: '#c0c0c0', gold: '#ffd700',
}

/** "10mm" → mm。単位が無い / px は 96dpi。% などは null */
function lengthMm(v: string | null): number | null {
  if (!v) return null
  const m = v.trim().match(/^([\d.+-eE]+)\s*([a-z]*)$/)
  if (!m || !(m[2] in UNIT_MM)) return null
  const n = parseFloat(m[1])
  return Number.isFinite(n) && n > 0 ? n * UNIT_MM[m[2]] : null
}

const num = (el: Element, name: string, def = 0) => {
  const v = parseFloat(el.getAttribute(name) ?? '')
  return Number.isFinite(v) ? v : def
}

// ---- スタイル (属性 < <style> のルール < style 属性 の順に上書き、fill/stroke は親から継承) ----

type Style = Record<string, string>
interface Rule {
  match: (el: Element) => boolean
  decl: Style
}

function parseDecls(text: string): Style {
  const out: Style = {}
  for (const part of text.split(';')) {
    const i = part.indexOf(':')
    if (i > 0) out[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim().replace(/\s*!important$/, '')
  }
  return out
}

/** <style> の単純なセレクタ (.class / #id / tag とその連結) だけを解釈する */
function parseStylesheets(doc: Document): Rule[] {
  const rules: Rule[] = []
  doc.querySelectorAll('style').forEach((st) => {
    const css = (st.textContent ?? '').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const decl = parseDecls(m[2])
      for (const sel of m[1].split(',').map((s) => s.trim()).filter(Boolean)) {
        const sm = sel.match(/^([a-zA-Z]*)((?:[.#][\w-]+)*)$/)
        if (!sm) continue
        const tag = sm[1]
        const classes = [...sm[2].matchAll(/\.([\w-]+)/g)].map((x) => x[1])
        const id = sm[2].match(/#([\w-]+)/)?.[1]
        rules.push({
          decl,
          match: (el) =>
            (!tag || el.tagName === tag) &&
            (!id || el.getAttribute('id') === id) &&
            classes.every((c) => (el.getAttribute('class') ?? '').split(/\s+/).includes(c)),
        })
      }
    }
  })
  return rules
}

const STYLE_PROPS = ['fill', 'stroke', 'stroke-width', 'display', 'visibility', 'opacity', 'color', 'fill-opacity', 'stroke-opacity']
const INHERITED = new Set(['fill', 'stroke', 'stroke-width', 'visibility', 'color', 'fill-opacity', 'stroke-opacity'])

function styleOf(el: Element, parent: Style, rules: Rule[]): Style {
  const s: Style = {}
  for (const k of INHERITED) if (parent[k] !== undefined) s[k] = parent[k]
  for (const k of STYLE_PROPS) {
    const v = el.getAttribute(k)
    if (v !== null) s[k] = v.trim()
  }
  for (const r of rules) if (r.match(el)) Object.assign(s, r.decl)
  const inline = el.getAttribute('style')
  if (inline) Object.assign(s, parseDecls(inline))
  return s
}

function toHex(v: string | undefined, doc: Document, style: Style): string | null {
  if (v === undefined) return null
  const t = v.trim().toLowerCase()
  if (!t || t === 'none' || t === 'transparent') return null
  if (t === 'currentcolor') return toHex(style.color ?? '#000000', doc, {})
  const url = t.match(/^url\(\s*['"]?#([^'")]+)['"]?\s*\)/)
  if (url) {
    // グラデーションは最初の stop の色で代用
    const stop = doc.getElementById(url[1])?.querySelector('stop')
    const c = stop && (parseDecls(stop.getAttribute('style') ?? '')['stop-color'] ?? stop.getAttribute('stop-color'))
    return toHex(c ?? '#808080', doc, style)
  }
  if (t in NAMED) return NAMED[t]
  let m = t.match(/^#([0-9a-f]{3})$/)
  if (m) return '#' + [...m[1]].map((c) => c + c).join('')
  m = t.match(/^#([0-9a-f]{6})/)
  if (m) return '#' + m[1]
  const rgb = t.match(/^rgba?\(\s*([\d.]+%?)[\s,]+([\d.]+%?)[\s,]+([\d.]+%?)/)
  if (rgb) {
    const ch = (x: string) => Math.max(0, Math.min(255, Math.round(x.endsWith('%') ? parseFloat(x) * 2.55 : parseFloat(x))))
    return '#' + [rgb[1], rgb[2], rgb[3]].map((x) => ch(x).toString(16).padStart(2, '0')).join('')
  }
  return '#000000'
}

// ---- 図形 → パスデータ ----

function shapeToD(el: Element): string | null {
  switch (el.tagName) {
    case 'path':
      return el.getAttribute('d')
    case 'rect': {
      const x = num(el, 'x'), y = num(el, 'y'), w = num(el, 'width'), h = num(el, 'height')
      if (w <= 0 || h <= 0) return null
      let rx = num(el, 'rx', -1), ry = num(el, 'ry', -1)
      if (rx < 0) rx = ry < 0 ? 0 : ry
      if (ry < 0) ry = rx
      rx = Math.min(rx, w / 2)
      ry = Math.min(ry, h / 2)
      if (rx <= 0 || ry <= 0) return `M${x} ${y}H${x + w}V${y + h}H${x}Z`
      return `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}` +
        `H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`
    }
    case 'circle':
    case 'ellipse': {
      const cx = num(el, 'cx'), cy = num(el, 'cy')
      const rx = el.tagName === 'circle' ? num(el, 'r') : num(el, 'rx')
      const ry = el.tagName === 'circle' ? rx : num(el, 'ry')
      if (rx <= 0 || ry <= 0) return null
      return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`
    }
    case 'line':
      return `M${num(el, 'x1')} ${num(el, 'y1')}L${num(el, 'x2')} ${num(el, 'y2')}`
    case 'polyline':
    case 'polygon': {
      const p = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number).filter(Number.isFinite)
      if (p.length < 4) return null
      return `M${p.slice(0, 2).join(' ')}L${p.slice(2).join(' ')}${el.tagName === 'polygon' ? 'Z' : ''}`
    }
    default:
      return null
  }
}

/** パスデータ (変換適用済み) → 3 次ベジェのアンカー列 */
export function toSubpaths(d: string, transforms: string[] = []): SvgSubpath[] {
  let p = svgpath(d)
  for (let i = transforms.length - 1; i >= 0; i--) p = p.transform(transforms[i])
  p = p.abs().unarc().unshort()
  const out: SvgSubpath[] = []
  let cur: Anchor[] = []
  let x = 0, y = 0, sx = 0, sy = 0
  const finish = (closed: boolean) => {
    if (cur.length >= 2) {
      const first = cur[0], last = cur[cur.length - 1]
      if (closed && cur.length > 2 && Math.hypot(first.x - last.x, first.y - last.y) < 1e-9) {
        if (last.hin) first.hin = last.hin
        cur.pop()
      }
      out.push({ anchors: cur, closed })
    }
    cur = []
  }
  for (const seg of p.segments) {
    const [cmd, ...a] = seg as [string, ...number[]]
    const prev = cur[cur.length - 1]
    switch (cmd) {
      case 'M':
        finish(false)
        x = sx = a[0]
        y = sy = a[1]
        cur.push({ x, y })
        break
      case 'L':
        x = a[0]
        y = a[1]
        cur.push({ x, y })
        break
      case 'H':
        x = a[0]
        cur.push({ x, y })
        break
      case 'V':
        y = a[0]
        cur.push({ x, y })
        break
      case 'C':
        if (prev) prev.hout = { x: a[0], y: a[1] }
        x = a[4]
        y = a[5]
        cur.push({ x, y, hin: { x: a[2], y: a[3] } })
        break
      case 'Q':
        // 2 次ベジェ → 3 次ベジェ
        if (prev) prev.hout = { x: prev.x + (2 / 3) * (a[0] - prev.x), y: prev.y + (2 / 3) * (a[1] - prev.y) }
        x = a[2]
        y = a[3]
        cur.push({ x, y, hin: { x: x + (2 / 3) * (a[0] - x), y: y + (2 / 3) * (a[1] - y) } })
        break
      case 'Z':
        finish(true)
        x = sx
        y = sy
        break
    }
  }
  finish(false)
  return out
}

/** 変換の拡大率 (線幅の換算用): 単位ベクトルがどれだけ伸びるか */
function transformScale(transforms: string[]): number {
  let p = svgpath('M0 0L1 0M0 0L0 1')
  for (let i = transforms.length - 1; i >= 0; i--) p = p.transform(transforms[i])
  const s = p.abs().segments as unknown as number[][]
  const len = (a: number[], b: number[]) => Math.hypot(b[1] - a[1], b[2] - a[2])
  return Math.sqrt(len(s[0], s[1]) * len(s[2], s[3]))
}

export function parseSvg(text: string): SvgParseResult {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const root = doc.documentElement
  if (doc.querySelector('parsererror') || root.tagName !== 'svg') throw new Error('SVG として読み込めませんでした')
  const warnings = new Set<string>()

  // 文書の大きさと、SVG のユーザー単位 → mm の変換
  const vb = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  const hasVb = vb.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0
  let wMm = lengthMm(root.getAttribute('width'))
  let hMm = lengthMm(root.getAttribute('height'))
  if (hasVb) {
    if (wMm === null && hMm === null) {
      wMm = vb[2] * PX_MM
      hMm = vb[3] * PX_MM
    } else if (wMm === null) wMm = (hMm! * vb[2]) / vb[3]
    else if (hMm === null) hMm = (wMm * vb[3]) / vb[2]
  }
  const s = hasVb ? Math.min(wMm! / vb[2], hMm! / vb[3]) : PX_MM
  const ox = hasVb ? -vb[0] * s + (wMm! - vb[2] * s) / 2 : 0
  const oy = hasVb ? -vb[1] * s + (hMm! - vb[3] * s) / 2 : 0
  const rootTransform = `matrix(${s} 0 0 ${s} ${ox} ${oy})`

  const rules = parseStylesheets(doc)
  const items: SvgItem[] = []
  const walk = (el: Element, parentStyle: Style, transforms: string[]) => {
    if (SKIP.has(el.tagName)) return
    const style = styleOf(el, parentStyle, rules)
    if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity ?? '1') === 0) return
    const tf = el.getAttribute('transform')
    const ts = tf ? [...transforms, tf] : transforms
    if (el.tagName === 'text') warnings.add('文字 (text) は読み込めません。アウトライン化してから保存するか「文字」ツールを使ってください')
    else if (el.tagName === 'image') warnings.add('画像 (image) は読み込めません。下絵として読み込んでください')
    else if (el.tagName === 'use') warnings.add('use (シンボルの参照) は読み込めません。展開してから保存してください')
    const d = shapeToD(el)
    if (d) {
      const fill = el.tagName === 'line' || el.tagName === 'polyline' ? null : toHex(style.fill ?? '#000000', doc, style)
      const stroke = toHex(style.stroke, doc, style)
      if (fill || stroke) {
        const sw = parseFloat(style['stroke-width'] ?? '1')
        items.push({
          subpaths: toSubpaths(d, ts),
          fill,
          stroke,
          strokeWidthMm: (Number.isFinite(sw) ? sw : 1) * transformScale(ts),
        })
      }
    }
    for (const c of Array.from(el.children)) walk(c, style, ts)
  }
  walk(root, {}, [rootTransform])
  if (!items.length) warnings.add('刺繍にできる図形が見つかりませんでした')
  return { items, widthMm: wMm ?? 0, heightMm: hMm ?? 0, warnings: [...warnings] }
}

export type SvgShapeKind = 'fill' | 'running' | 'satin_line'

export interface SvgShape {
  kind: SvgShapeKind
  model: PathModel // mm
  color: string
  satinWidthMm?: number
}

/** 解析結果 → 刺繍の図形 (mm)。塗りは外形 + 穴、線は細ければランニング・太ければサテン */
export function svgToShapes(res: SvgParseResult, satinMinMm = 0.8): SvgShape[] {
  const out: SvgShape[] = []
  for (const it of res.items) {
    if (it.fill) {
      // 塗りでは開いた部分パスも閉じたものとして扱う
      const contours = it.subpaths
        .filter((sp) => sp.anchors.length >= 3 || sp.anchors.some((a) => a.hin || a.hout))
        .map((sp) => makeContour({ closed: true, anchors: sp.anchors }, 0.2))
        .filter((c) => Math.abs(c.area) > 0.01)
      for (const m of groupContours(contours).fills) out.push({ kind: 'fill', model: m, color: it.fill })
    }
    if (it.stroke) {
      for (const sp of it.subpaths) {
        if (sp.anchors.length < 2) continue
        const model: PathModel = { closed: sp.closed && sp.anchors.length >= 3, anchors: sp.anchors }
        const satin = it.strokeWidthMm >= satinMinMm
        out.push({
          kind: satin ? 'satin_line' : 'running',
          model,
          color: it.stroke,
          ...(satin ? { satinWidthMm: Math.min(8, it.strokeWidthMm) } : {}),
        })
      }
    }
  }
  return out
}
