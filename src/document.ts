// 編集中のデザイン (ドキュメント)。Undo/Redo の単位であり、キャンバスはこれを描画するだけ。
import type { PathModel } from './canvas/pathModel'
import { flatten } from './canvas/pathModel'
import { FILL_TYPES, type PhotoOptions, type Point, type StitchPath, type StitchType } from './types/embroidery'
import type { TextSource } from './lettering/text'
import type { Vec } from './canvas/pathModel'

/** 文字入れで作られた図形のまとまり。同じ group の図形は一緒に打ち直される */
export interface TextMeta {
  group: string
  source: TextSource
  /** この図形のアンカーの、レイアウト時 (配置前) の座標 (mm)。現在位置との対応から変形を求める */
  ref: Vec[]
}

/** 1mm あたりのピクセル数 (表示倍率)。PathModel はこの倍率のシーン座標で持つ */
export const PX_PER_MM = 5
/** 曲線を折れ線化するときの分割長 (mm) */
const FLATTEN_STEP_MM = 0.5

/** 縫製属性。形状 (座標・穴・開閉) は model 側に持つ */
export type ShapeMeta = Omit<StitchPath, 'coordinates' | 'holes' | 'closed' | 'photo'> & {
  /** フォトステッチ設定。画像本体は imageStore に置き、ここには ID だけ持つ (履歴を軽くするため) */
  photo?: PhotoOptions & { image_id: string }
  /** 文字入れの元情報 (打ち直し編集用) */
  text?: TextMeta
  /** グループ ID。同じ ID の図形は縫い順で連続し、キャンバスではまとめて選択される */
  group?: string
}

/** 画像本体 (data URL)。履歴から参照されうるので削除しない */
export const imageStore = new Map<string, string>()

export const DEFAULT_PHOTO: PhotoOptions = {
  mode: 'mono',
  colors: 4,
  spacing: 0.8,
  min_step: 0.5,
  max_step: 3.0,
  gamma: 1.0,
  invert: false,
  drop_background: true,
}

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
  satin_line: 2.5,
  running: 2.5,
  triple_running: 2.5,
  photo: 3.0,
  stitches: 3.0,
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
    satin_width: 1.5,
    auto_angle: false,
    underlay: 'edge_fill',
    color: '#1e3a8a',
    model,
    visible: true,
  }
}

const toMm = (v: { x: number; y: number }): Point => [v.x / PX_PER_MM, v.y / PX_PER_MM]

export function toStitchPath({ model, visible: _v, photo, text: _t, group: _g, ...meta }: ShapeDoc): StitchPath {
  if (meta.type === 'stitches') {
    // 読み込んだ縫いデータ: 枠の 4 隅と 0..1 の針落ちをそのまま渡す
    return { ...meta, closed: true, coordinates: model.anchors.slice(0, 4).map(toMm), holes: [] }
  }
  if (meta.type === 'photo' && photo) {
    // 角の 4 点をそのまま渡す (曲線化しない)
    const { image_id, ...opts } = photo
    const image = imageStore.get(image_id)
    if (!image) throw new Error('フォトステッチの画像データが見つかりません。フォトステッチを作り直してください')
    return {
      ...meta,
      closed: true,
      coordinates: model.anchors.slice(0, 4).map(toMm),
      holes: [],
      photo: { ...opts, image },
    }
  }
  const coordinates = flatten(model, FLATTEN_STEP_MM * PX_PER_MM).map(toMm)
  const holes = FILL_TYPES.includes(meta.type) ? (model.holes ?? []).map((h) => h.map(toMm)) : []
  return { ...meta, closed: model.closed, coordinates, holes }
}

export function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(r.result as string)
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

/** 塗り表示するか (閉パス かつ 塗り系の縫い種) */
export const isFilled = (s: ShapeDoc) => s.model.closed && FILL_TYPES.includes(s.type)

export function moveItem<T>(arr: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= arr.length || to >= arr.length) return arr
  const next = arr.slice()
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}
