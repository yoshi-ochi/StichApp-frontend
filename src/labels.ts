import type { StitchType } from './types/embroidery'

export const TYPE_LABEL: Record<StitchType, string> = {
  fill_tatami: 'タタミ縫い',
  fill_satin: 'サテン縫い',
  satin_line: 'サテン (ライン)',
  running: 'ランニング',
  triple_running: 'トリプルランニング',
  photo: 'フォトステッチ',
  stitches: '縫いデータ (読み込み)',
}
