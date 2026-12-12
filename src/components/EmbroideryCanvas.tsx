import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from 'react'
import { ActiveSelection, Canvas, FabricImage, FabricObject, Group, Path, Point as FPoint, Polyline, Rect, filters, util, type TPointerEventInfo } from 'fabric'
import type { Heatmap, Point, StitchBlock, StitchDataBlock } from '../types/embroidery'
import { ellipseModel, polygonModel, rectModel, toSvgPath, type Anchor, type PathModel, type Vec } from '../canvas/pathModel'
import { createShape, currentModel, isShape, replaceShape, shapeStyle, type ShapeObject } from '../canvas/shapes'
import { NodeEditor, isControl } from '../canvas/nodeEditor'
import { PX_PER_MM, isFilled, readAsDataUrl, type ShapeDoc } from '../document'
import type { ReferenceState } from '../project'

export type Tool = 'select' | 'pen' | 'rect' | 'ellipse' | 'star' | 'polygon'
const SHAPE_TOOLS: Tool[] = ['rect', 'ellipse', 'star', 'polygon']

export interface ReferenceOptions {
  opacity: number
  locked: boolean
  grayscale: boolean
  invert: boolean
}

export interface GeometryChange {
  id: string
  model: PathModel
}

export interface CanvasHandle {
  loadReference: (file: File) => Promise<void>
  showStitches: (blocks: StitchBlock[]) => void
  clearStitches: () => void
  /** ノード編集中か (Delete キーの扱いを分けるため) */
  isEditingNodes: () => boolean
  /** 読み込み済みの下絵 (元ファイルと、元画像 1px あたりの mm) */
  getReference: () => { file: File; mmPerPx: number; width: number; height: number } | null
  /** 元画像のピクセル座標 → キャンバス (シーン) 座標。下絵の位置・拡大・回転を反映 */
  referenceToScene: (pts: Point[]) => Vec[]
  /** 3-2 解析結果の重ね表示 (密度ヒートマップ・縫い上がり予測の外形)。null で消す */
  showAnalysis: (a: { heatmap: Heatmap | null; predicted: Point[][] } | null) => void
  /** カットラインのプレビュー (mm)。null で消す */
  showCutLine: (paths: Point[][] | null) => void
  /** 保存用: 下絵の画像と現在の配置 */
  getReferenceState: () => ReferenceState | null
  /** 読み込み用: 下絵を配置ごと復元 (null で下絵を外す) */
  restoreReference: (state: ReferenceState | null) => Promise<void>
}

interface Props {
  ref: Ref<CanvasHandle>
  hoopMm: { width: number; height: number }
  /** 描画対象のドキュメント (配列順 = 縫い順 = 重なり順) */
  shapes: ShapeDoc[]
  selectedId: string | null
  tool: Tool
  /** 星・多角形の頂点数 */
  sides: number
  reference: ReferenceOptions
  onCreate: (model: PathModel) => void
  onGeometry: (changes: GeometryChange[]) => void
  onSelect: (id: string | null) => void
}

const SNAP_PX = 8
/** プレビューの糸の太さ (mm)。実際の 40 番糸 ≒ 0.3〜0.4mm */
const THREAD_MM = 0.3
const DRAG_PX = 3
const PREVIEW_STYLE = { fill: 'transparent', stroke: '#2563eb', strokeWidth: 1.5, strokeDashArray: [4, 3], selectable: false, evented: false }

const isTyping = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')
}

