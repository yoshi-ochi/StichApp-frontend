import { useEffect, useImperativeHandle, useRef, type Ref } from 'react'
import { Canvas, FabricImage, Group, Path, Polyline, Rect, filters, type TPointerEventInfo } from 'fabric'
import type { Point, StitchBlock } from '../types/embroidery'
import {
  ellipseModel,
  flatten,
  polygonModel,
  rectModel,
  toSvgPath,
  type Anchor,
  type PathModel,
  type Vec,
} from '../canvas/pathModel'
import { createShape, currentModel, isShape, shapeStyle } from '../canvas/shapes'
import { NodeEditor, isControl } from '../canvas/nodeEditor'

/** 1mm あたりのピクセル数 (表示倍率) */
export const PX_PER_MM = 5
/** 曲線を折れ線化するときの分割長 (mm) */
const FLATTEN_STEP_MM = 0.5

export type Tool = 'select' | 'pen' | 'rect' | 'ellipse' | 'star' | 'polygon'
export const SHAPE_TOOLS: Tool[] = ['rect', 'ellipse', 'star', 'polygon']

export interface ReferenceOptions {
  opacity: number
  locked: boolean
  grayscale: boolean
  invert: boolean
}

export interface CanvasHandle {
  loadReference: (file: File) => Promise<void>
  removeShape: (id: string) => void
  /** 全シェイプの現在座標 (mm、曲線は折れ線化済み) を返す */
  getGeometry: () => Record<string, Point[]>
  showStitches: (blocks: StitchBlock[]) => void
  clearStitches: () => void
}

interface Props {
  ref: Ref<CanvasHandle>
  hoopMm: { width: number; height: number }
  tool: Tool
  /** 星・多角形の頂点数 */
  sides: number
  reference: ReferenceOptions
  colors: Record<string, string>
  onShapeCreated: (id: string, kind: 'closed' | 'open') => void
  onSelect: (id: string | null) => void
}

const SNAP_PX = 8
const DRAG_PX = 3
const PREVIEW_STYLE = { fill: 'transparent', stroke: '#2563eb', strokeWidth: 1.5, strokeDashArray: [4, 3], selectable: false, evented: false }

const isTyping = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')
}

