import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import {
  Canvas,
  FabricImage,
  FabricObject,
  Group,
  Point as FPoint,
  Polygon,
  Polyline,
  Rect,
  filters,
  util,
  type TPointerEventInfo,
} from 'fabric'
import type { Point, StitchBlock } from '../types/embroidery'

/** 1mm あたりのピクセル数 (表示倍率) */
export const PX_PER_MM = 5

export type Tool = 'select' | 'closed' | 'open'

export interface ReferenceOptions {
  opacity: number
  locked: boolean
  grayscale: boolean
  invert: boolean
}

export interface CanvasHandle {
  loadReference: (file: File) => Promise<void>
  removeShape: (id: string) => void
  /** 全シェイプの現在座標 (mm) を返す */
  getGeometry: () => Record<string, Point[]>
  showStitches: (blocks: StitchBlock[]) => void
  clearStitches: () => void
}

interface Props {
  ref: Ref<CanvasHandle>
  hoopMm: { width: number; height: number }
  tool: Tool
  reference: ReferenceOptions
  colors: Record<string, string>
  onShapeCreated: (id: string, kind: 'closed' | 'open') => void
  onSelect: (id: string | null) => void
}

const SHAPE_ID = 'stichId'
const SNAP_PX = 8

type Tagged = FabricObject & { [SHAPE_ID]?: string }

function absolutePoints(obj: Polygon | Polyline): Point[] {
  const m = obj.calcTransformMatrix()
  return obj.points.map((p) => {
    const t = util.transformPoint(new FPoint(p.x - obj.pathOffset.x, p.y - obj.pathOffset.y), m)
    return [t.x / PX_PER_MM, t.y / PX_PER_MM]
  })
}

