import { useEffect, useMemo, useRef, useState } from 'react'
import { toSvgPath, type PathModel } from '../canvas/pathModel'
import { layoutText, openFont, type Font, type LetteringOptions, type LetteringResult } from '../lettering/text'

// Local Font Access API (Chrome / Edge)。型定義が無いので最小限だけ宣言
interface LocalFontData {
  family: string
  fullName: string
  postscriptName: string
  style: string
  blob(): Promise<Blob>
}
declare global {
  interface Window {
    queryLocalFonts?: () => Promise<LocalFontData[]>
  }
}

export type LetteringStitch = 'satin_auto' | 'fill_tatami' | 'fill_satin' | 'satin_line' | 'running' | 'triple_running'

export interface LetteringInsert {
  result: LetteringResult
  stitch: LetteringStitch
  color: string
  angle: number
  satinWidth: number
}

interface Props {
  hoopMm: { width: number; height: number }
  onInsert: (v: LetteringInsert) => void
  onClose: () => void
}

const STITCH_LABEL: Record<LetteringStitch, string> = {
  satin_auto: 'サテン・線の流れに沿う (おすすめ)',
  fill_tatami: 'タタミ (線が太い大きな文字向き)',
  fill_satin: 'サテン塗り (角度指定)',
  satin_line: '輪郭をサテン',
  running: '輪郭をランニング',
  triple_running: '輪郭をトリプル',
}

const MIN_READABLE_MM = 5

// フォントは重いので、ダイアログを閉じても保持しておく
let cachedFont: { font: Font; label: string } | null = null

