import { useState } from 'react'
import { ChevronDown, ChevronUp, Eye, EyeOff, GripVertical } from 'lucide-react'
import type { ShapeDoc } from '../document'
import { TYPE_LABEL } from '../labels'

interface Props {
  shapes: ShapeDoc[]
  selectedId: string | null
  onSelect: (id: string) => void
  onMove: (from: number, to: number) => void
  onToggleVisible: (id: string) => void
}

/** 縫い順 (上から順に縫う)。ドラッグ or ↑↓ で並べ替え */
export function SewingOrderPanel({ shapes, selectedId, onSelect, onMove, onToggleVisible }: Props) {
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)

  // 色替え回数 = 縫う図形のうち、直前と色が異なる箇所の数
  const sewn = shapes.filter((s) => s.visible)
  const colorChanges = sewn.reduce((n, s, i) => (i > 0 && s.color !== sewn[i - 1].color ? n + 1 : n), 0)

  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-end">
        <span className="text-xs text-slate-500">色替え {colorChanges} 回</span>
      </div>
      {shapes.length === 0 && <p className="text-xs text-slate-500">図形がありません</p>}
      <ol className="space-y-1">
        {shapes.map((s, i) => (
          <li
            key={s.id}
            draggable
            onDragStart={(e) => {
              setDragFrom(i)
              e.dataTransfer.effectAllowed = 'move'
            }}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(i)
            }}
            onDragLeave={() => setDragOver((v) => (v === i ? null : v))}
            onDrop={(e) => {
              e.preventDefault()
              if (dragFrom !== null) onMove(dragFrom, i)
              setDragFrom(null)
              setDragOver(null)
            }}
            onDragEnd={() => {
              setDragFrom(null)
              setDragOver(null)
            }}
            onClick={() => onSelect(s.id)}
            className={[
              'flex cursor-pointer items-center gap-2 rounded border px-2 py-1 text-xs',
              s.id === selectedId ? 'border-blue-500 bg-blue-50' : 'border-slate-200 hover:bg-slate-50',
              dragOver === i && dragFrom !== i ? 'ring-2 ring-blue-300' : '',
              s.visible ? '' : 'opacity-50',
            ].join(' ')}
          >
            <span className="shrink-0 cursor-grab text-slate-400" title="ドラッグで並べ替え"><GripVertical size={14} strokeWidth={1.75} /></span>
            <span className="w-4 text-right tabular-nums text-slate-500">{i + 1}</span>
            <span className="h-3 w-3 shrink-0 rounded-sm border border-slate-300" style={{ background: s.color }} />
            <span className="flex-1 truncate">{TYPE_LABEL[s.type]}</span>
            <button
              className="px-1 text-slate-500 hover:text-slate-900 disabled:opacity-30"
              disabled={i === 0}
              title="先に縫う"
              onClick={(e) => {
                e.stopPropagation()
                onMove(i, i - 1)
              }}
            >
              <ChevronUp size={14} strokeWidth={1.75} />
            </button>
            <button
              className="px-1 text-slate-500 hover:text-slate-900 disabled:opacity-30"
              disabled={i === shapes.length - 1}
              title="後に縫う"
              onClick={(e) => {
                e.stopPropagation()
                onMove(i, i + 1)
              }}
            >
              <ChevronDown size={14} strokeWidth={1.75} />
            </button>
            <button
              className="px-1 text-slate-500 hover:text-slate-900"
              title={s.visible ? '非表示 (縫わない)' : '表示 (縫う)'}
              aria-pressed={s.visible}
              onClick={(e) => {
                e.stopPropagation()
                onToggleVisible(s.id)
              }}
            >
              {s.visible ? <Eye size={14} strokeWidth={1.75} /> : <EyeOff size={14} strokeWidth={1.75} />}
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
