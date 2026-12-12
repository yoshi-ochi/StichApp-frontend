// リボン UI の部品 (線アイコン基調)
import { useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react'
import { ChevronDown, X } from 'lucide-react'

export type IconType = ComponentType<{ size?: number | string; strokeWidth?: number | string; className?: string }>

/** 0..100 の SVG パスを線アイコンとして描く */
export function PresetIcon({ d, size = 20, className }: { d: string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="-8 -8 116 116" fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round" className={className}>
      <path d={d} strokeWidth={1.75} vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** パスからアイコン部品を作る (lucide に無い形用) */
export function pathIcon(d: string): IconType {
  return function PathIcon({ size = 20, className }) {
    return <PresetIcon d={d} size={Number(size)} className={className} />
  }
}

export function Divider() {
  return <span className="mx-1 h-5 border-l border-slate-300" />
}

export function RibbonGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex shrink-0 flex-col border-r border-slate-200 px-1.5 pt-1.5">
      <div className="flex h-16 items-center gap-1">{children}</div>
      <div className="py-0.5 text-center text-[11px] text-slate-500">{label}</div>
    </div>
  )
}

const toggleCls = (active?: boolean) => (active ? 'bg-blue-50 text-blue-700 ring-1 ring-blue-300' : 'text-slate-700 hover:bg-slate-100')

export function BigBtn({ icon: Icon, label, active, disabled, onClick }: { icon: IconType; label: string; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button aria-pressed={active} disabled={disabled} onClick={onClick} title={label}
      className={`flex h-full min-w-14 flex-col items-center justify-center gap-1 whitespace-nowrap rounded-md px-2 text-xs disabled:opacity-35 ${toggleCls(active)}`}>
      <Icon size={24} strokeWidth={1.5} />
      {label}
    </button>
  )
}

/** ドロップダウンメニュー付きの大ボタン (上 = 実行 / 下の ▾ = メニュー) */
export function SplitBigBtn({ icon: Icon, label, active, onClick, menu, menuWidth = 260 }: {
  icon: IconType
  label: string
  active?: boolean
  onClick: () => void
  menu: (close: () => void) => ReactNode
  menuWidth?: number
}) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const anchor = useRef<HTMLDivElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const close = () => setPos(null)
  useEffect(() => {
    if (!pos) return
    const onDown = (e: MouseEvent) => {
      if (!pop.current?.contains(e.target as Node) && !anchor.current?.contains(e.target as Node)) setPos(null)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPos(null)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [pos])
  return (
    <div ref={anchor} className={`flex h-full min-w-14 flex-col overflow-hidden rounded-md text-xs ${toggleCls(active || !!pos)}`}>
      <button className="flex flex-1 flex-col items-center justify-center gap-0.5 px-2 hover:bg-black/5" onClick={onClick} title={label}>
        <Icon size={24} strokeWidth={1.5} />
        <span className="whitespace-nowrap">{label}</span>
      </button>
      <button className="flex h-4 items-center justify-center hover:bg-black/5" aria-haspopup="menu" aria-expanded={!!pos} aria-label={`${label}のメニュー`}
        onClick={() => {
          if (pos) return close()
          const r = anchor.current!.getBoundingClientRect()
          setPos({ left: Math.min(r.left, window.innerWidth - menuWidth - 8), top: r.bottom + 2 })
        }}>
        <ChevronDown size={12} />
      </button>
      {pos && (
        <div ref={pop} role="menu" style={{ left: pos.left, top: pos.top, width: menuWidth }}
          className="fixed z-40 max-h-[80vh] overflow-y-auto rounded-md border border-slate-300 bg-white py-1 text-slate-700">
          {menu(close)}
        </div>
      )}
    </div>
  )
}

export function MenuSection({ title, cols = 4, children }: { title?: string; cols?: number; children: ReactNode }) {
  return (
    <div className="pb-1">
      {title && <div className="mb-1 border-y border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">{title}</div>}
      <div className="grid gap-0.5 px-1" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>{children}</div>
    </div>
  )
}

/** メニューのタイル (アイコン + 名前) */
export function MenuItem({ icon, label, active, disabled, hint, onClick }: { icon: ReactNode; label: string; active?: boolean; disabled?: boolean; hint?: string; onClick: () => void }) {
  return (
    <button role="menuitem" title={hint ?? label} disabled={disabled} onClick={onClick}
      className={`flex flex-col items-center gap-0.5 rounded px-1 py-1 text-[11px] leading-tight disabled:opacity-35 ${toggleCls(active)}`}>
      {icon}
      <span className="w-full truncate text-center">{label}</span>
    </button>
  )
}

export function SmallBtn({ icon: Icon, label, active, disabled, onClick }: { icon: IconType; label: string; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button aria-pressed={active} disabled={disabled} onClick={onClick} title={label}
      className={`flex h-5 items-center gap-1 whitespace-nowrap rounded px-1.5 text-xs disabled:opacity-35 ${toggleCls(active)}`}>
      <Icon size={14} strokeWidth={1.75} />
      {label}
    </button>
  )
}

export function CheckItem({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex h-5 cursor-pointer items-center gap-1.5 whitespace-nowrap px-1 text-xs">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

export function IconBtn({ icon: Icon, label, shortcut, active, disabled, onClick }: { icon: IconType; label: string; shortcut?: string; active?: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button className={`flex h-7 w-7 shrink-0 items-center justify-center rounded disabled:opacity-30 disabled:hover:bg-transparent ${active ? 'bg-blue-100 text-blue-700' : 'text-slate-600 hover:bg-slate-200'}`}
      title={shortcut ? `${label} (${shortcut})` : label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick}>
      <Icon size={16} strokeWidth={1.75} />
    </button>
  )
}

export function TabBtn({ icon: Icon, label, active, onClick, onClose }: { icon: IconType; label: string; active: boolean; onClick: () => void; onClose?: () => void }) {
  return (
    <div role="tab" aria-selected={active}
      className={`flex shrink-0 items-center gap-1 rounded-t border border-b-0 px-2 py-1 text-xs ${active ? 'border-slate-300 bg-white font-medium text-blue-700' : 'border-transparent text-slate-600 hover:bg-slate-200'}`}>
      <button className="flex items-center gap-1" onClick={onClick}>
        <Icon size={14} strokeWidth={1.75} />
        {label}
      </button>
      {onClose && (
        <button className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700" onClick={onClose} aria-label={`${label}を閉じる`} title="閉じる">
          <X size={12} />
        </button>
      )}
    </div>
  )
}

export function PanelHeader({ icon: Icon, title, onClose }: { icon: IconType; title: string; onClose?: () => void }) {
  return (
    <div className="flex h-8 shrink-0 items-center gap-1.5 border-b bg-slate-100 px-3 text-xs font-medium">
      <Icon size={14} strokeWidth={1.75} />
      <span className="flex-1">{title}</span>
      {onClose && (
        <button className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700" onClick={onClose} aria-label={`${title}を閉じる`} title="閉じる">
          <X size={13} />
        </button>
      )}
    </div>
  )
}
