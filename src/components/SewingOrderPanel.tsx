import { useState, type DragEvent } from 'react'
import { ChevronDown, ChevronRight, Eye, EyeOff, Folder, Group as GroupIcon, Menu, Type, Ungroup } from 'lucide-react'
import { isFilled, type DesignDoc, type ShapeDoc } from '../document'
import { modelBounds, toSvgPath } from '../canvas/pathModel'
import { blocks, groupLabel, type DropTarget } from '../groups'
import { TYPE_LABEL } from '../labels'

interface Props {
  shapes: DesignDoc
  selectedIds: string[]
  onSelect: (ids: string[]) => void
  /** ids を target へ移動。keepGroup = グループごと動かす */
  onDrop: (ids: string[], target: DropTarget, keepGroup: boolean) => void
  onToggleVisible: (ids: string[]) => void
  onGroup: () => void
  onUngroup: () => void
}

/** 図形のサムネイル (複数ならまとめて 1 枚に) */
function Thumb({ shapes, size }: { shapes: ShapeDoc[]; size: number }) {
  const bs = shapes.filter((s) => s.model.anchors.length).map((s) => modelBounds(s.model))
  if (!bs.length) return <span style={{ width: size, height: size }} className="shrink-0" />
  const x0 = Math.min(...bs.map((b) => b.x0)), y0 = Math.min(...bs.map((b) => b.y0))
  const x1 = Math.max(...bs.map((b) => b.x1)), y1 = Math.max(...bs.map((b) => b.y1))
  const w = Math.max(x1 - x0, 1), h = Math.max(y1 - y0, 1)
  const pad = Math.max(w, h) * 0.08
  const side = Math.max(w, h) + pad * 2
  const sw = side / size * 1.5
  return (
    <svg width={size} height={size} className="shrink-0 rounded-sm border border-slate-200 bg-white"
      viewBox={`${x0 - pad - (side - w - pad * 2) / 2} ${y0 - pad - (side - h - pad * 2) / 2} ${side} ${side}`} aria-hidden>
      {shapes.map((s) => (
        <path key={s.id} d={toSvgPath(s.model)} fillRule="evenodd" vectorEffect="non-scaling-stroke"
          fill={isFilled(s) ? s.color : 'none'} stroke={isFilled(s) ? 'none' : s.color} strokeWidth={isFilled(s) ? 0 : Math.max(sw, 1)} />
      ))}
    </svg>
  )
}

interface Drag {
  ids: string[]
  /** グループ見出しをつかんでいる */
  whole: boolean
}