export function LetteringDialog({ hoopMm, onInsert, onClose }: Props) {
  const [font, setFont] = useState<{ font: Font; label: string } | null>(cachedFont)
  const [localFonts, setLocalFonts] = useState<LocalFontData[] | null>(null)
  const [filter, setFilter] = useState('')
  const [collection, setCollection] = useState<Font[] | null>(null)
  const [text, setText] = useState('StichApp\n刺繍')
  const [opt, setOpt] = useState<LetteringOptions>({ sizeMm: 12, spacingMm: 0.5, lineHeight: 1.2, align: 'center' })
  const [stitch, setStitch] = useState<LetteringStitch>('satin_auto')
  const [angle, setAngle] = useState(45)
  const [satinWidth, setSatinWidth] = useState(1.2)
  const [color, setColor] = useState('#1e3a8a')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    cachedFont = font
  }, [font])

  const selectFont = (f: Font, label: string) => {
    setFont({ font: f, label })
    setCollection(null)
    setError(null)
  }

  const loadFile = async (file: File) => {
    setBusy('フォントを読み込み中…')
    setError(null)
    try {
      const fonts = openFont(await file.arrayBuffer())
      if (fonts.length === 1) selectFont(fonts[0], `${fonts[0].fullName} (${file.name})`)
      else setCollection(fonts)
    } catch {
      setError('フォントを読み込めませんでした (TTF / OTF / TTC / WOFF / WOFF2 に対応)')
    } finally {
      setBusy(null)
    }
  }

  const listLocal = async () => {
    if (!window.queryLocalFonts) return
    setBusy('PC のフォントを確認中…')
    setError(null)
    try {
      const fonts = await window.queryLocalFonts()
      setLocalFonts(fonts.sort((a, b) => a.fullName.localeCompare(b.fullName, 'ja')))
    } catch {
      setError('PC のフォント一覧を取得できませんでした (ブラウザの許可が必要です)')
    } finally {
      setBusy(null)
    }
  }

  const pickLocal = async (fd: LocalFontData) => {
    setBusy(`${fd.fullName} を読み込み中…`)
    setError(null)
    try {
      const fonts = openFont(await (await fd.blob()).arrayBuffer(), fd.postscriptName)
      selectFont(fonts[0], fd.fullName)
    } catch {
      setError(`${fd.fullName} を読み込めませんでした`)
    } finally {
      setBusy(null)
    }
  }

  const layout = useMemo(() => {
    if (!font || !text.trim()) return null
    try {
      return layoutText(font.font, text, opt)
    } catch {
      return null
    }
  }, [font, text, opt])

  const shownFonts = useMemo(() => {
    if (!localFonts) return []
    const q = filter.trim().toLowerCase()
    return (q ? localFonts.filter((f) => `${f.fullName} ${f.family}`.toLowerCase().includes(q)) : localFonts).slice(0, 300)
  }, [localFonts, filter])

  const tooBig = layout && (layout.widthMm > hoopMm.width || layout.heightMm > hoopMm.height)
  const isFill = stitch === 'fill_tatami' || stitch === 'fill_satin' || stitch === 'satin_auto'
  const previewModels: PathModel[] = layout ? (isFill ? layout.fills : layout.outlines) : []
  const vb = layout ? `-1 -1 ${Math.max(layout.widthMm, 1) + 2} ${opt.sizeMm * opt.lineHeight * text.split('\n').length + 2}` : '0 0 10 10'

  const field = 'mt-1 w-full rounded border p-1'
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-label="文字入れ"
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') onClose()
      }}>
      <div className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-white shadow-xl">
        <div className="flex items-center border-b px-4 py-2">
          <h2 className="font-semibold">文字入れ</h2>
          <button className="ml-auto rounded px-2 text-xl leading-none text-slate-500 hover:bg-slate-100" onClick={onClose} aria-label="閉じる">×</button>
        </div>
        <div className="flex min-h-0 flex-1">
          {/* 左: フォントと設定 */}
          <div className="w-80 space-y-3 overflow-y-auto border-r p-4 text-sm">
            <section className="space-y-1">
              <h3 className="font-semibold">フォント</h3>
              <p className="truncate text-xs text-slate-600" title={font?.label}>{font ? `選択中: ${font.label}` : '未選択'}</p>
              <div className="flex gap-1">
                {window.queryLocalFonts && (
                  <button className="flex-1 rounded border px-2 py-1 text-xs hover:bg-slate-100" onClick={() => void listLocal()}>PC のフォントから選ぶ</button>
                )}
                <button className="flex-1 rounded border px-2 py-1 text-xs hover:bg-slate-100" onClick={() => fileRef.current?.click()}>フォントファイルを開く</button>
                <input ref={fileRef} type="file" accept=".ttf,.otf,.ttc,.woff,.woff2" className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0]
                    e.target.value = ''
                    if (f) void loadFile(f)
                  }} />
              </div>
              {collection && (
                <label className="block text-xs">
                  このファイルには複数の書体があります
                  <select className={field} defaultValue="" onChange={(e) => selectFont(collection[Number(e.target.value)], collection[Number(e.target.value)].fullName)}>
                    <option value="" disabled>選択してください</option>
                    {collection.map((f, i) => <option key={f.postscriptName} value={i}>{f.fullName}</option>)}
                  </select>
                </label>
              )}
              {localFonts && (
                <div className="space-y-1">
                  <input placeholder="フォント名で絞り込み (例: Gothic, 明朝)" value={filter} className={field} onChange={(e) => setFilter(e.target.value)} />
                  <ul className="max-h-40 overflow-y-auto rounded border text-xs">
                    {shownFonts.map((f) => (
                      <li key={f.postscriptName}>
                        <button className="w-full truncate px-2 py-0.5 text-left hover:bg-blue-50" onClick={() => void pickLocal(f)}>{f.fullName}</button>
                      </li>
                    ))}
                    {!shownFonts.length && <li className="px-2 py-1 text-slate-500">該当なし</li>}
                  </ul>
                </div>
              )}
              {busy && <p className="text-xs text-slate-500">{busy}</p>}
            </section>

            <label className="block">
              文字 (改行で複数行)
              <textarea rows={3} value={text} className={field} onChange={(e) => setText(e.target.value)} />
            </label>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <label>
                サイズ (mm)
                <input type="number" min={3} max={100} step={1} value={opt.sizeMm} className={field}
                  onChange={(e) => setOpt({ ...opt, sizeMm: Math.max(1, Number(e.target.value) || 1) })} />
              </label>
              <label>
                文字間 (mm)
                <input type="number" step={0.1} value={opt.spacingMm} className={field}
                  onChange={(e) => setOpt({ ...opt, spacingMm: Number(e.target.value) || 0 })} />
              </label>
              <label>
                行送り (倍)
                <input type="number" min={0.8} max={3} step={0.1} value={opt.lineHeight} className={field}
                  onChange={(e) => setOpt({ ...opt, lineHeight: Number(e.target.value) || 1.2 })} />
              </label>
            </div>
            <div className="flex gap-1 text-xs">
              {(['left', 'center', 'right'] as const).map((a) => (
                <button key={a} className={`flex-1 rounded border px-2 py-1 ${opt.align === a ? 'border-blue-600 bg-blue-600 text-white' : 'hover:bg-slate-100'}`}
                  onClick={() => setOpt({ ...opt, align: a })}>
                  {{ left: '左揃え', center: '中央', right: '右揃え' }[a]}
                </button>
              ))}
            </div>
            <label className="block text-xs">
              縫い方
              <select value={stitch} className={field} onChange={(e) => setStitch(e.target.value as LetteringStitch)}>
                {(Object.keys(STITCH_LABEL) as LetteringStitch[]).map((k) => <option key={k} value={k}>{STITCH_LABEL[k]}</option>)}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2 text-xs">
              {isFill && stitch !== 'satin_auto' && (
                <label>
                  角度 (°)
                  <input type="number" step={5} value={angle} className={field} onChange={(e) => setAngle(Number(e.target.value) || 0)} />
                </label>
              )}
              {stitch === 'satin_line' && (
                <label>
                  サテン幅 (mm)
                  <input type="number" min={0.5} max={5} step={0.1} value={satinWidth} className={field} onChange={(e) => setSatinWidth(Number(e.target.value) || 1)} />
                </label>
              )}
              <label>
                糸色
                <input type="color" value={color} className="mt-1 block h-7 w-full" onChange={(e) => setColor(e.target.value)} />
              </label>
            </div>
          </div>

          {/* 右: プレビュー */}
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex min-h-0 flex-1 items-center justify-center bg-slate-100 p-4">
              {layout ? (
                <svg viewBox={vb} className="max-h-full w-full" style={{ maxHeight: 420 }} role="img" aria-label="文字のプレビュー">
                  {previewModels.map((m, i) => (
                    <path key={i} d={toSvgPath(m)} fillRule="evenodd"
                      fill={isFill ? color : 'none'} stroke={isFill ? 'none' : color}
                      strokeWidth={stitch === 'satin_line' ? satinWidth : 0.25} strokeLinejoin="round" />
                  ))}
                </svg>
              ) : (
                <p className="text-sm text-slate-500">{font ? '文字を入力してください' : 'まずフォントを選んでください'}</p>
              )}
            </div>
            <div className="space-y-1 border-t px-4 py-2 text-xs">
              {layout && (
                <p className="text-slate-600">
                  {layout.widthMm.toFixed(1)} × {layout.heightMm.toFixed(1)} mm ・ 図形 {isFill ? layout.fills.length : layout.outlines.length} 個
                </p>
              )}
              {layout?.missing.length ? <p className="text-amber-700">⚠ このフォントに無い文字: {layout.missing.join(' ')}</p> : null}
              {opt.sizeMm < MIN_READABLE_MM && <p className="text-amber-700">⚠ {MIN_READABLE_MM}mm 未満の文字は刺繍で潰れやすくなります</p>}
              {tooBig && <p className="text-amber-700">⚠ 枠 ({hoopMm.width}×{hoopMm.height}mm) より大きくなっています</p>}
              {error && <p className="text-red-600">{error}</p>}
              <div className="flex justify-end gap-2 pt-1">
                <button className="rounded border px-3 py-1.5 text-sm hover:bg-slate-100" onClick={onClose}>キャンセル</button>
                <button className="rounded border border-blue-600 bg-blue-600 px-3 py-1.5 text-sm text-white disabled:opacity-40"
                  disabled={!layout || !previewModels.length}
                  onClick={() => layout && onInsert({ result: layout, stitch, color, angle, satinWidth })}>
                  デザインに追加
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
