const { createServer } = require('node:http')
const { statSync, createReadStream } = require('node:fs')
const { extname, resolve, sep } = require('node:path')
const root = resolve(__dirname, 'docs')
const app = createServer((req, res) => {
  let path
  try {
    path = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname))
  } catch {
    return res.writeHead(400).end()
  }
  if (path === root) path = resolve(root, 'index.html')
  if (
    !['GET', 'HEAD'].includes(req.method) ||
    !path.startsWith(root + sep) ||
    !statSync(path, { throwIfNoEntry: false })?.isFile()
  )
    return res.writeHead(404).end()
  const mime = {
    '.hdr': 'application/octet-stream',
    '.gltf': 'model/gltf+json',
    '.glb': 'model/gltf-binary',
    '.bin': 'application/octet-stream',
    '.mp4': 'video/mp4',
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.json': 'application/json',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.md': 'text/plain; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.woff2': 'font/woff2',
  }
  const size = statSync(path).size,
    range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
  const start = range ? +range[1] : 0,
    end = range && range[2] ? Math.min(+range[2], size - 1) : size - 1
  if (start > end || start >= size) return res.writeHead(416, { 'Content-Range': 'bytes */' + size }).end()
  const headers = {
    'Content-Type': mime[extname(path)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'Content-Length': end - start + 1,
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
  }
  if (range) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
  res.writeHead(range ? 206 : 200, headers)
  if (req.method === 'HEAD') return res.end()
  const stream = createReadStream(path, { start, end })
  res.on('close', () => stream.destroy())
  stream.on('error', () => res.destroy()).pipe(res)
})
const port = Number(process.argv[2] || 43190)
app.on('error', (e) => {
  console.error(e.message)
  process.exitCode = 1
})
app.listen(port, '127.0.0.1', () => console.log('Open http://127.0.0.1:' + app.address().port + '/'))
