import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  EmbroideryCanvas,
  type CanvasHandle,
  type GeometryChange,
  type ReferenceOptions,
  type Tool,
} from './components/EmbroideryCanvas'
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
import { TYPE_LABEL } from './labels'
import { api } from './api/client'
import { ThreadPicker } from './components/ThreadPicker'
import { nearestThread, type ThreadInfo } from './threads'
import { useHistory } from './hooks/useHistory'
import {
  DEFAULT_LENGTH,
  DEFAULT_PHOTO,
  PX_PER_MM,
  imageStore,
  moveItem,
  newShape,
  readAsDataUrl,
  toStitchPath,
  type DesignDoc,
  type ShapeDoc,
  type ShapeMeta,
} from './document'
import {
  Activity, Circle, Download, Eraser, FileInput, FilePlus2, FolderOpen, Hexagon, Image as ImageIcon, ListOrdered,
  MousePointer2, PanelRightClose, PenTool, Play, Redo2, Save, Shield, SlidersHorizontal, Sparkles, Square, Star,
  Trash2, Type, Undo2, X,
} from 'lucide-react'
import { mapModel, type PathModel } from './canvas/pathModel'
import { PROJECT_EXT, downloadProject, parseProject, serializeProject, type ProjectFile } from './project'
import { clearAutosave, loadAutosave, writeAutosave } from './autosave'
import {
  CLOSED_TYPES,
  FILL_TYPES,
  OPEN_TYPES,
  type AnalysisResponse,
  type AutoPunchOptions,
  type CutlineResponse,
  type GenerateResponse,
  type PhotoOptions,
  type PlanResponse,
  type StitchType,
  type Underlay,
} from './types/embroidery'

const HOOP = { width: 100, height: 100 } // mm (ブラザー 10x10 枠)

const UNDERLAY_LABEL: Record<Underlay, string> = {
  none: 'なし',
  edge: '輪郭ラン',
  fill: '充填 (タタミ=直交 / サテン=ジグザグ)',
  edge_fill: '輪郭ラン + 充填',
}

const TOOLS: { id: Tool; label: string; icon: typeof Square; hint: string }[] = [
  { id: 'select', icon: MousePointer2, label: '選択', hint: 'ダブルクリックでノード編集 (アンカーのダブルクリックで角/スムーズ切替・Delete で削除・Esc で終了)' },
  { id: 'pen', icon: PenTool, label: 'ペン', hint: 'クリックで角・ドラッグで曲線 / 始点クリックで領域・ダブルクリックか Enter でライン確定 / Ctrl+Z で1点戻す / Esc で取消' },
  { id: 'rect', icon: Square, label: '四角', hint: 'ドラッグで作成 (Shift で正方形)' },
  { id: 'ellipse', icon: Circle, label: '円', hint: 'ドラッグで作成 (Shift で正円)' },
  { id: 'star', icon: Star, label: '星', hint: '中心からドラッグで作成' },
  { id: 'polygon', icon: Hexagon, label: '多角形', hint: '中心からドラッグで作成' },
]

