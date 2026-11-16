// PathModel ⇔ Fabric.js オブジェクトの橋渡し
import { FabricObject, Path, Point as FPoint, util, type TMat2D } from 'fabric'
import { mapModel, toSvgPath, type PathModel } from './pathModel'

export type ShapeObject = Path & {
  stichId: string
  /** 生成時 (bake 時) のシーン座標でのモデル */
  stichModel: PathModel
  /** 生成時の変換行列。以後の移動・拡大・回転は現在行列との差分で求める */
  stichBase: TMat2D
  /** ノード編集を禁止 (フォトステッチの枠など) */
  stichNoEdit?: boolean
}

export function isShape(o: FabricObject | undefined | null): o is ShapeObject {
  return !!o && 'stichId' in o
}

/** filled = 塗り系の縫い種か (輪郭だけ縫う閉パスは塗らない) */
export function shapeStyle(filled: boolean, color: string) {
  return {
    stroke: color,
    strokeWidth: filled ? 1.5 : 2,
    strokeUniform: true,
    fill: filled ? `${color}33` : 'transparent',
  }
}

export function createShape(id: string, model: PathModel, color: string): ShapeObject {
  const p = new Path(toSvgPath(model), { ...shapeStyle(model.closed, color), fillRule: 'evenodd', objectCaching: false }) as ShapeObject
  p.stichId = id
  p.stichModel = model
  p.stichBase = p.calcTransformMatrix()
  return p
}

/** 移動・拡大・回転を反映した現在のモデル (シーン座標) */
export function currentModel(obj: ShapeObject): PathModel {
  const m = util.multiplyTransformMatrices(obj.calcTransformMatrix(), util.invertTransform(obj.stichBase))
  return mapModel(obj.stichModel, (v) => {
    const t = util.transformPoint(new FPoint(v.x, v.y), m)
    return { x: t.x, y: t.y }
  })
}

/** obj を model から作り直し、同じ重なり順に差し替える */
export function replaceShape(canvas: { getObjects(): FabricObject[]; remove(...o: FabricObject[]): unknown; insertAt(i: number, ...o: FabricObject[]): unknown }, obj: ShapeObject, model: PathModel): ShapeObject {
  const next = createShape(obj.stichId, model, obj.stroke as string)
  next.set({ selectable: obj.selectable, evented: obj.evented, fill: obj.fill, strokeWidth: obj.strokeWidth })
  const idx = canvas.getObjects().indexOf(obj)
  canvas.remove(obj)
  canvas.insertAt(Math.max(0, idx), next)
  return next
}
