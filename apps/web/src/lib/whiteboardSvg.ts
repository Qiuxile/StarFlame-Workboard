/**
 * 手写板 → SVG（导出 / 分享用，不用于实时绘制）。
 * 笔画结构仍是唯一数据源，SVG 每次从它现算。
 */
import type { WhiteboardDoc, Stroke } from './whiteboardStore'

const W = 1000

function pathFor(stroke: Stroke, height: number, base: number): string {
  const pts = stroke.points
  if (!pts.length) return ''
  const parts: string[] = []
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]!
    parts.push((i ? 'L' : 'M') + (p.x * W).toFixed(1) + ' ' + (p.y * height).toFixed(1))
  }
  const d = parts.join(' ')
  const sw = Math.max(1, stroke.width * base)
  return '<path d="' + d + '" fill="none" stroke="' + escapeAttr(stroke.color) + '" stroke-width="' + sw.toFixed(1) +
    '" stroke-linecap="round" stroke-linejoin="round"/>'
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
}

/** aspect = 高 / 宽（卡片当前比例），保证导出的笔画不变形 */
export function strokesToSvg(doc: WhiteboardDoc, aspect: number): string {
  const height = Math.max(1, Math.round(W * (Number.isFinite(aspect) && aspect > 0 ? aspect : 0.75)))
  const base = Math.min(W, height)
  const body = doc.strokes.map((s) => pathFor(s, height, base)).join('')
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + height + '" width="' + W + '" height="' + height + '">' + body + '</svg>'
}
