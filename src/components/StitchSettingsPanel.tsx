import { useRef, useState, type ReactNode } from 'react'
import { ChevronDown, ChevronRight, ChevronUp, RotateCcw } from 'lucide-react'
import { DEFAULT_LENGTH, type ShapeDoc, type ShapeMeta } from '../document'
import { TYPE_LABEL } from '../labels'
import { FILL_TYPES, type StitchType, type Underlay } from '../types/embroidery'

interface Props {
  shape: ShapeDoc
  /** 選べる縫い種 */
  types: StitchType[]
  onUpdate: (patch: Partial<ShapeMeta>) => void
  /** フォトステッチの設定欄 */
  photoFields?: ReactNode
}

/** 既定値 (図形を作ったときと同じ) */
const DEFAULTS = { angle: 45, density: 0.4, pull_compensation: 0.3, satin_width: 1.5 }

type GuideKey = 'type' | 'underlay' | 'density' | 'angle' | 'satin_width' | 'stitch_length' | 'pull_compensation'

// ---- 縫い種・下打ちの図 (線アイコン) ----
const TYPE_ICON: Partial<Record<StitchType, ReactNode>> = {
  fill_tatami: <path d="M3 5h22M3 9h22M3 13h22M3 17h22M3 21h22M9 5v4M17 9v4M9 13v4M17 17v4" />,
  fill_satin: <path d="M4 4 L24 8 M4 8 L24 12 M4 12 L24 16 M4 16 L24 20 M4 20 L24 24" />,
  satin_line: <path d="M3 18 L6 10 L9 18 L12 10 L15 18 L18 10 L21 18 L24 10" />,
  running: <path d="M3 14h4M10 14h4M17 14h4M24 14h2" />,
  triple_running: <path d="M3 12h22M3 14h22M3 16h22" />,
  photo: <path d="M4 6h20v16H4zM8 18l5-6 4 4 3-3 4 5" />,
  stitches: <path d="M4 20 L9 8 L14 20 L19 8 L24 20" />,
}

const UNDERLAY_ICON: Record<Exclude<Underlay, 'none'>, ReactNode> = {
  edge: <rect x="4" y="6" width="20" height="16" rx="1" />,
  fill: <path d="M4 22 L7 6 L10 22 L13 6 L16 22 L19 6 L22 22 L24 10" />,
  edge_fill: <path d="M4 6h20v16H4z M7 19 L10 9 L13 19 L16 9 L19 19 L21 11" />,
}
const UNDERLAY_TITLE: Record<Underlay, string> = { none: 'なし', edge: '輪郭ラン', fill: '充填', edge_fill: '輪郭ラン + 充填' }

