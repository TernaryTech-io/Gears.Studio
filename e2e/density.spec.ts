import { expect, test, type Page } from '@playwright/test'

// The density tests (App-Design-Plan.md, phase 1): the kitchen sink at each density, width and
// mode. Sizes must follow the density, nothing may scroll the page sideways, and the pictures must
// match the saved ones (`npm run test:density -- --update-snapshots` after an intended change).

const densities = ['compact', 'comfortable', 'spacious'] as const
const widths = { phone: 390, tablet: 900, desktop: 1440 } as const
const modes = ['light', 'dark'] as const

async function open(page: Page, density: string, width: number, mode = 'light') {
  await page.setViewportSize({ width, height: 900 })
  await page.goto(`/kitchen-sink?density=${density}&mode=${mode}`)
  await page.waitForLoadState('networkidle')
  // Its components drawn (not a page the dev server is still reloading).
  await page.locator('.rt-main .rt-stack-item').first().waitFor()
  // Charts draw with an animation; fonts and pictures load.
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(1500)
}

// The small tools above and below a table or a list (and a table's heading filters).
const tools = ':is(.rt-list-tools, .page-table-tools, .page-table-filter, .page-table-footer)'

/**
 * Each kind of part, and the height most of them have (the others are shown, for a failure's
 * message): by shadcn-vue's markers (data-slot, data-size) and the runtime's own classes.
 */
const kinds: Record<string, string> = {
  input: `.rt-main :is([data-slot=input]:not([data-slot=input-group] *), [data-slot=input-group]):not(${tools} *)`,
  'small input': `${tools} [data-slot=input-group]`,
  select: `.rt-main :is([data-slot=select-trigger], button[aria-haspopup=listbox])[data-size=default]:not(${tools} *)`,
  'small select': `${tools} :is([data-slot=select-trigger], button[aria-haspopup=listbox])[data-size=sm]`,
  button: '.rt-main [data-slot=button][data-size=default]:not(.page-button > *)',
  'small button': '.rt-main [data-slot=button][data-size=sm]',
  'button group': '.rt-main [data-slot=button-group]',
  'segmented control': '.page-segmented',
  'tab': '[data-slot=tabs-trigger]',
  'pager button': '[data-slot=pagination-item]',
  'table row': '.page-table-body tbody tr',
  'table heading': '.page-table-body thead tr',
  'list row': '.rt-list-row',
  'grid card': '.rt-card',
  'card header': '.page-card-header',
  'toolbar': '.rt-list-tools, .page-table-tools'
}

async function heights(page: Page) {
  const out: Record<string, { usual: number; all: Record<number, number> }> = {}
  for (const [kind, selector] of Object.entries(kinds)) {
    const list = await page.$$eval(selector, els => els.filter(e => (e as HTMLElement).offsetParent).map(e => Math.round(e.getBoundingClientRect().height)))
    const all: Record<number, number> = {}
    for (const h of list) all[h] = (all[h] ?? 0) + 1
    const usual = Number(Object.entries(all).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0)
    out[kind] = { usual, all }
  }
  return out
}

test('every kind of part grows from compact to comfortable to spacious', async ({ page }) => {
  const measured: Record<string, Awaited<ReturnType<typeof heights>>> = {}
  for (const density of densities) {
    await open(page, density, widths.desktop)
    measured[density] = await heights(page)
  }
  for (const kind of Object.keys(kinds)) {
    const [c, m, s] = densities.map(d => measured[d]![kind]!)
    const seen = densities.map(d => `${d} ${JSON.stringify(measured[d]![kind]!.all)}`).join('; ')
    expect(c!.usual, `${kind} is on the page`).toBeGreaterThan(0)
    expect(c!.usual, `${kind}: compact is smaller than comfortable (${seen})`).toBeLessThan(m!.usual)
    expect(m!.usual, `${kind}: comfortable is smaller than spacious (${seen})`).toBeLessThan(s!.usual)
  }
})

test('inputs, selects and buttons of a size are one height', async ({ page }) => {
  for (const density of densities) {
    await open(page, density, widths.desktop)
    const h = await heights(page)
    // An input, a select, a button, a button group and a segmented control line up in a row.
    const controls = ['input', 'select', 'button', 'button group', 'segmented control'].map(k => h[k]!.usual)
    expect(new Set(controls).size, `${density}: ${JSON.stringify(controls)}`).toBe(1)
    // A table's or a list's small tools and its pager, in a row.
    const small = ['small input', 'small select', 'small button', 'pager button'].map(k => h[k]!.usual)
    expect(new Set(small).size, `${density}: ${JSON.stringify(small)}`).toBe(1)
  }
})

for (const density of densities) {
  for (const [name, width] of Object.entries(widths)) {
    test(`${density} at ${name} width doesn't scroll sideways`, async ({ page }) => {
      await open(page, density, width)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow).toBeLessThanOrEqual(0)
    })

    for (const mode of modes) {
      test(`${density} at ${name} width, ${mode}, looks as it did`, async ({ page }) => {
        await open(page, density, width, mode)
        await expect(page).toHaveScreenshot(`${density}-${name}-${mode}.png`, { fullPage: true })
      })
    }
  }
}

// A component whose content doesn't fit its place, so it scrolls or is cut off: none, since each
// sizes by its contract (phase 3).
test('no component scrolls or cuts off its content', async ({ page }) => {
  const found: string[] = []
  for (const density of densities) {
    await open(page, density, widths.desktop)
    found.push(...await page.evaluate(d => {
      const out: string[] = []
      for (const cell of document.querySelectorAll<HTMLElement>('.rt-main .rt-stack-item, .rt-main .rt-cell')) {
        const name = cell.querySelector('[class]')?.className.split(' ')[0] ?? '?'
        for (const e of [cell, ...cell.querySelectorAll<HTMLElement>('*')]) {
          const s = getComputedStyle(e)
          // Tables and lists of a fixed height, and a list box's options, scroll on purpose; hidden labels are 1 px.
          if (!/(auto|scroll|hidden|clip)/.test(s.overflowY) || e.matches('.page-table-body, .rt-list-body, [role=listbox], .sr-only')
            || e.closest('iframe, .monaco-editor, canvas, .page-pdf')) continue
          if (e.scrollHeight > e.clientHeight + 1) {
            out.push(`${d}: ${name} (${e.className.split(' ').slice(0, 2).join(' ')}: ${e.scrollHeight} > ${e.clientHeight})`)
            break
          }
        }
      }
      return out
    }, density))
  }
  test.info().annotations.push({ type: 'clipped', description: found.join('\n') })
  console.log(found.join('\n'))
  expect(found).toEqual([])
})
