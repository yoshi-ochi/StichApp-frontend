import { useState } from 'react'
import type { CutlineResponse } from '../types/embroidery'

export interface CutOptions {
  margin_mm: number
  mode: 'contour' | 'hull'
}

export interface BorderOptions {
  width_mm: number
  color: string
  mode: 'contour' | 'hull'
}

interface Props {
  name: string
  disabled: boolean
  /** 最新のカットライン (図形が変わると親が null に戻す) */
  cut: CutlineResponse | null
  onCompute: (opt: CutOptions) => Promise<CutlineResponse>
  onAddBorder: (opt: BorderOptions) => Promise<void>
}

function download(name: string, text: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 3-1 ワッペン: 縁取りサテンの追加と、カッティング/レーザー用の外周カットライン */
export function PatchPanel({ name, disabled, cut, onCompute, onAddBorder }: Props) {
  const [opt, setOpt] = useState<CutOptions>({ margin_mm: 1.0, mode: 'contour' })
  const [border, setBorder] = useState<BorderOptions>({ width_mm: 3.0, color: '#111827', mode: 'contour' })
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(label)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }

  const exportFile = (kind: 'svg' | 'dxf') =>
    run(kind, async () => {
      // 設定が変わっている可能性があるので書き出し時は必ず計算し直す
      const res = await onCompute(opt)
      if (!res.paths.length) throw new Error('縫う図形がありません')
      const base = (name || 'StichApp').replace(/[\\/:*?"<>|]+/g, '_')
      if (kind === 'svg') download(`${base}_cut.svg`, res.svg, 'image/svg+xml')
      else download(`${base}_cut.dxf`, res.dxf, 'application/dxf')
    })

  const small = 'rounded border border-slate-300 px-2 py-1 text-xs hover:bg-slate-100 disabled:opacity-40'

  return (
    <section className="space-y-2">
      <h2 className="font-semibold">ワッペン / カットライン</h2>

      <div className="space-y-1 rounded border border-slate-200 p-2 text-xs">
        <p className="font-medium">縁取りサテン</p>
        <div className="grid grid-cols-3 items-end gap-2">
          <label>
            幅 (mm)
            <input type="number" min={1} max={8} step={0.5} value={border.width_mm} className="mt-1 w-full rounded border p-1"
              onChange={(e) => setBorder({ ...border, width_mm: Number(e.target.value) })} />
          </label>
          <label>
            形
            <select value={border.mode} className="mt-1 w-full rounded border p-1"
              onChange={(e) => setBorder({ ...border, mode: e.target.value as BorderOptions['mode'] })}>
              <option value="contour">輪郭</option>
              <option value="hull">凸包</option>
            </select>
          </label>
          <label>
            糸色
            <input type="color" value={border.color} className="mt-1 block h-7 w-full"
              onChange={(e) => setBorder({ ...border, color: e.target.value })} />
          </label>
        </div>
        <button className={`${small} w-full`} disabled={disabled || !!busy} onClick={() => run('border', () => onAddBorder(border))}>
          {busy === 'border' ? '作成中…' : 'デザインの外周に縁取りを追加'}
        </button>
      </div>

      <div className="space-y-1 rounded border border-slate-200 p-2 text-xs">
        <p className="font-medium">カットライン (SVG / DXF)</p>
        <div className="grid grid-cols-2 gap-2">
          <label>
            余白 (mm)
            <input type="number" min={0} max={30} step={0.5} value={opt.margin_mm} className="mt-1 w-full rounded border p-1"
              onChange={(e) => setOpt({ ...opt, margin_mm: Number(e.target.value) })} />
          </label>
          <label>
            形
            <select value={opt.mode} className="mt-1 w-full rounded border p-1"
              onChange={(e) => setOpt({ ...opt, mode: e.target.value as CutOptions['mode'] })}>
              <option value="contour">輪郭に沿う</option>
              <option value="hull">凸包</option>
            </select>
          </label>
        </div>
        <div className="flex gap-1">
          <button className={`${small} flex-1`} disabled={disabled || !!busy} onClick={() => run('preview', () => onCompute(opt))}>
            {busy === 'preview' ? '計算中…' : 'プレビュー'}
          </button>
          <button className={small} disabled={disabled || !!busy} onClick={() => void exportFile('svg')}>SVG</button>
          <button className={small} disabled={disabled || !!busy} onClick={() => void exportFile('dxf')}>DXF</button>
        </div>
        {cut && (
          <p className="text-slate-600">
            {cut.paths.length} 本・{cut.width_mm} × {cut.height_mm} mm・切断長 {(cut.length_mm / 10).toFixed(1)} cm
          </p>
        )}
        <p className="text-slate-500">縫い上がり (糸の位置) の外周から余白ぶん外側。穴は切らず、離れた部分は別の線になります。座標はフープ基準 (mm)。</p>
      </div>
      {error && <p className="break-all text-xs text-red-600">{error}</p>}
    </section>
  )
}
