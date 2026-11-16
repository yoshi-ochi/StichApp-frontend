import { useEffect, useRef, useState } from 'react'
import { EmbroideryCanvas, type CanvasHandle, type ReferenceOptions, type Tool } from './components/EmbroideryCanvas'
import { api } from './api/client'
import {
  CLOSED_TYPES,
  OPEN_TYPES,
  type GenerateResponse,
  type StitchPath,
  type StitchType,
  type Underlay,
} from './types/embroidery'

const HOOP = { width: 100, height: 100 } // mm (ブラザー 10x10 枠)

const TYPE_LABEL: Record<StitchType, string> = {
  fill_tatami: 'タタミ縫い',
  fill_satin: 'サテン縫い',
  running: 'ランニング',
  triple_running: 'トリプルランニング',
}

const UNDERLAY_LABEL: Record<Underlay, string> = {
  none: 'なし',
  edge: '輪郭ラン',
  fill: '充填 (タタミ=直交 / サテン=ジグザグ)',
  edge_fill: '輪郭ラン + 充填',
}

const TOOLS: { id: Tool; label: string; hint: string }[] = [
  { id: 'select', label: '選択', hint: 'ダブルクリックでノード編集 (アンカーのダブルクリックで角/スムーズ切替・Delete で削除・Esc で終了)' },
  { id: 'pen', label: 'ペン', hint: 'クリックで角・ドラッグで曲線 / 始点クリックで領域・ダブルクリックか Enter でライン確定 / Esc で取消' },
  { id: 'rect', label: '四角', hint: 'ドラッグで作成 (Shift で正方形)' },
  { id: 'ellipse', label: '円', hint: 'ドラッグで作成 (Shift で正円)' },
  { id: 'star', label: '星', hint: '中心からドラッグで作成' },
  { id: 'polygon', label: '多角形', hint: '中心からドラッグで作成' },
]

/** 縫い種ごとの推奨針目長 (mm) */
const DEFAULT_LENGTH: Record<StitchType, number> = {
  fill_tatami: 4.0,
  fill_satin: 7.0,
  running: 2.5,
  triple_running: 2.5,
}

type ShapeMeta = Omit<StitchPath, 'coordinates'>

function defaults(id: string, kind: 'closed' | 'open'): ShapeMeta {
  return {
    id,
    type: kind === 'closed' ? 'fill_tatami' : 'running',
    angle: 45,
    density: 0.4,
    pull_compensation: 0.3,
    stitch_length: kind === 'closed' ? DEFAULT_LENGTH.fill_tatami : DEFAULT_LENGTH.running,
    underlay: 'edge_fill',
    color: '#1e3a8a',
  }
}

const btn = 'rounded px-3 py-1.5 text-sm border border-slate-300 hover:bg-slate-100 disabled:opacity-40'
const btnOn = 'rounded px-3 py-1.5 text-sm border border-blue-600 bg-blue-600 text-white'