const Glyph = ({ children, size = 28 }: { children: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 28 28" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" aria-hidden>
    {children}
  </svg>
)

const GUIDE: Record<GuideKey, { title: string; text: string; art: ReactNode }> = {
  type: { title: 'ぬい種', text: '図形をどう縫うか。面はタタミ (平らで丈夫) かサテン (光沢・細い部分向き)、線はランニング・トリプル・サテン。', art: <path d="M10 20h60M10 30h60M10 40h60M10 50h60M30 20v10M50 30v10M30 40v10" /> },
  underlay: { title: '下打ち', text: '上縫いの前に縫う土台。布の伸びやパッカリングを抑え、上縫いをふっくらさせます。輪郭ラン = 縁の形を保つ / 充填 = 面全体を支える。', art: <><rect x="10" y="12" width="60" height="44" strokeDasharray="3 2" /><path d="M14 52 L20 16 L26 52 L32 16 L38 52 L44 16 L50 52 L56 16 L62 52 L66 20" /></> },
  density: { title: '糸密度', text: '1mm あたりの糸の本数。大きいほど目が詰まって布が透けませんが、硬くなり針数も増えます。標準は 2.5 本/mm 前後。', art: <path d="M10 14h60M10 20h60M10 26h60M10 32h60M10 38h60M10 44h60M10 50h60" /> },
  angle: { title: 'ぬい角度', text: '面を縫う糸の向き。隣り合う面で角度を変えると光の反射が変わり、立体感が出ます。', art: <><circle cx="40" cy="34" r="22" /><path d="M40 34 L58 22" /><path d="M52 21 L58 22 L56 27" /></> },
  satin_width: { title: 'サテン幅', text: '線をサテンで縫うときの幅。細すぎると潰れ、7mm を超えると糸が浮きやすくなります。', art: <path d="M10 44 L16 24 L22 44 L28 24 L34 44 L40 24 L46 44 L52 24 L58 44 L64 24 L70 44" /> },
  stitch_length: { title: 'ぬいピッチ', text: '1 針の長さ。短いと曲線がなめらか、長いと速く縫えます。タタミは 3〜4mm、ランニングは 2〜2.5mm が目安。', art: <><path d="M10 34h60" /><circle cx="10" cy="34" r="2" /><circle cx="30" cy="34" r="2" /><circle cx="50" cy="34" r="2" /><circle cx="70" cy="34" r="2" /></> },
  pull_compensation: { title: '縮み補正', text: '糸に引かれて面が細くなる分、縫い幅を外側へ広げる量。伸びる布ほど大きくします。', art: <><rect x="20" y="14" width="40" height="40" stroke="#22d3ee" /><path d="M14 20h52M14 28h52M14 36h52M14 44h52M14 52h52" /></> },
}

/** 数値入力 + 上下ボタン + 単位 */
function Spin({ value, step, min, max, unit, onChange, onFocus }: { value: number; step: number; min?: number; max?: number; unit: string; onChange: (v: number) => void; onFocus: () => void }) {
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, +v.toFixed(3)))
  return (
    <div className="flex items-center gap-1">
      <div className="flex items-stretch rounded border border-slate-300 bg-white">
        <input type="number" value={+value.toFixed(2)} step={step} min={min} max={max} className="w-14 border-0 px-1 py-0.5 text-xs outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          onFocus={onFocus} onChange={(e) => e.target.value !== '' && onChange(clamp(Number(e.target.value)))} />
        <div className="flex flex-col border-l border-slate-300">
          <button className="px-0.5 text-slate-500 hover:bg-slate-100" aria-label="増やす" onClick={() => onChange(clamp(value + step))}><ChevronUp size={10} /></button>
          <button className="px-0.5 text-slate-500 hover:bg-slate-100" aria-label="減らす" onClick={() => onChange(clamp(value - step))}><ChevronDown size={10} /></button>
        </div>
      </div>
      <span className="text-xs text-slate-600">{unit}</span>
    </div>
  )
}

/** ぬい角度のダイヤル (キャンバスと同じ向き: 右 = 0°、時計回り) */
function AngleDial({ angle, disabled, onChange }: { angle: number; disabled?: boolean; onChange: (deg: number) => void }) {
  const ref = useRef<SVGSVGElement>(null)
  const set = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect()
    const deg = Math.round((Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) / Math.PI)
    onChange(((deg % 180) + 180) % 180)
  }
  const t = (angle * Math.PI) / 180
  return (
    <svg ref={ref} width={56} height={56} viewBox="-30 -30 60 60" className={disabled ? 'opacity-40' : 'cursor-pointer'}
      onPointerDown={(e) => {
        if (disabled) return
        ;(e.target as Element).setPointerCapture(e.pointerId)
        set(e)
      }}
      onPointerMove={(e) => !disabled && e.buttons === 1 && set(e)}>
      <circle r="26" fill="#fff" stroke="#94a3b8" />
      <path d={`M${-22 * Math.cos(t)} ${-22 * Math.sin(t)} L${22 * Math.cos(t)} ${22 * Math.sin(t)}`} stroke="#cbd5e1" strokeDasharray="2 2" />
      <path d={`M0 0 L${22 * Math.cos(t)} ${22 * Math.sin(t)}`} stroke="#dc2626" strokeWidth={2} strokeLinecap="round" />
      <circle r="2" fill="#dc2626" />
    </svg>
  )
}

interface RowProps { k: GuideKey; label: string; children: ReactNode; reset?: () => void; active: boolean; onHover: (k: GuideKey) => void }

