import { readFileSync } from 'node:fs'
import { expect, test, type Locator, type Page, type Route } from '@playwright/test'

// A project's footer bar (StudioPage): where its changes stand and [ Save | Build | Discard ], at the
// right, on every page of the project; as tall as the top bar, at the foot of the window at any width,
// with nothing overlapping. A section with its own editor saves its own changes there (SectionActions);
// the others have the model draft's (ModelActions: model-footer.spec.ts). A small fake Gears server
// answers here.

const at = '2026-12-28T10:00:00Z'
const catalog = readFileSync(new URL('../src/kitchen-sink/catalog.json', import.meta.url), 'utf8')
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const field = (name: string, type = 'Text') => ({ name, type, nullable: true, operators: ['Equals', 'NotEquals'] })
const automation = {
  name: 'Remind', description: null, stages: [], connections: [],
  nodes: [{ id: 'start', type: 'ManualTrigger', name: 'Start', stage: null, worker: 'default', settings: {}, retry: { attempts: 3, delaySeconds: 30, whenQuiet: false }, position: { x: 24, y: 64 } }]
}

async function serve(page: Page, role = 'Owner', name = 'Field Desk') {
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    const get = route.request().method() === 'GET'
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1') return json(route, { id: 'p1', name, slug: 'field-desk', description: null, rootNamespace: 'FieldDesk', provider: 'Sqlite', role, created: at })
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/ai/status') return json(route, { available: true, reason: null, model: 'claude-opus-5-5' })
    if (path === '/api/page-builder/components') return route.fulfill({ status: 200, contentType: 'application/json', body: catalog })
    if (path === '/api/projects/p1/page-builder/data')
      return json(route, { sources: [{ name: null, label: 'Project Database', kind: 'Database', writable: true, models: [{ name: 'Job', fields: [field('Id', 'Key'), field('Title')] }] }], queries: [] })
    if (path === '/api/projects/p1/pages') return json(route, { commit: 'abc', pages: [{ name: 'Jobs', data: [], components: [], props: { title: 'Jobs' } }], issues: [] })
    if (path === '/api/projects/p1/modules') return json(route, { commit: 'abc', modules: [], issues: [] })
    if (path === '/api/projects/p1/footer') return json(route, { commit: 'abc', footer: null, issues: [] })
    if (path === '/api/projects/p1/app-builder')
      return json(route, { commit: 'abc', hasApplication: true, theme: {}, navigation: { menu: [], hidden: [], access: {} }, logo: false, frameDomains: null })
    if (path === '/api/projects/p1/app-builder/navigation') return json(route, { commit: 'def', navigation: { menu: [], hidden: [], access: {}, breadcrumbs: true } })
    if (path.endsWith('/page-data')) return json(route, { columns: [], rows: [], total: 0 })
    if (/\/(workflows|pipelines)$/.test(path) && !path.includes('automation-groups'))
      return json(route, { commit: 'abc', pipelines: [{ name: 'Remind', description: null, nodes: 1, connections: 0, workers: ['default'] }], unreadable: [] })
    if (/\/(workflows|pipelines)\/Remind$/.test(path)) return json(route, { commit: 'abc', pipeline: automation, issues: [] })
    if (path === '/api/projects/p1/file-categories') return json(route, { commit: 'abc', categories: [], reserved: [], unplaced: [] })
    if (path === '/api/projects/p1/environments/development/storages') return json(route, { commit: 'abc', storages: [], kinds: [] })
    if (path === '/api/projects/p1/api-builder') return json(route, { commit: 'abc', documentation: false, endpoints: [] })
    if (path === '/api/projects/p1/nodes') return json(route, { commit: 'abc', described: true, since: null, builtAt: null, nodeTypes: [], pipelines: [], unreadable: [] })
    if (path.includes('/automation-groups/')) return json(route, { groups: [] })
    if (path === '/api/converters/options') return json(route, { cultures: [], numberStyles: [], dateStyles: [] })
    if (path === '/api/projects/p1/converters') return json(route, { commit: 'abc', uses: [], converters: [{
      name: 'Date Converter', description: null, output: 'DateTime', replace: [], trim: true, culture: null,
      numberStyles: [], dateStyles: [], dateFormats: [], datePattern: 'yyyy', extract: null, casing: null }] })
    if (path === '/api/projects/p1/model') return json(route, {
      document: {
        interface: 'IFieldDesk', baseCommit: 'abc1234567', dataSources: [],
        models: [{ name: 'Job', properties: [{ name: 'Title', type: 'String', nullable: false, required: true, maxLength: 100 }], relations: [] }],
        datasets: [{ name: 'Priority', originalName: 'Priority', description: null, valueType: 'String', multiple: false, sort: 'None', allowNew: false, promoteValues: true, values: [] }]
      },
      provider: 'Sqlite', navigations: true, references: true, migrations: true, canEdit: role === 'Owner', build: null
    })
    return json(route, get ? [] : {}, get ? 200 : 404)
  })
  page.setDefaultTimeout(15_000)
}

