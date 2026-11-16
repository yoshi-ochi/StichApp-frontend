// バックエンドとの共有データ構造 (仕様書 2.3 の JSON payload 準拠)
// 座標の単位はすべて mm、原点はフープ左上。

export type StitchType = 'fill_tatami' | 'fill_satin' | 'running' | 'triple_running'

export const CLOSED_TYPES: StitchType[] = ['fill_tatami', 'fill_satin']
export const OPEN_TYPES: StitchType[] = ['running', 'triple_running']

export type Point = [number, number]

/** 下縫い。fill はタタミ=直交タタミ / サテン=ジグザグ */
export type Underlay = 'none' | 'edge' | 'fill' | 'edge_fill'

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
  /** 下縫い (fill 系のみ) */
  underlay: Underlay
  /** 糸色 (#rrggbb) */
  color: string
  coordinates: Point[]
}

export interface GenerateRequest {
  paths: StitchPath[]
}

export interface StitchBlock {
  id: string
  color: string
  points: Point[]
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