export function EmbroideryCanvas({ ref, hoopMm, shapes, selectedId, tool, sides, reference, onCreate, onGeometry, onSelect }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<Canvas | null>(null)
  const editorRef = useRef<NodeEditor | null>(null)
  const refImage = useRef<FabricImage | null>(null)
  const refFile = useRef<File | null>(null)
  const refDataUrl = useRef<string | null>(null)
  const stitchLayer = useRef<Group | null>(null)
  const cutLayer = useRef<Group | null>(null)
  // 読み込んだ縫いデータの縫い目表示 (図形 id → 作ったときの枠と表示)
  const stitchPreviews = useRef(new Map<string, { model: PathModel; group: Group }>())
  const analysisLayer = useRef<Group | null>(null)
  // イベントハンドラから最新の props を参照するための ref
  const latest = useRef({ tool, sides, onCreate, onGeometry, onSelect })
  useLayoutEffect(() => {
    latest.current = { tool, sides, onCreate, onGeometry, onSelect }
  })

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
    const editor = new NodeEditor(canvas, (id, model) => latest.current.onGeometry([{ id, model }]))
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
      latest.current.onCreate(model)
    }

    const finishPen = (closed: boolean) => {
      const anchors = pen.anchors
      pen.anchors = []
      pen.dragging = false
      if (anchors.length >= (closed ? 3 : 2)) commit({ anchors, closed })
      else setPreview(null)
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
        else if (isShape(opt.target) && !opt.target.stichNoEdit) {
          editor.start(opt.target)
          latest.current.onSelect(opt.target.stichId)
        }
      }
    })

    canvas.on('object:moving', (opt) => {
      if (isControl(opt.target)) editor.move(opt.target)
    })

    // 移動・拡大・回転の確定 → 変形を焼き込んでドキュメントへ報告 (1回 = Undo 1ステップ)
    canvas.on('object:modified', (opt) => {
      const t = opt.target
      if (isControl(t)) {
        editor.commit()
        return
      }
      const multi = t instanceof ActiveSelection
      const objs: ShapeObject[] = multi ? t.getObjects().filter(isShape) : isShape(t) ? [t] : []
      if (!objs.length) return
      // Fabric の変形処理が終わってから差し替える (ハンドラ内で remove すると
      // discardActiveObject → object:modified が再発火して無限再帰になる)
      queueMicrotask(() => {
        if (multi) canvas.discardActiveObject() // 子に変形が書き戻される
        const changes = objs.map((o) => {
          const model = currentModel(o)
          const next = replaceShape(canvas, o, model)
          if (!multi) canvas.setActiveObject(next)
          return { id: o.stichId, model }
        })
        canvas.requestRenderAll()
        latest.current.onGeometry(changes)
      })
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
      if (tool === 'pen' && pen.anchors.length) {
        if (e.key === 'Enter') finishPen(false)
        if (e.key === 'Escape') {
          pen.anchors = []
          setPreview(null)
        }
        // 描画途中の Ctrl+Z は直前の点だけ取り消す
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
          e.preventDefault()
          pen.anchors.pop()
          setPreview(pen.anchors.length ? { anchors: pen.anchors, closed: false } : null)
        }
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

  // ドキュメント → キャンバス同期 (追加・削除・形状差し替え・スタイル・縫い順)
  useEffect(() => {
    const canvas = canvasRef.current
    const editor = editorRef.current
    if (!canvas || !editor) return
    const interactive = tool === 'select'
    const existing = new Map(canvas.getObjects().filter(isShape).map((o) => [o.stichId, o]))
    const wanted = new Set(shapes.map((s) => s.id))
    const active = canvas.getActiveObject()

    const drop = (o: ShapeObject) => {
      if (editor.target === o) editor.stop()
      if (active === o) canvas.discardActiveObject()
      canvas.remove(o)
    }
    for (const [id, o] of existing) if (!wanted.has(id)) drop(o)

    for (const s of shapes) {
      let o = existing.get(s.id)
      // 形状が変わった (Undo など) ものは作り直す。キャンバス起点の変更は参照が一致するので何もしない
      if (o && o.stichModel !== s.model) {
        drop(o)
        o = undefined
      }
      if (!o) {
        o = createShape(s.id, s.model, s.color)
        canvas.add(o)
      }
      const framed = s.type === 'photo' || s.type === 'stitches'
      o.set({ ...shapeStyle(isFilled(s), s.color), visible: s.visible, strokeDashArray: framed ? [8, 4] : null })
      o.stichNoEdit = framed
      if (editor.target !== o) o.set({ selectable: interactive && s.visible, evented: interactive && s.visible })
      if (!s.visible && canvas.getActiveObject() === o) canvas.discardActiveObject()
      canvas.bringObjectToFront(o)
      // 読み込んだ縫いデータは枠の中に縫い目を表示する (枠の形が変わったときだけ作り直す)
      const prev = stitchPreviews.current.get(s.id)
      if (s.type === 'stitches' && s.visible && s.stitch_blocks) {
        if (!prev || prev.model !== s.model) {
          if (prev) canvas.remove(prev.group)
          const group = stitchDataPreview(s.model, s.stitch_blocks)
          stitchPreviews.current.set(s.id, { model: s.model, group })
          canvas.add(group)
        }
        canvas.bringObjectToFront(stitchPreviews.current.get(s.id)!.group)
      } else if (prev) {
        canvas.remove(prev.group)
        stitchPreviews.current.delete(s.id)
      }
    }
    for (const [id, p] of stitchPreviews.current) {
      if (!wanted.has(id)) {
        canvas.remove(p.group)
        stitchPreviews.current.delete(id)
      }
    }
    if (stitchLayer.current) canvas.bringObjectToFront(stitchLayer.current)
    editor.raise()
    canvas.requestRenderAll()
  }, [shapes, tool])

  // ツール切替
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const drawing = tool !== 'select'
    if (drawing) {
      editorRef.current?.stop()
      canvas.discardActiveObject()
    }
    canvas.selection = !drawing
    canvas.defaultCursor = drawing ? 'crosshair' : 'default'
    canvas.requestRenderAll()
  }, [tool])

  // 外部 (縫い順パネル等) からの選択を反映
  useEffect(() => {
    const canvas = canvasRef.current
    const editor = editorRef.current
    if (!canvas || !editor) return
    if (editor.target && editor.target.stichId !== selectedId) editor.stop()
    if (editor.target) return
    const active = canvas.getActiveObject()
    const current = isShape(active) ? active.stichId : null
    if (current === selectedId) return
    const obj = canvas.getObjects().find((o) => isShape(o) && o.stichId === selectedId)
    if (obj && obj.visible && obj.selectable) canvas.setActiveObject(obj)
    else canvas.discardActiveObject()
    canvas.requestRenderAll()
  }, [selectedId, shapes])

  // 2.1 下絵: 不透明度・ロック・フィルター
  const applyReferenceOptions = useCallback(() => {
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
  useEffect(applyReferenceOptions, [applyReferenceOptions])

  /** 下絵画像を差し替える (配置 placement が無ければ枠に収めて中央へ) */
  const placeReference = useCallback(
    async (file: File, dataUrl: string, placement?: Omit<ReferenceState, 'dataUrl' | 'name'>) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const img = await FabricImage.fromURL(dataUrl)
      if (refImage.current) canvas.remove(refImage.current)
      const fit = Math.min(canvas.width / img.width, canvas.height / img.height)
      img.set({
        originX: 'center',
        originY: 'center',
        ...(placement ?? { left: canvas.width / 2, top: canvas.height / 2, scaleX: fit, scaleY: fit }),
      })
      refImage.current = img
      refFile.current = file
      refDataUrl.current = dataUrl
      canvas.add(img)
      canvas.sendObjectToBack(img)
      applyReferenceOptions()
    },
    [applyReferenceOptions],
  )

  useImperativeHandle(ref, () => ({
    async loadReference(file) {
      await placeReference(file, await readAsDataUrl(file))
    },
    getReferenceState() {
      const img = refImage.current
      if (!img || !refDataUrl.current) return null
      return {
        dataUrl: refDataUrl.current,
        name: refFile.current?.name ?? 'reference',
        left: img.left,
        top: img.top,
        scaleX: img.scaleX,
        scaleY: img.scaleY,
        angle: img.angle,
        flipX: img.flipX,
        flipY: img.flipY,
      }
    },
    async restoreReference(state) {
      const canvas = canvasRef.current
      if (!canvas) return
      if (!state) {
        if (refImage.current) canvas.remove(refImage.current)
        refImage.current = null
        refFile.current = null
        refDataUrl.current = null
        canvas.requestRenderAll()
        return
      }
      const blob = await (await fetch(state.dataUrl)).blob()
      const file = new File([blob], state.name, { type: blob.type })
      const { dataUrl, name: _n, ...placement } = state
      await placeReference(file, dataUrl, placement)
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
              { fill: 'transparent', stroke: b.color, strokeWidth: THREAD_MM * PX_PER_MM, strokeLineJoin: 'round', objectCaching: false },
            ),
        )
      const group = new Group(lines, { selectable: false, evented: false })
      stitchLayer.current = group
      canvas.add(group)
      canvas.bringObjectToFront(group)
      editorRef.current?.raise()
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
    isEditingNodes: () => !!editorRef.current?.target,
    showAnalysis(a) {
      const canvas = canvasRef.current
      if (!canvas) return
      if (analysisLayer.current) canvas.remove(analysisLayer.current)
      analysisLayer.current = null
      if (!a) {
        canvas.requestRenderAll()
        return
      }
      const items: FabricObject[] = []
      if (a.heatmap) items.push(heatmapImage(a.heatmap))
      for (const p of a.predicted) {
        if (p.length < 3) continue
        items.push(
          new Polyline([...p, p[0]].map(([x, y]) => ({ x: x * PX_PER_MM, y: y * PX_PER_MM })), {
            fill: 'transparent', stroke: '#7c3aed', strokeWidth: 1.5, strokeDashArray: [3, 3], objectCaching: false,
          }),
        )
      }
      if (items.length) {
        analysisLayer.current = new Group(items, { selectable: false, evented: false })
        canvas.add(analysisLayer.current)
        canvas.bringObjectToFront(analysisLayer.current)
      }
      canvas.requestRenderAll()
    },
    showCutLine(paths) {
      const canvas = canvasRef.current
      if (!canvas) return
      if (cutLayer.current) canvas.remove(cutLayer.current)
      cutLayer.current = null
      if (paths?.length) {
        const lines = paths.map(
          (p) =>
            new Polyline(
              [...p, p[0]].map(([x, y]) => ({ x: x * PX_PER_MM, y: y * PX_PER_MM })),
              { fill: 'transparent', stroke: '#dc2626', strokeWidth: 1.5, strokeDashArray: [6, 3], objectCaching: false },
            ),
        )
        cutLayer.current = new Group(lines, { selectable: false, evented: false })
        canvas.add(cutLayer.current)
        canvas.bringObjectToFront(cutLayer.current)
      }
      canvas.requestRenderAll()
    },
    getReference() {
      const img = refImage.current
      if (!img || !refFile.current) return null
      return {
        file: refFile.current,
        mmPerPx: Math.sqrt(Math.abs(img.scaleX * img.scaleY)) / PX_PER_MM,
        width: img.width,
        height: img.height,
      }
    },
    referenceToScene(pts) {
      const img = refImage.current
      if (!img) return []
      // FabricImage のローカル座標は中心原点
      const m = img.calcTransformMatrix()
      return pts.map(([x, y]) => {
        const t = util.transformPoint(new FPoint(x - img.width / 2, y - img.height / 2), m)
        return { x: t.x, y: t.y }
      })
    },
  }))

  return <div ref={hostRef} className="inline-block border border-slate-300" />
}

