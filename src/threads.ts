// ブラザー刺しゅう糸 (色番号のある PEC 色)。一覧はバックエンド /api/threads から取得する
export interface ThreadInfo {
  pec_index: number
  name: string
  /** ブラザー刺しゅう糸の色番号 (例: "800") */
  number: string
  hex: string
}

/** 糸の表示名: 「800 Red」。番号が無ければ色名のみ */
export const threadLabel = (t: { number?: string | null; name?: string; pec_name?: string }) =>
  [t.number, t.name ?? t.pec_name].filter(Boolean).join(' ')

const rgb = (hex: string): [number, number, number] => {
  const v = parseInt(hex.replace('#', ''), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

/** 赤の平均で重み付けした RGB 距離 (バックエンドの糸割り当てと同じ式) */
export function colorDistance(a: string, b: string): number {
  const [r1, g1, b1] = rgb(a)
  const [r2, g2, b2] = rgb(b)
  const rm = (r1 + r2) / 2
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2
  return (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db
}

export function nearestThread(hex: string, threads: ThreadInfo[]): ThreadInfo | null {
  let best: ThreadInfo | null = null
  let bestD = Infinity
  for (const t of threads) {
    const d = colorDistance(hex, t.hex)
    if (d < bestD) {
      bestD = d
      best = t
    }
  }
  return best
}