/** 設定 1 項目の行 (ラベル・入力・既定値に戻す) */
function SettingRow({ k, label, children, reset, active, onHover }: RowProps) {
  return (
    <div className={`flex items-start gap-2 border-b border-slate-200 px-2 py-2 ${active ? 'bg-blue-50/60' : ''}`}
      onMouseEnter={() => onHover(k)} onFocusCapture={() => onHover(k)}>
      <span className="w-20 shrink-0 pt-0.5 text-xs">{label}</span>
      <div className="min-w-0 flex-1">{children}</div>
      {reset && (
        <button className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700" title="既定値に戻す" aria-label={`${label}を既定値に戻す`} onClick={reset}>
          <RotateCcw size={13} />
        </button>
      )}
    </div>
  )
}

/** ぬい方設定タブ: 項目ごとの行 + 既定値に戻す + ガイド */
export function StitchSettingsPanel({ shape, types, onUpdate, photoFields }: Props) {
  const [guide, setGuide] = useState<GuideKey>('type')
  const [showGuide, setShowGuide] = useState(true)
  const [open, setOpen] = useState(true)
  const t = shape.type
  const isFill = FILL_TYPES.includes(t)
  const isSatinLine = t === 'satin_line'
  const isSpecial = t === 'photo' || t === 'stitches'
  const autoAngle = t === 'fill_satin' && shape.auto_angle


  const section = isFill ? '面のぬい方' : t === 'photo' ? 'フォトステッチ' : t === 'stitches' ? '縫いデータ' : '線のぬい方'

  return (
    <div className="flex flex-col gap-2">
      {/* ぬい種 */}
      <div onMouseEnter={() => setGuide('type')}>
        <p className="mb-1 text-xs text-slate-600">ぬい種: <span className="font-medium text-slate-800">{TYPE_LABEL[t]}</span></p>
        <div className="flex flex-wrap gap-1">
          {types.map((x) => (
            <button key={x} title={TYPE_LABEL[x]} aria-pressed={x === t}
              className={`rounded border p-0.5 ${x === t ? 'border-blue-500 bg-blue-100 text-blue-700' : 'border-slate-300 text-slate-600 hover:bg-slate-100'}`}
              onClick={() => x !== t && onUpdate({ type: x, stitch_length: DEFAULT_LENGTH[x] })}>
              <Glyph>{TYPE_ICON[x]}</Glyph>
            </button>
          ))}
        </div>
      </div>

      <div className="rounded border border-slate-300 bg-slate-50">
        <button className="flex w-full items-center gap-1 border-b border-slate-300 px-2 py-1 text-left text-xs font-medium text-blue-700" onClick={() => setOpen((v) => !v)}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{section}
        </button>
        {open && (
          <div>
            {isSpecial && <div className="space-y-2 p-2 text-sm">{photoFields ?? <p className="text-xs text-slate-600">読み込んだ縫いデータは枠で移動・拡大・回転できます。</p>}</div>}

            {(isFill || isSatinLine) && (
              <SettingRow active={guide === 'underlay'} onHover={setGuide} k="underlay" label="下打ち" reset={() => onUpdate({ underlay: isSatinLine ? 'edge' : 'edge_fill' })}>
                <label className="mb-1 flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={shape.underlay !== 'none'} onChange={(e) => onUpdate({ underlay: e.target.checked ? (isSatinLine ? 'edge' : 'edge_fill') : 'none' })} />
                  下打ちする
                </label>
                <div className="flex gap-1">
                  {(isSatinLine ? (['edge'] as const) : (['edge', 'fill', 'edge_fill'] as const)).map((u) => (
                    <button key={u} disabled={shape.underlay === 'none'} title={isSatinLine ? '中心ラン' : UNDERLAY_TITLE[u]} aria-pressed={shape.underlay === u}
                      className={`rounded border p-0.5 disabled:opacity-35 ${shape.underlay === u ? 'border-blue-500 bg-blue-100 text-blue-700' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-100'}`}
                      onClick={() => onUpdate({ underlay: u })}>
                      <Glyph size={24}>{UNDERLAY_ICON[u]}</Glyph>
                    </button>
                  ))}
                </div>
              </SettingRow>
            )}

            {(isFill || isSatinLine) && (
              <SettingRow active={guide === 'density'} onHover={setGuide} k="density" label="糸密度" reset={() => onUpdate({ density: DEFAULTS.density })}>
                <Spin value={1 / shape.density} step={0.1} min={0.5} max={10} unit="本/mm" onFocus={() => setGuide('density')}
                  onChange={(v) => onUpdate({ density: +(1 / Math.max(0.1, v)).toFixed(3) })} />
                <p className="mt-0.5 text-[11px] text-slate-500">= {isSatinLine ? '針目間隔' : '行間隔'} {shape.density.toFixed(2)} mm</p>
              </SettingRow>
            )}

            {isFill && (
              <SettingRow active={guide === 'angle'} onHover={setGuide} k="angle" label="ぬい角度" reset={() => onUpdate({ angle: DEFAULTS.angle })}>
                <div className="space-y-1 text-xs">
                  <label className="flex items-center gap-1">
                    <input type="radio" checked={!autoAngle} onChange={() => onUpdate({ auto_angle: false })} />手動 (直線)
                  </label>
                  <div className="flex items-center gap-2 pl-4">
                    <AngleDial angle={shape.angle} disabled={autoAngle} onChange={(angle) => onUpdate({ angle })} />
                    {!autoAngle && <Spin value={shape.angle} step={5} min={-180} max={180} unit="度" onFocus={() => setGuide('angle')} onChange={(angle) => onUpdate({ angle })} />}
                  </div>
                  <label className={`flex items-center gap-1 ${t === 'fill_satin' ? '' : 'opacity-40'}`} title={t === 'fill_satin' ? '' : 'サテン縫いのときに選べます'}>
                    <input type="radio" disabled={t !== 'fill_satin'} checked={autoAngle} onChange={() => onUpdate({ auto_angle: true })} />自動 (線の流れに沿う)
                  </label>
                </div>
              </SettingRow>
            )}

            {isSatinLine && (
              <SettingRow active={guide === 'satin_width'} onHover={setGuide} k="satin_width" label="サテン幅" reset={() => onUpdate({ satin_width: DEFAULTS.satin_width })}>
                <Spin value={shape.satin_width} step={0.1} min={0.3} max={10} unit="mm" onFocus={() => setGuide('satin_width')} onChange={(v) => onUpdate({ satin_width: v })} />
              </SettingRow>
            )}

            {!isSatinLine && !isSpecial && (
              <SettingRow active={guide === 'stitch_length'} onHover={setGuide} k="stitch_length" label={t === 'fill_satin' ? '最大針目' : 'ぬいピッチ'} reset={() => onUpdate({ stitch_length: DEFAULT_LENGTH[t] })}>
                <Spin value={shape.stitch_length} step={0.1} min={0.5} max={12} unit="mm" onFocus={() => setGuide('stitch_length')} onChange={(v) => onUpdate({ stitch_length: v })} />
              </SettingRow>
            )}

            {(isFill || isSatinLine) && (
              <SettingRow active={guide === 'pull_compensation'} onHover={setGuide} k="pull_compensation" label="縮み補正" reset={() => onUpdate({ pull_compensation: DEFAULTS.pull_compensation })}>
                <Spin value={shape.pull_compensation} step={0.05} min={0} max={2} unit="mm" onFocus={() => setGuide('pull_compensation')} onChange={(v) => onUpdate({ pull_compensation: v })} />
              </SettingRow>
            )}
          </div>
        )}
      </div>

      {/* ガイド */}
      {showGuide && (
        <div className="rounded border border-slate-300 bg-white p-2">
          <p className="text-xs font-medium">{GUIDE[guide].title}</p>
          <svg viewBox="0 0 80 68" className="mx-auto my-1 h-20 w-28" fill="none" stroke="#0f172a" strokeWidth={1.25} strokeLinejoin="round" aria-hidden>{GUIDE[guide].art}</svg>
          <p className="text-[11px] leading-relaxed text-slate-600">{GUIDE[guide].text}</p>
        </div>
      )}
      <button className="self-start rounded border border-slate-300 px-2 py-0.5 text-xs hover:bg-slate-100" onClick={() => setShowGuide((v) => !v)}>
        {showGuide ? 'ガイドを隠す' : 'ガイドを表示'}
      </button>
    </div>
  )
}
