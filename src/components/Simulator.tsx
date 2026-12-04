import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PlanResponse } from '../types/embroidery'
import { threadLabel } from '../threads'

// 2.5 縫製シミュレーション: PES と同じコマンド列を、針の動く順に再生する

const C_STITCH = 0
const C_JUMP = 1
const C_COLOR = 3
const C_END = 4

const THREAD_MM = 0.35 // 糸の太さ
const VIEW_PX = 600 // 等倍時の表示サイズ (長辺)
const SPM = 650 // 縫製速度 (針/分) — バックエンドの概算と同じ
const COLOR_CHANGE_MIN = 0.5

const FABRICS = [
  { name: '白', hex: '#ffffff' },
  { name: '生成り', hex: '#efe6d2' },
  { name: '黒', hex: '#141414' },
  { name: '紺', hex: '#1e2a44' },
  { name: 'デニム', hex: '#3b5b8a' },
  { name: '赤', hex: '#9f1d1d' },
]

interface Prepared {
  x: Float32Array // mm (デザイン座標)
  y: Float32Array
  code: Uint8Array
  color: Uint16Array // コマンドごとの色ブロック番号
  stitchNo: Uint32Array // そのコマンドまでの針数 (累計)
  colorStart: number[] // 各色ブロックの開始コマンド位置
  total: number
}

function prepare(plan: PlanResponse): Prepared {
  const n = plan.commands.length
  const p: Prepared = {
    x: new Float32Array(n),
    y: new Float32Array(n),
    code: new Uint8Array(n),
    color: new Uint16Array(n),
    stitchNo: new Uint32Array(n),
    colorStart: [0],
    total: n,
  }
  const [ox, oy] = plan.origin_mm
  let ci = 0
  let sn = 0
  plan.commands.forEach(([x, y, c], i) => {
    p.x[i] = x / 10 + ox
    p.y[i] = y / 10 + oy
    p.code[i] = c
    if (c === C_STITCH) sn++
    p.stitchNo[i] = sn
    p.color[i] = ci
    if (c === C_COLOR) {
      ci++
      p.colorStart.push(i + 1)
    }
  })
  return p
}

/** 糸色を少し明るくしたハイライト (立体感用) */
function highlight(hex: string): string {
  const v = parseInt(hex.slice(1), 16)
  const mix = (c: number) => Math.round(c + (255 - c) * 0.45)
  return `rgba(${mix((v >> 16) & 255)},${mix((v >> 8) & 255)},${mix(v & 255)},0.55)`
}

interface Props {
  plan: PlanResponse
  hoopMm: { width: number; height: number }
  onClose: () => void
}

