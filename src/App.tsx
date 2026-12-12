import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TYPE_LABEL } from './labels'
import {
  EmbroideryCanvas,
  type CanvasHandle,
  type GeometryChange,
  type ReferenceOptions,
  type Tool,
  type ViewOptions,
} from './components/EmbroideryCanvas'
import { dropShapes, groupShapes, newGroupId, normalizeGroups, ungroupShapes, type DropTarget } from './groups'
import { PRESETS } from './canvas/presets'
import { BigBtn, CheckItem, Divider, IconBtn, MenuItem, MenuSection, PanelHeader, PresetIcon, RibbonGroup, SmallBtn, SplitBigBtn, TabBtn, pathIcon, type IconType } from './components/Ribbon'
import { Rulers } from './components/Rulers'
import { SewingOrderPanel } from './components/SewingOrderPanel'
import { AutoPunchPanel } from './components/AutoPunchPanel'
import { PhotoStitchPanel } from './components/PhotoStitchPanel'
import { SvgImportPanel, type SvgImportOptions } from './components/SvgImportPanel'
import { parseSvg, svgToShapes } from './svgimport/svg'
import { ExportPanel } from './components/ExportPanel'
import { Simulator } from './components/Simulator'
import { PatchPanel, type BorderOptions, type CutOptions } from './components/PatchPanel'
import { AnalysisPanel, type AnalysisSettings } from './components/AnalysisPanel'
import type { LetteringInsert } from './components/LetteringDialog'
import type { LetteringResult, TextSource } from './lettering/text'
import { applyAffine, currentPlacement, translate, type Affine } from './lettering/placement'

// 文字入れはフォント解析ライブラリ (fontkit) が大きいので、開いたときに読み込む
const LetteringDialog = lazy(() => import('./components/LetteringDialog').then((m) => ({ default: m.LetteringDialog })))
import { api } from './api/client'
import { ThreadPanel } from './components/ThreadPanel'
import { StitchSettingsPanel } from './components/StitchSettingsPanel'
import { nearestThread, type ThreadInfo } from './threads'
import { useHistory } from './hooks/useHistory'
import {
  DEFAULT_LENGTH,
  DEFAULT_PHOTO,
  PX_PER_MM,
  imageStore,
  newShape,
  readAsDataUrl,
  toStitchPath,
  type DesignDoc,
  type ShapeDoc,
  type ShapeMeta,
} from './document'
import {
  Activity, BoxSelect, Circle, Download, Eraser, FileInput, FilePlus2, FolderOpen, Grid3x3, Group, Hexagon, Image as ImageIcon, Layers,
  MousePointer2, PaintBucket, Palette, PanelRight, PenTool, Pencil, Play, Redo2, Save, Shield, SlidersHorizontal, Sparkles, SplinePointer, Spool,
  Square, SquareDashed, SquareRoundCorner, Star, Trash2, Type, Undo2, Ungroup, X,
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  Copy,
} from 'lucide-react'
import { mapModel, modelBounds, type PathModel } from './canvas/pathModel'
import { PROJECT_EXT, downloadProject, parseProject, serializeProject, type ProjectFile } from './project'
import { clearAutosave, loadAutosave, writeAutosave } from './autosave'
import {
  CLOSED_TYPES,
  OPEN_TYPES,
  type AnalysisResponse,
  type AutoPunchOptions,
  type CutlineResponse,
  type GenerateResponse,
  type PhotoOptions,
  type PlanResponse,
} from './types/embroidery'

const HOOP = { width: 100, height: 100 } // mm (ブラザー 10x10 枠)

const ARC_D = 'M8 88 C8 40 28 14 50 14 C72 14 92 40 92 88'
const TOOLS: { id: Tool; label: string; icon: IconType; hint: string }[] = [
  { id: 'select', icon: MousePointer2, label: '選択', hint: 'クリックで選択 (グループはまとめて)・Shift で追加・ドラッグで範囲選択 / ダブルクリックでノード編集' },
  { id: 'node', icon: SplinePointer, label: 'ポイント編集', hint: '図形をクリックでノード編集 (アンカーのダブルクリックで角/スムーズ切替・Delete で削除・Esc で終了)' },
  { id: 'pen', icon: PenTool, label: 'ペン', hint: 'クリックで角・ドラッグで曲線 / 始点クリックで閉じた線・ダブルクリックか Enter で開いた線 / Ctrl+Z で1点戻す / Esc で取消' },
  { id: 'freehand', icon: Pencil, label: 'フリーハンド', hint: 'ドラッグで描く (始点の近くで離すと閉じた線)' },
  { id: 'rect', icon: Square, label: '四角', hint: 'ドラッグで作成 (Shift で正方形)' },
  { id: 'roundrect', icon: SquareRoundCorner, label: '角丸四角', hint: 'ドラッグで作成 (Shift で正方形)' },
  { id: 'ellipse', icon: Circle, label: '円', hint: 'ドラッグで作成 (Shift で正円)' },
  { id: 'arc', icon: pathIcon(ARC_D), label: '円弧', hint: 'ドラッグで作成 (開いた線)' },
  { id: 'star', icon: Star, label: '星', hint: '中心からドラッグで作成 (頂点数は図形メニュー)' },
  { id: 'polygon', icon: Hexagon, label: '多角形', hint: '中心からドラッグで作成 (頂点数は図形メニュー)' },
]

type BaseTab = 'color' | 'stitch' | 'format'
type ToolTab = 'reference' | 'import' | 'analysis' | 'patch' | 'export'
type TabId = BaseTab | ToolTab
const BASE_TABS: { id: BaseTab; label: string; icon: IconType }[] = [
  { id: 'color', label: '糸色設定', icon: Palette },
  { id: 'stitch', label: 'ぬい方設定', icon: SlidersHorizontal },
  { id: 'format', label: '書式設定', icon: Type },
]
const TOOL_TABS: { id: ToolTab; label: string; icon: IconType }[] = [
  { id: 'reference', label: '下絵', icon: ImageIcon },
  { id: 'import', label: 'データ取り込み', icon: FileInput },
  { id: 'analysis', label: '生成・解析', icon: Activity },
  { id: 'patch', label: 'ワッペン', icon: Shield },
  { id: 'export', label: 'データ出力', icon: Download },
]

const btn = 'shrink-0 whitespace-nowrap rounded px-3 py-1.5 text-sm border border-slate-300 hover:bg-slate-100 disabled:opacity-40'
const btnOn = 'shrink-0 whitespace-nowrap rounded px-3 py-1.5 text-sm border border-blue-600 bg-blue-600 text-white'

const isTyping = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement | null
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')
}