export default function App() {
  const canvas = useRef<CanvasHandle>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [sides, setSides] = useState(5)
  const [reference, setReference] = useState<ReferenceOptions>({ opacity: 0.5, locked: true, grayscale: false, invert: false })
  const [shapes, setShapes] = useState<ShapeMeta[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [result, setResult] = useState<GenerateResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [backend, setBackend] = useState<'checking' | 'ok' | 'down'>('checking')

  useEffect(() => {
    api.health().then(() => setBackend('ok'), () => setBackend('down'))
  }, [])

  const selected = shapes.find((s) => s.id === selectedId) ?? null
  const isClosed = selected ? CLOSED_TYPES.includes(selected.type) : false
  const colors = Object.fromEntries(shapes.map((s) => [s.id, s.color]))

  const update = (patch: Partial<ShapeMeta>) =>
    setShapes((prev) => prev.map((s) => (s.id === selectedId ? { ...s, ...patch } : s)))

  const generate = async () => {
    const geo = canvas.current?.getGeometry() ?? {}
    const paths: StitchPath[] = shapes.filter((s) => geo[s.id]).map((s) => ({ ...s, coordinates: geo[s.id] }))
    setBusy(true)
    setError(null)
    try {
      const res = await api.generateStitches({ paths })
      setResult(res)
      canvas.current?.showStitches(res.blocks)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full flex-col bg-slate-50 text-slate-800">
      <header className="flex items-center gap-2 border-b bg-white px-4 py-2">
        <h1 className="mr-4 font-semibold">StichApp</h1>
        {TOOLS.map((t) => (
          <button key={t.id} className={tool === t.id ? btnOn : btn} onClick={() => setTool(t.id)}>{t.label}</button>
        ))}
        {(tool === 'star' || tool === 'polygon') && (
          <label className="ml-1 text-xs">
            頂点数
            <input type="number" min={3} max={24} value={sides} className="ml-1 w-14 rounded border p-1"
              onChange={(e) => setSides(Math.min(24, Math.max(3, Number(e.target.value) || 3)))} />
          </label>
        )}
        <span className="ml-2 truncate text-xs text-slate-500">{TOOLS.find((t) => t.id === tool)?.hint}</span>
        <span className="ml-auto text-xs">
          API:{' '}
          <span className={backend === 'ok' ? 'text-green-600' : backend === 'down' ? 'text-red-600' : 'text-slate-400'}>
            {backend === 'ok' ? '接続OK' : backend === 'down' ? '未接続' : '確認中'}
          </span>
        </span>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* 左: 下絵管理 (2.1) */}
        <aside className="w-60 space-y-3 overflow-y-auto border-r bg-white p-4 text-sm">
          <h2 className="font-semibold">下絵</h2>
          <input
            type="file"
            accept="image/png,image/jpeg,image/svg+xml"
            className="w-full text-xs"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void canvas.current?.loadReference(f)
            }}
          />
          <label className="block">
            不透明度 {reference.opacity.toFixed(2)}
            <input type="range" min={0} max={1} step={0.05} value={reference.opacity} className="w-full"
              onChange={(e) => setReference({ ...reference, opacity: Number(e.target.value) })} />
          </label>
          {([['locked', '位置・サイズロック'], ['grayscale', 'グレースケール'], ['invert', '反転']] as const).map(([k, label]) => (
            <label key={k} className="flex items-center gap-2">
              <input type="checkbox" checked={reference[k]} onChange={(e) => setReference({ ...reference, [k]: e.target.checked })} />
              {label}
            </label>
          ))}
        </aside>

        {/* 中央: キャンバス */}
        <main className="flex flex-1 items-center justify-center overflow-auto p-6">
          <EmbroideryCanvas
            ref={canvas}
            hoopMm={HOOP}
            tool={tool}
            sides={sides}
            reference={reference}
            colors={colors}
            onShapeCreated={(id, kind) => {
              setShapes((prev) => [...prev, defaults(id, kind)])
              setTool('select')
            }}
            onSelect={setSelectedId}
          />
        </main>

        {/* 右: ステッチ属性 (2.3) */}
        <aside className="w-72 space-y-3 overflow-y-auto border-l bg-white p-4 text-sm">
          <h2 className="font-semibold">ステッチ属性</h2>
          {!selected && <p className="text-slate-500">図形を選択してください ({shapes.length} 個)</p>}
          {selected && (
            <>
              <p className="text-xs text-slate-500">{selected.id}</p>
              <label className="block">
                縫い種
                <select className="mt-1 w-full rounded border p-1" value={selected.type}
                  onChange={(e) => {
                    const type = e.target.value as StitchType
                    update({ type, stitch_length: DEFAULT_LENGTH[type] })
                  }}>
                  {(isClosed ? CLOSED_TYPES : OPEN_TYPES).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
                </select>
              </label>
              {isClosed && (
                <>
                  <NumField label="角度 (°)" value={selected.angle} step={5} onChange={(v) => update({ angle: v })} />
                  <NumField label="密度 / 行間隔 (mm)" value={selected.density} step={0.05} onChange={(v) => update({ density: v })} />
                  <NumField label="プルコンペンセーション (mm)" value={selected.pull_compensation} step={0.05} onChange={(v) => update({ pull_compensation: v })} />
                  <label className="block">
                    下縫い
                    <select className="mt-1 w-full rounded border p-1" value={selected.underlay}
                      onChange={(e) => update({ underlay: e.target.value as Underlay })}>
                      {(Object.keys(UNDERLAY_LABEL) as Underlay[]).map((u) => <option key={u} value={u}>{UNDERLAY_LABEL[u]}</option>)}
                    </select>
                  </label>
                </>
              )}
              <NumField label={selected.type === 'fill_satin' ? '最大針目長 / 分割 (mm)' : '針目の長さ (mm)'} value={selected.stitch_length} step={0.1} onChange={(v) => update({ stitch_length: v })} />
              <label className="flex items-center gap-2">
                糸色 <input type="color" value={selected.color} onChange={(e) => update({ color: e.target.value })} />
              </label>
              <button className={btn} onClick={() => {
                canvas.current?.removeShape(selected.id)
                setShapes((prev) => prev.filter((s) => s.id !== selected.id))
                setSelectedId(null)
              }}>削除</button>
            </>
          )}

          <hr />
          <button className={`${btnOn} w-full`} disabled={busy || shapes.length === 0} onClick={generate}>
            {busy ? '演算中…' : 'ステッチ生成'}
          </button>
          <button className={`${btn} w-full`} onClick={() => { canvas.current?.clearStitches(); setResult(null) }}>
            プレビュー消去
          </button>
          {error && <p className="break-all text-xs text-red-600">{error}</p>}
          {result && (
            <dl className="grid grid-cols-2 gap-1 text-xs">
              <dt>針数</dt><dd>{result.stats.stitch_count.toLocaleString()}</dd>
              <dt>上糸</dt><dd>{result.stats.thread_length_m.toFixed(1)} m</dd>
              <dt>下糸</dt><dd>{result.stats.bobbin_length_m.toFixed(1)} m</dd>
              <dt>縫製時間</dt><dd>約 {result.stats.estimated_minutes.toFixed(1)} 分</dd>
            </dl>
          )}
        </aside>
      </div>
    </div>
  )
}

function NumField({ label, value, step, onChange }: { label: string; value: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      {label}
      <input type="number" step={step} value={value} className="mt-1 w-full rounded border p-1"
        onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}
