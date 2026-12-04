import { useState } from 'react'
import { TYPE_LABEL } from '../labels'
import type { AnalysisResponse, FabricKey } from '../types/embroidery'
import { threadLabel } from '../threads'

const FABRICS: { key: FabricKey; label: string }[] = [
  { key: 'woven_stable', label: 'デニム・帆布 (伸びにくい)' },
  { key: 'woven', label: '綿ブロード・シーチング' },
  { key: 'pile', label: 'タオル・フリース' },
  { key: 'knit', label: 'Tシャツ・ニット (伸びる)' },
]

const STATUS = {
  ok: { label: 'OK', cls: 'bg-emerald-100 text-emerald-800' },
  warn: { label: '注意', cls: 'bg-amber-100 text-amber-800' },
  danger: { label: '危険', cls: 'bg-red-100 text-red-800' },
}

export interface AnalysisSettings {
  fabric: FabricKey
  spm: number
}

interface Props {
  disabled: boolean
  /** 最新の結果。図形が変わると stale になる */
  result: AnalysisResponse | null
  stale: boolean
  overlay: { heatmap: boolean; predicted: boolean }
  onOverlayChange: (o: { heatmap: boolean; predicted: boolean }) => void
  onRun: (s: AnalysisSettings) => Promise<void>
  onSelectShape: (id: string) => void
  /** 推奨プルコンペンセーションを適用 (id → 値) */
  onApply: (values: Record<string, number>) => void
}

/** 3-2 糸消費量・縫製時間・布の歪み予測 */
export function AnalysisPanel({ disabled, result, stale, overlay, onOverlayChange, onRun, onSelectShape, onApply }: Props) {
  const [settings, setSettings] = useState<AnalysisSettings>({ fabric: 'woven', spm: 650 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      await onRun(settings)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const fixable = result?.shapes.filter((s) => Math.abs(s.residual_mm) > 0.3) ?? []
  const small = 'rounded border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-100 disabled:opacity-40'

  return (
    <section className="space-y-2 text-xs">
      <h2 className="text-sm font-semibold">糸量・時間・歪み予測</h2>
      <div className="grid grid-cols-3 gap-2">
        <label className="col-span-2">
          布
          <select className="mt-1 w-full rounded border p-1" value={settings.fabric}
            onChange={(e) => setSettings({ ...settings, fabric: e.target.value as FabricKey })}>
            {FABRICS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
          </select>
        </label>
        <label>
          速度 (針/分)
          <input type="number" min={100} max={1500} step={50} value={settings.spm} className="mt-1 w-full rounded border p-1"
            onChange={(e) => setSettings({ ...settings, spm: Number(e.target.value) || 650 })} />
        </label>
      </div>
      <button className="w-full rounded border border-violet-700 bg-violet-600 px-3 py-1.5 text-sm text-white disabled:opacity-40"
        disabled={disabled || busy} onClick={() => void run()}>
        {busy ? '解析中…' : stale ? '図形が変わりました — 再解析' : '解析する'}
      </button>
      {error && <p className="break-all text-red-600">{error}</p>}

      {result && (
        <div className={`space-y-2 ${stale ? 'opacity-50' : ''}`}>
          {result.warnings.map((w) => <p key={w} className="rounded bg-amber-50 p-1.5 text-amber-800">⚠ {w}</p>)}

          <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5">
            <dt>縫製時間</dt>
            <dd>約 {result.time.total_min} 分</dd>
            <dt className="pl-2 text-slate-500">縫い / 色替え / 糸切り</dt>
            <dd className="text-slate-500">{result.time.sewing_min} / {result.time.color_change_min} / {result.time.trim_min}</dd>
            <dt>上糸 / 下糸</dt>
            <dd>{result.totals.top_m} m / {result.totals.bobbin_m} m</dd>
          </dl>

          <table className="w-full">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="font-normal">糸</th>
                <th className="text-right font-normal">上糸</th>
                <th className="text-right font-normal">下糸</th>
              </tr>
            </thead>
            <tbody>
              {result.threads.map((t) => (
                <tr key={t.order}>
                  <td className="truncate">
                    <span className="mr-1 inline-block h-3 w-3 rounded-sm border align-middle" style={{ background: t.pec_hex }} />
                    {threadLabel(t)}
                  </td>
                  <td className="text-right tabular-nums">{t.top_m} m</td>
                  <td className="text-right tabular-nums">{t.bobbin_m} m</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex flex-wrap gap-x-3">
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={overlay.heatmap} onChange={(e) => onOverlayChange({ ...overlay, heatmap: e.target.checked })} />
              密度ヒートマップ
            </label>
            <label className="flex items-center gap-1">
              <input type="checkbox" checked={overlay.predicted} onChange={(e) => onOverlayChange({ ...overlay, predicted: e.target.checked })} />
              縫い上がり予測 (紫)
            </label>
          </div>
          {overlay.heatmap && result.heatmap && (
            <p className="text-slate-500">
              <span className="text-emerald-600">■</span> 普通 <span className="text-yellow-500">■</span> 注意 {result.heatmap.warn}+
              <span className="ml-1 text-red-600">■</span> 危険 {result.heatmap.danger}+ (糸 mm/mm²・最大 {result.heatmap.max})
            </p>
          )}

          {result.shapes.length > 0 && (
            <div className="space-y-1">
              <div className="flex items-center">
                <span className="font-medium">歪み予測 ({result.fabric.label})</span>
                {fixable.length > 0 && (
                  <button className={`${small} ml-auto`} disabled={stale}
                    onClick={() => onApply(Object.fromEntries(fixable.map((s) => [s.id, s.recommended_pull])))}>
                    推奨補正をすべて適用
                  </button>
                )}
              </div>
              <ul className="space-y-1">
                {result.shapes.map((s, i) => (
                  <li key={s.id} className="cursor-pointer rounded border border-slate-200 p-1.5 hover:bg-slate-50" onClick={() => onSelectShape(s.id)}>
                    <div className="flex items-center gap-1">
                      <span className={`rounded px-1 ${STATUS[s.status].cls}`}>{STATUS[s.status].label}</span>
                      <span>{i + 1}. {TYPE_LABEL[s.type]}</span>
                      <span className="ml-auto tabular-nums text-slate-500">密度 {s.density}</span>
                    </div>
                    <p className="text-slate-600">
                      縮み {s.shrink_mm}mm (1行 {s.span_mm}mm) → 補正 {s.current_pull}mm で残り {s.residual_mm}mm
                    </p>
                    {s.status !== 'ok' && <p className="text-amber-800">{s.message}</p>}
                    {Math.abs(s.residual_mm) > 0.3 && (
                      <button className={small} disabled={stale}
                        onClick={(e) => {
                          e.stopPropagation()
                          onApply({ [s.id]: s.recommended_pull })
                        }}>
                        補正を {s.recommended_pull}mm にする
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="text-slate-400">歪みは経験則による目安です。実際の布・糸・ミシンで試し縫いして調整してください。</p>
        </div>
      )}
    </section>
  )
}