export function EmbroideryCanvas({ ref, hoopMm, tool, sides, reference, colors, onShapeCreated, onSelect }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<Canvas | null>(null)
  const editorRef = useRef<NodeEditor | null>(null)
  const refImage = useRef<FabricImage | null>(null)
  const stitchLayer = useRef<Group | null>(null)
  // イベントハンドラから最新の props を参照するための ref
  const latest = useRef({ tool, sides, colors, onShapeCreated, onSelect })
  latest.current = { tool, sides, colors, onShapeCreated, onSelect }

  // ① Fabric.js キャンバス初期化 + 描画ツール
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
    const editor = new NodeEditor(canvas, () => {})
    editorRef.current = editor

    // フープ枠 (操作不可)
    canvas.add(
      new Rect({
        left: 0, top: 0, originX: 'left', originY: 'top',
        width: hoopMm.width * PX_PER_MM - 1, height: hoopMm.height * PX_PER_MM - 1,
        fill: 'transparent', stroke: '#cbd5e1', strokeDashArray: [6, 4],
        selectable: false, evented: false, excludeFromExport: true,
      }),
    )

    // ---- 描画中の状態 ----
    const pen = { anchors: [] as Anchor[], dragging: false }
    let shapeStart: Vec | null = null
    let preview: Path | null = null

    const setPreview = (model: PathModel | null) => {
      if (preview) canvas.remove(preview)
      preview = model && model.anchors.length ? new Path(toSvgPath(model), PREVIEW_STYLE) : null
      if (preview) canvas.add(preview)
      canvas.requestRenderAll()
    }

    const commit = (model: PathModel) => {
      setPreview(null)
      const id = `obj_${crypto.randomUUID().slice(0, 8)}`
      canvas.add(createShape(id, model, '#334155'))
      if (stitchLayer.current) canvas.bringObjectToFront(stitchLayer.current)
      latest.current.onShapeCreated(id, model.closed ? 'closed' : 'open')
    }

    const finishPen = (closed: boolean) => {
      const anchors = pen.anchors
      pen.anchors = []
      pen.dragging = false
      if (anchors.length >= (closed ? 3 : 2)) commit({ anchors, closed })
      else setPreview(null)
    }

    const cancelPen = () => {
      pen.anchors = []
      pen.dragging = false
      setPreview(null)
    }

    const shapeModel = (t: Tool, a: Vec, b: Vec, square: boolean): PathModel | null => {
      let dx = b.x - a.x, dy = b.y - a.y
      if (Math.hypot(dx, dy) < DRAG_PX) return null
      if (square) {
        const m = Math.max(Math.abs(dx), Math.abs(dy))
        dx = Math.sign(dx || 1) * m
        dy = Math.sign(dy || 1) * m
      }
      const { sides } = latest.current
      switch (t) {
        case 'rect':
          return rectModel(Math.min(a.x, a.x + dx), Math.min(a.y, a.y + dy), Math.max(a.x, a.x + dx), Math.max(a.y, a.y + dy))
        case 'ellipse':
          return ellipseModel(a.x + dx / 2, a.y + dy / 2, Math.abs(dx) / 2, Math.abs(dy) / 2)
        case 'star':
          return polygonModel(a.x, a.y, Math.hypot(dx, dy), sides, 0.45)
        case 'polygon':
          return polygonModel(a.x, a.y, Math.hypot(dx, dy), sides)
        default:
          return null
      }
    }

    canvas.on('mouse:down', (opt: TPointerEventInfo) => {
      const { tool } = latest.current
      const p = { x: opt.scenePoint.x, y: opt.scenePoint.y }
      if (tool === 'select') {
        // ノード編集中に何もない所をクリックしたら編集終了
        if (editor.target && !opt.target) editor.stop()
        return
      }
      if (tool === 'pen') {
        const first = pen.anchors[0]
        if (first && pen.anchors.length >= 3 && Math.hypot(p.x - first.x, p.y - first.y) < SNAP_PX) {
          finishPen(true)
          return
        }
        pen.anchors.push({ ...p })
        pen.dragging = true
        setPreview({ anchors: pen.anchors, closed: false })
        return
      }
      shapeStart = p
    })

    canvas.on('mouse:move', (opt) => {
      const { tool } = latest.current
      const p = { x: opt.scenePoint.x, y: opt.scenePoint.y }
      if (tool === 'pen' && pen.anchors.length) {
        const last = pen.anchors[pen.anchors.length - 1]
        if (pen.dragging && Math.hypot(p.x - last.x, p.y - last.y) > DRAG_PX) {
          // ドラッグでスムーズアンカー (左右対称のハンドル) を作る
          last.hout = p
          last.hin = { x: 2 * last.x - p.x, y: 2 * last.y - p.y }
        }
        setPreview({ anchors: pen.dragging ? pen.anchors : [...pen.anchors, p], closed: false })
      } else if (shapeStart && SHAPE_TOOLS.includes(tool)) {
        setPreview(shapeModel(tool, shapeStart, p, (opt.e as MouseEvent).shiftKey))
      }
    })

    canvas.on('mouse:up', (opt) => {
      const { tool } = latest.current
      pen.dragging = false
      if (shapeStart && SHAPE_TOOLS.includes(tool)) {
        const m = shapeModel(tool, shapeStart, opt.scenePoint, (opt.e as MouseEvent).shiftKey)
        shapeStart = null
        if (m) commit(m)
        else setPreview(null)
      }
    })

    canvas.on('mouse:dblclick', (opt) => {
      const { tool } = latest.current
      if (tool === 'pen') {
        // ダブルクリックの2回目の mouse:down で追加された点を除去してオープンパスで確定
        pen.anchors.pop()
        finishPen(false)
      } else if (tool === 'select') {
        if (isControl(opt.target)) editor.toggle(opt.target)
        else if (isShape(opt.target)) {
          editor.start(opt.target)
          latest.current.onSelect(opt.target.stichId)
        }
      }
    })

    canvas.on('object:moving', (opt) => {
      if (isControl(opt.target)) editor.move(opt.target)
    })

    const onSelection = () => {
      const obj = canvas.getActiveObject()
      if (editor.target) latest.current.onSelect(editor.target.stichId)
      else latest.current.onSelect(isShape(obj) ? obj.stichId : null)
    }
    canvas.on('selection:created', onSelection)
    canvas.on('selection:updated', onSelection)
    canvas.on('selection:cleared', onSelection)

    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e)) return
      const { tool } = latest.current
      if (tool === 'pen') {
        if (e.key === 'Enter') finishPen(false)
        if (e.key === 'Escape') cancelPen()
      } else if (editor.target) {
        if ((e.key === 'Delete' || e.key === 'Backspace') && editor.deleteActiveAnchor()) e.preventDefault()
        if (e.key === 'Escape' || e.key === 'Enter') editor.stop()
      }
    }
    window.addEventListener('keydown', onKey)

    return () => {
      window.removeEventListener('keydown', onKey)
      wrapper.remove()
      canvasRef.current = null
      editorRef.current = null
      refImage.current = null
      stitchLayer.current = null
      void canvas.dispose()
    }
  }, [hoopMm.width, hoopMm.height])

  // ツール切替: 描画中は図形を選択させない
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const drawing = tool !== 'select'
    if (drawing) editorRef.current?.stop()
    canvas.selection = !drawing
    canvas.defaultCursor = drawing ? 'crosshair' : 'default'
    canvas.getObjects().forEach((o) => {
      if (isShape(o)) o.set({ selectable: !drawing, evented: !drawing })
    })
    if (drawing) canvas.discardActiveObject()
    canvas.requestRenderAll()
  }, [tool])

  // 糸色の反映
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.getObjects().forEach((o) => {
      if (isShape(o) && colors[o.stichId]) o.set(shapeStyle(o.stichModel.closed, colors[o.stichId]))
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
      canvas.sendObjectToBack(img)
      canvas.requestRenderAll()
    },
    removeShape(id) {
      const canvas = canvasRef.current
      if (!canvas) return
      if (editorRef.current?.target?.stichId === id) editorRef.current.stop()
      canvas.getObjects().filter((o) => isShape(o) && o.stichId === id).forEach((o) => canvas.remove(o))
      canvas.discardActiveObject()
      canvas.requestRenderAll()
    },
    getGeometry() {
      const out: Record<string, Point[]> = {}
      canvasRef.current?.getObjects().forEach((o) => {
        if (!isShape(o)) return
        out[o.stichId] = flatten(currentModel(o), FLATTEN_STEP_MM * PX_PER_MM).map((v) => [v.x / PX_PER_MM, v.y / PX_PER_MM])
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
