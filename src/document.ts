// 編集中のデザイン (ドキュメント)。Undo/Redo の単位であり、キャンバスはこれを描画するだけ。
import type { PathModel } from './canvas/pathModel'
import { flatten } from './canvas/pathModel'
import type { Point, StitchPath, StitchType } from './types/embroidery'

/** 1mm あたりのピクセル数 (表示倍率)。PathModel はこの倍率のシーン座標で持つ */
export const PX_PER_MM = 5
/** 曲線を折れ線化するときの分割長 (mm) */
const FLATTEN_STEP_MM = 0.5

export type ShapeMeta = Omit<StitchPath, 'coordinates'>

export interface ShapeDoc extends ShapeMeta {
  model: PathModel
  /** false の図形は表示もせず、縫製データにも含めない */
  visible: boolean
}

/** 配列の並び = 縫い順 */
export type DesignDoc = ShapeDoc[]

/** 縫い種ごとの推奨針目長 (mm) */
export const DEFAULT_LENGTH: Record<StitchType, number> = {
  fill_tatami: 4.0,
  fill_satin: 7.0,
  running: 2.5,
  triple_running: 2.5,
}

export function newShape(model: PathModel): ShapeDoc {
  const closed = model.closed
  return {
    id: `obj_${crypto.randomUUID().slice(0, 8)}`,
    type: closed ? 'fill_tatami' : 'running',
    angle: 45,
    density: 0.4,
    pull_compensation: 0.3,
    stitch_length: closed ? DEFAULT_LENGTH.fill_tatami : DEFAULT_LENGTH.running,
    underlay: 'edge_fill',
    color: '#1e3a8a',
    model,
    visible: true,
  }
}

export function toStitchPath({ model, visible: _v, ...meta }: ShapeDoc): StitchPath {
  const coordinates: Point[] = flatten(model, FLATTEN_STEP_MM * PX_PER_MM).map((v) => [v.x / PX_PER_MM, v.y / PX_PER_MM])
  return { ...meta, coordinates }
}

export function moveItem<T>(arr: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= arr.length || to >= arr.length) return arr
  const next = arr.slice()
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}