// Every section that saves, by menu.
const saving = { 'Schema Builder': ['model', 'datasets', 'converters'], 'File Storage and Api Builder': ['file-categories', 'storages', 'api-endpoints'], 'App Builder': ['theme', 'navigation', 'pages', 'modules'], Automation: ['pipelines', 'workflows'] }
const footer = (page: Page) => page.locator('[data-slot=page-footer]')
// The Studio's own: the Theme Designer's preview has one too.
const bar = (page: Page) => page.locator('[data-slot=sidebar-inset] > header').first()

/** The parts of a bar that show, left to right: any that overlap, or that leave the bar. */
const crowded = (within: Locator) => within.evaluate(el => {
  const box = el.getBoundingClientRect()
  const parts = [...el.querySelectorAll('button, a, [aria-live], nav li')]
    .filter(e => !e.parentElement!.closest('button, a')).map(e => ({ text: e.textContent!.trim() || e.getAttribute('aria-label') || '', r: e.getBoundingClientRect() }))
    .filter(p => p.r.width > 0 && p.r.height > 0)
  const problems = parts.filter(p => p.r.left < box.left - 0.5 || p.r.right > box.right + 0.5 || p.r.top < box.top - 0.5 || p.r.bottom > box.bottom + 0.5).map(p => `${p.text} is outside`)
  for (const [i, a] of parts.entries()) for (const b of parts.slice(i + 1)) {
    const nested = a.text !== b.text && (a.text.includes(b.text) || b.text.includes(a.text)) && a.r.top === b.r.top && a.r.left === b.r.left
    if (!nested && a.r.left < b.r.right - 1.5 && b.r.left < a.r.right - 1.5 && a.r.top < b.r.bottom - 1.5 && b.r.top < a.r.bottom - 1.5
      && !(a.r.left <= b.r.left && a.r.right >= b.r.right && a.text === b.text)) problems.push(`${a.text} overlaps ${b.text}`)
  }
  return problems
})

