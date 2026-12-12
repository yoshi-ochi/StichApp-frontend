import type { ReactNode } from 'react'
import { PX_PER_MM } from '../document'

const SIZE = 20

/** キャンバスの上・左の mm 定規 (枠の中心が 0) */
export function Rulers({ show, hoopMm, children }: { show: boolean; hoopMm: { width: number; height: number }; children: ReactNode }) {
  if (!show) return <>{children}</>
  return (
    <div className="inline-grid" style={{ gridTemplateColumns: `${SIZE}px auto`, gridTemplateRows: `${SIZE}px auto` }}>
      <div className="border-b border-r border-slate-300 bg-white text-center text-[9px] leading-5 text-slate-400">mm</div>
      <Ruler lengthMm={hoopMm.width} horizontal />
      <Ruler lengthMm={hoopMm.height} />
      {children}
    </div>
  )
}

function Ruler({ lengthMm, horizontal }: { lengthMm: number; horizontal?: boolean }) {
  const len = lengthMm * PX_PER_MM + 2 // キャンバスの枠線 1px × 2
  const half = lengthMm / 2
  const ticks = []
  for (let mm = 0; mm <= lengthMm; mm++) {
    const v = mm - half
    const p = 1 + mm * PX_PER_MM
    const t = v % 10 === 0 ? 10 : v % 5 === 0 ? 6 : 3
    ticks.push(horizontal
      ? <line key={mm} x1={p} x2={p} y1={SIZE} y2={SIZE - t} />
      : <line key={mm} y1={p} y2={p} x1={SIZE} x2={SIZE - t} />)
    if (v % 10 === 0) {
      ticks.push(horizontal
        ? <text key={`t${mm}`} x={p + 2} y={9} stroke="none" fill="currentColor">{v}</text>
        : <text key={`t${mm}`} x={9} y={p + 2} stroke="none" fill="currentColor" transform={`rotate(-90 9 ${p + 2})`} textAnchor="end">{v}</text>)
    }
  }
  return (
    <svg width={horizontal ? len : SIZE} height={horizontal ? SIZE : len} className={`bg-white text-slate-500 ${horizontal ? 'border-b' : 'border-r'} border-slate-300`}
      stroke="currentColor" strokeWidth={1} fontSize={9} shapeRendering="crispEdges" aria-hidden>
      {ticks}
    </svg>
  )
}