type TabId = 'props' | 'order' | 'reference' | 'import' | 'stitch' | 'patch' | 'export'
const TABS: { id: TabId; label: string; title: string; icon: typeof Square }[] = [
  { id: 'props', label: '属性', title: 'ステッチ属性', icon: SlidersHorizontal },
  { id: 'order', label: '縫い順', title: '縫い順', icon: ListOrdered },
  { id: 'reference', label: '下絵', title: '下絵・オートパンチ・写真', icon: ImageIcon },
  { id: 'import', label: '読込', title: 'SVG / PES 読み込み', icon: FileInput },
  { id: 'stitch', label: '生成', title: 'ステッチ生成・解析', icon: Activity },
  { id: 'patch', label: 'ワッペン', title: 'ワッペン', icon: Shield },
  { id: 'export', label: '書出', title: '書き出し', icon: Download },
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
  const [tab, setTab] = useState<TabId>('props')
  const [panelOpen, setPanelOpen] = useState(true)
  const openTab = (id: TabId) => {
    setTab(id)
    setPanelOpen(true)
  }
  const [sides, setSides] = useState(5)
  const [reference, setReference] = useState<ReferenceOptions>({ opacity: 0.5, locked: true, grayscale: false, invert: false })
  const [rawSelectedId, setSelectedId] = useState<string | null>(null)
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
  const selected = shapes.find((s) => s.id === rawSelectedId) ?? null
  const selectedId = selected?.id ?? null
  const isClosed = selected?.model.closed ?? false
  const isFill = selected ? FILL_TYPES.includes(selected.type) : false
  const isSatinLine = selected?.type === 'satin_line'
  const isPhoto = selected?.type === 'photo'
  const isStitches = selected?.type === 'stitches'

  // ---- ドキュメント操作 (すべて履歴に積む) ----
  const update = (patch: Partial<ShapeMeta>) => {
    if (!selectedId) return
    const key = `meta:${selectedId}:${Object.keys(patch).join(',')}`
    commit((doc) => doc.map((s) => (s.id === selectedId ? { ...s, ...patch } : s)), key)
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
    (id: string) => {
      commit((doc) => doc.filter((s) => s.id !== id))
      setSelectedId(null)
    },
    [commit],
  )

  const move = (from: number, to: number) => commit((doc) => moveItem(doc, from, to))
  const toggleVisible = (id: string) => commit((doc) => doc.map((s) => (s.id === id ? { ...s, visible: !s.visible } : s)))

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
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId && !canvas.current?.isEditingNodes()) {
        e.preventDefault()
        remove(selectedId)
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
  const buildTextShapes = (result: LetteringResult, source: TextSource, place: Affine, group: string): ShapeDoc[] => {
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
      const added = buildTextShapes(result, source, place, editingGroup)
      commit((doc) => {
        const at = doc.findIndex((s) => s.text?.group === editingGroup)
        const rest = doc.filter((s) => s.text?.group !== editingGroup)
        const idx = at < 0 ? rest.length : doc.slice(0, at).filter((s) => s.text?.group !== editingGroup).length
        return [...rest.slice(0, idx), ...added, ...rest.slice(idx)]
      })
      setSelectedId(added[0]?.id ?? null)
      setNotice({ kind: 'info', text: `文字を更新しました (${added.length} 個の図形・Ctrl+Z で元に戻す)` })
    } else {
      const xs = pts.map((p) => p.x)
      const ys = pts.map((p) => p.y)
      const place = translate(HOOP.width / 2 - (Math.min(...xs) + Math.max(...xs)) / 2, HOOP.height / 2 - (Math.min(...ys) + Math.max(...ys)) / 2)
      const added = buildTextShapes(result, source, place, `txt_${crypto.randomUUID().slice(0, 8)}`)
      commit((doc) => [...doc, ...added])
      setSelectedId(added[0]?.id ?? null)
      setNotice({ kind: 'info', text: `文字を ${added.length} 個の図形として追加しました (Ctrl+Z で取消)` })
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
  const activeTool = TOOLS.find((t) => t.id === tool)
  const selectShape = (id: string | null) => {
    setSelectedId(id)
    if (id && tab !== 'order') openTab('props')
  }

  return (
    <div className="flex h-full flex-col bg-slate-50 text-slate-800">
      {/* 上部ツールバー: ファイル・履歴・生成 */}
      <header className="flex items-center gap-1 overflow-x-auto border-b bg-white px-3 py-1.5">
        <h1 className="mr-2 shrink-0 font-semibold">StichApp</h1>
        <input value={projectName} maxLength={64} aria-label="プロジェクト名" title="プロジェクト名 (保存ファイル名・PES のデザイン名)"
          className="w-36 shrink-0 rounded border border-slate-300 px-2 py-1 text-sm" onChange={(e) => setProjectName(e.target.value)} />
        <span className={`w-3 text-center text-blue-600 ${dirty ? '' : 'invisible'}`} title="未保存の変更があります">●</span>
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
        <TextIconBtn icon={Sparkles} primary disabled={busy || !hasVisible} onClick={() => { openTab('stitch'); void generate() }}>
          {busy ? '演算中…' : 'ステッチ生成'}
        </TextIconBtn>
        <TextIconBtn icon={Play} disabled={simBusy || !hasVisible} onClick={() => void openSimulator()}>
          {simBusy ? '準備中…' : 'シミュレーション'}
        </TextIconBtn>
        <IconBtn icon={Eraser} label="プレビュー消去" onClick={() => { canvas.current?.clearStitches(); setResult(null) }} />
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs text-slate-500" title="バックエンド API の接続状態">
          <span className={`h-2 w-2 rounded-full ${backend === 'ok' ? 'bg-green-500' : backend === 'down' ? 'bg-red-500' : 'bg-slate-300'}`} />
          {backend === 'ok' ? 'API 接続OK' : backend === 'down' ? 'API 未接続' : 'API 確認中'}
        </span>
      </header>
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

      <div className="flex min-h-0 flex-1">
        {/* 左: 描画ツール */}
        <nav className="flex w-16 shrink-0 flex-col items-center gap-1 border-r bg-white py-2" aria-label="描画ツール">
          {TOOLS.map((t) => (
            <RailBtn key={t.id} icon={t.icon} label={t.label} active={tool === t.id} onClick={() => setTool(t.id)} />
          ))}
          <span className="my-1 w-8 border-t" />
          <RailBtn icon={Type} label="文字" onClick={() => setLettering({})} />
        </nav>

        {/* 中央: ツールオプション + キャンバス */}
        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-9 shrink-0 items-center gap-3 border-b bg-white px-3 text-xs">
            {activeTool && <span className="flex shrink-0 items-center gap-1 font-medium"><activeTool.icon size={14} strokeWidth={1.75} />{activeTool.label}</span>}
            {(tool === 'star' || tool === 'polygon') && (
              <label className="flex shrink-0 items-center gap-1">
                頂点数
                <input type="number" min={3} max={24} value={sides} className="w-14 rounded border border-slate-300 px-1 py-0.5"
                  onChange={(e) => setSides(Math.min(24, Math.max(3, Number(e.target.value) || 3)))} />
              </label>
            )}
            <span className="truncate text-slate-500" title={activeTool?.hint}>{activeTool?.hint}</span>
          </div>
          <main className="flex flex-1 items-center justify-center overflow-auto p-6">
            <EmbroideryCanvas
              ref={canvas}
              hoopMm={HOOP}
              shapes={shapes}
              selectedId={selectedId}
              tool={tool}
              sides={sides}
              reference={reference}
              onCreate={create}
              onGeometry={applyGeometry}
              onSelect={selectShape}
            />
          </main>
        </div>

        {/* 右: 詳細設定タブ */}
        {panelOpen && (
          <aside className="flex w-72 shrink-0 flex-col border-l bg-white text-sm">
            <div className="flex h-9 shrink-0 items-center justify-between border-b px-4">
              <h2 className="font-semibold">{TABS.find((t) => t.id === tab)?.title}</h2>
              <button className="rounded p-1 text-slate-500 hover:bg-slate-100" onClick={() => setPanelOpen(false)} title="パネルを閉じる" aria-label="パネルを閉じる">
                <PanelRightClose size={16} strokeWidth={1.75} />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {tab === 'props' && (
                <>
                  {!selected && <p className="text-slate-500">図形を選択してください ({shapes.length} 個)</p>}
                  {selected && (
                    <>
                      <p className="text-xs text-slate-500">{selected.id}</p>
                      {selected.text && (
                        <button className={`${btnOn} w-full`} onClick={() => setLettering({ group: selected.text!.group, initial: selected.text!.source })}>
                          文字「{selected.text.source.text.split('\n').join(' ').slice(0, 12)}」を編集…
                        </button>
                      )}
                      <label className="block">
                        縫い種
                        <select className="mt-1 w-full rounded border p-1" value={selected.type}
                          onChange={(e) => {
                            const type = e.target.value as StitchType
                            update({ type, stitch_length: DEFAULT_LENGTH[type] })
                          }}>
                          {(isPhoto ? (['photo'] as StitchType[]) : isStitches ? (['stitches'] as StitchType[]) : isClosed ? CLOSED_TYPES : OPEN_TYPES).map((t) => (
                            <option key={t} value={t}>{TYPE_LABEL[t]}</option>
                          ))}
                        </select>
                      </label>
                      {isPhoto && selected.photo && <PhotoFields photo={selected.photo} onChange={updatePhoto} />}
                      {isStitches && selected.stitch_blocks && (
                        <div className="space-y-1 text-xs text-slate-600">
                          <p>針数 {selected.stitch_blocks.reduce((n, b) => n + Math.max(0, b.points.length - 1), 0).toLocaleString()}・枠で移動・拡大・回転できます</p>
                          <div className="flex flex-wrap gap-1">
                            {[...new Set(selected.stitch_blocks.map((b) => b.color))].map((c) => (
                              <span key={c} className="h-4 w-4 rounded-sm border border-slate-300" style={{ background: c }} title={c} />
                            ))}
                          </div>
                        </div>
                      )}
                      {selected.type === 'fill_satin' && (
                        <label className="flex items-center gap-2">
                          <input type="checkbox" checked={selected.auto_angle} onChange={(e) => update({ auto_angle: e.target.checked })} />
                          線の流れに沿う (自動角度・文字向き)
                        </label>
                      )}
                      {isFill && !(selected.type === 'fill_satin' && selected.auto_angle) && (
                        <NumField label="角度 (°)" value={selected.angle} step={5} onChange={(v) => update({ angle: v })} />
                      )}
                      {isSatinLine && <NumField label="サテン幅 (mm)" value={selected.satin_width} step={0.1} onChange={(v) => update({ satin_width: v })} />}
                      {(isFill || isSatinLine) && (
                        <>
                          <NumField label={isSatinLine ? '密度 / 針目間隔 (mm)' : '密度 / 行間隔 (mm)'} value={selected.density} step={0.05} onChange={(v) => update({ density: v })} />
                          <NumField label="プルコンペンセーション (mm)" value={selected.pull_compensation} step={0.05} onChange={(v) => update({ pull_compensation: v })} />
                          <label className="block">
                            下縫い
                            <select className="mt-1 w-full rounded border p-1" value={selected.underlay}
                              onChange={(e) => update({ underlay: e.target.value as Underlay })}>
                              {(isSatinLine ? (['none', 'edge'] as Underlay[]) : (Object.keys(UNDERLAY_LABEL) as Underlay[])).map((u) => (
                                <option key={u} value={u}>{isSatinLine && u === 'edge' ? '中心ラン' : UNDERLAY_LABEL[u]}</option>
                              ))}
                            </select>
                          </label>
                        </>
                      )}
                      {!isSatinLine && !isPhoto && !isStitches && (
                        <NumField label={selected.type === 'fill_satin' ? '最大針目長 / 分割 (mm)' : '針目の長さ (mm)'} value={selected.stitch_length} step={0.1} onChange={(v) => update({ stitch_length: v })} />
                      )}
                      {!(isPhoto && selected.photo?.mode === 'color') && !isStitches && (
                        <>
                          <label className="flex items-center gap-2">
                            糸色 <input type="color" value={selected.color} onChange={(e) => update({ color: e.target.value })} />
                          </label>
                          <ThreadPicker color={selected.color} threads={threads} onPick={(hex) => update({ color: hex })} />
                        </>
                      )}
                      <button className={`${btn} flex items-center gap-1.5 text-red-700`} onClick={() => remove(selected.id)}>
                        <Trash2 size={14} strokeWidth={1.75} />削除
                      </button>
                    </>
                  )}
                </>
              )}

              {tab === 'order' && (
                <SewingOrderPanel
                  shapes={shapes}
                  selectedId={selectedId}
                  onSelect={(id) => {
                    setTool('select')
                    setSelectedId(id)
                  }}
                  onMove={move}
                  onToggleVisible={toggleVisible}
                />
              )}

              {tab === 'reference' && (
                <>
                  <section className="space-y-2">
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

              {tab === 'stitch' && (
                <>
                  <section className="space-y-2">
                    <button className={`${btnOn} w-full`} disabled={busy || !hasVisible} onClick={generate}>
                      {busy ? '演算中…' : 'ステッチ生成'}
                    </button>
                    {error && <p className="break-all text-xs text-red-600">{error}</p>}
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
                <PatchPanel
                  name={projectName}
                  disabled={!hasVisible}
                  cut={cut}
                  onCompute={computeCut}
                  onAddBorder={addBorder}
                />
              )}

              {tab === 'export' && (
                <ExportPanel
                  name={projectName}
                  disabled={!hasVisible}
                  onExport={(name, version) => api.exportPes({ ...exportRequest(name), version })}
                />
              )}
            </div>
          </aside>
        )}
        {/* PES 入力はタブを閉じても参照できるよう常設 */}
        <input ref={pesInput} type="file" accept=".pes,.pec" className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (f) void importPes(f)
          }} />

        {/* 右端: タブ切り替え */}
        <nav className="flex w-16 shrink-0 flex-col items-center gap-1 border-l bg-white py-2" aria-label="詳細設定">
          {TABS.map((t) => (
            <RailBtn key={t.id} icon={t.icon} label={t.label} active={panelOpen && tab === t.id}
              onClick={() => (panelOpen && tab === t.id ? setPanelOpen(false) : openTab(t.id))} />
          ))}
        </nav>
      </div>
      {lettering && (
        <Suspense fallback={<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 text-white">文字入れを準備中…</div>}>
          <LetteringDialog key={lettering.group ?? 'new'} hoopMm={HOOP} initial={lettering.initial} onInsert={applyLettering} onClose={() => setLettering(null)} />
        </Suspense>
      )}
      {simPlan && <Simulator plan={simPlan} hoopMm={HOOP} onClose={() => setSimPlan(null)} />}
    </div>
  )
}

type IconType = typeof Square

function Divider() {
  return <span className="mx-1 h-6 border-l" />
}

function IconBtn({ icon: Icon, label, shortcut, disabled, onClick }: { icon: IconType; label: string; shortcut?: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 disabled:opacity-30 disabled:hover:bg-transparent"
      title={shortcut ? `${label} (${shortcut})` : label} aria-label={label} disabled={disabled} onClick={onClick}>
      <Icon size={18} strokeWidth={1.75} />
    </button>
  )
}

function TextIconBtn({ icon: Icon, primary, disabled, onClick, children }: { icon: IconType; primary?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button disabled={disabled} onClick={onClick}
      className={`flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-sm disabled:opacity-40 ${primary ? 'bg-blue-600 text-white hover:bg-blue-700' : 'border border-slate-300 text-slate-700 hover:bg-slate-100'}`}>
      <Icon size={16} strokeWidth={1.75} />
      {children}
    </button>
  )
}

function RailBtn({ icon: Icon, label, active, onClick }: { icon: IconType; label: string; active?: boolean; onClick: () => void }) {
  return (
    <button aria-pressed={active} title={label} onClick={onClick}
      className={`flex w-12 flex-col items-center gap-0.5 rounded-md py-1.5 text-[10px] leading-tight ${active ? 'bg-blue-50 text-blue-700' : 'text-slate-600 hover:bg-slate-100'}`}>
      <Icon size={20} strokeWidth={1.75} />
      {label}
    </button>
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
