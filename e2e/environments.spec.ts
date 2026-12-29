import { expect, test, type Page, type Route } from '@playwright/test'

// Project › Environments: the environments in the side panel; the one selected shows what's
// deployed to it (its release and commit), then a tab for its database, app, Workers, search and
// releases. A small fake Gears server answers.

const at = '2026-11-29T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const environment = (slug: string, name: string, order: number, commit: string | null) => ({
  slug, name, description: null, order, configured: true, isDefault: order === 0, connectionString: `Data Source=${slug}.db`,
  appliedCommit: commit, appliedAt: commit && at, resultLimit: 2000
})
const releases = Array.from({ length: 14 }, (_, i) => ({ number: 14 - i, commit: `d${14 - i}abcdef0123`, what: `Change ${14 - i}`, by: 'Pat', at }))
const worker = { id: 'main', runBy: 'Gears', enabled: true, pools: [], settings: {}, status: 'Running', commit: 'd14abcdef0123', started: at, message: null, wanted: true, reports: [] }

async function serve(page: Page) {
  const posts: string[] = []
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const method = route.request().method()
    const path = new URL(route.request().url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat', isAdmin: false, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1') return json(route, { id: 'p1', name: 'Expenses', slug: 'expenses', description: null, rootNamespace: 'Expenses', provider: 'Sqlite', role: 'Owner', created: at })
    if (path === '/api/projects/p1/app-stub') return json(route, { stub: 'expenses', isDefault: true, default: 'expenses' })
    if (path === '/api/projects/p1/build') return json(route, { commit: 'c1', saves: 0, parts: [], changes: [], needsConfirmation: false })
    if (path === '/api/projects/p1/environments')
      return json(route, [environment('development', 'Development', 0, 'd14abcdef0123'), environment('production', 'Production', 1, null)])
    const [, slug, rest] = /^\/api\/projects\/p1\/environments\/(\w+)(?:\/(.+))?$/.exec(path) ?? []
    const development = slug === 'development'
    if (method === 'POST') posts.push(path)
    if (rest === 'app' || rest === 'app/start' || rest === 'app/stop')
      return json(route, { kind: slug, status: development ? 'Running' : 'Stopped', commit: development ? 'd14abcdef0123' : null, started: development ? at : null, message: null, wanted: development, address: `/apps/${slug}/expenses/`, stub: 'expenses' })
    if (method === 'GET' && path === `/api/projects/p1/environments/${slug}`)
      return json(route, development ? environment('development', 'Development', 0, 'd14abcdef0123') : environment('production', 'Production', 1, null))
    if (rest === 'releases') return json(route, development ? releases : [])
    if (rest === 'promotion')
      return json(route, { target: slug, source: 'development', commit: 'd14abcdef0123', current: null, commits: [{ commit: 'd14abcdef0123', subject: 'Add a budget', author: 'Pat', date: at }], migrations: null, configured: true, upToDate: false, changesDatabase: false })
    if (rest === 'worker')
      return json(route, { kind: slug, status: 'Running', commit: 'd14abcdef0123', started: at, message: null, wanted: true, hasWorker: true, environmentCommit: 'd14abcdef0123', pipelines: ['Receipts'], unreadable: [], workers: [], instances: [worker], saved: true })
    if (rest === 'search/status')
      return json(route, { provider: 'Database', pipeline: null, lastRun: null, engine: null, engineProblem: null, queued: 0, oldest: null, records: null, files: null })
    return json(route, method === 'GET' ? [] : {}, method === 'GET' ? 200 : 404)
  })
  await page.setViewportSize({ width: 1600, height: 900 })
  page.setDefaultTimeout(20_000)
  return posts
}
/** Opens the page; the first load of a run is slow, as Vite prepares it. */
async function open(page: Page, query = '') {
  await page.goto(`/projects/p1/environments${query}`)
  await expect(page.getByTestId('deployed')).toBeVisible({ timeout: 60_000 })
}
const panel = (page: Page) => page.locator('[data-slot=panel-list]')

