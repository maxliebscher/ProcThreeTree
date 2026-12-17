// Local build step. The images are from Tree Lab by Blendi (@blendi),
// https://patch.gg/blendi/tree-lab (CC BY 4.0). Repacked and recoloured
// for maple shoots. Thickness, micro-normal and roughness are derived here.
import { inspect, url } from '../browser.mjs'
import { writeFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
const n = 2048
await inspect(
  async (page) => {
    await page.route(url + 'bake.html', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><link rel="icon" href="data:,"><body></body>',
      }),
    )
    await page.goto(url + 'bake.html')
    const result = await page.evaluate(async (n) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: n, height: n })
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const img = await createImageBitmap(await (await fetch('botany/maple-crown.png.webp')).blob())
      const single = await createImageBitmap(await (await fetch('botany/maple.png.webp')).blob())
      const s = n >> 2,
        pad = 5,
        size = s - pad * 2
      for (let i = 0; i < 16; i++) {
        const x = (i % 4) * s,
          y = (i >> 2) * s
        ctx.save()
        ctx.translate(x + 0.5 * s, y + pad)
        ctx.scale(i % 2 ? -1 : 1, 1)
        ctx.translate(-0.5 * size, size)
        ctx.scale(1, -1)
        if (i < 12) {
          if (i % 3 === 0) ctx.drawImage(single, 0, 0, size, size)
          else ctx.drawImage(img, 0, 0, 1200, 1200, 0, 0, size, size)
        } else ctx.drawImage(img, (i % 4) * 400, 1200, 400, 400, 0, 0, size, size)
        ctx.restore()
        // The texture origin and the geometric petiole must touch even at mip 0.
        ctx.strokeStyle = i === 0 ? '#bca56f' : '#a26426'
        ctx.lineWidth = s * (i < 12 ? 0.011 : 0.015)
        ctx.beginPath()
        ctx.moveTo(x + s * 0.5, y + 1)
        ctx.lineTo(x + s * 0.5, y + s * (i < 12 ? 0.11 : 0.13))
        ctx.stroke()
      }
      const a = ctx.getImageData(0, 0, n, n),
        rgba = a.data
      const luma = new Float32Array(n * n)
      const normal = new Uint8ClampedArray(n * n * 4),
        orm = new Uint8ClampedArray(n * n * 4)
      const green = [
        0.48, 0.63, 0.36, 0.594, 0.36, 0.45, 0.54, 0.69, 0.65, 0.52, 0.33, 0.41, 0.42, 0.49, 0.59, 0.56,
      ]
      for (let y = 0; y < n; y++)
        for (let x = 0; x < n; x++) {
          const ix = y * n + x,
            j = 4 * ix,
            slot = ((x / s) | 0) + 4 * ((y / s) | 0),
            r = rgba[j],
            g = rgba[j + 1],
            b = rgba[j + 2]
          const stem = g > 0.66 * r && r > 94,
            f = (y % s) / s
          const k = stem ? 0.9 : 0.75 + r / 510
          const value = stem ? r : 66 + 0.81 * r + 0.19 * g
          const vein = Math.min(1, g / Math.max(1, r))
          if (rgba[j + 3] !== 0) {
            rgba[j] = value * (stem ? 1.05 : 1.04)
            rgba[j + 1] = value * (stem ? 0.68 : green[slot] + 0.25 * (vein - 0.19) + 0.13 * (f - 0.5))
            rgba[j + 2] = value * (stem ? 0.31 : 0.118 + 0.085 * vein) + b * 0.15
          } else {
            rgba[j] = 162
            rgba[j + 1] = 80
            rgba[j + 2] = 21
          }
          luma[ix] = ((r + g * 0.51) * k) / 295
          orm[j] = 218 + f * 24
          orm[j + 1] = stem ? 196 : 161 + g * 0.075 + vein * 19
          orm[j + 2] = 0
          orm[j + 3] = stem ? 37 : 161 - 43 * vein + g * 0.2
        }
      for (let i = 0; i < n * n; i++) {
        const j = 4 * i
        normal[j] = 128 + 64 * ((luma[i - 1] ?? 0) - (luma[i + 1] ?? 0))
        normal[j + 1] = 128 + 64 * ((luma[i - n] ?? 0) - (luma[i + n] ?? 0))
        normal[j + 2] =
          Math.sqrt(Math.max(0, 127 ** 2 - (normal[j] - 128) ** 2 - (normal[j + 1] - 128) ** 2)) + 128
        normal[j + 3] = 255
      }
      window.data = [rgba, normal, orm]
      ctx.putImageData(a, 0, 0)
      canvas.style = 'width:720px;height:720px;transform:scaleY(-1)'
      document.body.style = 'background:#333'
      document.body.appendChild(canvas)
      return [n, img.width, img.height]
    }, n)
    console.log(result)
    await page.screenshot({ path: 'qa/maple-plate.jpg', quality: 94 })
    const bytes = []
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < n * n * 4; j += 2097152) {
        const chunk = await page.evaluate(
          async ([i, j]) =>
            new Promise((resolve, reject) => {
              const r = new FileReader()
              r.onerror = reject
              r.onload = () => resolve(r.result.split(',')[1])
              r.readAsDataURL(new Blob([window.data[i].subarray(j, j + 2097152)]))
            }),
          [i, j],
        )
        bytes.push(Buffer.from(chunk, 'base64'))
      }
    const input = Buffer.concat(bytes)
    if (input.length !== n * n * 12) throw Error('Incorrect size')
    const zipped = gzipSync(input, { level: 7 })
    writeFileSync('../docs/maple-2048.bin', zipped)
    console.log(zipped.length)
  },
  { width: 736, height: 736 },
)
