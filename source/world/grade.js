import { Data3DTexture, LinearFilter, MathUtils } from 'three'

const { clamp, smoothstep } = MathUtils

// ACES has already mapped the forest into display-linear RGB. A square-root
// shaper spends more of this small cube on the dark end of the range. Store
// the result through the same shaper and invert it before output encoding.
export function gameVibrance() {
  const size = 32, data = new Uint8Array(size ** 3 * 4)
  let i = 0
  for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
    const red = r / (size - 1), green = g / (size - 1), blue = b / (size - 1)
    const y = 0.2126 * red + 0.7152 * green + 0.0722 * blue
    const chroma = Math.max(red, green, blue) - Math.min(red, green, blue)
    const shade = 1 - smoothstep(y, 0.03, 0.34)
    const sun = smoothstep(y, 0.35, 0.76) * (1 - smoothstep(y, 0.8, 1))
    // Give muted leaves extra separation. Keep bright sky and already
    // saturated colours near their original values.
    const vibrance = 1 + 0.23 * (1 - smoothstep(chroma, 0.02, 0.48)) * (1 - 0.62 * shade)
    const tone = y + 0.026 * shade + 0.18 * (smoothstep(y, 0, 1) - y) + 0.039 * Math.sin(Math.PI * y)
    data[i++] = Math.round(255 * clamp(tone + (red - y) * vibrance + 0.017 * sun - 0.006 * shade, 0, 1))
    data[i++] = Math.round(255 * clamp(tone + (green - y) * vibrance + 0.003 * sun, 0, 1))
    data[i++] = Math.round(255 * clamp(tone + (blue - y) * vibrance - 0.013 * sun + 0.008 * shade, 0, 1))
    data[i++] = 255
  }
  const lut = new Data3DTexture(data, size, size, size)
  lut.name = 'Game Vibrance'
  lut.minFilter = lut.magFilter = LinearFilter
  lut.needsUpdate = true
  return lut
}
