import { openFont, type Font } from './text'

/** アプリ同梱フォント (すべて SIL Open Font License 1.1・public/fonts に原本とライセンス文) */
export interface BundledFont {
  file: string
  label: string
  note: string
  lang: 'ja' | 'en'
  /** 可変フォントの太さ (既定インスタンスが細すぎるものを刺繍向けに太く) */
  wght?: number
}

export const BUNDLED_FONTS: BundledFont[] = [
  { file: 'ZenKakuGothicNew-Bold.ttf', label: 'Zen角ゴシック New', note: 'ゴシック', lang: 'ja' },
  { file: 'ZenOldMincho-Bold.ttf', label: 'Zenオールド明朝', note: '明朝', lang: 'ja' },
  { file: 'MPLUSRounded1c-Bold.ttf', label: 'M PLUS Rounded 1c', note: '丸ゴシック', lang: 'ja' },
  { file: 'DelaGothicOne-Regular.ttf', label: 'Dela Gothic One', note: '極太', lang: 'ja' },
  { file: 'RocknRollOne-Regular.ttf', label: 'ロックンロール One', note: 'ポップ', lang: 'ja' },
  { file: 'Montserrat-VF.ttf', label: 'Montserrat', note: 'Sans', lang: 'en', wght: 700 },
  { file: 'PlayfairDisplay-VF.ttf', label: 'Playfair Display', note: 'Serif', lang: 'en', wght: 700 },
  { file: 'BebasNeue-Regular.ttf', label: 'Bebas Neue', note: 'Display', lang: 'en' },
  { file: 'Pacifico-Regular.ttf', label: 'Pacifico', note: 'Script', lang: 'en' },
  { file: 'DancingScript-VF.ttf', label: 'Dancing Script', note: 'Handwriting', lang: 'en', wght: 700 },
]

const cache = new Map<string, Promise<Font>>()

/** 同梱フォントを読み込む (初回のみダウンロード) */
export function loadBundledFont(file: string): Promise<Font> {
  const def = BUNDLED_FONTS.find((b) => b.file === file)
  let p = cache.get(file)
  if (!p) {
    p = fetch(`${import.meta.env.BASE_URL}fonts/${file}`)
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status}`)
        return r.arrayBuffer()
      })
      .then((buf) => {
        const f = openFont(buf)[0]
        return def?.wght && f.variationAxes.wght ? f.getVariation({ wght: def.wght }) : f
      })
    p.catch(() => cache.delete(file))
    cache.set(file, p)
  }
  return p
}
