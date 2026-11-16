// ベジェ曲線の制御点操作 (アンカー移動・ハンドル操作・角/スムーズ切替・アンカー削除)
import { Canvas, Circle, FabricObject, Line } from 'fabric'
import { toggleSmooth, type Anchor, type PathModel, type Vec } from './pathModel'
import { replaceShape, type ShapeObject } from './shapes'

type Role = 'anchor' | 'hin' | 'hout'
type Control = Circle & { stichCtl: { i: number; role: Role } }
type HandleLine = Line & { stichLine: { i: number; role: 'hin' | 'hout' } }

export function isControl(o: FabricObject | undefined | null): o is Control {
  return !!o && 'stichCtl' in o
}

const COLOR = '#2563eb'

export class NodeEditor {
  target: ShapeObject | null = null
  private model: PathModel = { anchors: [], closed: false }
  private controls: Control[] = []
  private lines: HandleLine[] = []
  private canvas: Canvas
  /** 編集操作が1つ確定したとき (ドラッグ終了・角/スムーズ切替・削除) に呼ばれる */
  private onCommit: (id: string, model: PathModel) => void

  constructor(canvas: Canvas, onCommit: (id: string, model: PathModel) => void) {
    this.canvas = canvas
    this.onCommit = onCommit
  }

  /** obj は変形が焼き込まれた (stichBase = 現在行列) 状態であること */
  start(obj: ShapeObject) {
    this.stop()
    this.model = obj.stichModel
    this.canvas.discardActiveObject()
    this.canvas.selection = false
    this.target = obj
    obj.set({ selectable: false, evented: false })
    this.drawControls()
  }

  /** コントロールのドラッグ終了時に呼ぶ */
  commit() {
    if (this.target) this.onCommit(this.target.stichId, this.model)
  }

  /** コントロールを最前面へ */
  raise() {
    ;[...this.lines, ...this.controls].forEach((o) => this.canvas.bringObjectToFront(o))
  }

  stop() {
    if (!this.target) return
    this.canvas.remove(...this.controls, ...this.lines)
    this.controls = []
    this.lines = []
    if (this.canvas.getObjects().includes(this.target)) this.target.set({ selectable: true, evented: true })
    this.target = null
    this.canvas.selection = true
    this.canvas.requestRenderAll()
  }

  /** コントロールのドラッグ中に呼ぶ */
  move(ctl: Control) {
    const { i, role } = ctl.stichCtl
    const c = ctl.getCenterPoint()
    const anchors = this.model.anchors.map((a) => ({ ...a }))
    const a = anchors[i]
    if (role === 'anchor') {
      const dx = c.x - a.x, dy = c.y - a.y
      const shift = (v?: Vec) => (v ? { x: v.x + dx, y: v.y + dy } : undefined)
      anchors[i] = { x: c.x, y: c.y, hin: shift(a.hin), hout: shift(a.hout) }
    } else {
      a[role] = { x: c.x, y: c.y }
      // 反対側のハンドルは向きだけ揃える (長さは維持) → スムーズな接続を保つ
      const other = role === 'hin' ? 'hout' : 'hin'
      const o = a[other]
      if (o) {
        const len = Math.hypot(o.x - a.x, o.y - a.y)
        const vx = a.x - c.x, vy = a.y - c.y
        const vl = Math.hypot(vx, vy) || 1
        a[other] = { x: a.x + (vx / vl) * len, y: a.y + (vy / vl) * len }
      }
    }
    this.model = { ...this.model, anchors: stripUndefined(anchors) }
    this.rebuild()
    this.syncControls(ctl)
  }

  toggle(ctl: Control) {
    this.model = toggleSmooth(this.model, ctl.stichCtl.i)
    this.rebuild()
    this.drawControls()
    this.commit()
  }

  /** アクティブなアンカーを削除。最小頂点数を下回る場合は何もしない */
  deleteActiveAnchor(): boolean {
    const ctl = this.canvas.getActiveObject()
    if (!isControl(ctl) || ctl.stichCtl.role !== 'anchor') return false
    const min = this.model.closed ? 3 : 2
    if (this.model.anchors.length <= min) return false
    this.model = { ...this.model, anchors: this.model.anchors.filter((_, k) => k !== ctl.stichCtl.i) }
    this.canvas.discardActiveObject()
    this.rebuild()
    this.drawControls()
    this.commit()
    return true
  }

  private rebuild() {
    if (!this.target) return
    this.target = replaceShape(this.canvas, this.target, this.model)
    this.target.set({ selectable: false, evented: false })
    this.raise()
    this.canvas.requestRenderAll()
  }

  private drawControls() {
    this.canvas.remove(...this.controls, ...this.lines)
    this.controls = []
    this.lines = []
    this.model.anchors.forEach((a, i) => {
      for (const role of ['hin', 'hout'] as const) {
        const h = a[role]
        if (!h) continue
        const line = new Line([a.x, a.y, h.x, h.y], { stroke: COLOR, strokeWidth: 1, selectable: false, evented: false }) as HandleLine
        line.stichLine = { i, role }
        this.lines.push(line)
        this.controls.push(makeControl(h, i, role))
      }
      this.controls.push(makeControl(a, i, 'anchor'))
    })
    this.canvas.add(...this.lines, ...this.controls)
    this.canvas.requestRenderAll()
  }

  /** ドラッグ中のコントロール以外の位置を model に合わせる */
  private syncControls(dragging: Control) {
    for (const c of this.controls) {
      if (c === dragging) continue
      const p = pointOf(this.model.anchors[c.stichCtl.i], c.stichCtl.role)
      if (p) c.set({ left: p.x, top: p.y }).setCoords()
    }
    for (const l of this.lines) {
      const a = this.model.anchors[l.stichLine.i]
      const h = a[l.stichLine.role]
      if (h) l.set({ x1: a.x, y1: a.y, x2: h.x, y2: h.y }).setCoords()
    }
  }
}

function pointOf(a: Anchor, role: Role): Vec | undefined {
  return role === 'anchor' ? a : a[role]
}

function stripUndefined(anchors: Anchor[]): Anchor[] {
  return anchors.map((a) => {
    const out: Anchor = { x: a.x, y: a.y }
    if (a.hin) out.hin = a.hin
    if (a.hout) out.hout = a.hout
    return out
  })
}

function makeControl(p: Vec, i: number, role: Role): Control {
  const isAnchor = role === 'anchor'
  const c = new Circle({
    left: p.x,
    top: p.y,
    originX: 'center',
    originY: 'center',
    radius: isAnchor ? 4.5 : 3.5,
    fill: isAnchor ? '#ffffff' : COLOR,
    stroke: COLOR,
    strokeWidth: 1.5,
    hasControls: false,
    hasBorders: false,
    hoverCursor: 'move',
  }) as Control
  c.stichCtl = { i, role }
  return c
}