/** 縫い順 (上から順に縫う)。三本線アイコンをドラッグして並べ替え・グループへの出し入れ */
export function SewingOrderPanel({ shapes, selectedIds, onSelect, onDrop, onToggleVisible, onGroup, onUngroup }: Props) {
  const [drag, setDrag] = useState<Drag | null>(null)
  // ドロップ先の表示: 行キー + 上下
  const [over, setOver] = useState<{ key: string; target: DropTarget; edge: 'top' | 'bottom'; indent: boolean } | null>(null)
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())

  const sewn = shapes.filter((s) => s.visible)
  const colorChanges = sewn.reduce((n, s, i) => (i > 0 && s.color !== sewn[i - 1].color ? n + 1 : n), 0)
  const list = blocks(shapes)
  const sel = new Set(selectedIds)
  const canUngroup = shapes.some((s) => sel.has(s.id) && s.group)

  // 次のブロックの先頭図形 (無ければ末尾 = null)
  const nextFirst = (bi: number) => {
    const b = list[bi + 1]
    return b ? (b.kind === 'shape' ? b.shape.id : b.shapes[0].id) : null
  }

  const startDrag = (e: DragEvent<HTMLElement>, d: Drag) => {
    setDrag(d)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', d.ids.join(','))
    const row = (e.currentTarget as HTMLElement).closest('li')
    if (row) e.dataTransfer.setDragImage(row, 8, 8)
  }
  const endDrag = () => {
    setDrag(null)
    setOver(null)
  }

  /** 行の上半分 / 下半分で挿入先を決める */
  const dragOver = (e: DragEvent<HTMLElement>, key: string, top: DropTarget, bottom: DropTarget, indentTop: boolean, indentBottom: boolean) => {
    if (!drag) return
    e.preventDefault()
    const r = e.currentTarget.getBoundingClientRect()
    const upper = e.clientY < r.top + r.height / 2
    let target = upper ? top : bottom
    // グループ見出しはグループの中へは入れない
    if (drag.whole && target.group) target = { beforeId: target.beforeId, group: null }
    setOver({ key, target, edge: upper ? 'top' : 'bottom', indent: upper ? indentTop : indentBottom })
  }
  const drop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    if (drag && over) onDrop(drag.ids, over.target, drag.whole)
    endDrag()
  }

  const marker = (key: string) =>
    over?.key === key ? (
      <span className={`pointer-events-none absolute right-0 h-0.5 bg-blue-500 ${over.indent ? 'left-6' : 'left-0'} ${over.edge === 'top' ? '-top-px' : '-bottom-px'}`} />
    ) : null

  const handle = (d: Drag, label: string) => (
    <span draggable onDragStart={(e) => startDrag(e, d)} onDragEnd={endDrag} onClick={(e) => e.stopPropagation()}
      className="shrink-0 cursor-grab text-slate-400 hover:text-slate-700 active:cursor-grabbing" title={`ドラッグで${label}を移動`}>
      <Menu size={14} strokeWidth={1.75} />
    </span>
  )

  const eye = (ids: string[], visible: boolean) => (
    <button className="shrink-0 px-1 text-slate-400 hover:text-slate-800" title={visible ? '非表示 (縫わない)' : '表示 (縫う)'} aria-pressed={visible}
      onClick={(e) => {
        e.stopPropagation()
        onToggleVisible(ids)
      }}>
      {visible ? <Eye size={14} strokeWidth={1.75} /> : <EyeOff size={14} strokeWidth={1.75} />}
    </button>
  )

  const shapeRow = (s: ShapeDoc, index: number, key: string, top: DropTarget, bottom: DropTarget, inGroup: boolean, indentBottom: boolean) => (
    <li key={key} className="relative"
      onDragOver={(e) => dragOver(e, key, top, bottom, inGroup, indentBottom)} onDrop={drop}>
      <div onClick={() => onSelect([s.id])}
        className={[
          'flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 text-xs',
          inGroup ? 'ml-5' : '',
          sel.has(s.id) ? 'bg-blue-50 ring-1 ring-blue-400' : 'hover:bg-slate-100',
          drag?.ids.includes(s.id) ? 'opacity-40' : s.visible ? '' : 'opacity-50',
        ].join(' ')}>
        {handle({ ids: [s.id], whole: false }, '図形')}
        <span className="w-5 text-right tabular-nums text-slate-500">{index + 1}</span>
        <Thumb shapes={[s]} size={30} />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{TYPE_LABEL[s.type]}</span>
          <span className="flex items-center gap-1 text-[10px] text-slate-500">
            <span className="h-2.5 w-2.5 shrink-0 border border-slate-300" style={{ background: s.color }} />{s.color}
          </span>
        </span>
        {eye([s.id], s.visible)}
      </div>
      {marker(key)}
    </li>
  )

  return (
    <section className="space-y-2">
      <div className="flex items-center gap-1">
        <button className="flex items-center gap-1 rounded border border-slate-300 px-1.5 py-0.5 text-xs hover:bg-slate-100 disabled:opacity-40"
          disabled={selectedIds.length < 2} onClick={onGroup} title="選択中の図形をグループにする (Ctrl+G)">
          <GroupIcon size={13} strokeWidth={1.75} />グループ化
        </button>
        <button className="flex items-center gap-1 rounded border border-slate-300 px-1.5 py-0.5 text-xs hover:bg-slate-100 disabled:opacity-40"
          disabled={!canUngroup} onClick={onUngroup} title="グループを解除 (Ctrl+Shift+G)">
          <Ungroup size={13} strokeWidth={1.75} />解除
        </button>
        <span className="ml-auto text-xs text-slate-500">色替え {colorChanges} 回</span>
      </div>
      {shapes.length === 0 && <p className="text-xs text-slate-500">図形がありません</p>}
      <ol className="space-y-0.5" onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null)
      }}>
        {list.map((b, bi) => {
          if (b.kind === 'shape') {
            return shapeRow(b.shape, b.index, b.shape.id, { beforeId: b.shape.id, group: null }, { beforeId: nextFirst(bi), group: null }, false, false)
          }
          const ids = b.shapes.map((s) => s.id)
          const open = !collapsed.has(b.id)
          const allSel = ids.every((id) => sel.has(id))
          const visible = b.shapes.some((s) => s.visible)
          const isText = b.shapes.every((s) => s.text)
          const key = `g:${b.id}`
          return (
            <li key={key}>
              <div className="relative"
                onDragOver={(e) => dragOver(e, key, { beforeId: ids[0], group: null },
                  open ? { beforeId: ids[0], group: b.id } : { beforeId: nextFirst(bi), group: null }, false, open)}
                onDrop={drop}>
                <div onClick={() => onSelect(ids)}
                  className={[
                    'flex cursor-pointer items-center gap-1.5 rounded px-1.5 py-1 text-xs',
                    allSel ? 'bg-blue-50 ring-1 ring-blue-400' : 'hover:bg-slate-100',
                    drag?.whole && drag.ids[0] === ids[0] ? 'opacity-40' : visible ? '' : 'opacity-50',
                  ].join(' ')}>
                  {handle({ ids, whole: true }, 'グループ')}
                  <button className="shrink-0 text-slate-500" aria-label={open ? '折りたたむ' : '展開'}
                    onClick={(e) => {
                      e.stopPropagation()
                      setCollapsed((c) => {
                        const n = new Set(c)
                        if (n.has(b.id)) n.delete(b.id)
                        else n.add(b.id)
                        return n
                      })
                    }}>
                    {open ? <ChevronDown size={14} strokeWidth={1.75} /> : <ChevronRight size={14} strokeWidth={1.75} />}
                  </button>
                  <Thumb shapes={b.shapes} size={30} />
                  {isText ? <Type size={14} strokeWidth={1.75} className="shrink-0 text-slate-500" /> : <Folder size={14} strokeWidth={1.75} className="shrink-0 text-slate-500" />}
                  <span className="min-w-0 flex-1 truncate font-medium">{groupLabel(shapes, b.id)}</span>
                  <span className="shrink-0 tabular-nums text-slate-400">{b.start + 1}–{b.start + ids.length}</span>
                  {eye(ids, visible)}
                </div>
                {marker(key)}
              </div>
              {open && (
                <ol className="mt-0.5 space-y-0.5">
                  {b.shapes.map((s, i) => {
                    const next = b.shapes[i + 1]
                    return shapeRow(s, b.start + i, s.id, { beforeId: s.id, group: b.id },
                      next ? { beforeId: next.id, group: b.id } : { beforeId: nextFirst(bi), group: b.id }, true, true)
                  })}
                </ol>
              )}
            </li>
          )
        })}
        {/* 末尾へのドロップ先 (最後のグループの後ろへ出すため) */}
        {list.length > 0 && (
          <li className="relative h-4" aria-hidden
            onDragOver={(e) => dragOver(e, 'end', { beforeId: null, group: null }, { beforeId: null, group: null }, false, false)} onDrop={drop}>
            {over?.key === 'end' && <span className="pointer-events-none absolute left-0 right-0 top-0 h-0.5 bg-blue-500" />}
          </li>
        )}
      </ol>
      {list.length > 0 && <p className="text-[11px] text-slate-400">三本線をドラッグして縫い順を変更。グループの中へ落とすとグループに入ります。</p>}
    </section>
  )
}
