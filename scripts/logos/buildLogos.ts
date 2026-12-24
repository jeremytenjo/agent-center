import { readdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { chromium } from 'playwright'

/**
 * Builds the page logos that share the Agent Center tile.
 *
 * `public/logos/logo-tile.png` is the Agent Center logo's background with the
 * sphere removed. Each `public/logos/glyphs/<name>.svg` is a symbol drawn on a
 * transparent 512x512 canvas. This script places every symbol on the tile and
 * writes `public/<name>-logo.svg` and a 512x512 `public/<name>-logo.png`.
 *
 * Run it with `npm run logos:build` (optionally followed by glyph names).
 */

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const logosDir = resolve(root, 'public/logos')
const glyphsDir = resolve(logosDir, 'glyphs')
const size = 512

function composeLogo(props: { tilePng: Buffer; glyphSvg: string }) {
  const tile = `data:image/png;base64,${props.tilePng.toString('base64')}`
  const glyph = props.glyphSvg.replace(/<\?xml[^>]*\?>\s*/, '').trim()
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">`,
    `  <image href="${tile}" width="${size}" height="${size}"/>`,
    `  ${glyph}`,
    '</svg>',
    '',
  ].join('\n')
}

async function main() {
  const wanted = process.argv.slice(2)
  const names = (await readdir(glyphsDir))
    .filter((file) => file.endsWith('.svg'))
    .map((file) => basename(file, '.svg'))
    .filter((name) => wanted.length === 0 || wanted.includes(name))
  if (names.length === 0) throw new Error(`No glyphs found in ${glyphsDir}`)

  const tilePng = await readFile(resolve(logosDir, 'logo-tile.png'))
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: size, height: size } })
    for (const name of names) {
      const glyphSvg = await readFile(resolve(glyphsDir, `${name}.svg`), 'utf8')
      const svg = composeLogo({ tilePng, glyphSvg })
      const svgPath = resolve(root, 'public', `${name}-logo.svg`)
      await writeFile(svgPath, svg)
      await page.setContent(
        `<html><body style="margin:0;background:transparent">${svg}</body></html>`,
      )
      await page.screenshot({
        path: resolve(root, 'public', `${name}-logo.png`),
        omitBackground: true,
      })
      console.log(`Built public/${name}-logo.svg and public/${name}-logo.png`)
    }
  } finally {
    await browser.close()
  }
}

await main()
