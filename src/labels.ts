import type { StitchType } from './types/embroidery'

export const TYPE_LABEL: Record<StitchType, string> = {
  fill_tatami: 'タタミ縫い',
  fill_satin: 'サテン縫い',
  running: 'ランニング',
  triple_running: 'トリプルランニング',
}
