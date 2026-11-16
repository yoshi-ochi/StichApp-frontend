// 自動保存 (IndexedDB)。画像を含むので localStorage の容量では足りない。
// プライベートウィンドウ等で使えない場合は黙って無効になる。
import type { ProjectFile } from './project'

const DB = 'stichapp'
const STORE = 'autosave'
const KEY = 'current'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(STORE, mode).objectStore(STORE))
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

export async function loadAutosave(): Promise<ProjectFile | null> {
  try {
    return ((await run('readonly', (s) => s.get(KEY))) as ProjectFile | undefined) ?? null
  } catch {
    return null
  }
}

export async function writeAutosave(p: ProjectFile): Promise<void> {
  try {
    await run('readwrite', (s) => s.put(p, KEY))
  } catch {
    /* 保存できなくても編集は続けられる */
  }
}

export async function clearAutosave(): Promise<void> {
  try {
    await run('readwrite', (s) => s.delete(KEY))
  } catch {
    /* noop */
  }
}
