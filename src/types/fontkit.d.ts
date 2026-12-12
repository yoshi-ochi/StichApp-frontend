// fontkit (MIT) は型定義を同梱していないため、使う部分だけ宣言する
declare module 'fontkit' {
  export interface PathCommand {
    command: 'moveTo' | 'lineTo' | 'quadraticCurveTo' | 'bezierCurveTo' | 'closePath'
    args: number[]
  }
  export interface Glyph {
    id: number
    codePoints: number[]
    path: { commands: PathCommand[] }
  }
  export interface GlyphPosition {
    xAdvance: number
    yAdvance: number
    xOffset: number
    yOffset: number
  }
  export interface GlyphRun {
    glyphs: Glyph[]
    positions: GlyphPosition[]
  }
  export interface Font {
    type: string
    postscriptName: string
    familyName: string
    fullName: string
    subfamilyName: string
    unitsPerEm: number
    ascent: number
    descent: number
    capHeight: number
    layout(text: string): GlyphRun
    hasGlyphForCodePoint(codePoint: number): boolean
    /** 可変フォントの軸 (例: wght)。静的フォントは空 */
    variationAxes: Record<string, { name: string; min: number; default: number; max: number }>
    getVariation(settings: Record<string, number>): Font
  }
  export interface FontCollection {
    type: 'TTC' | 'DFont'
    fonts: Font[]
  }
  export function create(buffer: Uint8Array, postscriptName?: string): Font | FontCollection
}