/** 密度 → 色 (緑 = 普通 / 黄 = 注意 / 赤 = 危険)。0 は透明 */
function heatColor(v: number, warn: number, danger: number): [number, number, number, number] {
  if (v <= 0.05) return [0, 0, 0, 0]
  const stops: [number, [number, number, number]][] = [
    [0, [59, 130, 246]],
    [warn * 0.6, [34, 197, 94]],
    [warn, [234, 179, 8]],
    [danger, [220, 38, 38]],
  ]
  let i = 0
  while (i < stops.length - 2 && v > stops[i + 1][0]) i++
  const [v0, c0] = stops[i]
  const [v1, c1] = stops[i + 1]
  const t = Math.min(1, Math.max(0, (v - v0) / (v1 - v0)))
  return [0, 1, 2].map((k) => Math.round(c0[k] + (c1[k] - c0[k]) * t)).concat([150]) as [number, number, number, number]
}

function heatmapImage(h: Heatmap): FabricImage {
  const el = document.createElement('canvas')
  el.width = h.cols
  el.height = h.rows
  const ctx = el.getContext('2d')!
  const img = ctx.createImageData(h.cols, h.rows)
  h.values.forEach((v, i) => img.data.set(heatColor(v, h.warn, h.danger), i * 4))
  ctx.putImageData(img, 0, 0)
  const scale = h.cell_mm * PX_PER_MM
  return new FabricImage(el, {
    left: h.origin[0] * PX_PER_MM,
    top: h.origin[1] * PX_PER_MM,
    originX: 'left',
    originY: 'top',
    scaleX: scale,
    scaleY: scale,
    imageSmoothing: false,
  })
}

/** 読み込んだ縫いデータ (枠に対する 0..1) を枠の 4 隅 (左上・右上・右下・左下) に写して描く */
function stitchDataPreview(model: PathModel, blocks: StitchDataBlock[]): Group {
  const [tl, tr, , bl] = model.anchors
  const map = ([u, v]: Point) => ({ x: tl.x + u * (tr.x - tl.x) + v * (bl.x - tl.x), y: tl.y + u * (tr.y - tl.y) + v * (bl.y - tl.y) })
  const lines = blocks
    .filter((b) => b.points.length > 1)
    .map((b) => new Polyline(b.points.map(map), { fill: 'transparent', stroke: b.color, strokeWidth: 1, objectCaching: false }))
  return new Group(lines, { selectable: false, evented: false })
}
