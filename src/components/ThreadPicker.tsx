import { useMemo, useState } from 'react'
import { nearestThread, threadLabel, type ThreadInfo } from '../threads'

interface Props {
  color: string
  threads: ThreadInfo[]
  onPick: (hex: string) => void
}

/** ブラザー刺しゅう糸の色番号から糸色を選ぶ */
export function ThreadPicker({ color, threads, onPick }: Props) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const near = useMemo(() => nearestThread(color, threads), [color, threads])
  const exact = near && near.hex.toLowerCase() === color.toLowerCase()
  const shown = useMemo(() => {
    const k = q.trim().toLowerCase()
    return k ? threads.filter((t) => t.number.includes(k) || t.name.toLowerCase().includes(k)) : threads
  }, [q, threads])

  if (!threads.length) return <p className="text-xs text-slate-500">糸番号一覧を取得できません (API 未接続)</p>

  return (
    <div className="space-y-1 text-xs">
      <div className="flex items-center gap-2">
        <span className={exact ? 'text-slate-700' : 'text-amber-700'}>
          {near ? (exact ? `ブラザー糸 ${threadLabel(near)}` : `近い糸: ${threadLabel(near)}`) : ''}
        </span>
        <button className="ml-auto rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-100" onClick={() => setOpen((v) => !v)}>
          {open ? '閉じる' : '糸番号から選ぶ'}
        </button>
      </div>
      {near && !exact && (
        <button className="rounded border border-slate-300 px-2 py-0.5 hover:bg-slate-100" onClick={() => onPick(near.hex)}>
          {threadLabel(near)} に合わせる
        </button>
      )}
      {open && (
        <div className="space-y-1 rounded border border-slate-200 p-2">
          <input value={q} placeholder="番号・色名で検索 (例: 800, red)" className="w-full rounded border p-1" onChange={(e) => setQ(e.target.value)} />
          <div className="grid max-h-56 grid-cols-2 gap-1 overflow-y-auto">
            {shown.map((t) => (
              <button
                key={t.pec_index}
                title={threadLabel(t)}
                className={`flex items-center gap-1 rounded border px-1 py-0.5 text-left hover:bg-slate-50 ${t.hex.toLowerCase() === color.toLowerCase() ? 'border-blue-600' : 'border-slate-200'}`}
                onClick={() => onPick(t.hex)}
              >
                <span className="h-4 w-4 shrink-0 rounded-sm border border-slate-300" style={{ background: t.hex }} />
                <span className="tabular-nums">{t.number}</span>
                <span className="truncate text-slate-600">{t.name}</span>
              </button>
            ))}
            {!shown.length && <p className="col-span-2 text-slate-500">該当なし</p>}
          </div>
        </div>
      )}
    </div>
  )
}
