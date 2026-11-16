import { useState } from 'react'
import type { PhotoOptions } from '../types/embroidery'

interface Props {
  hasReference: boolean
  onCreate: (mode: PhotoOptions['mode'], colors: number) => void
}

/** 2.4 フォトステッチ: 下絵の範囲にフォトステッチの枠を作る (詳細設定はステッチ属性で) */
export function PhotoStitchPanel({ hasReference, onCreate }: Props) {
  const [mode, setMode] = useState<PhotoOptions['mode']>('mono')
  const [colors, setColors] = useState(4)
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">フォトステッチ</h2>
      <div className="grid grid-cols-2 gap-2 text-xs">
        <label>
          モード
          <select value={mode} className="mt-1 w-full rounded border p-1" onChange={(e) => setMode(e.target.value as PhotoOptions['mode'])}>
            <option value="mono">単色 (濃淡)</option>
            <option value="color">カラー (多色)</option>
          </select>
        </label>
        {mode === 'color' && (
          <label>
            糸の色数
            <input type="number" min={2} max={8} value={colors} className="mt-1 w-full rounded border p-1"
              onChange={(e) => setColors(Math.min(8, Math.max(2, Number(e.target.value) || 2)))} />
          </label>
        )}
      </div>
      <button
        className="w-full rounded border border-blue-600 bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-40"
        disabled={!hasReference}
        onClick={() => onCreate(mode, colors)}
      >
        下絵からフォトステッチを作成
      </button>
      <p className="text-xs text-slate-500">下絵と同じ位置に枠ができます。枠を移動・拡大・回転すると縫う範囲も追従します。</p>
    </section>
  )
}