export default function App() {
  const canvas = useRef<CanvasHandle>(null)
  const { state: shapes, commit, undo, redo, reset, canUndo, canRedo } = useHistory<DesignDoc>([])
  const [projectName, setProjectName] = useState('StichApp')
  // 下絵の差し替え回数 (未保存判定用)
  const [refVersion, setRefVersion] = useState(0)
  // 最後にファイルへ保存/から読み込みした時点。これと違えば未保存
  const [saved, setSaved] = useState<{ shapes: DesignDoc; refVersion: number; name: string }>({ shapes, refVersion: 0, name: 'StichApp' })
  const [notice, setNotice] = useState<{ kind: 'info' | 'error'; text: string } | null>(null)
  const [restoreOffer, setRestoreOffer] = useState<ProjectFile | null>(null)
  const [autosaveReady, setAutosaveReady] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [tab, setTab] = useState<TabId>('stitch')
  // リボンから開いたツールのタブ (右パネルに 4 つ目として表示)
  const [toolTab, setToolTab] = useState<ToolTab | null>(null)
  const openToolTab = (id: ToolTab) => {
    setToolTab(id)
    setTab(id)
  }
  const [sides, setSides] = useState(5)
  const [reference, setReference] = useState<ReferenceOptions>({ opacity: 0.5, locked: true, grayscale: false, invert: false })
  const [rawSelectedIds, setSelectedIds] = useState<string[]>([])
  const setSelectedId = (id: string | null) => setSelectedIds(id ? [id] : [])
  // 図形ツール: 最後に使った図形 (リボンの「図形」ボタン) とプリセット
  const [shapeTool, setShapeTool] = useState<Tool>('rect')
  const [preset, setPreset] = useState('heart')
  const [view, setView] = useState<ViewOptions & { rulers: boolean }>({ mode: 'fill', grid: false, gridMm: 5, snap: false, guides: true, rulers: true })
  const [ribbonTab, setRibbonTab] = useState<'home' | 'view' | 'shape'>('home')
  const [leftOpen, setLeftOpen] = useState(true)
  const [rightOpen, setRightOpen] = useState(true)
  const [result, setResult] = useState<GenerateResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [backend, setBackend] = useState<'checking' | 'ok' | 'down'>('checking')
  // ブラザー刺しゅう糸の一覧 (バックエンドから)
  const [threads, setThreads] = useState<ThreadInfo[]>([])
  // 読み込み中の下絵のファイル名 (null = 下絵なし)
  const [refName, setRefName] = useState<string | null>(null)
  const hasReference = refName !== null
  const [simPlan, setSimPlan] = useState<PlanResponse | null>(null)
  const [simBusy, setSimBusy] = useState(false)
  // 文字入れダイアログ: group があれば打ち直し編集
  const [lettering, setLettering] = useState<{ group?: string; initial?: TextSource } | null>(null)
  // カットライン: 計算したときのドキュメントと組で持ち、図形が変わったら無効にする
  const [cutState, setCutState] = useState<{ res: CutlineResponse; doc: DesignDoc } | null>(null)
  // 3-2 解析: カットラインと同様、計算時のドキュメントと組で持つ
  const [analysisState, setAnalysisState] = useState<{ res: AnalysisResponse; doc: DesignDoc } | null>(null)
  const [overlay, setOverlay] = useState({ heatmap: true, predicted: true })
  const [punch, setPunch] = useState<{ busy: boolean; error: string | null; count: number | null }>({ busy: false, error: null, count: null })

  // バックエンドの死活確認 (再起動しても表示が戻るよう定期的に)
  useEffect(() => {
    let threadsLoaded = false
    const check = () =>
      api.health().then(
        () => {
          setBackend('ok')
          // 糸一覧は接続できた最初の 1 回だけ取得
          if (!threadsLoaded) {
            threadsLoaded = true
            api.threads().then(setThreads, () => {
              threadsLoaded = false
            })
          }
        },
        () => setBackend('down'),
      )
    void check()
    const t = setInterval(check, 10_000)
    return () => clearInterval(t)
  }, [])

  const dirty = shapes !== saved.shapes || refVersion !== saved.refVersion || projectName !== saved.name

  // ---- プロジェクト: 保存・読み込み・新規・自動保存 ----
  const buildProject = useCallback(
    () =>
      serializeProject({
        name: projectName,
        hoop: HOOP,
        shapes,
        reference: canvas.current?.getReferenceState() ?? null,
        referenceOptions: reference,
      }),
    [projectName, shapes, reference],
  )

  const markSaved = (doc: DesignDoc, name: string, version: number) => setSaved({ shapes: doc, refVersion: version, name })

  const saveProject = useCallback(() => {
    downloadProject(buildProject())
    setSaved({ shapes, refVersion, name: projectName })
    setNotice({ kind: 'info', text: `「${projectName}${PROJECT_EXT}」を保存しました` })
  }, [buildProject, shapes, refVersion, projectName])

  const applyProject = async (p: ProjectFile, warnings: string[], asSaved: boolean) => {
    for (const [id, data] of Object.entries(p.images)) imageStore.set(id, data)
    reset(p.shapes)
    setProjectName(p.name)
    setReference(p.reference_options)
    setSelectedId(null)
    setTool('select')
    setResult(null)
    canvas.current?.clearStitches()
    await canvas.current?.restoreReference(p.reference)
    setRefName(p.reference?.name ?? null)
    const v = refVersion + 1
    setRefVersion(v)
    // 自動保存から戻した場合はファイル未保存として扱う
    markSaved(asSaved ? p.shapes : [], p.name, asSaved ? v : -1)
    setNotice(warnings.length ? { kind: 'error', text: warnings.join(' / ') } : null)
  }

  const confirmDiscard = () => !dirty || window.confirm('保存していない変更があります。破棄してよろしいですか？')

  const openProjectFile = async (file: File) => {
    try {
      const { project, warnings } = parseProject(await file.text())
      await applyProject(project, warnings, true)
      if (!warnings.length) setNotice({ kind: 'info', text: `「${file.name}」を開きました` })
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : String(e) })
    }
  }

  const newProject = async () => {
    if (!confirmDiscard()) return
    const { project } = parseProject(JSON.stringify(serializeProject({
      name: 'StichApp', hoop: HOOP, shapes: [], reference: null,
      referenceOptions: { opacity: 0.5, locked: true, grayscale: false, invert: false },
    })))
    await applyProject(project, [], true)
    void clearAutosave()
  }

  // 起動時: 前回の自動保存があれば復元を提案 (決めるまで自動保存は止める)
  useEffect(() => {
    void loadAutosave().then((p) => {
      if (p && (p.shapes?.length || p.reference)) setRestoreOffer(p)
      else setAutosaveReady(true)
    })
  }, [])

  useEffect(() => {
    if (!autosaveReady) return
    const t = setTimeout(() => void writeAutosave(buildProject()), 1500)
    return () => clearTimeout(t)
  }, [autosaveReady, buildProject, refVersion])

  // 未保存のまま閉じようとしたら警告
  useEffect(() => {
    if (!dirty) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  // Undo などで選択中の図形が消えた場合は未選択として扱う
  const selectedShapes = shapes.filter((s) => rawSelectedIds.includes(s.id))
  const selectedIds = selectedShapes.map((s) => s.id)
  const lead = selectedShapes[0] ?? null
  const multi = selectedShapes.length > 1
  // 複数選択でも、開閉が揃っていて写真・縫いデータを含まなければ一括で属性を変えられる
  const uniform = !!lead && selectedShapes.every((s) => s.model.closed === lead.model.closed && s.type !== 'photo' && s.type !== 'stitches')
  const selected = multi ? (uniform ? lead : null) : lead
  // 文字: 選択が 1 回分の文字だけなら書式を編集できる
  const textMeta = lead?.text && selectedShapes.every((s) => s.text?.group === lead.text!.group) ? lead.text : null
  const isClosed = selected?.model.closed ?? false
  const isPhoto = selected?.type === 'photo'
  const isStitches = selected?.type === 'stitches'

  // ---- ドキュメント操作 (すべて履歴に積む) ----
  const update = (patch: Partial<ShapeMeta>) => {
    if (!selectedIds.length) return
    const key = `meta:${selectedIds.join(',')}:${Object.keys(patch).join(',')}`
    commit((doc) => doc.map((s) => (selectedIds.includes(s.id) ? { ...s, ...patch } : s)), key)
  }

  const create = (model: PathModel) => {
    const shape = newShape(model)
    commit((doc) => [...doc, shape])
    setTool('select')
    setSelectedId(shape.id)
  }

  const applyGeometry = (changes: GeometryChange[]) => {
    const byId = new Map(changes.map((c) => [c.id, c.model]))
    commit((doc) => doc.map((s) => (byId.has(s.id) ? { ...s, model: byId.get(s.id)! } : s)))
  }

  const remove = useCallback(
    (ids: string[]) => {
      commit((doc) => normalizeGroups(doc.filter((s) => !ids.includes(s.id))))
      setSelectedIds([])
    },
    [commit],
  )

  const dropInOrder = (ids: string[], target: DropTarget, keepGroup: boolean) => commit((doc) => dropShapes(doc, ids, target, keepGroup))
  /** 選択を縫い順の先頭 / 1 つ前 / 1 つ後 / 末尾へ (グループは保つ) */
  const reorder = (where: 'first' | 'prev' | 'next' | 'last') =>
    commit((doc) => {
      const ids = selectedIds
      const idx = doc.map((s, i) => (ids.includes(s.id) ? i : -1)).filter((i) => i >= 0)
      if (!idx.length) return doc
      const rest = doc.filter((s) => !ids.includes(s.id))
      let beforeId: string | null
      if (where === 'first') beforeId = rest[0]?.id ?? null
      else if (where === 'last') beforeId = null
      else if (where === 'prev') {
        const prev = doc.slice(0, idx[0]).reverse().find((s) => !ids.includes(s.id))
        if (!prev) return doc
        // 1 つ前がグループならグループの先頭の前へ
        beforeId = prev.group ? doc.find((s) => s.group === prev.group)!.id : prev.id
      } else {
        const next = doc.slice(idx[idx.length - 1] + 1).find((s) => !ids.includes(s.id))
        if (!next) return doc
        const tail = next.group ? doc.map((s) => s.group).lastIndexOf(next.group) : doc.indexOf(next)
        beforeId = doc.slice(tail + 1).find((s) => !ids.includes(s.id))?.id ?? null
      }
      return dropShapes(doc, ids, { beforeId, group: null }, true)
    })
  /** 選択を複製 (2mm ずらして末尾へ。グループは新しい ID で複製) */
  const duplicate = () => {
    if (!selectedShapes.length) return
    const gmap = new Map<string, string>()
    const off = 2 * PX_PER_MM
    const copies = selectedShapes.map((s) => {
      if (s.group && !gmap.has(s.group)) gmap.set(s.group, s.text ? `txt_${crypto.randomUUID().slice(0, 8)}` : newGroupId())
      const group = s.group ? gmap.get(s.group) : undefined
      return {
        ...s,
        id: `obj_${crypto.randomUUID().slice(0, 8)}`,
        model: mapModel(s.model, (v) => ({ x: v.x + off, y: v.y + off })),
        group,
        text: s.text && group ? { ...s.text, group } : s.text,
      }
    })
    commit((doc) => normalizeGroups([...doc, ...copies]))
    setSelectedIds(copies.map((c) => c.id))
  }
  const toggleVisible = (ids: string[]) =>
    commit((doc) => {
      const show = !doc.some((s) => ids.includes(s.id) && s.visible)
      return doc.map((s) => (ids.includes(s.id) ? { ...s, visible: show } : s))
    })
  const groupSelected = () => {
    if (selectedIds.length < 2) return
    commit((doc) => groupShapes(doc, selectedIds))
  }
  const ungroupSelected = () => commit((doc) => ungroupShapes(doc, selectedIds))
  const selectAll = () => {
    setTool('select')
    setSelectedIds(shapes.filter((s) => s.visible).map((s) => s.id))
  }

  // ---- キーボード: Undo / Redo / 削除 ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return
      const mod = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      // 保存・開くは入力中でも効かせる
      if (mod && k === 's') {
        e.preventDefault()
        saveProject()
        return
      }
      if (mod && k === 'o') {
        e.preventDefault()
        if (confirmDiscard()) fileInput.current?.click()
        return
      }
      if (isTyping(e)) return
      if (mod && k === 'z' && !e.shiftKey) {
        e.preventDefault()
        undo()
      } else if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) {
        e.preventDefault()
        redo()
      } else if (mod && k === 'g') {
        e.preventDefault()
        if (e.shiftKey) ungroupSelected()
        else groupSelected()
      } else if (mod && k === 'a') {
        e.preventDefault()
        selectAll()
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedIds.length && !canvas.current?.isEditingNodes()) {
        e.preventDefault()
        remove(selectedIds)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // 2.4 オートパンチ: 結果を下絵の配置に合わせて図形化し、1ステップで追加
  const runAutoPunch = async (opt: AutoPunchOptions, snapToThreads: boolean) => {
    const ref = canvas.current?.getReference()
    if (!ref) return
    setPunch({ busy: true, error: null, count: null })
    try {
      const res = await api.autopunch(ref.file, ref.mmPerPx, opt)
      const toScene = (pts: [number, number][]) => canvas.current?.referenceToScene(pts) ?? []
      const added = res.shapes.map((p) => {
        const base = newShape({
          closed: p.closed,
          anchors: toScene(p.coordinates),
          ...(p.holes.length ? { holes: p.holes.map(toScene) } : {}),
        })
        return {
          ...base,
          type: p.type,
          color: snapToThreads ? (nearestThread(p.color, threads)?.hex ?? p.color) : p.color,
          angle: p.angle,
          satin_width: p.satin_width,
          stitch_length: DEFAULT_LENGTH[p.type],
          underlay: p.type === 'satin_line' ? ('edge' as const) : base.underlay,
        }
      })
      commit((doc) => [...doc, ...added])
      setTool('select')
      setPunch({ busy: false, error: null, count: added.length })
    } catch (e) {
      setPunch({ busy: false, error: e instanceof Error ? e.message : String(e), count: null })
    }
  }

  // SVG 読み込み: 図形化して枠の中央に置く (1 ステップで追加)
  // PES / PEC 読み込み: 縫いデータの枠を枠の中央に置く (1 ステップで追加)
  const pesInput = useRef<HTMLInputElement>(null)
  const importPes = async (file: File) => {
    try {
      const res = await api.importPes(file)
      const w = Math.max(res.width_mm, 0.1)
      const h = Math.max(res.height_mm, 0.1)
      const x0 = (HOOP.width - w) / 2, y0 = (HOOP.height - h) / 2
      const corners = [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]].map(([x, y]) => ({ x: x * PX_PER_MM, y: y * PX_PER_MM }))
      const base = newShape({ closed: true, anchors: corners })
      const shape = {
        ...base,
        type: 'stitches' as const,
        color: res.threads[0]?.color ?? '#000000',
        underlay: 'none' as const,
        stitch_length: DEFAULT_LENGTH.stitches,
        stitch_blocks: res.blocks.map((b) => ({ color: b.color, points: b.points.map(([x, y]) => [x / w, y / h] as [number, number]) })),
      }
      commit((doc) => [...doc, shape])
      setTool('select')
      setSelectedId(shape.id)
      const big = w > HOOP.width || h > HOOP.height ? ` ⚠ 枠 (${HOOP.width}×${HOOP.height}mm) より大きい図案です` : ''
      setNotice({
        kind: big ? 'error' : 'info',
        text: `「${file.name}」(PES ${res.version}) を読み込みました: ${w.toFixed(1)}×${h.toFixed(1)}mm・${res.stitch_count.toLocaleString()} 針・${res.threads.length} 色${big}`,
      })
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : String(e) })
    }
  }

  const importSvg = (text: string, fileName: string, opt: SvgImportOptions) => {
    try {
      const res = parseSvg(text)
      const parts = svgToShapes(res)
      const pts = parts.flatMap((p) => p.model.anchors)
      if (!pts.length) throw new Error(res.warnings.join(' / ') || '図形が見つかりませんでした')
      const xs = pts.map((p) => p.x)
      const ys = pts.map((p) => p.y)
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
      const w = x1 - x0, h = y1 - y0
      const k = opt.fit && (w > HOOP.width * 0.95 || h > HOOP.height * 0.95) ? Math.min((HOOP.width * 0.9) / w, (HOOP.height * 0.9) / h) : 1
      const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
      const toPx = (v: { x: number; y: number }) => ({
        x: (HOOP.width / 2 + (v.x - cx) * k) * PX_PER_MM,
        y: (HOOP.height / 2 + (v.y - cy) * k) * PX_PER_MM,
      })
      const added = parts.map((p) => {
        const base = newShape(mapModel(p.model, toPx))
        const type = p.kind === 'fill' ? ('fill_tatami' as const) : p.kind
        return {
          ...base,
          type,
          color: opt.snap ? (nearestThread(p.color, threads)?.hex ?? p.color) : p.color,
          satin_width: p.satinWidthMm ? Math.max(0.5, p.satinWidthMm * k) : base.satin_width,
          stitch_length: DEFAULT_LENGTH[type],
          underlay: type === 'running' ? ('none' as const) : type === 'satin_line' ? ('edge' as const) : base.underlay,
        }
      })
      commit((doc) => [...doc, ...added])
      setTool('select')
      const scaled = k < 1 ? ` (${Math.round(k * 100)}% に縮小)` : ''
      const warn = res.warnings.length ? ` ⚠ ${res.warnings.join(' / ')}` : ''
      setNotice({ kind: res.warnings.length ? 'error' : 'info', text: `「${fileName}」から ${added.length} 個の図形を追加しました${scaled}${warn}` })
    } catch (e) {
      setNotice({ kind: 'error', text: e instanceof Error ? e.message : String(e) })
    }
  }

  // 2.4 フォトステッチ: 下絵の四隅を枠にした図形を作る
  const createPhoto = async (mode: PhotoOptions['mode'], colors: number) => {
    const ref = canvas.current?.getReference()
    if (!ref) return
    const imageId = `img_${crypto.randomUUID().slice(0, 8)}`
    imageStore.set(imageId, await readAsDataUrl(ref.file))
    const { width: w, height: h } = ref
    const corners = canvas.current?.referenceToScene([[0, 0], [w, 0], [w, h], [0, h]]) ?? []
    const base = newShape({ closed: true, anchors: corners })
    const shape = {
      ...base,
      type: 'photo' as const,
      color: '#1f2937',
      underlay: 'none' as const,
      stitch_length: DEFAULT_LENGTH.photo,
      photo: { ...DEFAULT_PHOTO, mode, colors, image_id: imageId },
    }
    commit((doc) => [...doc, shape])
    setTool('select')
    setSelectedId(shape.id)
  }

  const updatePhoto = (patch: Partial<PhotoOptions>) => {
    if (!selected?.photo) return
    update({ photo: { ...selected.photo, ...patch } })
  }

  const exportRequest = (name = projectName) => ({
    name,
    hoop_width_mm: HOOP.width,
    hoop_height_mm: HOOP.height,
    paths: shapes.filter((s) => s.visible).map(toStitchPath),
  })

  // 文字入れ: 字形を図形化する。新規はフープ中央、打ち直しは今の配置 (移動・拡大・回転) を引き継ぐ
  const buildTextShapes = (result: LetteringResult, source: TextSource, place: Affine, group: string, outer: string | undefined): ShapeDoc[] => {
    const choice = source.stitch
    // satin_auto = 線の流れに沿うサテン塗り
    const stitch = choice === 'satin_auto' ? 'fill_satin' : choice
    const isFillStitch = stitch === 'fill_tatami' || stitch === 'fill_satin'
    const models = isFillStitch ? result.fills : result.outlines
    return models.map((m) => {
      const model = mapModel(m, (v) => {
        const p = applyAffine(place, v)
        return { x: p.x * PX_PER_MM, y: p.y * PX_PER_MM }
      })
      const base = newShape(model)
      return {
        ...base,
        type: stitch,
        color: source.color,
        angle: source.angle,
        satin_width: source.satinWidth,
        auto_angle: choice === 'satin_auto',
        stitch_length: DEFAULT_LENGTH[stitch],
        underlay: stitch === 'satin_line' ? ('edge' as const) : isFillStitch ? base.underlay : ('none' as const),
        text: { group, source, ref: m.anchors.map((a) => ({ x: a.x, y: a.y })) },
        group: outer,
      }
    })
  }

  const applyLettering = ({ result, source }: LetteringInsert) => {
    const pts = result.outlines.flatMap((m) => m.anchors)
    if (!pts.length) return
    const editingGroup = lettering?.group
    if (editingGroup) {
      // 打ち直し: 同じまとまりの図形を、縫い順の同じ位置で入れ替える
      const old = shapes.filter((s) => s.text?.group === editingGroup)
      const place = currentPlacement(old)
      // グループ (解除されていればなし) は元の図形のものを引き継ぐ
      const added = buildTextShapes(result, source, place, editingGroup, old[0]?.group)
      commit((doc) => {
        const at = doc.findIndex((s) => s.text?.group === editingGroup)
        const rest = doc.filter((s) => s.text?.group !== editingGroup)
        const idx = at < 0 ? rest.length : doc.slice(0, at).filter((s) => s.text?.group !== editingGroup).length
        return normalizeGroups([...rest.slice(0, idx), ...added, ...rest.slice(idx)])
      })
      setSelectedIds(added.map((s) => s.id))
      setNotice({ kind: 'info', text: `文字を更新しました (${added.length} 個の図形・Ctrl+Z で元に戻す)` })
    } else {
      const xs = pts.map((p) => p.x)
      const ys = pts.map((p) => p.y)
      const place = translate(HOOP.width / 2 - (Math.min(...xs) + Math.max(...xs)) / 2, HOOP.height / 2 - (Math.min(...ys) + Math.max(...ys)) / 2)
      // 1 回の挿入分を 1 グループにする
      const id = `txt_${crypto.randomUUID().slice(0, 8)}`
      const added = buildTextShapes(result, source, place, id, id)
      commit((doc) => [...doc, ...added])
      setSelectedIds(added.map((s) => s.id))
      setNotice({ kind: 'info', text: `文字を ${added.length} 個の図形のグループとして追加しました (Ctrl+Z で取消)` })
    }
    setLettering(null)
    setTool('select')
  }

  // 3-1 カットライン / 縁取り
  const cut = cutState && cutState.doc === shapes ? cutState.res : null
  useEffect(() => {
    canvas.current?.showCutLine(cut?.paths ?? null)
  }, [cut])

  const cutlineRequest = (margin_mm: number, mode: CutOptions['mode']) => ({
    ...exportRequest(),
    margin_mm,
    mode,
    smooth: true,
  })

  const computeCut = async (opt: CutOptions) => {
    const res = await api.cutline(cutlineRequest(opt.margin_mm, opt.mode))
    setCutState({ res, doc: shapes })
    return res
  }

  const addBorder = async (opt: BorderOptions) => {
    // 縁取りの内側が塗りに 0.5mm 重なるよう、中心線を (幅/2 - 0.5) 外側に置く
    const res = await api.cutline(cutlineRequest(Math.max(0, opt.width_mm / 2 - 0.5), opt.mode))
    if (!res.paths.length) throw new Error('縫う図形がありません')
    const borders = res.paths.map((p) => ({
      ...newShape({ closed: true, anchors: p.map(([x, y]) => ({ x: x * PX_PER_MM, y: y * PX_PER_MM })) }),
      type: 'satin_line' as const,
      satin_width: opt.width_mm,
      density: 0.4,
      pull_compensation: 0.2,
      underlay: 'edge' as const,
      color: opt.color,
    }))
    commit((doc) => [...doc, ...borders])
    setNotice({ kind: 'info', text: `縁取りサテンを ${borders.length} 本追加しました (縫い順の最後)` })
  }

  // 3-2 糸量・時間・歪み予測
  const analysisValid = analysisState !== null && analysisState.doc === shapes
  useEffect(() => {
    const a = analysisValid ? analysisState?.res : null
    canvas.current?.showAnalysis(
      a ? { heatmap: overlay.heatmap ? a.heatmap : null, predicted: overlay.predicted ? a.shapes.map((s) => s.predicted) : [] } : null,
    )
  }, [analysisState, analysisValid, overlay])

  const runAnalysis = async (s: AnalysisSettings) => {
    const res = await api.analysis({ paths: shapes.filter((x) => x.visible).map(toStitchPath), ...s })
    setAnalysisState({ res, doc: shapes })
  }

  const applyPull = (values: Record<string, number>) =>
    commit((doc) => doc.map((s) => (s.id in values ? { ...s, pull_compensation: values[s.id] } : s)))

  // 2.5 シミュレーション: PES と同じ縫製プランを取得して再生
  const openSimulator = async () => {
    setSimBusy(true)
    setError(null)
    try {
      setSimPlan(await api.plan(exportRequest()))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSimBusy(false)
    }
  }

  const generate = async () => {
    setBusy(true)
    setError(null)
    try {
      const paths = shapes.filter((s) => s.visible).map(toStitchPath)
      const res = await api.generateStitches({ paths })
      setResult(res)
      canvas.current?.showStitches(res.blocks)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const hasVisible = shapes.some((s) => s.visible)
  const presetDef = PRESETS.find((p) => p.id === preset) ?? PRESETS[0]
  const toolInfo = (t: Tool) =>
    t === 'preset'
      ? { id: t, icon: pathIcon(presetDef.d), label: presetDef.label, hint: `${presetDef.label}: ドラッグで作成 (枠の大きさに合わせて伸縮)` }
      : TOOLS.find((x) => x.id === t)!
  const activeTool = toolInfo(tool)
  const shapeInfo = toolInfo(shapeTool)
  const drawing = tool !== 'select' && tool !== 'node'
  /** デザインで使っている糸色 (縫い順・重複なし) */
  const usedColors = useMemo(() => [...new Set(shapes.filter((s) => s.type !== 'stitches' && !(s.type === 'photo' && s.photo?.mode === 'color')).map((s) => s.color.toLowerCase()))], [shapes])
  /** 図形群の外接寸法 (mm) */
  const sizeOf = (list: ShapeDoc[]) => {
    const bs = list.filter((s) => s.model.anchors.length).map((s) => modelBounds(s.model))
    if (!bs.length) return null
    const w = Math.max(...bs.map((b) => b.x1)) - Math.min(...bs.map((b) => b.x0))
    const h = Math.max(...bs.map((b) => b.y1)) - Math.min(...bs.map((b) => b.y0))
    return `幅 ${(w / PX_PER_MM).toFixed(1)} mm × 高さ ${(h / PX_PER_MM).toFixed(1)} mm`
  }
  const totalSize = sizeOf(shapes.filter((s) => s.visible))
  const selSize = selectedShapes.length ? sizeOf(selectedShapes) : null
  const colorable = selectedShapes.length > 0 && selectedShapes.every((s) => !(s.type === 'photo' && s.photo?.mode === 'color') && s.type !== 'stitches')
  const isToolTab = (t: TabId) => !BASE_TABS.some((b) => b.id === t)
  const extraTab = TOOL_TABS.find((t) => t.id === toolTab)
  const pickShape = (t: Tool, close: () => void) => {
    setShapeTool(t)
    setTool(t)
    close()
  }
  const toolTile = (t: Tool, close: () => void) => {
    const info = toolInfo(t)
    return <MenuItem key={t} icon={<info.icon size={22} strokeWidth={1.5} />} label={info.label} hint={info.hint} active={tool === t} onClick={() => pickShape(t, close)} />
  }
  const setV = (patch: Partial<typeof view>) => setView((v) => ({ ...v, ...patch }))

  return (
    <div className="flex h-full flex-col bg-slate-50 text-slate-800">
      {/* タイトル行 + リボンタブ */}
      <div className="ih-titlebar flex h-9 shrink-0 items-end gap-2 px-3 text-white">
        <div className="flex h-full items-center gap-2">
          <Spool size={18} strokeWidth={1.75} className="text-amber-300" />
          <h1 className="shrink-0 font-semibold">StichApp</h1>
        </div>
        <div className="ml-3 flex h-full items-end gap-1" role="tablist" aria-label="リボン">
          {([['home', 'ホーム'], ['view', '表示'], ...(lead ? [['shape', '図形']] : [])] as ['home' | 'view' | 'shape', string][]).map(([id, label]) => (
            <button key={id} role="tab" aria-selected={(ribbonTab === 'shape' && !lead ? 'home' : ribbonTab) === id} onClick={() => setRibbonTab(id)}
              className={`-mb-px rounded-t border px-4 py-1 text-sm ${id === 'shape' ? 'border-t-2 border-t-amber-400' : ''} ${(ribbonTab === 'shape' && !lead ? 'home' : ribbonTab) === id ? 'border-transparent bg-white font-medium text-blue-800' : 'border-transparent text-white/75 hover:bg-white/10 hover:text-white'}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="ml-auto flex h-full items-center gap-1">
          <input value={projectName} maxLength={64} aria-label="プロジェクト名" title="プロジェクト名 (保存ファイル名・PES のデザイン名)"
            className="w-40 shrink-0 rounded border border-white/20 bg-white/10 px-2 py-0.5 text-sm text-white placeholder:text-white/50 focus:bg-white/15 focus:outline-none" onChange={(e) => setProjectName(e.target.value)} />
          <span className={`w-3 text-center text-amber-300 ${dirty ? '' : 'invisible'}`} title="未保存の変更があります">●</span>
        </div>
      </div>

      <div className="ih-gradient h-1 shrink-0" aria-hidden />

      {/* リボン */}
      <div className="flex shrink-0 overflow-x-auto border-b bg-white">
        {ribbonTab === 'shape' && lead ? (
          <>
            <RibbonGroup label="選択">
              <BigBtn icon={MousePointer2} label="選択" active={tool === 'select'} onClick={() => setTool('select')} />
              <BigBtn icon={SplinePointer} label="ポイント編集" active={tool === 'node'} onClick={() => setTool('node')} />
            </RibbonGroup>
            <RibbonGroup label="ぬい設定">
              <div className="flex flex-col justify-center gap-1.5 text-xs">
                <div className="flex items-center gap-1.5">
                  <button className="h-6 w-8 border border-slate-400 disabled:opacity-40" title="糸色設定を開く" disabled={!colorable}
                    style={{ background: colorable && selectedShapes.every((x) => x.color === lead.color) ? lead.color : 'repeating-linear-gradient(45deg,#fff 0 3px,#cbd5e1 3px 6px)' }}
                    onClick={() => { setTab('color'); setRightOpen(true) }} />
                  <span className="text-slate-600">糸色</span>
                </div>
                <select className="w-40 rounded border border-slate-300 p-0.5 disabled:opacity-50" aria-label="ぬい種" disabled={!selected || isPhoto || isStitches}
                  value={selected?.type ?? ''} onChange={(e) => {
                    const type = e.target.value as ShapeDoc['type']
                    update({ type, stitch_length: DEFAULT_LENGTH[type] })
                  }}>
                  {!selected && <option value="">(混在)</option>}
                  {selected && (isPhoto ? (['photo'] as const) : isStitches ? (['stitches'] as const) : isClosed ? CLOSED_TYPES : OPEN_TYPES).map((t) => (
                    <option key={t} value={t}>{TYPE_LABEL[t]}</option>
                  ))}
                </select>
              </div>
              <BigBtn icon={SlidersHorizontal} label="ぬい方設定" active={rightOpen && tab === 'stitch'} onClick={() => { setTab('stitch'); setRightOpen(true) }} />
            </RibbonGroup>
            <RibbonGroup label="ぬい順">
              <div className="flex flex-col gap-0.5">
                <SmallBtn icon={ChevronsUp} label="最初に縫う" onClick={() => reorder('first')} />
                <SmallBtn icon={ChevronUp} label="1 つ前へ" onClick={() => reorder('prev')} />
                <SmallBtn icon={ChevronDown} label="1 つ後へ" onClick={() => reorder('next')} />
              </div>
              <div className="flex flex-col gap-0.5">
                <SmallBtn icon={ChevronsDown} label="最後に縫う" onClick={() => reorder('last')} />
              </div>
            </RibbonGroup>
            <RibbonGroup label="編集">
              <BigBtn icon={Copy} label="複製" onClick={duplicate} />
              <div className="flex flex-col gap-0.5">
                <SmallBtn icon={Group} label="グループ化" disabled={selectedIds.length < 2} onClick={groupSelected} />
                <SmallBtn icon={Ungroup} label="グループ解除" disabled={!selectedShapes.some((s) => s.group)} onClick={ungroupSelected} />
                <SmallBtn icon={Trash2} label="削除" onClick={() => remove(selectedIds)} />
              </div>
              {textMeta && <BigBtn icon={Type} label="書式を編集" onClick={() => setLettering({ group: textMeta.group, initial: textMeta.source })} />}
            </RibbonGroup>
          </>
        ) : ribbonTab !== 'view' ? (
          <>
            <RibbonGroup label="選択">
              <SplitBigBtn icon={tool === 'node' ? SplinePointer : MousePointer2} label={tool === 'node' ? 'ポイント' : '選択'} active={!drawing}
                onClick={() => setTool('select')} menuWidth={200}
                menu={(close) => (
                  <>
                    <MenuSection title="選択ツール" cols={2}>
                      {(['select', 'node'] as Tool[]).map((t) => {
                        const info = toolInfo(t)
                        return <MenuItem key={t} icon={<info.icon size={22} strokeWidth={1.5} />} label={info.label} hint={info.hint} active={tool === t}
                          onClick={() => { setTool(t); close() }} />
                      })}
                    </MenuSection>
                    <MenuSection cols={2}>
                      <MenuItem icon={<BoxSelect size={20} strokeWidth={1.5} />} label="すべて選択" hint="すべて選択 (Ctrl+A)" disabled={!hasVisible} onClick={() => { selectAll(); close() }} />
                      <MenuItem icon={<SquareDashed size={20} strokeWidth={1.5} />} label="選択解除" disabled={!selectedIds.length} onClick={() => { setSelectedIds([]); close() }} />
                    </MenuSection>
                  </>
                )} />
            </RibbonGroup>
            <RibbonGroup label="ツール">
              <BigBtn icon={Type} label="文字" onClick={() => setLettering({})} />
              <SplitBigBtn icon={shapeInfo.icon} label="図形" active={drawing} onClick={() => setTool(shapeTool)} menuWidth={300}
                menu={(close) => (
                  <>
                    <MenuSection title="閉じた線 / 開いた線" cols={4}>
                      {(['pen', 'freehand'] as Tool[]).map((t) => toolTile(t, close))}
                    </MenuSection>
                    <MenuSection title="長方形 / 円 / 円弧" cols={4}>
                      {(['rect', 'roundrect', 'ellipse', 'arc'] as Tool[]).map((t) => toolTile(t, close))}
                    </MenuSection>
                    <MenuSection title="星 / 多角形" cols={4}>
                      {(['star', 'polygon'] as Tool[]).map((t) => toolTile(t, close))}
                      <label className="col-span-2 flex items-center justify-center gap-1 text-[11px]">
                        頂点数
                        <input type="number" min={3} max={24} value={sides} className="w-12 rounded border border-slate-300 px-1 py-0.5"
                          onChange={(e) => setSides(Math.min(24, Math.max(3, Number(e.target.value) || 3)))} />
                      </label>
                    </MenuSection>
                    <MenuSection title="図形" cols={5}>
                      {PRESETS.map((p) => (
                        <MenuItem key={p.id} icon={<PresetIcon d={p.d} size={22} />} label={p.label} active={tool === 'preset' && preset === p.id}
                          onClick={() => {
                            setPreset(p.id)
                            pickShape('preset', close)
                          }} />
                      ))}
                    </MenuSection>
                  </>
                )} />
            </RibbonGroup>
            <RibbonGroup label="編集">
              <div className="flex flex-col gap-0.5">
                <SmallBtn icon={Group} label="グループ化" disabled={selectedIds.length < 2} onClick={groupSelected} />
                <SmallBtn icon={Ungroup} label="グループ解除" disabled={!selectedShapes.some((s) => s.group)} onClick={ungroupSelected} />
                <SmallBtn icon={Trash2} label="削除" disabled={!selectedIds.length} onClick={() => remove(selectedIds)} />
              </div>
            </RibbonGroup>
            <RibbonGroup label="取り込み">
              <BigBtn icon={ImageIcon} label="下絵" active={tab === 'reference'} onClick={() => openToolTab('reference')} />
              <BigBtn icon={FileInput} label="データ取り込み" active={tab === 'import'} onClick={() => openToolTab('import')} />
            </RibbonGroup>
            <RibbonGroup label="縫製">
              <BigBtn icon={Sparkles} label={busy ? '演算中…' : 'ステッチ生成'} disabled={busy || !hasVisible} onClick={() => void generate()} />
              <BigBtn icon={Play} label={simBusy ? '準備中…' : 'シミュレーション'} disabled={simBusy || !hasVisible} onClick={() => void openSimulator()} />
              <div className="flex flex-col gap-0.5">
                <SmallBtn icon={Activity} label="解析" active={tab === 'analysis'} onClick={() => openToolTab('analysis')} />
                <SmallBtn icon={Eraser} label="プレビュー消去" onClick={() => { canvas.current?.clearStitches(); setResult(null) }} />
              </div>
            </RibbonGroup>
            <RibbonGroup label="ウィザード">
              <BigBtn icon={Shield} label="ワッペン" active={tab === 'patch'} onClick={() => openToolTab('patch')} />
            </RibbonGroup>
            <RibbonGroup label="出力">
              <BigBtn icon={Download} label="データ出力" active={tab === 'export'} onClick={() => openToolTab('export')} />
            </RibbonGroup>
          </>
        ) : (
          <>
            <RibbonGroup label="表示モード">
              <BigBtn icon={PaintBucket} label="塗りつぶし" active={view.mode === 'fill'} onClick={() => setV({ mode: 'fill' })} />
              <BigBtn icon={SquareDashed} label="輪郭" active={view.mode === 'outline'} onClick={() => setV({ mode: 'outline' })} />
              <BigBtn icon={Sparkles} label={busy ? '演算中…' : 'ステッチ'} disabled={busy || !hasVisible} onClick={() => void generate()} />
            </RibbonGroup>
            <RibbonGroup label="表示または非表示">
              <BigBtn icon={Layers} label="ぬい順" active={leftOpen} onClick={() => setLeftOpen((v) => !v)} />
              <BigBtn icon={PanelRight} label="設定ウィンドウ" active={rightOpen} onClick={() => setRightOpen((v) => !v)} />
              <BigBtn icon={Play} label="シミュレーター" disabled={simBusy || !hasVisible} onClick={() => void openSimulator()} />
            </RibbonGroup>
            <RibbonGroup label="グリッド">
              <div className="flex flex-col gap-0.5">
                <CheckItem label="グリッド表示" checked={view.grid} onChange={(v) => setV({ grid: v })} />
                <label className="flex h-5 items-center gap-1 px-1 text-xs">
                  グリッド間隔
                  <input type="number" min={1} max={50} step={0.5} value={view.gridMm} className="w-14 rounded border border-slate-300 px-1"
                    onChange={(e) => setV({ gridMm: Math.min(50, Math.max(1, Number(e.target.value) || 5)) })} />
                  mm
                </label>
                <CheckItem label="グリッドに固定" checked={view.snap} onChange={(v) => setV({ snap: v })} />
              </div>
            </RibbonGroup>
            <RibbonGroup label="ルーラー">
              <div className="flex flex-col gap-0.5">
                <CheckItem label="ルーラー" checked={view.rulers} onChange={(v) => setV({ rulers: v })} />
                <CheckItem label="ガイド線 (中心)" checked={view.guides} onChange={(v) => setV({ guides: v })} />
              </div>
            </RibbonGroup>
          </>
        )}
      </div>

      {/* クイックアクセス */}
      <div className="flex h-8 shrink-0 items-center gap-0.5 border-b bg-slate-100 px-2">
        <IconBtn icon={FilePlus2} label="新規" onClick={() => void newProject()} />
        <IconBtn icon={FolderOpen} label="開く" shortcut="Ctrl+O" onClick={() => confirmDiscard() && fileInput.current?.click()} />
        <IconBtn icon={Save} label="保存" shortcut="Ctrl+S" onClick={saveProject} />
        <input ref={fileInput} type="file" accept={`${PROJECT_EXT},.json,application/json`} className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void openProjectFile(f)
          }} />
        <Divider />
        <IconBtn icon={Undo2} label="元に戻す" shortcut="Ctrl+Z" disabled={!canUndo} onClick={undo} />
        <IconBtn icon={Redo2} label="やり直し" shortcut="Ctrl+Y" disabled={!canRedo} onClick={redo} />
        <Divider />
        {(['select', 'node', 'pen', 'freehand', 'rect', 'ellipse'] as Tool[]).map((t) => {
          const info = toolInfo(t)
          return <IconBtn key={t} icon={info.icon} label={info.label} active={tool === t} onClick={() => setTool(t)} />
        })}
        <Divider />
        <IconBtn icon={PaintBucket} label="塗りつぶし表示" active={view.mode === 'fill'} onClick={() => setV({ mode: 'fill' })} />
        <IconBtn icon={SquareDashed} label="輪郭表示" active={view.mode === 'outline'} onClick={() => setV({ mode: 'outline' })} />
        <IconBtn icon={Grid3x3} label="グリッド表示" active={view.grid} onClick={() => setV({ grid: !view.grid })} />
      </div>

      {restoreOffer && (
        <div className="flex items-center gap-3 border-b bg-blue-50 px-4 py-2 text-sm">
          <span>
            前回の作業「{restoreOffer.name}」({restoreOffer.shapes.length} 図形
            {restoreOffer.saved_at ? `・${new Date(restoreOffer.saved_at).toLocaleString()}` : ''}) が残っています。復元しますか？
          </span>
          <button className={btnOn} onClick={async () => {
            const { project, warnings } = parseProject(JSON.stringify(restoreOffer))
            await applyProject(project, warnings, false)
            setRestoreOffer(null)
            setAutosaveReady(true)
          }}>復元</button>
          <button className={btn} onClick={() => {
            void clearAutosave()
            setRestoreOffer(null)
            setAutosaveReady(true)
          }}>破棄</button>
        </div>
      )}
      {notice && (
        <div className={`flex items-center gap-2 border-b px-4 py-1.5 text-xs ${notice.kind === 'error' ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-900'}`}>
          <span className="flex-1">{notice.text}</span>
          <button className="px-1" onClick={() => setNotice(null)} aria-label="閉じる"><X size={14} /></button>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 border-b bg-red-50 px-4 py-1.5 text-xs text-red-800">
          <span className="flex-1 break-all">ステッチ生成: {error}</span>
          <button className="px-1" onClick={() => setError(null)} aria-label="閉じる"><X size={14} /></button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* 左: ぬい順 (レイヤー) */}
        {leftOpen && (
          <aside className="flex w-64 shrink-0 flex-col border-r bg-white text-sm">
            <PanelHeader icon={Layers} title="ぬい順" onClose={() => setLeftOpen(false)} />
            <div className="min-h-0 flex-1 overflow-y-auto p-2">
              <SewingOrderPanel
                shapes={shapes}
                selectedIds={selectedIds}
                onSelect={(ids) => {
                  setTool('select')
                  setSelectedIds(ids)
                }}
                onDrop={dropInOrder}
                onToggleVisible={toggleVisible}
                onGroup={groupSelected}
                onUngroup={ungroupSelected}
              />
            </div>
          </aside>
        )}

        {/* 中央: キャンバス */}
        <main className="flex min-w-0 flex-1 items-center justify-center overflow-auto bg-slate-200 p-6">
          <Rulers show={view.rulers} hoopMm={HOOP}>
            <EmbroideryCanvas
              ref={canvas}
              hoopMm={HOOP}
              shapes={shapes}
              selectedIds={selectedIds}
              tool={tool}
              preset={preset}
              view={view}
              sides={sides}
              reference={reference}
              onCreate={create}
              onGeometry={applyGeometry}
              onSelect={setSelectedIds}
            />
          </Rulers>
        </main>

        {/* 右: 設定タブ */}
        {rightOpen && (
          <aside className="flex w-80 shrink-0 flex-col border-l bg-white text-sm">
            <div className="flex shrink-0 flex-wrap items-end gap-0.5 border-b bg-slate-100 px-1 pt-1" role="tablist">
              {BASE_TABS.map((t) => (
                <TabBtn key={t.id} icon={t.icon} label={t.label} active={tab === t.id} onClick={() => setTab(t.id)} />
              ))}
              {extraTab && (
                <TabBtn icon={extraTab.icon} label={extraTab.label} active={tab === extraTab.id} onClick={() => setTab(extraTab.id)}
                  onClose={() => {
                    setToolTab(null)
                    if (isToolTab(tab)) setTab('stitch')
                  }} />
              )}
              <button className="mb-1 ml-auto rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700" onClick={() => setRightOpen(false)} aria-label="設定ウィンドウを閉じる" title="閉じる">
                <X size={13} />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {(tab === 'stitch' || tab === 'format') && !lead && (
                <p className="text-slate-500">図形を選択してください ({shapes.length} 個)</p>
              )}
              {(tab === 'color' || tab === 'stitch') && multi && (
                <p className="rounded bg-blue-50 px-2 py-1 text-xs text-blue-800">{selectedShapes.length} 個を選択中・変更はすべてに反映されます</p>
              )}

              {tab === 'color' && (
                <>
                  <ThreadPanel
                    color={lead && colorable && selectedShapes.every((x) => x.color === lead.color) ? lead.color : null}
                    editable={!!lead && colorable}
                    threads={threads}
                    used={usedColors}
                    onPick={(hex) => update({ color: hex })}
                  />
                  {lead && !colorable && (lead.type === 'stitches' && lead.stitch_blocks && !multi ? (
                    <div className="space-y-1 text-xs text-slate-600">
                      <p>読み込んだ縫いデータの糸色です (変更不可)</p>
                      <div className="flex flex-wrap gap-1">
                        {[...new Set(lead.stitch_blocks.map((b) => b.color))].map((c) => (
                          <span key={c} className="h-4 w-4 rounded-sm border border-slate-300" style={{ background: c }} title={c} />
                        ))}
                      </div>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-600">選択に糸色を変えられない図形 (カラー写真・読み込んだ縫いデータ) が含まれています。</p>
                  ))}
                </>
              )}

              {tab === 'stitch' && lead && !selected && (
                <p className="text-xs text-slate-600">開いた線と閉じた図形、または写真・縫いデータが混ざっているため一括では変更できません。ぬい順パネルで 1 つずつ選んでください。</p>
              )}
              {tab === 'stitch' && selected && (
                <StitchSettingsPanel
                  shape={selected}
                  types={isPhoto ? ['photo'] : isStitches ? ['stitches'] : isClosed ? CLOSED_TYPES : OPEN_TYPES}
                  onUpdate={update}
                  photoFields={isPhoto && selected.photo ? <PhotoFields photo={selected.photo} onChange={updatePhoto} />
                    : isStitches && selected.stitch_blocks ? <p className="text-xs text-slate-600">針数 {selected.stitch_blocks.reduce((n, b) => n + Math.max(0, b.points.length - 1), 0).toLocaleString()}・枠で移動・拡大・回転できます</p>
                    : undefined}
                />
              )}
              {tab === 'stitch' && lead && (
                <button className={`${btn} flex items-center gap-1.5 text-red-700`} onClick={() => remove(selectedIds)}>
                  <Trash2 size={14} strokeWidth={1.75} />{multi ? `${selectedShapes.length} 個を削除` : '削除'}
                </button>
              )}

              {tab === 'format' && lead && (
                textMeta ? (
                  <div className="space-y-2">
                    <dl className="grid grid-cols-[4rem_1fr] gap-1 text-xs">
                      <dt className="text-slate-500">文字</dt><dd className="truncate">{textMeta.source.text.split('\n').join(' ')}</dd>
                      <dt className="text-slate-500">フォント</dt><dd className="truncate">{textMeta.source.font.label}</dd>
                      <dt className="text-slate-500">サイズ</dt><dd>{textMeta.source.opt.sizeMm} mm</dd>
                    </dl>
                    <button className={`${btnOn} flex w-full items-center justify-center gap-1.5`} onClick={() => setLettering({ group: textMeta.group, initial: textMeta.source })}>
                      <Type size={14} strokeWidth={1.75} />書式を編集…
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-600">選択中の図形は文字ではありません。</p>
                )
              )}
              {tab === 'format' && (
                <button className={`${btn} flex w-full items-center justify-center gap-1.5`} onClick={() => setLettering({})}>
                  <Type size={14} strokeWidth={1.75} />文字を追加…
                </button>
              )}

              {tab === 'reference' && (
                <>
                  <section className="space-y-2">
                    <h2 className="font-semibold">下絵</h2>
                    <p className="truncate text-xs text-slate-600" title={refName ?? ''}>{refName ? `現在: ${refName}` : '下絵なし'}</p>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/svg+xml"
                      className="w-full text-xs"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        e.target.value = ''
                        if (f) void canvas.current?.loadReference(f).then(() => {
                          setRefName(f.name)
                          setRefVersion((v) => v + 1)
                        })
                      }}
                    />
                    <label className="block">
                      不透明度 {reference.opacity.toFixed(2)}
                      <input type="range" min={0} max={1} step={0.05} value={reference.opacity} className="w-full"
                        onChange={(e) => setReference({ ...reference, opacity: Number(e.target.value) })} />
                    </label>
                    {([['locked', '位置・サイズロック'], ['grayscale', 'グレースケール'], ['invert', '反転']] as const).map(([k, label]) => (
                      <label key={k} className="flex items-center gap-2">
                        <input type="checkbox" checked={reference[k]} onChange={(e) => setReference({ ...reference, [k]: e.target.checked })} />
                        {label}
                      </label>
                    ))}
                  </section>
                  <hr />
                  <AutoPunchPanel hasReference={hasReference} busy={punch.busy} error={punch.error} lastCount={punch.count} onRun={runAutoPunch} />
                  <hr />
                  <PhotoStitchPanel hasReference={hasReference} onCreate={(m, c) => void createPhoto(m, c)} />
                </>
              )}

              {tab === 'import' && (
                <>
                  <SvgImportPanel onImport={importSvg} />
                  <hr />
                  <section className="space-y-2">
                    <h2 className="font-semibold">PES 読み込み</h2>
                    <button className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100" onClick={() => pesInput.current?.click()}>
                      PES / PEC ファイルを開く
                    </button>
                    <p className="text-xs text-slate-500">既存の刺繍データを縫いデータとして追加します。シミュレーション・糸量の計算・v6 での書き出しに使えます。</p>
                  </section>
                </>
              )}

              {tab === 'analysis' && (
                <>
                  <section className="space-y-2">
                    <h2 className="font-semibold">ステッチ生成</h2>
                    <button className={`${btnOn} w-full`} disabled={busy || !hasVisible} onClick={generate}>
                      {busy ? '演算中…' : 'ステッチ生成'}
                    </button>
                    {result ? (
                      <dl className="grid grid-cols-2 gap-1 text-xs">
                        <dt>針数</dt><dd>{result.stats.stitch_count.toLocaleString()}</dd>
                        <dt>上糸</dt><dd>{result.stats.thread_length_m.toFixed(1)} m</dd>
                        <dt>下糸</dt><dd>{result.stats.bobbin_length_m.toFixed(1)} m</dd>
                        <dt>縫製時間</dt><dd>約 {result.stats.estimated_minutes.toFixed(1)} 分</dd>
                      </dl>
                    ) : (
                      <p className="text-xs text-slate-500">生成すると針数・糸量・縫製時間を表示します。</p>
                    )}
                  </section>
                  <hr />
                  <AnalysisPanel
                    disabled={!hasVisible}
                    result={analysisState?.res ?? null}
                    stale={!!analysisState && !analysisValid}
                    overlay={overlay}
                    onOverlayChange={setOverlay}
                    onRun={runAnalysis}
                    onSelectShape={(id) => {
                      setTool('select')
                      setSelectedId(id)
                    }}
                    onApply={applyPull}
                  />
                </>
              )}

              {tab === 'patch' && (
                <PatchPanel name={projectName} disabled={!hasVisible} cut={cut} onCompute={computeCut} onAddBorder={addBorder} />
              )}

              {tab === 'export' && (
                <ExportPanel name={projectName} disabled={!hasVisible}
                  onExport={(name, version) => api.exportPes({ ...exportRequest(name), version })} />
              )}
            </div>
          </aside>
        )}
        <input ref={pesInput} type="file" accept=".pes,.pec" className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void importPes(f)
          }} />
      </div>

      {/* ステータスバー */}
      <footer className="flex h-7 shrink-0 items-center gap-4 border-t bg-white px-3 text-xs text-slate-600">
        <span className="flex shrink-0 items-center gap-1 font-medium">
          <activeTool.icon size={13} strokeWidth={1.75} />{activeTool.label}
        </span>
        <span className="min-w-0 flex-1 truncate" title={activeTool.hint}>{activeTool.hint}</span>
        {selectedShapes.length > 0 && <span className="shrink-0 tabular-nums">{selectedShapes.length} 個選択中{selSize ? `: ${selSize}` : ''}</span>}
        {totalSize && <span className="shrink-0 tabular-nums">全体: {totalSize}</span>}
        {result && (
          <span className="shrink-0 tabular-nums">
            針数 {result.stats.stitch_count.toLocaleString()}・上糸 {result.stats.thread_length_m.toFixed(1)} m・約 {result.stats.estimated_minutes.toFixed(1)} 分
          </span>
        )}
        <span className="flex shrink-0 items-center gap-1.5" title="バックエンド API の接続状態">
          <span className={`h-2 w-2 rounded-full ${backend === 'ok' ? 'bg-green-500' : backend === 'down' ? 'bg-red-500' : 'bg-slate-300'}`} />
          {backend === 'ok' ? 'API 接続OK' : backend === 'down' ? 'API 未接続' : 'API 確認中'}
        </span>
      </footer>

      {lettering && (
        <Suspense fallback={<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 text-white">文字入れを準備中…</div>}>
          <LetteringDialog key={lettering.group ?? 'new'} hoopMm={HOOP} initial={lettering.initial} onInsert={applyLettering} onClose={() => setLettering(null)} />
        </Suspense>
      )}
      {simPlan && <Simulator plan={simPlan} hoopMm={HOOP} onClose={() => setSimPlan(null)} />}
    </div>
  )
}

function NumField({ label, value, step, onChange }: { label: string; value: number; step: number; onChange: (v: number) => void }) {
  return (
    <label className="block">
      {label}
      <input type="number" step={step} value={value} className="mt-1 w-full rounded border p-1"
        onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  )
}

function PhotoFields({ photo, onChange }: { photo: PhotoOptions; onChange: (p: Partial<PhotoOptions>) => void }) {
  return (
    <>
      <label className="block">
        モード
        <select className="mt-1 w-full rounded border p-1" value={photo.mode}
          onChange={(e) => onChange({ mode: e.target.value as PhotoOptions['mode'] })}>
          <option value="mono">単色 (濃淡)</option>
          <option value="color">カラー (多色)</option>
        </select>
      </label>
      {photo.mode === 'color' && (
        <NumField label="糸の色数" value={photo.colors} step={1} onChange={(v) => onChange({ colors: Math.min(8, Math.max(2, Math.round(v))) })} />
      )}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={photo.drop_background} onChange={(e) => onChange({ drop_background: e.target.checked })} />
        {photo.mode === 'color' ? '背景色を縫わない' : '明るい部分は縫わない'}
      </label>
      <NumField label="行間隔 (mm)" value={photo.spacing} step={0.1} onChange={(v) => onChange({ spacing: v })} />
      <div className="grid grid-cols-2 gap-2">
        <NumField label="暗部の針目 (mm)" value={photo.min_step} step={0.1} onChange={(v) => onChange({ min_step: v })} />
        <NumField label="明部の針目 (mm)" value={photo.max_step} step={0.1} onChange={(v) => onChange({ max_step: v })} />
      </div>
      <label className="block">
        コントラスト (γ) {photo.gamma.toFixed(2)}
        <input type="range" min={0.3} max={3} step={0.05} value={photo.gamma} className="w-full"
          onChange={(e) => onChange({ gamma: Number(e.target.value) })} />
      </label>
      {photo.mode === 'mono' && (
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={photo.invert} onChange={(e) => onChange({ invert: e.target.checked })} />
          反転 (濃色の布に淡色の糸)
        </label>
      )}
    </>
  )
}
