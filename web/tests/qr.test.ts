import { describe, expect, it } from 'vitest'
import { qrCode } from '../src/renderer/qr'

/** Decodes a QR code with the browser's own reader, drawn at 8 px a module with its quiet zone. */
async function decode(text: string): Promise<string | undefined> {
  const { size, modules } = qrCode(text)
  const scale = 8
  const side = (size + 8) * scale
  const canvas = document.createElement('canvas')
  canvas.width = side
  canvas.height = side
  const context = canvas.getContext('2d')!
  context.fillStyle = '#fff'
  context.fillRect(0, 0, side, side)
  context.fillStyle = '#000'
  modules.forEach((row, y) => row.forEach((dark, x) => dark && context.fillRect((x + 4) * scale, (y + 4) * scale, scale, scale)))
  const Detector = (globalThis as unknown as { BarcodeDetector: new (options: { formats: string[] }) => { detect(source: CanvasImageSource): Promise<{ rawValue: string }[]> } }).BarcodeDetector
  const found = await new Detector({ formats: ['qr_code'] }).detect(canvas)
  return found[0]?.rawValue
}

describe('core-ui.md UI-7.3: a join link as a QR code', () => {
  it('reads back as the text, short or long, by any reader', async () => {
    const link = `https://minderal.example.org/?join=${encodeURIComponent('https://orchestrator.example.org/q3v7kd2m5x9fjh4tn6pa8wc0rz?invite=Zt8kQ2v_Lp-9xYw3mNcR0aBdEfGh1JkL')}`
    const texts = ['hello', 'Ünïcode ✓ 你好', link, link.repeat(3)]
    for (const text of texts) expect(await decode(text)).toBe(text)
    // the smallest version it fits in: 21 modules for a word, more for a link, version 7 and up with its version bits
    expect(qrCode('hello').size).toBe(21)
    expect(qrCode(link).size).toBeGreaterThanOrEqual(45)
  })
})
