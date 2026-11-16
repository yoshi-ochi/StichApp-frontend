import { useCallback, useState } from 'react'

const LIMIT = 200
/** 同じ mergeKey の連続変更をこの時間内なら1ステップにまとめる (数値入力の連打対策) */
const MERGE_MS = 1000

interface State<T> {
  past: T[]
  present: T
  future: T[]
  lastKey: string | null
  lastTime: number
}

export function useHistory<T>(initial: T) {
  const [s, setS] = useState<State<T>>({ past: [], present: initial, future: [], lastKey: null, lastTime: 0 })

  const commit = useCallback((update: (prev: T) => T, mergeKey?: string) => {
    setS((s) => {
      const next = update(s.present)
      if (Object.is(next, s.present)) return s
      const now = Date.now()
      const merge = !!mergeKey && mergeKey === s.lastKey && now - s.lastTime < MERGE_MS
      return {
        past: merge ? s.past : [...s.past, s.present].slice(-LIMIT),
        present: next,
        future: [],
        lastKey: mergeKey ?? null,
        lastTime: now,
      }
    })
  }, [])

  const undo = useCallback(() => {
    setS((s) =>
      s.past.length
        ? { past: s.past.slice(0, -1), present: s.past[s.past.length - 1], future: [s.present, ...s.future], lastKey: null, lastTime: 0 }
        : s,
    )
  }, [])

  const redo = useCallback(() => {
    setS((s) =>
      s.future.length
        ? { past: [...s.past, s.present], present: s.future[0], future: s.future.slice(1), lastKey: null, lastTime: 0 }
        : s,
    )
  }, [])

  /** 履歴を消して state を置き換える (ファイルを開く・新規作成) */
  const reset = useCallback((state: T) => {
    setS({ past: [], present: state, future: [], lastKey: null, lastTime: 0 })
  }, [])

  return { state: s.present, commit, undo, redo, reset, canUndo: s.past.length > 0, canRedo: s.future.length > 0 }
}
