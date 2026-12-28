import { expect, test, type Page, type Route } from '@playwright/test'

// The footer bar on the project's pages without an editor of their own (ModelActions): it saves,
// builds and discards the model draft from there, through the Model Builder's own review and log
// (ModelSaveDialogs), and the page shows the result. The draft goes only once the save succeeds.
// A small fake Gears server answers here, and keeps what's saved.

const at = '2026-12-28T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const text = (name: string) => ({ name, type: 'String', nullable: true, required: false })
const csv = { separator: '', headerMode: 'HeaderPresent', rowsToSkip: 0, newLine: '', aliases: [] }
const source = (name: string) => ({ name, originalName: name, description: null, kind: 'Csv', csv, fileName: `${name}.csv`, columns: ['Name'], database: null })
interface Doc { interface: string; baseCommit: string; models: Record<string, unknown>[]; datasets: unknown[]; dataSources: { name: string }[] }

async function serve(page: Page, { issues = [] as { path: string; message: string }[], fails = false, polls = 1 } = {}) {
  const server = {
    document: {
      interface: 'IFieldDesk', baseCommit: 'commit0', datasets: [], dataSources: [source('Employees'), source('Mock Data')],
      models: [{ name: 'Job', originalName: 'Job', properties: [text('Title')], relations: [] }, { name: 'Employee', originalName: 'Employee', source: 'Employees', properties: [text('Name')], relations: [] }]
    } as Doc,
    saves: 0, puts: [] as { document: Doc; message: string | null; build: boolean }[], built: 0, codeReads: 0, polls
  }
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1') return json(route, { id: 'p1', name: 'Field Desk', slug: 'field-desk', description: null, rootNamespace: 'FieldDesk', provider: 'Sqlite', role: 'Owner', created: at })
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/projects/p1/app-builder') return json(route, { hasApplication: false })
    if (path === '/api/projects/p1/code') { server.codeReads++; return json(route, [{ path: 'Job.cs', content: `// ${server.document.baseCommit}` }]) }
    if (path === '/api/projects/p1/model/preview')
      return json(route, { issues, changes: [{ risk: 'Destructive', target: 'Employees', description: 'The data source is removed.' }], needsConfirmation: true })
    if (path === '/api/projects/p1/model' && method === 'PUT') {
      server.puts.push(request.postDataJSON())
      return json(route, { run: { id: 'save1', title: 'Save model', status: 'Queued', commit: null, started: null, finished: null, log: '' }, changes: [] }, 202)
    }
    if (path === '/api/projects/p1/model') return json(route, {
      document: server.document, provider: 'Sqlite', navigations: true, references: true, migrations: true, canEdit: true, build: { saves: server.saves, builtCommit: 'commit0' }
    })
    if (path === '/api/projects/p1/builds/save1') {
      if (server.polls-- > 0) return json(route, { id: 'save1', title: 'Save model', status: 'Running', commit: null, started: '2026-12-28T10:00:00', finished: null, log: 'Writing…' })
      if (fails) return json(route, { id: 'save1', title: 'Save model', status: 'Failed', commit: null, started: '2026-12-28T10:00:00', finished: '2026-12-28T10:00:02', log: 'It broke.' })
      if (!server.saves) { server.document = { ...server.puts.at(-1)!.document, baseCommit: 'commit1' }; server.saves = 1 }
      return json(route, { id: 'save1', title: 'Save model', status: 'Succeeded', commit: 'commit1', started: '2026-12-28T10:00:00', finished: '2026-12-28T10:00:02', log: 'Saved.' })
    }
    if (path === '/api/projects/p1/build' && method === 'POST') { server.built++; return json(route, { run: { id: 'build1', title: 'Build', status: 'Queued', commit: null, started: null, finished: null, log: '' }, changes: [] }) }
    if (path === '/api/projects/p1/build') return json(route, { builtCommit: 'commit0', saves: server.saves, since: null, changes: [], needsConfirmation: false, parts: [] })
    if (path === '/api/projects/p1/builds/build1') { server.saves = 0; return json(route, { id: 'build1', title: 'Build', status: 'Succeeded', commit: 'commit1', started: '2026-12-28T10:00:00', finished: '2026-12-28T10:00:02', log: 'Built.' }) }
    if (path.endsWith('/vault')) return json(route, { available: true, message: null, secrets: [] })
    return json(route, method === 'GET' ? [] : {})
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  page.setDefaultTimeout(15_000)
  return server
}

const footer = (page: Page) => page.locator('[data-slot=page-footer]')
const button = (page: Page, name: string | RegExp) => footer(page).getByRole('button', { name, exact: true })
const sources = (page: Page) => page.getByRole('complementary', { name: 'Data Sources', exact: true }).locator('[data-slot=panel-list-item]')
const drafted = (page: Page) => page.evaluate(() => localStorage.getItem('gears.model-draft.p1') !== null)
const menu = (page: Page, name: string) => page.locator('[data-slot=sidebar]').first().getByRole('link', { name, exact: true }).click()

