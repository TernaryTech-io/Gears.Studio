// The density rule (App-Design-Plan.md): the components an app draws take their spacing from the
// density, never a fixed size, so a density change moves all of it. In Gears UI 1.0 the density
// sets --spacing: Tailwind's spacing classes (p-3, gap-2) and calc(var(--spacing) * n) follow it.
// This lists every padding, margin or gap given in px, rem or em in their styles, and every
// Tailwind spacing class with a fixed arbitrary value (p-[12px], gap-[0.5rem]) in their templates.
// A line that must keep one says why with `size-ok` in a comment. `npm run check:sizes`; it fails
// when it finds any.
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = new URL('../src/components/', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
// What the app draws, on the canvas too.
const files = [
  ...readdirSync(join(root, 'runtime/page')).filter(f => f.endsWith('.vue')).map(f => `runtime/page/${f}`),
  'pages/TableView.vue', 'pages/InputView.vue', 'pages/StepIndicator.vue', 'pages/TabStrip.vue', 'pages/LinkView.vue', 'pages/HtmlView.vue',
  'pages/IframeView.vue', 'pages/look.css',
  'pages/media/GridView.vue', 'pages/media/PdfView.vue', 'pages/media/PresentationView.vue', 'pages/cards/CardView.vue', 'pages/charts/ChartView.vue'
]

const spacing = /\b(padding|margin|gap|row-gap|column-gap|inset)(-(top|bottom|left|right|block|inline)(-(start|end))?)?\s*:\s*([^;}"]*)/g
const literal = /(?<![\w-])-?(?!0+(\.0+)?(px|rem|em))\d*\.?\d+(px|rem|em)\b/
const utility = /(?<=["'\s])(-?(p|m)[xytbse]?|gap(-[xy])?|space-[xy]|inset(-[xy])?|top|bottom|left|right|start|end)-\[[^\]]*\d(px|rem|em)[^\]]*\]/

const found = []
for (const file of files) {
  const text = readFileSync(join(root, file), 'utf8')
  const lines = text.split(/\r?\n/)
  const styleFrom = file.endsWith('.css') ? 0 : lines.findIndex(l => l.startsWith('<style'))
  const templateFrom = lines.findIndex(l => l.startsWith('<template'))
  lines.forEach((line, i) => {
    if (line.includes('size-ok')) return
    const inStyle = styleFrom >= 0 && i > styleFrom
    const inTemplate = templateFrom >= 0 && i > templateFrom && (styleFrom < 0 || i < styleFrom)
    if (inStyle)
      for (const m of line.matchAll(spacing))
        if (literal.test(m[6])) found.push(`${file}:${i + 1}  ${m[0].trim()}`)
    if (inTemplate) {
      const classes = [...line.matchAll(/class="([^"]*)"/g)].map(m => ` ${m[1]} `).join(' ')
      const hit = classes.match(utility)
      if (hit) found.push(`${file}:${i + 1}  class ${hit[0]}`)
    }
  })
}

if (found.length) {
  console.error(`Fixed spacing in what the app draws (use the density tokens, or say why with size-ok):\n${found.map(f => `  ${f}`).join('\n')}`)
  process.exit(1)
}
console.log(`No fixed spacing in ${files.length} files.`)
void relative
