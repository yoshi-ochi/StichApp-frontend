import { useRef, useState } from 'react'

export interface SvgImportOptions {
  /** 枠より大きければ縮めて収める */
  fit: boolean
  /** 色をブラザー糸に合わせる */
  snap: boolean
}

interface Props {
  onImport: (text: string, fileName: string, opt: SvgImportOptions) => void
}

/** SVG のベクター図形を刺繍の図形として取り込む */
export function SvgImportPanel({ onImport }: Props) {
  const [opt, setOpt] = useState<SvgImportOptions>({ fit: true, snap: true })
  const fileRef = useRef<HTMLInputElement>(null)
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">SVG 読み込み</h2>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={opt.fit} onChange={(e) => setOpt({ ...opt, fit: e.target.checked })} />
        枠より大きければ縮めて収める
      </label>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" checked={opt.snap} onChange={(e) => setOpt({ ...opt, snap: e.target.checked })} />
        色をブラザー糸に合わせる
      </label>
      <button className="w-full rounded border border-slate-300 px-3 py-1.5 text-sm hover:bg-slate-100" onClick={() => fileRef.current?.click()}>
        SVG ファイルを開く
      </button>
      <input ref={fileRef} type="file" accept=".svg,image/svg+xml" className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) onImport(await f.text(), f.name, opt)
        }} />
      <p className="text-xs text-slate-500">塗り → タタミ、線 → ランニング (0.8mm 以上はサテン)。文字はアウトライン化してから保存してください。</p>
    </section>
  )
}