/** Removes the Employees data source, which drafts it. */
async function removeEmployees(page: Page) {
  await page.goto('/projects/p1/sources?source=Employees')
  await expect(footer(page)).toContainText('Model built · commit0')
  await expect(button(page, 'Save')).toBeDisabled()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(sources(page)).toHaveCount(1)
  await expect(footer(page)).toContainText('Model draft · not saved')
}

test('A data source\'s change is saved and built from the footer bar, on any page', async ({ page }) => {
  const server = await serve(page)
  await removeEmployees(page)
  await page.screenshot({ path: test.info().outputPath('sources-draft.png') })

  // Code has nothing of its own to save, and shows the same draft.
  await menu(page, 'Code')
  await expect(page.getByText('commit0')).toBeVisible()
  await expect(footer(page)).toContainText('Model draft · not saved')
  await button(page, 'Save').click()
  const review = page.getByRole('dialog', { name: 'Review changes' })
  await expect(review.getByText('The data source is removed.')).toBeVisible()
  await review.getByRole('textbox', { name: 'Commit message' }).fill('Employees moved')
  await page.screenshot({ path: test.info().outputPath('review.png') })
  await review.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Save' }).getByText('Succeeded')).toBeVisible()
  await page.getByRole('dialog', { name: 'Save' }).getByRole('button', { name: 'Close', exact: true }).first().click()

  expect(server.puts).toHaveLength(1)
  expect(server.puts[0]).toMatchObject({ message: 'Employees moved', build: false })
  expect(server.puts[0]!.document.dataSources.map(s => s.name)).toEqual(['Mock Data'])
  expect(await drafted(page)).toBe(false)
  // The code is read again, and Build waits.
  await expect(page.getByText('commit1')).toBeVisible()
  await expect(footer(page)).toContainText('Model saved · 1 save not built')
  await button(page, 'Build (1)').click()
  await expect(page.getByRole('dialog', { name: 'Build' }).getByText('Succeeded')).toBeVisible()
  expect(server.built).toBe(1)
  await expect(footer(page)).toContainText('Model built')
})

test('Discard asks first, then the data source is back', async ({ page }) => {
  await serve(page)
  await removeEmployees(page)
  page.once('dialog', dialog => dialog.dismiss())
  await button(page, 'Discard').click()
  await expect(sources(page)).toHaveCount(1)
  expect(await drafted(page)).toBe(true)
  page.once('dialog', dialog => { expect(dialog.message()).toContain('models, datasets and data sources'); void dialog.accept() })
  await button(page, 'Discard').click()
  await expect(sources(page)).toHaveCount(2)
  await expect(footer(page)).toContainText('Model built · commit0')
  await expect(button(page, 'Discard')).toBeDisabled()
})

test('A draft with problems isn\'t saved: they\'re listed, and Models is a click away', async ({ page }) => {
  const server = await serve(page, { issues: [{ path: 'models[0].name', message: 'Job needs a category.' }] })
  await removeEmployees(page)
  await button(page, 'Save').click()
  const fix = page.getByRole('dialog', { name: 'Fix these before saving' })
  await expect(fix.getByText('Job needs a category.')).toBeVisible()
  await fix.getByRole('link', { name: 'Open Models' }).click()
  await expect(page).toHaveURL(/\/projects\/p1\/model/)
  await expect(fix).toHaveCount(0)
  expect(server.puts).toHaveLength(0)
  expect(await drafted(page)).toBe(true)
})

test('A save that fails keeps the draft', async ({ page }) => {
  await serve(page, { fails: true })
  await removeEmployees(page)
  await button(page, 'Save').click()
  await page.getByRole('dialog', { name: 'Review changes' }).getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Save' }).getByText('Failed')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(footer(page)).toContainText('Model draft · not saved')
  await expect(button(page, 'Save')).toBeEnabled()
  expect(await drafted(page)).toBe(true)
})

test('A save started in Models carries on from another page, and Models shows what was saved', async ({ page }) => {
  const server = await serve(page, { polls: Infinity })
  await page.goto('/projects/p1/model')
  await page.getByPlaceholder('What this model holds').fill('Work to do')
  await expect(footer(page)).toContainText('Draft · not saved')
  await button(page, 'Save').click()
  await page.getByRole('dialog', { name: 'Review changes' }).getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('button', { name: 'Hide (keeps running)' }).click()
  await menu(page, 'Code')
  await expect(button(page, /Saving…$/)).toBeVisible()
  // The run ends now.
  server.polls = 0
  await expect(footer(page)).toContainText('Model saved · 1 save not built', { timeout: 20_000 })
  await expect(button(page, /Saving…$/)).toHaveCount(0)
  expect(await drafted(page)).toBe(false)
  expect(server.puts).toHaveLength(1)
  await menu(page, 'Data Models')
  await expect(page.getByPlaceholder('What this model holds')).toHaveValue('Work to do')
  await expect(button(page, 'Save')).toBeDisabled()
})