test('What\'s deployed stays above a tab for each part of the environment', async ({ page }) => {
  await serve(page)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await open(page)
  const deployed = page.getByTestId('deployed')
  await expect(deployed).toContainText('v14')
  await expect(deployed).toContainText('Change 14 · Pat')
  await expect(deployed).toContainText('d14abcdef0')
  await expect(page.getByRole('tab')).toHaveText(['Database', 'App', 'Workers', 'Search', 'Releases'])
  // The database: its connection, result limit and recreating it.
  await expect(page.getByTestId('database')).toContainText('development.db')
  await expect(page.getByLabel('Result limit').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Recreate database' })).toBeEnabled()
  // The limit's control is beside its text, not under it.
  const [limitText, limitSave] = [(await page.getByText('The most rows a page\'s table reads at once').boundingBox())!, (await page.locator('[data-slot=section-column]').getByRole('button', { name: 'Save' }).boundingBox())!]
  expect(limitSave.x).toBeGreaterThan(limitText.x + limitText.width)
  // In a column as wide as Settings', starting right beside the list.
  const [column, area] = [(await deployed.boundingBox())!, (await page.locator('[data-slot=section-column]').boundingBox())!]
  expect(column.width).toBeLessThanOrEqual(896)
  expect(column.x - area.x).toBeLessThanOrEqual(2)
  await page.screenshot({ path: test.info().outputPath('database.png') })

  await page.getByRole('tab', { name: 'App' }).click()
  await expect(page).toHaveURL(/\?tab=app$/)
  await expect(page.getByTestId('app').getByRole('button', { name: 'Restart' })).toBeVisible()
  await expect(page.getByTestId('app')).toContainText('/apps/development/expenses/')
  await expect(page.getByTestId('database')).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('app.png') })

  // A connection being edited is still there after a look at another tab.
  await page.getByRole('tab', { name: 'Database' }).click()
  await page.getByTestId('database').getByRole('button', { name: 'Edit' }).click()
  await expect(page.getByTestId('database').getByRole('button', { name: 'Cancel' })).toBeVisible()
  await page.getByRole('tab', { name: 'App' }).click()
  await expect(page.getByTestId('database')).toHaveCount(0)
  await page.getByRole('tab', { name: 'Database' }).click()
  await page.getByTestId('database').getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('tab', { name: 'Workers' }).click()
  await expect(page.getByRole('button', { name: 'Edit the Worker main' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('workers.png') })
  await page.getByRole('tab', { name: 'Search' }).click()
  await expect(page.getByText('Searches run on the database: matched, not ranked.')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('search.png') })

  // Every release, back to the first; the app's output is gone.
  await page.getByRole('tab', { name: 'Releases' }).click()
  await expect(page.getByTestId('releases').locator('.release-number')).toHaveCount(14)
  await expect(page.getByTestId('releases')).toContainText('Change 1')
  await expect(page.getByTestId('waiting')).toHaveCount(0)
  await expect(page.getByText('Output', { exact: true })).toHaveCount(0)
  await expect(deployed).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('releases.png') })
  expect(errors).toEqual([])
})

test('Another environment opens at the same tab, with what promoting to it would bring', async ({ page }) => {
  await serve(page)
  await open(page, '?tab=releases')
  await expect(page.getByRole('tab', { name: 'Releases' })).toHaveAttribute('aria-selected', 'true')
  await expect(panel(page).getByRole('button')).toHaveCount(2)
  await panel(page).getByRole('button', { name: 'Production' }).click()
  await expect(page).toHaveURL(/\?tab=releases$/)
  await expect(page.getByTestId('deployed')).toContainText('Nothing released yet')
  await expect(page.getByTestId('waiting')).toContainText('Add a budget')
  await expect(page.getByRole('button', { name: 'Promote from Development' })).toBeEnabled()
  await page.screenshot({ path: test.info().outputPath('production.png') })
})

test('On a phone, the tabs and cards keep inside the screen', async ({ page }) => {
  await serve(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  for (const tab of ['Database', 'App', 'Workers', 'Releases']) {
    await page.getByRole('tab', { name: tab }).click()
    if (tab === 'App') await expect(page.getByTestId('app')).toContainText('since')
    if (tab === 'Workers') await expect(page.getByRole('button', { name: 'Edit the Worker main' })).toBeVisible()
    if (tab === 'Releases') {
      // What a release was isn't squeezed out by who made it and when.
      const what = page.getByTestId('releases').getByText('Change 14', { exact: true })
      expect(await what.evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0)
    }
    await page.screenshot({ path: test.info().outputPath(`phone-${tab.toLowerCase()}.png`) })
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(wide, tab).toBeLessThanOrEqual(0)
    const card = (await page.getByTestId('deployed').boundingBox())!
    expect(card.x + card.width, tab).toBeLessThanOrEqual(390)
  }
})
