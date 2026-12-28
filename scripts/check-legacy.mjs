// Fails if Gears UI 0.x comes back into the Studio (Gears-UI-Plan U6.7): a T* tag, a Bootstrap or
// Tabler class, a --tblr-* or --t-* variable, or a data-t-* attribute (0.x's data-t-density). 1.0
// is shadcn-vue on Tailwind: none of them does anything there, so they'd build and quietly look
// broken. Classes are read from static class attributes, the string literals of :class bindings,
// and the class selectors of <style> blocks.
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

// Bootstrap's and Tabler's classes, whole names and prefixes, that Tailwind doesn't have.
const names = new Set([
  'd-flex', 'd-none', 'd-block', 'd-inline', 'd-inline-block', 'd-inline-flex', 'd-grid', 'flex-fill', 'flex-column',
  'text-truncate', 'text-secondary', 'text-danger', 'text-reset', 'text-muted', 'text-body', 'text-nowrap',
  'w-100', 'h-100', 'mw-100', 'small', 'lead', 'fw-bold', 'fw-medium', 'fw-semibold', 'fw-normal', 'fs-1', 'fs-2', 'fs-3', 'fs-4', 'fs-5', 'fs-6',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'row', 'row-cards', 'g-2', 'g-3', 'g-4', 'container-fluid', 'container-xl',
  'card', 'btn', 'badge', 'avatar', 'alert', 'nav', 'navbar', 'dropdown', 'modal', 'form-control', 'form-select', 'form-label',
  'form-hint', 'form-check', 'form-switch', 'input-group', 'list-group', 'list-unstyled', 'page', 'page-header', 'page-title', 'page-pretitle',
  'page-body', 'subheader', 'hr-text', 'status-dot', 'status-dot-animated', 'empty', 'empty-title', 'empty-subtitle', 'datagrid', 'markdown',
  'icon', 'spinner-border', 'placeholder', 'visually-hidden', 'rounded-3'
])
const prefixes = [
  'col-', 'card-', 'btn-', 'badge-', 'avatar-', 'alert-', 'nav-', 'navbar-', 'dropdown-', 'modal-', 'table-', 'form-', 'input-group-',
  'list-group-', 'datagrid-', 'align-items-', 'align-self-', 'justify-content-', 'text-bg-', 'bg-opacity-', 'link-', 'ti-', 't-',
  'g-', 'gx-', 'gy-', 'row-cols-', 'order-', 'offset-', 'spinner-', 'progress-'
]
// Studio's own names that a prefix would catch.
const own = new Set(['t-page-dragging', 'form-tab-title'])
// Words Studio uses as state beside a class of its own (.stack-surface.row, picture-thumb empty).
const modifiers = new Set(['row', 'empty', 'modal', 'small'])

// Tailwind classes that share a prefix with Bootstrap's.
const tailwind = (name) => /^(col-(span|start|end)-|order-(first|last|none|\d))/.test(name)
const legacy = (name) => !own.has(name) && (names.has(name) || prefixes.some(p => name.startsWith(p) && !tailwind(name)))

const found = []
const report = (file, index, text, what) => {
  const line = text.slice(0, index).split('\n').length
  found.push(`${relative(root, file)}:${line}: ${what}`)
}

for (const file of walk(join(root, 'src'))) {
  const text = readFileSync(file, 'utf8')
  for (const m of text.matchAll(/--(tblr|t)-[a-z][\w-]*/g)) report(file, m.index, text, `variable ${m[0]}`)
  for (const m of text.matchAll(/\bdata-t-[a-z][\w-]*/g)) report(file, m.index, text, `attribute ${m[0]}`)
  if (!file.endsWith('.vue')) continue
  const style = text.indexOf('<style')
  const template = style === -1 ? text : text.slice(0, style)
  for (const m of template.matchAll(/<(T[A-Z][A-Za-z]+)[\s/>]/g)) report(file, m.index, text, `tag <${m[1]}>`)
  // class="…", and the quoted words of :class="…".
  const check = (list, index) => {
    const mine = list.some(name => !legacy(name))
    for (const name of list) if (legacy(name) && !(mine && modifiers.has(name))) report(file, index, text, `class ${name}`)
  }
  for (const m of template.matchAll(/(?<![:\w-])class="([^"]*)"/g)) check(m[1].split(/\s+/).filter(Boolean), m.index)
  for (const m of template.matchAll(/:class="([^"]*)"/g)) {
    check([...m[1].matchAll(/'([^']*)'/g)].flatMap(q => q[1].split(/\s+/)).filter(Boolean), m.index)
  }
  // <style>: class selectors.
  if (style !== -1) {
    const css = text.slice(style).replace(/\/\*[\s\S]*?\*\//g, c => c.replace(/[^\n]/g, ' '))
    for (const m of css.matchAll(/(\.[a-z][\w-]*)?\.([a-z][\w-]*)/g)) {
      if (legacy(m[2]) && !(m[1] && !legacy(m[1].slice(1)) && modifiers.has(m[2]))) report(file, style + m.index, text, `selector .${m[2]}`)
    }
  }
}

if (found.length) {
  console.error('Gears UI 0.x is back (Bootstrap and Tabler classes, T* tags, --tblr-* and --t-* variables and data-t-* attributes do nothing in 1.0):\n' + found.join('\n'))
  process.exit(1)
}

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) yield* walk(path)
    else if (/\.(vue|ts|css)$/.test(entry.name)) yield path
  }
}