export function EmbroideryCanvas({ ref, hoopMm, tool, reference, colors, onShapeCreated, onSelect }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<Canvas | null>(null)
  const refImage = useRef<FabricImage | null>(null)
  const stitchLayer = useRef<Group | null>(null)
  const draft = useRef<{ points: FPoint[]; preview: Polyline | null }>({ points: [], preview: null })
  // イベントハンドラから最新の props を参照するための ref
  const latest = useRef({ tool, colors, onShapeCreated, onSelect })
  latest.current = { tool, colors, onShapeCreated, onSelect }

  // ① Fabric.js キャンバス初期化
  useEffect(() => {
    // StrictMode の二重実行で同じ要素を再初期化しないよう、毎回 <canvas> を新規作成する
    const wrapper = document.createElement('div')
    const el = document.createElement('canvas')
    wrapper.appendChild(el)
    hostRef.current!.appendChild(wrapper)
    const canvas = new Canvas(el, {
      width: hoopMm.width * PX_PER_MM,
      height: hoopMm.height * PX_PER_MM,
      backgroundColor: '#ffffff',
      preserveObjectStacking: true,
    })
    canvasRef.current = canvas

    // フープ枠 (操作不可)
    canvas.add(
      new Rect({
        left: 0, top: 0, originX: 'left', originY: 'top',
        width: hoopMm.width * PX_PER_MM - 1, height: hoopMm.height * PX_PER_MM - 1,
        fill: 'transparent', stroke: '#cbd5e1', strokeDashArray: [6, 4],
        selectable: false, evented: false, excludeFromExport: true,
      }),
    )

    const updatePreview = (cursor?: FPoint) => {
      const d = draft.current
      if (d.preview) canvas.remove(d.preview)
      const pts = cursor ? [...d.points, cursor] : d.points
      d.preview = pts.length
        ? new Polyline(pts, { fill: 'transparent', stroke: '#2563eb', strokeWidth: 1.5, selectable: false, evented: false })
        : null
      if (d.preview) canvas.add(d.preview)
      canvas.requestRenderAll()
    }

    const finish = (kind: 'closed' | 'open') => {
      const d = draft.current
      const pts = d.points
      if (d.preview) canvas.remove(d.preview)
      d.points = []
      d.preview = null
      if ((kind === 'closed' && pts.length < 3) || (kind === 'open' && pts.length < 2)) {
        canvas.requestRenderAll()
        return
      }
      const id = `obj_${crypto.randomUUID().slice(0, 8)}`
      const color = '#334155'
      const shape: Tagged =
        kind === 'closed'
          ? new Polygon(pts, { fill: `${color}33`, stroke: color, strokeWidth: 1.5, objectCaching: false })
          : new Polyline(pts, { fill: 'transparent', stroke: color, strokeWidth: 2, objectCaching: false })
      shape[SHAPE_ID] = id
      canvas.add(shape)
      if (stitchLayer.current) canvas.bringObjectToFront(stitchLayer.current)
      latest.current.onShapeCreated(id, kind)
      canvas.requestRenderAll()
    }

    canvas.on('mouse:down', (opt: TPointerEventInfo) => {
      const { tool } = latest.current
      if (tool === 'select') return
      const p = opt.scenePoint
      const d = draft.current
      // 始点付近をクリックしたら領域を閉じる
      if (tool === 'closed' && d.points.length >= 3 && p.distanceFrom(d.points[0]) < SNAP_PX) {
        finish('closed')
        return
      }
      d.points.push(p)
      updatePreview()
    })
    canvas.on('mouse:dblclick', () => {
      const { tool } = latest.current
      if (tool === 'select') return
      // ダブルクリックの2回目の mouse:down で重複した点を除去
      draft.current.points.pop()
      finish(tool)
    })
    canvas.on('mouse:move', (opt) => {
      if (latest.current.tool !== 'select' && draft.current.points.length) updatePreview(opt.scenePoint)
    })
    const onSelection = () => {
      const obj = canvas.getActiveObject() as Tagged | undefined
      latest.current.onSelect(obj?.[SHAPE_ID] ?? null)
    }
    canvas.on('selection:created', onSelection)
    canvas.on('selection:updated', onSelection)
    canvas.on('selection:cleared', onSelection)

    const onKey = (e: KeyboardEvent) => {
      const { tool } = latest.current
      if (tool === 'select') return
      if (e.key === 'Enter') finish(tool)
      if (e.key === 'Escape') {
        draft.current.points = []
        updatePreview()
      }
    }
    window.addEventListener('keydown', onKey)

    return () => {
      window.removeEventListener('keydown', onKey)
      canvasRef.current = null
      wrapper.remove()
      void canvas.dispose()
      refImage.current = null
      stitchLayer.current = null
    }
  }, [hoopMm.width, hoopMm.height])

  // ツール切替: 描画中は図形を選択させない
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const drawing = tool !== 'select'
    canvas.selection = !drawing
    canvas.defaultCursor = drawing ? 'crosshair' : 'default'
    canvas.getObjects().forEach((o) => {
      if ((o as Tagged)[SHAPE_ID]) o.set({ selectable: !drawing, evented: !drawing })
    })
    if (drawing) canvas.discardActiveObject()
    canvas.requestRenderAll()
  }, [tool])

  // 糸色の反映
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.getObjects().forEach((o) => {
      const id = (o as Tagged)[SHAPE_ID]
      if (!id || !colors[id]) return
      o.set({ stroke: colors[id], fill: o instanceof Polygon ? `${colors[id]}33` : 'transparent' })
    })
    canvas.requestRenderAll()
  }, [colors])

  // 2.1 下絵: 不透明度・ロック・フィルター
  useEffect(() => {
    const img = refImage.current
    const canvas = canvasRef.current
    if (!img || !canvas) return
    const locked = reference.locked || tool !== 'select'
    img.set({ opacity: reference.opacity, selectable: !locked, evented: !locked })
    img.filters = [
      ...(reference.grayscale ? [new filters.Grayscale()] : []),
      ...(reference.invert ? [new filters.Invert()] : []),
    ]
    img.applyFilters()
    if (locked && canvas.getActiveObject() === img) canvas.discardActiveObject()
    canvas.requestRenderAll()
  }, [reference, tool])

  useImperativeHandle(ref, () => ({
    async loadReference(file) {
      const canvas = canvasRef.current
      if (!canvas) return
      const url = URL.createObjectURL(file)
      const img = await FabricImage.fromURL(url)
      URL.revokeObjectURL(url)
      if (refImage.current) canvas.remove(refImage.current)
      const scale = Math.min(canvas.width / img.width, canvas.height / img.height)
      img.set({
        left: canvas.width / 2, top: canvas.height / 2, originX: 'center', originY: 'center',
        scaleX: scale, scaleY: scale, opacity: reference.opacity,
        selectable: !reference.locked, evented: !reference.locked,
      })
      refImage.current = img
      canvas.add(img)
      canvas.sendObjectToBack(img) // 最背面 (フープ枠より後ろでも可)
      canvas.requestRenderAll()
    },
    removeShape(id) {
      const canvas = canvasRef.current
      if (!canvas) return
      canvas.getObjects().filter((o) => (o as Tagged)[SHAPE_ID] === id).forEach((o) => canvas.remove(o))
      canvas.discardActiveObject()
      canvas.requestRenderAll()
    },
    getGeometry() {
      const out: Record<string, Point[]> = {}
      canvasRef.current?.getObjects().forEach((o) => {
        const id = (o as Tagged)[SHAPE_ID]
        if (id && (o instanceof Polygon || o instanceof Polyline)) out[id] = absolutePoints(o)
      })
      return out
    },
    showStitches(blocks) {
      const canvas = canvasRef.current
      if (!canvas) return
      if (stitchLayer.current) canvas.remove(stitchLayer.current)
      const lines = blocks
        .filter((b) => b.points.length > 1)
        .map(
          (b) =>
            new Polyline(
              b.points.map(([x, y]) => ({ x: x * PX_PER_MM, y: y * PX_PER_MM })),
              { fill: 'transparent', stroke: b.color, strokeWidth: 0.8, objectCaching: false },
            ),
        )
      const group = new Group(lines, { selectable: false, evented: false })
      stitchLayer.current = group
      canvas.add(group)
      canvas.bringObjectToFront(group)
      canvas.requestRenderAll()
    },
    clearStitches() {
      const canvas = canvasRef.current
      if (canvas && stitchLayer.current) {
        canvas.remove(stitchLayer.current)
        stitchLayer.current = null
        canvas.requestRenderAll()
      }
    },
  }))

  return <div ref={hostRef} className="inline-block shadow-md" />
}