for (const [width, height] of [[1440, 900], [900, 900], [390, 844], [360, 640]] as const) for (const [menu, sections] of Object.entries(saving)) {
  test(`At ${width} wide, ${menu}'s sections that save have the same footer bar`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width, height })
    await serve(page)
    for (const section of sections) {
      await page.goto(`/projects/p1/${section}`)
      const group = footer(page).getByRole('group', { name: 'Save, build or discard' })
      await expect(group, section).toBeVisible()
      await expect(bar(page).getByRole('button', { name: 'Save', exact: true })).toHaveCount(0)
      // The page builder and the canvases fold the sidebar, which makes both bars shorter: let them settle.
      await page.waitForTimeout(400)
      await page.screenshot({ path: test.info().outputPath(`${section}-${width}.png`) })

      const [f, h, g] = [(await footer(page).boundingBox())!, (await bar(page).boundingBox())!, (await group.boundingBox())!]
      expect(Math.abs(f.height - h.height), `${section}: as tall as the top bar`).toBeLessThanOrEqual(1)
      expect(Math.abs(f.y + f.height - height), `${section}: at the foot of the window`).toBeLessThanOrEqual(1)
      expect(await crowded(footer(page)), `${section}: footer`).toEqual([])
      expect(await crowded(bar(page)), `${section}: top bar`).toEqual([])
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${section}: sideways`).toBe(0)
      // At the right, in line with the top bar's last button.
      const last = (await bar(page).getByRole('button').last().boundingBox())!
      expect(Math.abs(g.x + g.width - (last.x + last.width)), `${section}: at the right`).toBeLessThanOrEqual(1)
    }
  })
}

// The pages with nothing of their own to save.
const others = {
  'the first': ['', 'data', 'sources', 'sources?new=1', 'code', 'storage', 'files', 'app-docs', 'api-keys', 'api-docs', 'webhooks'],
  'the rest': ['schedules', 'runs', 'environments', 'database', 'history', 'members', 'vault', 'mail', 'repository', 'settings', 'connectors']
}
for (const [width, height] of [[1440, 900], [390, 844]] as const) for (const [which, sections] of Object.entries(others)) {
  test(`At ${width} wide, the pages without an editor have the bar too, for the model (${which})`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width, height })
    await serve(page)
    await page.goto('/projects/p1')
    await expect(footer(page)).toBeVisible()
    for (const section of sections) {
      // Within the app, as its menu goes: a load of the whole Studio each time is slow.
      await page.evaluate(to => { history.pushState(null, '', to); dispatchEvent(new PopStateEvent('popstate', { state: null })) }, `/projects/p1${section && '/'}${section}`)
      await expect(footer(page).getByRole('group', { name: 'Save, build or discard' }), section).toBeVisible()
      await expect(footer(page).getByRole('button', { name: 'Save', exact: true }), section).toBeDisabled()
      await page.waitForTimeout(300)
      // At the foot of the window, wherever the page is scrolled to.
      for (const to of [0, 100_000]) {
        await page.evaluate(y => window.scrollTo(0, y), to)
        const [f, h] = [(await footer(page).boundingBox())!, (await bar(page).boundingBox())!]
        expect(Math.abs(f.y + f.height - height), `${section}: at the foot of the window`).toBeLessThanOrEqual(1)
        expect(Math.abs(f.height - h.height), `${section}: as tall as the top bar`).toBeLessThanOrEqual(1)
      }
      expect(await crowded(footer(page)), `${section}: footer`).toEqual([])
      await page.screenshot({ path: test.info().outputPath(`${section.replace('?', '-') || 'dashboard'}-${width}.png`) })
    }
  })
}

test('A wizard\'s steps scroll under the top bar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 640 })
  await serve(page)
  await page.goto('/projects/p1/sources?new=1')
  const step = page.locator('[aria-current=step]')
  await expect(step).toBeVisible()
  // The first step's circle, scrolled to the middle of the top bar.
  await step.evaluate(el => window.scrollBy(0, el.getBoundingClientRect().top - 10))
  const [s, b] = [(await step.boundingBox())!, (await bar(page).boundingBox())!]
  expect(s.y).toBeLessThan(b.y + b.height)
  expect(await page.evaluate(([x, y]) => !!document.elementFromPoint(x!, y!)?.closest('header'), [s.x + s.width / 2, s.y + s.height / 2])).toBe(true)
})

test('On the dashboard, Ask AI\'s round button is above the bar', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await serve(page)
  await page.goto('/projects/p1')
  const [ask, f] = [(await page.getByTestId('dashboard-ai-button').boundingBox())!, (await footer(page).boundingBox())!]
  expect(ask.y + ask.height).toBeLessThan(f.y)
})

test('Someone who can\'t change the project has no footer bar', async ({ page }) => {
  await serve(page, 'Viewer')
  for (const section of ['converters', 'sources', 'members']) {
    await page.goto(`/projects/p1/${section}`)
    await expect(bar(page).getByRole('link', { name: 'Field Desk' })).toBeVisible()
    await expect(footer(page), section).toHaveCount(0)
  }
})

test('A long project name keeps to the top bar on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await serve(page, 'Owner', 'Northern Region Field Service Desk')
  await page.goto('/projects/p1/sources')
  await expect(bar(page).getByText('External Data Sources')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('long-name.png') })
  expect(await crowded(bar(page))).toEqual([])
})

test('A notification shows above the footer bar, not over Save', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await serve(page)
  await page.goto('/projects/p1/navigation')
  await page.getByRole('switch', { name: 'Breadcrumbs' }).click()
  await footer(page).getByRole('button', { name: 'Save', exact: true }).click()
  const toast = page.locator('[data-sonner-toast]').first()
  await expect(toast).toBeVisible()
  await page.waitForTimeout(500)
  const [t, f] = [(await toast.boundingBox())!, (await footer(page).boundingBox())!]
  expect(t.y + t.height).toBeLessThanOrEqual(f.y)
})