export function Simulator({ plan, hoopMm, onClose }: Props) {
  const prep = useMemo(() => prepare(plan), [plan])
  const threads = plan.summary.threads

  const [cursor, setCursor] = useState(0) // 実行済みコマンド数
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(300) // コマンド/秒
  const [threadMode, setThreadMode] = useState<'pec' | 'design'>('pec')
  const [fabric, setFabric] = useState(FABRICS[0].hex)
  const [stopAtColor, setStopAtColor] = useState(true)
  const [showJumps, setShowJumps] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [notice, setNotice] = useState<string | null>(null)

  const baseRef = useRef<HTMLCanvasElement>(null)
  const overRef = useRef<HTMLCanvasElement>(null)
  const drawnTo = useRef(0)
  const cursorRef = useRef(0)
  useLayoutEffect(() => {
    cursorRef.current = cursor
  }, [cursor])

  const colors = useMemo(
    () => (threads.length ? threads.map((t) => (threadMode === 'pec' ? t.pec_hex : t.color)) : ['#000000']),
    [threads, threadMode],
  )
  const pxPerMm = (VIEW_PX / Math.max(hoopMm.width, hoopMm.height)) * zoom
  const widthPx = Math.round(hoopMm.width * pxPerMm)
  const heightPx = Math.round(hoopMm.height * pxPerMm)
  const dpr = window.devicePixelRatio || 1
  const canvasW = Math.round(widthPx * dpr)
  const canvasH = Math.round(heightPx * dpr)

  // ---- 描画 ----
  const setupCtx = useCallback(
    (cv: HTMLCanvasElement | null) => {
      if (!cv) return null
      const dpr = window.devicePixelRatio || 1
      const ctx = cv.getContext('2d')!
      ctx.setTransform(dpr * pxPerMm, 0, 0, dpr * pxPerMm, 0, 0) // 以降 mm 単位で描く
      return ctx
    },
    [pxPerMm],
  )

  const clearBase = useCallback(() => {
    const ctx = setupCtx(baseRef.current)
    if (!ctx) return
    ctx.fillStyle = fabric
    ctx.fillRect(0, 0, hoopMm.width, hoopMm.height)
    // フープ枠
    ctx.strokeStyle = 'rgba(128,128,128,0.5)'
    ctx.lineWidth = 0.3
    ctx.setLineDash([2, 1.5])
    ctx.strokeRect(0.15, 0.15, hoopMm.width - 0.3, hoopMm.height - 0.3)
    ctx.setLineDash([])
    drawnTo.current = 0
  }, [setupCtx, fabric, hoopMm.width, hoopMm.height])

  const drawRange = useCallback(
    (from: number, to: number) => {
      const ctx = setupCtx(baseRef.current)
      if (!ctx || to <= from) return
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      const { x, y, code, color } = prep
      // 同じ色の連続した針目を 1 本のパスにまとめて描く (糸 + ハイライトの 2 回)
      let i = from
      while (i < to) {
        if (code[i] !== C_STITCH) {
          if (showJumps && code[i] === C_JUMP && i > 0) {
            ctx.strokeStyle = 'rgba(120,120,120,0.6)'
            ctx.lineWidth = 0.15
            ctx.setLineDash([0.8, 0.8])
            ctx.beginPath()
            ctx.moveTo(x[i - 1], y[i - 1])
            ctx.lineTo(x[i], y[i])
            ctx.stroke()
            ctx.setLineDash([])
          }
          i++
          continue
        }
        const ci = color[i]
        const path = new Path2D()
        path.moveTo(i > 0 ? x[i - 1] : x[i], i > 0 ? y[i - 1] : y[i])
        while (i < to && code[i] === C_STITCH && color[i] === ci) {
          path.lineTo(x[i], y[i])
          i++
        }
        const hex = colors[Math.min(ci, colors.length - 1)]
        ctx.strokeStyle = hex
        ctx.lineWidth = THREAD_MM
        ctx.stroke(path)
        ctx.strokeStyle = highlight(hex)
        ctx.lineWidth = THREAD_MM * 0.35
        ctx.stroke(path)
      }
      drawnTo.current = to
    },
    [setupCtx, prep, colors, showJumps],
  )

  const drawNeedle = useCallback(() => {
    const cv = overRef.current
    const ctx = setupCtx(cv)
    if (!cv || !ctx) return
    ctx.clearRect(0, 0, hoopMm.width, hoopMm.height)
    const c = cursorRef.current
    if (c <= 0 || c >= prep.total) return
    const nx = prep.x[c - 1], ny = prep.y[c - 1]
    const r = 6 / pxPerMm
    ctx.strokeStyle = '#ef4444'
    ctx.lineWidth = 1.2 / pxPerMm
    ctx.beginPath()
    ctx.arc(nx, ny, r, 0, Math.PI * 2)
    ctx.moveTo(nx - r * 1.8, ny)
    ctx.lineTo(nx + r * 1.8, ny)
    ctx.moveTo(nx, ny - r * 1.8)
    ctx.lineTo(nx, ny + r * 1.8)
    ctx.stroke()
  }, [setupCtx, prep, hoopMm.width, hoopMm.height, pxPerMm])

  // 表示条件 (布色・糸色・拡大) が変わったら最初から描き直す
  useEffect(() => {
    clearBase()
    drawRange(0, cursorRef.current)
    drawNeedle()
  }, [clearBase, drawRange, drawNeedle])

  // カーソル移動: 進むなら差分だけ、戻るなら描き直し
  useEffect(() => {
    if (cursor < drawnTo.current) {
      clearBase()
      drawRange(0, cursor)
    } else if (cursor > drawnTo.current) {
      drawRange(drawnTo.current, cursor)
    }
    drawNeedle()
  }, [cursor, clearBase, drawRange, drawNeedle])

  // ---- 再生 ----
  const colorName = useCallback(
    (ci: number) => {
      const t = threads[ci]
      return t ? threadLabel(t) : ''
    },
    [threads],
  )

  useEffect(() => {
    if (!playing) return
    let raf = 0
    let last = performance.now()
    let acc = 0
    const tick = (now: number) => {
      acc += ((now - last) / 1000) * speed
      last = now
      const steps = Math.floor(acc)
      if (steps > 0) {
        acc -= steps
        const from = cursorRef.current
        let to = Math.min(prep.total, from + steps)
        if (stopAtColor) {
          for (let i = from; i < to; i++) {
            if (prep.code[i] === C_COLOR) {
              to = i + 1
              const next = prep.color[i] + 1
              setNotice(`色替え: ${next + 1} 番目の糸「${colorName(next)}」に交換してください`)
              setPlaying(false)
              break
            }
          }
        }
        if (to >= prep.total || prep.code[to - 1] === C_END) setPlaying(false)
        setCursor(to)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, stopAtColor, prep, colorName])

  const seek = useCallback(
    (c: number) => {
      setNotice(null)
      setCursor(Math.max(0, Math.min(prep.total, c)))
    },
    [prep.total],
  )
  const togglePlay = useCallback(() => {
    setNotice(null)
    if (cursorRef.current >= prep.total) setCursor(0)
    setPlaying((p) => !p)
  }, [prep.total])

  const curColor = cursor > 0 ? prep.color[Math.min(cursor, prep.total) - 1] : 0
  const prevColor = () => {
    const starts = prep.colorStart
    const cur = [...starts].reverse().find((s) => s < cursor) ?? 0
    seek(cursor - cur <= 1 ? ([...starts].reverse().find((s) => s < cur) ?? 0) : cur)
  }
  const nextColor = () => seek(prep.colorStart.find((s) => s > cursor) ?? prep.total)

  // キーボード (下の編集画面に伝わらないよう capture で止める)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation()
      const t = e.target as HTMLElement
      if (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range') return
      if (e.key === 'Escape') onClose()
      else if (e.key === ' ') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowRight') seek(cursorRef.current + (e.shiftKey ? 100 : 1))
      else if (e.key === 'ArrowLeft') seek(cursorRef.current - (e.shiftKey ? 100 : 1))
      else if (e.key === 'Home') seek(0)
      else if (e.key === 'End') seek(prep.total)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, togglePlay, seek, prep.total])

  const s = plan.summary
  const doneStitches = cursor > 0 ? prep.stitchNo[cursor - 1] : 0
  const elapsed = doneStitches / SPM + curColor * COLOR_CHANGE_MIN
  const totalMin = s.stitch_count / SPM + s.color_changes * COLOR_CHANGE_MIN
  const btn = 'rounded border border-slate-300 px-2 py-1 text-sm hover:bg-slate-100'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-label="縫製シミュレーション">
      <div className="flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-lg bg-white">
        <div className="flex items-center border-b px-4 py-2">
          <h2 className="font-semibold">縫製シミュレーション</h2>
          <span className="ml-3 text-xs text-slate-500">Space 再生/停止・←→ 1 針 (Shift で 100)・Esc 閉じる</span>
          <button className="ml-auto rounded px-2 text-xl leading-none text-slate-500 hover:bg-slate-100" onClick={onClose} aria-label="閉じる">×</button>
        </div>

        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="relative min-h-0 flex-1 overflow-auto bg-slate-200 p-4">
              <div className="relative mx-auto border border-slate-300" style={{ width: widthPx, height: heightPx }}>
                {/* 下: 縫い上がった糸 (差分描画) / 上: 針の位置 */}
                <canvas ref={baseRef} width={canvasW} height={canvasH} style={{ width: widthPx, height: heightPx }} className="absolute inset-0" />
                <canvas ref={overRef} width={canvasW} height={canvasH} style={{ width: widthPx, height: heightPx }} className="absolute inset-0" />
              </div>
              {notice && (
                <div className="sticky bottom-2 mx-auto mt-2 w-fit rounded bg-amber-100 px-3 py-2 text-sm text-amber-900 border border-amber-300">
                  ⏸ {notice} <button className="ml-2 underline" onClick={togglePlay}>続ける</button>
                </div>
              )}
            </div>

            <div className="space-y-2 border-t px-4 py-2">
              <input type="range" min={0} max={prep.total} value={cursor} className="w-full" aria-label="位置"
                onChange={(e) => seek(Number(e.target.value))} />
              <div className="flex flex-wrap items-center gap-2">
                <button className={btn} onClick={() => seek(0)} title="最初へ (Home)">⏮</button>
                <button className={btn} onClick={prevColor} title="前の色へ">⏪</button>
                <button className={`${btn} w-16`} onClick={togglePlay}>{playing ? '❚❚' : '▶'}</button>
                <button className={btn} onClick={nextColor} title="次の色へ">⏩</button>
                <button className={btn} onClick={() => seek(prep.total)} title="最後へ (End)">⏭</button>
                <label className="ml-2 flex items-center gap-2 text-xs">
                  速度
                  <input type="range" min={0} max={100} value={Math.round((Math.log10(speed) - 1) * 25)} className="w-32"
                    onChange={(e) => setSpeed(Math.round(10 ** (1 + Number(e.target.value) / 25)))} />
                  <span className="w-20 tabular-nums">{speed.toLocaleString()} 針/秒</span>
                </label>
                <span className="ml-auto text-xs tabular-nums text-slate-600">
                  {doneStitches.toLocaleString()} / {s.stitch_count.toLocaleString()} 針 ・ 約 {elapsed.toFixed(1)} / {totalMin.toFixed(1)} 分
                </span>
              </div>
            </div>
          </div>

          <aside className="w-64 space-y-3 overflow-y-auto border-l p-4 text-sm">
            <section>
              <h3 className="mb-1 font-semibold">糸替え順</h3>
              <ol className="space-y-1 text-xs">
                {threads.map((t, i) => {
                  const start = prep.colorStart[i] ?? 0
                  const state = i < curColor ? 'done' : i === curColor && cursor > 0 ? 'now' : 'todo'
                  return (
                    <li key={t.order}>
                      <button
                        className={`flex w-full items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-slate-100 ${state === 'now' ? 'bg-blue-50 font-semibold' : ''} ${state === 'done' ? 'text-slate-400' : ''}`}
                        onClick={() => seek(start)}
                        title="この色の縫い始めへ"
                      >
                        <span className="w-4 tabular-nums">{t.order}</span>
                        <span className="h-3 w-3 shrink-0 rounded-sm border" style={{ background: threadMode === 'pec' ? t.pec_hex : t.color }} />
                        <span className="flex-1 truncate">{threadLabel(t)}</span>
                        <span className="tabular-nums">{state === 'done' ? '✓' : t.stitches.toLocaleString()}</span>
                      </button>
                    </li>
                  )
                })}
              </ol>
            </section>
            <section className="space-y-1 text-xs">
              <h3 className="font-semibold text-sm">表示</h3>
              <label className="block">
                糸の色
                <select className="mt-1 w-full rounded border p-1" value={threadMode} onChange={(e) => setThreadMode(e.target.value as 'pec' | 'design')}>
                  <option value="pec">ブラザー糸 (実際の糸)</option>
                  <option value="design">デザインの色</option>
                </select>
              </label>
              <div>
                布の色
                <div className="mt-1 flex flex-wrap gap-1">
                  {FABRICS.map((f) => (
                    <button key={f.hex} title={f.name} aria-label={f.name}
                      className={`h-6 w-6 rounded border ${fabric === f.hex ? 'ring-2 ring-blue-500' : ''}`}
                      style={{ background: f.hex }} onClick={() => setFabric(f.hex)} />
                  ))}
                  <input type="color" value={fabric} className="h-6 w-6" title="任意の色" onChange={(e) => setFabric(e.target.value)} />
                </div>
              </div>
              <label className="flex items-center gap-2 pt-1">
                <input type="checkbox" checked={stopAtColor} onChange={(e) => setStopAtColor(e.target.checked)} />
                色替えで一時停止
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={showJumps} onChange={(e) => setShowJumps(e.target.checked)} />
                ジャンプ (糸切り後の移動) を表示
              </label>
              <label className="flex items-center gap-2">
                拡大
                {[1, 2, 4].map((z) => (
                  <button key={z} className={`rounded border px-2 ${zoom === z ? 'border-blue-600 bg-blue-600 text-white' : ''}`} onClick={() => setZoom(z)}>
                    {z}x
                  </button>
                ))}
              </label>
            </section>
            <section className="text-xs text-slate-600">
              <p>サイズ {s.width_mm} × {s.height_mm} mm</p>
              <p>色替え {s.color_changes} 回・糸切り {s.trims} 回</p>
              {s.warnings.map((w) => <p key={w} className="mt-1 text-amber-700">⚠ {w}</p>)}
            </section>
          </aside>
        </div>
      </div>
    </div>
  )
}
