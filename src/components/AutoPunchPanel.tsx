import { useState } from 'react'
import type { AutoPunchOptions } from '../types/embroidery'

interface Props {
  hasReference: boolean
  busy: boolean
  error: string | null
  lastCount: number | null
  onRun: (opt: AutoPunchOptions, snapToThreads: boolean) => void
}

/** 2.4 オートパンチ: 下絵を減色して色ごとの領域を図形化する */
export function AutoPunchPanel({ hasReference, busy, error, lastCount, onRun }: Props) {
  const [opt, setOpt] = useState<AutoPunchOptions>({
    colors: 6,
    min_area_mm2: 4,
    simplify_mm: 0.3,
    drop_background: true,
    outline: false,
    outline_width_mm: 1.2,
    outline_color: 'same',
  })
  const [snap, setSnap] = useState(true)
  const set = <K extends keyof AutoPunchOptions>(k: K, v: AutoPunchOptions[K]) => setOpt((o) => ({ ...o, [k]: v }))

  return (
    <section className="space-y-2">
      <h2 className="font-semibold">オートパンチ</h2>
      <label className="block text-xs">
        色数 {opt.colors}
        <input type="range" min={2} max={12} value={opt.colors} className="w-full" onChange={(e) => set('colors', Number(e.target.value))} />
      </label>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label>
          最小面積 (mm²)
          <input type="number" min={0} step={1} value={opt.min_area_mm2} className="mt-1 w-full rounded border p-1"
            onChange={(e) => set('min_area_mm2', Number(e.target.value))} />
        </label>
        <label>
          簡略化 (mm)
          <input type="number" min={0.05} step={0.05} value={opt.simplify_mm} className="mt-1 w-full rounded border p-1"
            onChange={(e) => set('simplify_mm', Number(e.target.value))} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={opt.drop_background} onChange={(e) => set('drop_background', e.target.checked)} />
        背景色を除外
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} />
        色をブラザー糸に合わせる
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={opt.outline} onChange={(e) => set('outline', e.target.checked)} />
        外周をサテンで縁取り
      </label>
      {opt.outline && (
        <div className="grid grid-cols-2 gap-2 pl-5 text-xs">
          <label>
            幅 (mm)
            <input type="number" min={0.3} step={0.1} value={opt.outline_width_mm} className="mt-1 w-full rounded border p-1"
              onChange={(e) => set('outline_width_mm', Number(e.target.value))} />
          </label>
          <label>
            色
            <select value={opt.outline_color} className="mt-1 w-full rounded border p-1"
              onChange={(e) => set('outline_color', e.target.value as AutoPunchOptions['outline_color'])}>
              <option value="same">領域と同色</option>
              <option value="dark">最も暗い色</option>
            </select>
          </label>
        </div>
      )}
      <button
        className="w-full rounded border border-blue-600 bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-40"
        disabled={!hasReference || busy}
        onClick={() => onRun(opt, snap)}
      >
        {busy ? '解析中…' : '下絵から図形を生成'}
      </button>
      {!hasReference && <p className="text-xs text-slate-500">先に下絵 (PNG / JPEG) を読み込んでください</p>}
      {lastCount !== null && !error && <p className="text-xs text-slate-600">{lastCount} 個の図形を追加しました (Ctrl+Z で取消)</p>}
      {error && <p className="break-all text-xs text-red-600">{error}</p>}
    </section>
  )
}
