// 図形のグループ。グループは縫い順の中で連続した並びとして持つ (ShapeDoc.group)。
import type { DesignDoc, ShapeDoc } from './document'

export const newGroupId = () => `grp_${crypto.randomUUID().slice(0, 8)}`

/** 縫い順パネルの 1 行 (単独の図形 or グループ) */
export type Block =
  | { kind: 'shape'; shape: ShapeDoc; index: number }
  | { kind: 'group'; id: string; shapes: ShapeDoc[]; start: number }

/**
 * グループの整合を取る:
 * - 同じグループの図形を最初の出現位置にまとめる (連続させる)
 * - 1 個しか残っていないグループは解除する (文字は 1 文字でもグループのまま)
 */
export function normalizeGroups(doc: DesignDoc): DesignDoc {
  const count = new Map<string, number>()
  for (const s of doc) if (s.group) count.set(s.group, (count.get(s.group) ?? 0) + 1)
  const keep = (s: ShapeDoc) => !!s.group && ((count.get(s.group) ?? 0) > 1 || !!s.text)
  const out: ShapeDoc[] = []
  const placed = new Set<string>()
  let changed = false
  for (const s of doc) {
    const t = s.group && !keep(s) ? ((changed = true), { ...s, group: undefined }) : s
    if (!t.group) {
      out.push(t)
      continue
    }
    if (placed.has(t.group)) continue
    placed.add(t.group)
    const members = doc.filter((x) => x.group === t.group)
    out.push(...members)
  }
  if (!changed && out.every((s, i) => s === doc[i])) return doc
  return out
}

export function blocks(doc: DesignDoc): Block[] {
  const out: Block[] = []
  doc.forEach((s, i) => {
    const last = out[out.length - 1]
    if (s.group && last?.kind === 'group' && last.id === s.group) last.shapes.push(s)
    else if (s.group) out.push({ kind: 'group', id: s.group, shapes: [s], start: i })
    else out.push({ kind: 'shape', shape: s, index: i })
  })
  return out
}

/** 同じグループの図形 id (グループ外なら自分だけ) を足した集合 */
export function expandToGroups(doc: DesignDoc, ids: string[]): string[] {
  const groups = new Set(doc.filter((s) => ids.includes(s.id) && s.group).map((s) => s.group!))
  return doc.filter((s) => ids.includes(s.id) || (s.group && groups.has(s.group))).map((s) => s.id)
}

/** 挿入先: beforeId の直前 (null = 末尾 / グループの末尾)。group = 挿入後に属するグループ */
export interface DropTarget {
  beforeId: string | null
  group: string | null
}

/** ids の図形を取り出して target に差し込む (グループへの出し入れを兼ねる) */
export function dropShapes(doc: DesignDoc, ids: string[], target: DropTarget, keepGroup = false): DesignDoc {
  const moving = doc.filter((s) => ids.includes(s.id))
  if (!moving.length) return doc
  const rest = doc.filter((s) => !ids.includes(s.id))
  // 挿入位置: beforeId が動かす側に含まれていれば、元の並びで次の (動かない) 図形の前
  let before = target.beforeId
  if (before && ids.includes(before)) {
    const from = doc.findIndex((s) => s.id === before)
    before = doc.slice(from).find((s) => !ids.includes(s.id))?.id ?? null
  }
  let at = before ? rest.findIndex((s) => s.id === before) : -1
  if (at < 0) {
    // グループ末尾: そのグループの最後の図形の後ろ。それも無ければ全体の末尾
    const lastIdx = target.group ? rest.map((s) => s.group).lastIndexOf(target.group) : -1
    at = lastIdx >= 0 ? lastIdx + 1 : rest.length
  }
  const moved = moving.map((s) => (keepGroup ? s : { ...s, group: target.group ?? undefined }))
  return normalizeGroups([...rest.slice(0, at), ...moved, ...rest.slice(at)])
}

/** ids をまとめて 1 つの新しいグループにする (最初の図形の位置に集める) */
export function groupShapes(doc: DesignDoc, ids: string[], id = newGroupId()): DesignDoc {
  if (ids.length < 2) return doc
  const first = doc.find((s) => ids.includes(s.id))!
  const next = doc.map((s) => (ids.includes(s.id) ? { ...s, group: id } : s))
  // 最初の図形の位置へ集める
  const members = next.filter((s) => s.group === id)
  const rest = next.filter((s) => s.group !== id)
  const at = doc.slice(0, doc.indexOf(first)).filter((s) => !ids.includes(s.id)).length
  return normalizeGroups([...rest.slice(0, at), ...members, ...rest.slice(at)])
}

/** ids が属するグループを解除する */
export function ungroupShapes(doc: DesignDoc, ids: string[]): DesignDoc {
  const groups = new Set(doc.filter((s) => ids.includes(s.id) && s.group).map((s) => s.group!))
  if (!groups.size) return doc
  return doc.map((s) => (s.group && groups.has(s.group) ? { ...s, group: undefined } : s))
}

/** パネル表示用のグループ名 */
export function groupLabel(doc: DesignDoc, id: string): string {
  const members = doc.filter((s) => s.group === id)
  const text = members.find((s) => s.text)?.text
  if (text && members.every((s) => s.text?.group === text.group)) {
    return `文字「${text.source.text.split('\n').join(' ').slice(0, 10)}」`
  }
  const order = [...new Set(doc.filter((s) => s.group && !s.text).map((s) => s.group!))]
  return `グループ ${order.indexOf(id) + 1}`
}
