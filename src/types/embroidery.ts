// バックエンドとの共有データ構造 (仕様書 2.3 の JSON payload 準拠)
// 座標の単位はすべて mm、原点はフープ左上。

export type StitchType = 'fill_tatami' | 'fill_satin' | 'satin_line' | 'running' | 'triple_running' | 'photo' | 'stitches'

/** 読み込んだ縫いデータの 1 色分の針落ち列 */
export interface StitchDataBlock {
  color: string
  points: Point[]
}

export interface ImportPesResponse {
  version: string
  label: string
  stitch_count: number
  jumps: number
  trims: number
  width_mm: number
  height_mm: number
  threads: { color: string; number: string | null; name: string }[]
  /** 図案の左上を原点とする mm */
  blocks: StitchDataBlock[]
}

export const FILL_TYPES: StitchType[] = ['fill_tatami', 'fill_satin']
/** 閉パスは塗りのほか、輪郭だけを縫うライン系も選べる */
export const CLOSED_TYPES: StitchType[] = ['fill_tatami', 'fill_satin', 'satin_line', 'running', 'triple_running']
export const OPEN_TYPES: StitchType[] = ['running', 'triple_running', 'satin_line']

export type Point = [number, number]

/** 下縫い。fill はタタミ=直交タタミ / サテン=ジグザグ */
export type Underlay = 'none' | 'edge' | 'fill' | 'edge_fill'

/** フォトステッチの設定 (画像本体は除く) */
export interface PhotoOptions {
  mode: 'mono' | 'color'
  colors: number
  /** 行間隔 (mm) */
  spacing: number
  /** 最も暗い所の針目間隔 (mm) */
  min_step: number
  /** 最も明るい所の針目間隔 (mm) */
  max_step: number
  /** >1 で暗部を強調 */
  gamma: number
  /** 濃色の布に淡色の糸で縫う */
  invert: boolean
  /** color: 背景色を縫わない / mono: ほぼ白の所を縫わない */
  drop_background: boolean
}

export interface StitchPath {
  id: string
  type: StitchType
  /** 縫い方向 (度)。fill 系のみ使用 */
  angle: number
  /** 行間隔 (mm)。fill 系のみ使用 */
  density: number
  /** プルコンペンセーション (mm) */
  pull_compensation: number
  /** 針目長さ (mm)。サテンでは分割する最大針目長 */
  stitch_length: number
  /** サテン (ライン) の幅 (mm) */
  satin_width: number
  /** パスが閉じているか */
  closed: boolean
  /** サテン塗りの向きを線の流れに合わせて自動で決める (文字向き) */
  auto_angle: boolean
  /** 下縫い (fill 系・サテンライン) */
  underlay: Underlay
  /** 糸色 (#rrggbb) */
  color: string
  coordinates: Point[]
  /** 穴 (fill 系のみ) */
  holes: Point[][]
  /** フォトステッチ (coordinates は画像の [左上, 右上, 右下, 左下]) */
  photo?: PhotoOptions & { image: string }
  /** 読み込んだ縫いデータ (coordinates は枠の 4 隅、points は枠に対する 0..1) */
  stitch_blocks?: StitchDataBlock[]
}

export interface GenerateRequest {
  paths: StitchPath[]
}

export interface StitchBlock {
  id: string
  color: string
  points: Point[]
}

export interface AutoPunchOptions {
  colors: number
  min_area_mm2: number
  simplify_mm: number
  drop_background: boolean
  outline: boolean
  outline_width_mm: number
  outline_color: 'same' | 'dark'
}

export interface AutoPunchShape {
  type: StitchType
  color: string
  angle: number
  closed: boolean
  satin_width: number
  /** 元画像のピクセル座標 */
  coordinates: Point[]
  holes: Point[][]
}

export interface AutoPunchResponse {
  image_width: number
  image_height: number
  shapes: AutoPunchShape[]
}

export interface ExportRequest extends GenerateRequest {
  name: string
  hoop_width_mm: number
  hoop_height_mm: number
  /** PES バージョン。6 = 糸表 (RGB・色番号) を保存 / 1 = PEC 64 色のみ (互換重視) */
  version?: 1 | 6
}

export interface ExportThread {
  order: number
  /** デザイン上の色 */
  color: string
  pec_index: number
  pec_name: string
  pec_hex: string
  /** ブラザー刺しゅう糸の色番号 */
  number: string | null
  stitches: number
}

export type ExportSummary = ExportResponse['summary']

/** シミュレータ用の縫製プラン (PES と同じコマンド列) */
export interface PlanResponse {
  /** コマンド座標 (0.1mm) の原点のデザイン座標 (mm) */
  origin_mm: [number, number]
  /** [x, y, code]  code: 0=針落ち 1=ジャンプ 2=糸切り 3=色替え 4=終了 */
  commands: [number, number, number][]
  summary: ExportSummary
}

export interface ExportResponse {
  filename: string
  data_base64: string
  summary: {
    stitch_count: number
    trims: number
    jumps: number
    color_changes: number
    width_mm: number
    height_mm: number
    threads: ExportThread[]
    warnings: string[]
  }
}

export interface CutlineRequest extends GenerateRequest {
  /** 縫い上がりの外周からの余白 (mm) */
  margin_mm: number
  /** contour = 形に沿う / hull = 凸包 (外接する凸形状) */
  mode: 'contour' | 'hull'
  smooth: boolean
  hoop_width_mm: number
  hoop_height_mm: number
}

export interface CutlineResponse {
  /** 閉じた外周 (mm, フープ座標) */
  paths: Point[][]
  length_mm: number
  width_mm: number
  height_mm: number
  svg: string
  dxf: string
}

export type FabricKey = 'woven_stable' | 'woven' | 'pile' | 'knit'

export interface AnalysisRequest extends GenerateRequest {
  fabric: FabricKey
  /** ミシンの縫製速度 (針/分) */
  spm: number
}

export interface Heatmap {
  origin: [number, number]
  cell_mm: number
  cols: number
  rows: number
  /** 行優先。糸の長さ / 布の面積 (mm/mm²) */
  values: number[]
  max: number
  warn: number
  danger: number
}

export interface ShapeAnalysis {
  id: string
  type: StitchType
  area_mm2: number
  density: number
  angle: number
  span_mm: number
  shrink_mm: number
  push_mm: number
  recommended_pull: number
  current_pull: number
  residual_mm: number
  status: 'ok' | 'warn' | 'danger'
  message: string
  /** 縫い上がり予測の外形 (mm)。塗りのみ */
  predicted: Point[]
}

export interface AnalysisResponse {
  fabric: { key: FabricKey; label: string; stretch: number }
  spm: number
  totals: { stitches: number; trims: number; color_changes: number; top_m: number; bobbin_m: number }
  time: { sewing_min: number; color_change_min: number; trim_min: number; total_min: number }
  threads: (ExportThread & { top_m: number; bobbin_m: number })[]
  heatmap: Heatmap | null
  shapes: ShapeAnalysis[]
  warnings: string[]
}

export interface GenerateResponse {
  blocks: StitchBlock[]
  stats: {
    stitch_count: number
    thread_length_m: number
    bobbin_length_m: number
    estimated_minutes: number
  }
}
