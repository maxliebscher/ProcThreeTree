import { chromium } from 'playwright-core'
import { writeFileSync } from 'node:fs'
export const url = 'http://127.0.0.1:' + (process.env.STUDY_PORT || 43190) + '/'
export async function inspect(run, view = { width: 1440, height: 900 }) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || chromium.executablePath(),
    headless: true,
    args: ['--enable-gpu', '--force-high-performance-gpu', '--disable-background-networking'],
  })
  try {
    const page = await browser.newPage({ viewport: view, deviceScaleFactor: 1 })
    page.setDefaultTimeout(90000)
    const errors = []
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.error(e.message.slice(0, 1700))
    })
    page.on('console', (m) => {
      if (m.type() === 'error') {
        errors.push(m.text())
        console.error(m.text().slice(-1800))
      }
    })
    await run(page, errors)
    if (errors.length) throw Error('Browser errors: ' + errors.length)
  } finally {
    for (const context of browser.contexts()) await context.close()
    await browser.close()
  }
}
