// プロジェクトファイル (.stich.json): デザイン・画像・下絵の配置を 1 ファイルにまとめる
import { mapModel, type PathModel } from './canvas/pathModel'
import { normalizeGroups } from './groups'
import { PX_PER_MM, imageStore, newShape, type DesignDoc, type ShapeDoc } from './document'
import type { StitchType } from './types/embroidery'

export const PROJECT_FORMAT = 'stichapp-project'
export const PROJECT_VERSION = 1
export const PROJECT_EXT = '.stich.json'

/** 下絵の画像と配置 (Fabric の変形値) */
export interface ReferenceState {
  dataUrl: string
  name: string
  left: number
  top: number
  scaleX: number
  scaleY: number
  angle: number
  flipX: boolean
  flipY: boolean
}

export interface ReferenceOptionsState {
  opacity: number
  locked: boolean
  grayscale: boolean
  invert: boolean
}

export interface ProjectFile {
  format: typeof PROJECT_FORMAT
  version: number
  saved_at: string
  name: string
  hoop_mm: { width: number; height: number }
  /** shapes の座標系 (1mm あたりの px)。読み込み時に現在の倍率へ換算する */
  px_per_mm: number
  shapes: DesignDoc
  /** フォトステッチが参照する画像 (data URL) */
  images: Record<string, string>
  reference: ReferenceState | null
  reference_options: ReferenceOptionsState
}

export interface ProjectInput {
  name: string
  hoop: { width: number; height: number }
  shapes: DesignDoc
  reference: ReferenceState | null
  referenceOptions: ReferenceOptionsState
}

export function serializeProject(p: ProjectInput): ProjectFile {
  const images: Record<string, string> = {}
  for (const s of p.shapes) {
    const id = s.photo?.image_id
    const data = id ? imageStore.get(id) : undefined
    if (id && data) images[id] = data
  }
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    saved_at: new Date().toISOString(),
    name: p.name,
    hoop_mm: p.hoop,
    px_per_mm: PX_PER_MM,
    shapes: p.shapes,
    images,
    reference: p.reference,
    reference_options: p.referenceOptions,
  }
}

// ---- 読み込み (検証付き) ----

const STITCH_TYPES: StitchType[] = ['fill_tatami', 'fill_satin', 'satin_line', 'running', 'triple_running', 'photo', 'stitches']
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isVec = (v: unknown) => isObj(v) && isNum(v.x) && isNum(v.y)

function validModel(m: unknown): m is PathModel {
  if (!isObj(m) || typeof m.closed !== 'boolean' || !Array.isArray(m.anchors)) return false
  const anchorsOk = m.anchors.every(
    (a) => isVec(a) && (!isObj(a) || ((a.hin === undefined || isVec(a.hin)) && (a.hout === undefined || isVec(a.hout)))),
  )
  const holesOk = m.holes === undefined || (Array.isArray(m.holes) && m.holes.every((h) => Array.isArray(h) && h.every(isVec)))
  return anchorsOk && holesOk && m.anchors.length >= (m.closed ? 3 : 2)
}

export interface LoadedProject {
  project: ProjectFile
  warnings: string[]
}

export function parseProject(text: string): LoadedProject {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new Error('プロジェクトファイルを読めません (JSON ではありません)')
  }
  if (!isObj(raw) || raw.format !== PROJECT_FORMAT) throw new Error('StichApp のプロジェクトファイルではありません')
  if (!isNum(raw.version) || raw.version > PROJECT_VERSION) {
    throw new Error('新しいバージョンの StichApp で保存されたファイルです。アプリを更新してください')
  }
  const warnings: string[] = []
  const images = isObj(raw.images) ? (raw.images as Record<string, string>) : {}
  const scale = isNum(raw.px_per_mm) && raw.px_per_mm > 0 ? PX_PER_MM / raw.px_per_mm : 1

  const shapes: ShapeDoc[] = []
  const list = Array.isArray(raw.shapes) ? raw.shapes : []
  list.forEach((s, i) => {
    if (!isObj(s) || !validModel(s.model) || !STITCH_TYPES.includes(s.type as StitchType)) {
      warnings.push(`${i + 1} 番目の図形が壊れているため読み込みませんでした`)
      return
    }
    const model = scale === 1 ? s.model : mapModel(s.model, (v) => ({ x: v.x * scale, y: v.y * scale }))
    // 足りない項目は既定値で補う (古いファイルとの互換)
    const shape = { ...newShape(model), ...(s as Partial<ShapeDoc>), model } as ShapeDoc
    if (typeof shape.id !== 'string' || shapes.some((x) => x.id === shape.id)) shape.id = newShape(model).id
    if (shape.type === 'photo' && (!shape.photo || !images[shape.photo.image_id])) {
      warnings.push(`フォトステッチ ${i + 1} の画像がファイルに含まれていません`)
    }
    // 旧形式: 文字は 1 回の挿入分を 1 グループにする
    shapes.push(shape.text && !shape.group ? { ...shape, group: shape.text.group } : shape)
  })

  let reference: ReferenceState | null = null
  if (isObj(raw.reference)) {
    const r = raw.reference
    if (typeof r.dataUrl === 'string' && r.dataUrl.startsWith('data:image/') && isNum(r.scaleX) && isNum(r.scaleY)) {
      reference = {
        dataUrl: r.dataUrl,
        name: typeof r.name === 'string' ? r.name : 'reference',
        left: (isNum(r.left) ? r.left : 0) * scale,
        top: (isNum(r.top) ? r.top : 0) * scale,
        scaleX: r.scaleX * scale,
        scaleY: r.scaleY * scale,
        angle: isNum(r.angle) ? r.angle : 0,
        flipX: r.flipX === true,
        flipY: r.flipY === true,
      }
    } else {
      warnings.push('下絵の情報が壊れているため読み込みませんでした')
    }
  }

  const ro = isObj(raw.reference_options) ? raw.reference_options : {}
  const project: ProjectFile = {
    format: PROJECT_FORMAT,
    version: raw.version,
    saved_at: typeof raw.saved_at === 'string' ? raw.saved_at : '',
    name: typeof raw.name === 'string' && raw.name ? raw.name : 'StichApp',
    hoop_mm: isObj(raw.hoop_mm) && isNum(raw.hoop_mm.width) && isNum(raw.hoop_mm.height)
      ? { width: raw.hoop_mm.width, height: raw.hoop_mm.height }
      : { width: 100, height: 100 },
    px_per_mm: PX_PER_MM,
    shapes: normalizeGroups(shapes),
    images,
    reference,
    reference_options: {
      opacity: isNum(ro.opacity) ? ro.opacity : 0.5,
      locked: ro.locked !== false,
      grayscale: ro.grayscale === true,
      invert: ro.invert === true,
    },
  }
  return { project, warnings }
}

export function downloadProject(p: ProjectFile) {
  const blob = new Blob([JSON.stringify(p)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${(p.name || 'StichApp').replace(/[\\/:*?"<>|]+/g, '_')}${PROJECT_EXT}`
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
