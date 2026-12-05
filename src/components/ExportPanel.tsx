import { useState } from 'react'
import type { ExportResponse } from '../types/embroidery'
import { threadLabel } from '../threads'

interface Props {
  /** デザイン名 (プロジェクト名と共通) */
  name: string
  disabled: boolean
  onExport: (name: string, version: 1 | 6) => Promise<ExportResponse>
}

function download(res: ExportResponse) {
  const bin = atob(res.data_base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }))
  const a = document.createElement('a')
  a.href = url
  a.download = res.filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** 2.5 PES 書き出し: ファイル保存 + 糸替え表 (ミシンに表示される糸番号) */
export function ExportPanel({ name, disabled, onExport }: Props) {
  const [version, setVersion] = useState<1 | 6>(6)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [last, setLast] = useState<ExportResponse | null>(null)

  const run = async () => {
    setBusy(true)
    setError(null)
    try {
      const res = await onExport(name, version)
      setLast(res)
      download(res)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const s = last?.summary
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">PES 書き出し</h2>
      <p className="text-xs text-slate-500">デザイン名 = プロジェクト名「{name}」(ミシン表示は先頭 8 文字・英数字)</p>
      <label className="block text-xs">
        形式
        <select value={version} className="mt-1 w-full rounded border p-1" onChange={(e) => setVersion(Number(e.target.value) as 1 | 6)}>
          <option value={6}>PES v6 (糸の色・番号を保存)</option>
          <option value={1}>PES v1 (古い機種向け・64 色)</option>
        </select>
      </label>
      <button
        className="w-full rounded border border-emerald-700 bg-emerald-600 px-3 py-1.5 text-sm text-white disabled:opacity-40"
        disabled={disabled || busy}
        onClick={run}
      >
        {busy ? '書き出し中…' : '.pes をダウンロード'}
      </button>
      {error && <p className="break-all text-xs text-red-600">{error}</p>}
      {s && (
        <div className="space-y-2 text-xs">
          {s.warnings.map((w) => (
            <p key={w} className="rounded bg-amber-50 p-1.5 text-amber-800">⚠ {w}</p>
          ))}
          <dl className="grid grid-cols-2 gap-x-2 gap-y-0.5">
            <dt>サイズ</dt><dd>{s.width_mm} × {s.height_mm} mm</dd>
            <dt>針数</dt><dd>{s.stitch_count.toLocaleString()}</dd>
            <dt>色替え</dt><dd>{s.color_changes} 回</dd>
            <dt>糸切り</dt><dd>{s.trims} 回</dd>
          </dl>
          <table className="w-full">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="font-normal">#</th>
                <th className="font-normal">デザイン → 糸</th>
                <th className="text-right font-normal">針数</th>
              </tr>
            </thead>
            <tbody>
              {s.threads.map((t) => (
                <tr key={t.order}>
                  <td className="tabular-nums">{t.order}</td>
                  <td>
                    <span className="mr-1 inline-block h-3 w-3 rounded-sm border align-middle" style={{ background: t.color }} />
                    {t.pec_hex.toLowerCase() === t.color.toLowerCase() ? (
                      threadLabel(t)
                    ) : (
                      <>
                        独自色
                        <span className="text-slate-500">
                          {' '}(v1 は近い糸
                          <span className="mx-1 inline-block h-3 w-3 rounded-sm border align-middle" style={{ background: t.pec_hex }} />
                          {threadLabel(t)})
                        </span>
                      </>
                    )}
                  </td>
                  <td className="text-right tabular-nums">{t.stitches.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
