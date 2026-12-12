import { useMemo, useState } from 'react'
import { LayoutGrid, List, Search } from 'lucide-react'
import { nearestThread, type ThreadInfo } from '../threads'

interface Props {
  /** 選択中の図形の糸色 (null = 未選択・混在) */
  color: string | null
  /** 糸色を変えられるか (未選択や読み込み縫いデータでは false) */
  editable: boolean
  threads: ThreadInfo[]
  /** デザインで使っている糸色 (縫い順) */
  used: string[]
  onPick: (hex: string) => void
}

type ListId = 'brother' | 'custom'
const BRAND = 'ブラザー'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** 糸巻きの線アイコン (糸の部分を色で塗る) */
export function SpoolIcon({ color, size = 36 }: { color: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" fill="none" stroke="#334155" strokeWidth={1.5} strokeLinejoin="round" aria-hidden>
      <rect x="11" y="9" width="18" height="22" fill={color} />
      <path d="M7 5 H33 L29 9 H11 Z M7 35 H33 L29 31 H11 Z" fill="#fff" />
    </svg>
  )
}

/** 糸色設定タブ: 糸リスト・現在の糸・一覧 (詳細 / パレット)・使用中の糸 */
export function ThreadPanel({ color, editable, threads, used, onPick }: Props) {
  const [list, setList] = useState<ListId>('brother')
  const [mode, setMode] = useState<'detail' | 'palette'>('detail')
  const [q, setQ] = useState('')
  const near = useMemo(() => (color ? nearestThread(color, threads) : null), [color, threads])
  const exact = !!near && !!color && same(near.hex, color)
  const shown = useMemo(() => {
    const k = q.trim().toLowerCase()
    return k ? threads.filter((t) => t.number.includes(k) || t.name.toLowerCase().includes(k)) : threads
  }, [q, threads])
  const pick = (hex: string) => editable && onPick(hex)

  return (
    <div className="flex min-h-0 flex-col gap-3">
      <label className="flex items-center gap-2 text-xs">
        <span className="w-14 shrink-0 text-slate-600">糸リスト</span>
        <select className="min-w-0 flex-1 rounded border border-slate-300 p-1" value={list} onChange={(e) => setList(e.target.value as ListId)}>
          <option value="brother">ブラザー刺しゅう糸</option>
          <option value="custom">自由な色 (糸番号なし)</option>
        </select>
      </label>

      {/* 現在の糸 */}
      <div className="flex items-center gap-3">
        <SpoolIcon color={color ?? '#ffffff'} />
        <div className="min-w-0 text-xs leading-5">
          {!color ? (
            <p className="text-slate-500">{editable ? '図形を選択してください' : '糸色を変えられない図形です'}</p>
          ) : exact && near ? (
            <>
              <p className="font-medium tabular-nums">{near.number}</p>
              <p>{BRAND}</p>
              <p className="truncate">{near.name}</p>
            </>
          ) : (
            <>
              <p className="font-medium tabular-nums">{color}</p>
              <p className="text-amber-700">ブラザー糸に無い色{near ? ` (近い糸 ${near.number} ${near.name})` : ''}</p>
              {near && editable && (
                <button className="mt-0.5 rounded border border-slate-300 px-1.5 hover:bg-slate-100" onClick={() => pick(near.hex)}>{near.number} に合わせる</button>
              )}
            </>
          )}
        </div>
      </div>

      {list === 'custom' ? (
        <label className="flex items-center gap-2 text-xs">
          色を選ぶ
          <input type="color" disabled={!editable} value={color ?? '#000000'} onChange={(e) => pick(e.target.value)} />
        </label>
      ) : !threads.length ? (
        <p className="text-xs text-slate-500">糸番号一覧を取得できません (API 未接続)</p>
      ) : (
        <>
          <div className="flex items-center gap-1">
            <div className="relative min-w-0 flex-1">
              <Search size={13} className="absolute left-1.5 top-1.5 text-slate-400" />
              <input value={q} placeholder="番号・色名で検索" className="w-full rounded border border-slate-300 py-0.5 pl-6 pr-1 text-xs" onChange={(e) => setQ(e.target.value)} />
            </div>
            <button className={`rounded p-1 ${mode === 'detail' ? 'bg-blue-100 text-blue-700' : 'text-slate-500 hover:bg-slate-100'}`} title="詳細表示" aria-pressed={mode === 'detail'} onClick={() => setMode('detail')}>
              <List size={15} strokeWidth={1.75} />
            </button>
            <button className={`rounded p-1 ${mode === 'palette' ? 'bg-blue-100 text-blue-700' : 'text-slate-500 hover:bg-slate-100'}`} title="パレット表示" aria-pressed={mode === 'palette'} onClick={() => setMode('palette')}>
              <LayoutGrid size={15} strokeWidth={1.75} />
            </button>
          </div>
          <div className={`h-72 overflow-y-auto rounded border border-slate-300 ${editable ? '' : 'opacity-60'}`}>
            {mode === 'detail' ? (
              <table className="w-full table-fixed text-xs">
                <thead className="sticky top-0 bg-slate-100 text-left text-slate-600">
                  <tr>
                    <th className="w-8 px-1 py-0.5 text-right font-normal">#</th>
                    <th className="w-12 px-1 font-normal">色</th>
                    <th className="w-12 px-1 font-normal">糸番号</th>
                    <th className="w-16 px-1 font-normal">ブランド</th>
                    <th className="px-1 font-normal">糸色名</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((t, i) => {
                    const on = !!color && same(t.hex, color)
                    return (
                      <tr key={t.pec_index} onClick={() => pick(t.hex)}
                        className={`${editable ? 'cursor-pointer' : ''} ${on ? 'bg-blue-100' : 'hover:bg-slate-50'}`}>
                        <td className="px-1 text-right tabular-nums text-slate-500">{i + 1}</td>
                        <td className="px-1 py-0.5"><span className="block h-3.5 w-full border border-slate-300" style={{ background: t.hex }} /></td>
                        <td className="px-1 tabular-nums">{t.number}</td>
                        <td className="px-1">{BRAND}</td>
                        <td className="truncate px-1" title={t.name}>{t.name}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            ) : (
              <div className="grid grid-cols-8 gap-1.5 p-2">
                {shown.map((t) => (
                  <button key={t.pec_index} title={`${t.number} ${t.name}`} disabled={!editable} onClick={() => pick(t.hex)}
                    className={`aspect-square border ${color && same(t.hex, color) ? 'border-blue-600 ring-2 ring-blue-300' : 'border-slate-400'}`}
                    style={{ background: t.hex }} />
                ))}
              </div>
            )}
            {!shown.length && <p className="p-2 text-xs text-slate-500">該当なし</p>}
          </div>
        </>
      )}

      {/* デザインで使用中の糸 */}
      <div className="space-y-1">
        <p className="text-xs text-slate-600">デザインで使用中の糸 ({used.length})</p>
        <div className="flex min-h-9 flex-wrap gap-1.5 rounded border border-slate-300 p-1.5">
          {used.map((c) => {
            const t = threads.find((x) => same(x.hex, c))
            return (
              <button key={c} title={t ? `${t.number} ${t.name}` : c} disabled={!editable} onClick={() => pick(c)}
                className={`h-6 w-6 border ${color && same(c, color) ? 'border-red-600 ring-1 ring-red-400' : 'border-slate-400'}`} style={{ background: c }} />
            )
          })}
          {!used.length && <span className="text-xs text-slate-400">なし</span>}
        </div>
      </div>
    </div>
  )
}
