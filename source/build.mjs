import { build } from 'esbuild'
const name = process.argv[2] || 'grove'
if (!/^[a-z0-9_-]+$/i.test(name)) throw Error('Unknown entry')
await build({
  entryPoints: [
    ['grove', 'viewer'].includes(name)
      ? name + '.js'
      : name === 'grow'
        ? 'world/grow-worker.js'
        : 'test/' + name + '.js',
  ],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  minify: true,
  legalComments: 'inline',
  outfile: '../docs/' + name + '.js',
  logLevel: 'info',
})
