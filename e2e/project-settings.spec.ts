import { expect, test, type Page, type Route } from '@playwright/test'

// Project › Settings, in the centered column with a tab for each part: the details and options,
// which Owners save from the footer bar, the shared files (sharing.spec.ts) and the connectors,
// once a page of their own. A small fake Gears server answers, keeping what it's sent.

const at = '2026-11-29T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const connector = { key: 'google', name: 'Google Drive', version: '1.2.0', description: 'My Drive and shared drives.', assembly: 'Gears.Connectors.Google', icon: null, docsUrl: null, credentials: [], storages: [], databases: [], options: [], nodeTypes: [], shipped: true, installed: false }
const link = { id: 's1', environment: 'development', fileId: 'f1', fileName: 'receipt.pdf', public: true, created: at, createdBy: 'Pat', expires: '2026-12-05T10:00:00Z', opens: 2, lastOpened: at, revoked: null, revokedBy: null, state: 'Active', mine: true }

async function serve(page: Page, role = 'Owner', fail = '') {
  const sent: string[] = []
  const project = { id: 'p1', name: 'Expenses', slug: 'expenses', description: null as string | null, rootNamespace: 'Expenses', provider: 'Sqlite', role, created: at }
  const app = { commit: 'abc', hasApplication: true, theme: {}, navigation: { menu: [], hidden: [], access: {} }, logo: false, frameDomains: null as string[] | null, makeForms: true, scripts: true, scriptSeconds: 5 }
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const method = request.method()
    const path = new URL(request.url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat', isAdmin: false, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (method === 'PATCH' || (method === 'PUT' && path.includes('/app-builder/'))) {
      const what = path.split('/').pop()!
      const body = request.postDataJSON()
      sent.push(`${what} ${JSON.stringify(body)}`)
      if (what === fail) return json(route, { error: 'validation', title: 'That site isn\'t one.' }, 400)
      if (method === 'PATCH') return json(route, Object.assign(project, body))
      if (what === 'application') Object.assign(app, body)
      if (what === 'scripts') Object.assign(app, { scripts: body.on, scriptSeconds: body.seconds })
      if (what === 'make-forms') app.makeForms = body.on
      if (what === 'frame-domains') app.frameDomains = body.domains
      return json(route, app)
    }
    if (path === '/api/projects/p1') return json(route, project)
    if (path === '/api/projects/p1/app-builder') return json(route, app)
    if (path === '/api/projects/p1/build') return json(route, { commit: 'c1', saves: 0, parts: [], changes: [], needsConfirmation: false })
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/projects/p1/sharing') return json(route, { publicLinks: true })
    if (path === '/api/projects/p1/shares') return json(route, [link])
    if (path === '/api/projects/p1/environments/development/connectors') return json(route, { shapes: [], storages: [], connectors: [connector] })
    return json(route, method === 'GET' ? [] : {}, method === 'GET' ? 200 : 404)
  })
  await page.setViewportSize({ width: 1600, height: 900 })
  page.setDefaultTimeout(20_000)
  return { sent, app, project }
}
const saveIn = (page: Page) => page.locator('#project-actions').getByRole('button', { name: 'Save', exact: true })
/** Opens the page; the first load of a run is slow, as Vite prepares it. */
async function open(page: Page, address = 'settings') {
  await page.goto(`/projects/p1/${address}`)
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible({ timeout: 60_000 })
}

test('A tab for each part, in the centered column; the address keeps it, and Connectors comes to its tab', async ({ page }) => {
  await serve(page)
  await open(page)
  await expect(page.getByRole('tab')).toHaveText(['Details', 'Options', 'File Sharing', 'Connectors'])
  const about = page.getByTestId('about')
  await expect(about).toContainText('Root namespace')
  const box = (await about.boundingBox())!
  expect(box.width).toBeLessThanOrEqual(900)
  await page.screenshot({ path: test.info().outputPath('details.png') })

  await page.getByRole('tab', { name: 'Options' }).click()
  await expect(page).toHaveURL(/\?tab=options$/)
  await expect(page.getByTestId('options').getByRole('switch')).toHaveCount(4)
  await expect(page.getByText('API keys')).toHaveCount(0)
  await expect(page.getByText('Worker', { exact: true })).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('options.png') })
  await page.getByRole('tab', { name: 'File Sharing' }).click()
  await expect(page.getByTestId('sharing')).toContainText('receipt.pdf')
  // Nothing is cut off: the last column's Revoke is inside the card.
  const revoke = page.getByRole('button', { name: 'Revoke the link to receipt.pdf' })
  const [card, last] = [(await page.getByTestId('sharing').boundingBox())!, (await revoke.boundingBox())!]
  expect(last.x + last.width).toBeLessThanOrEqual(card.x + card.width)
  await page.screenshot({ path: test.info().outputPath('sharing.png') })

  // The old page's address, and no entry for it in the menu.
  await open(page, 'connectors')
  await expect(page).toHaveURL(/\/projects\/p1\/settings\?tab=connectors$/)
  await expect(page.getByTestId('connectors')).toContainText('Google Drive')
  await expect(page.getByTestId('connectors').getByRole('button', { name: 'Add an installed connector' })).toBeVisible()
  await expect(page.locator('[data-slot=sidebar]').first().getByRole('link', { name: 'Connectors' })).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('connectors.png') })
})

test('The footer\'s Save saves the details and every option changed, and Discard puts them back', async ({ page }) => {
  const { sent } = await serve(page)
  await open(page)
  await expect(saveIn(page)).toBeDisabled()
  await page.getByLabel('Name').fill('')
  await expect(page.locator('#project-actions')).toContainText('The project needs a name')
  await expect(saveIn(page)).toBeDisabled()
  await page.getByLabel('Name').fill('Travel')
  await page.getByLabel('Description').fill('Trips and receipts')

  // Kept while another tab is open; nothing's sent as the options are switched.
  await page.getByRole('tab', { name: 'Options' }).click()
  await page.getByRole('switch', { name: 'Make forms for models' }).click()
  await page.getByRole('switch', { name: 'Allowed sites for iframes' }).click()
  await page.getByLabel('Allowed sites', { exact: true }).last().click()
  await page.keyboard.type('example.com')
  await page.keyboard.press('Enter')
  expect(sent).toEqual([])
  await saveIn(page).click()
  await expect(page.getByText('Saved the settings.')).toBeVisible()
  expect(sent).toEqual(['p1 {"name":"Travel","description":"Trips and receipts"}', 'make-forms {"on":false}', 'frame-domains {"domains":["example.com"]}'])
  await expect(saveIn(page)).toBeDisabled()
  await expect(page.locator('[data-slot=breadcrumb]')).toContainText('Travel')

  await page.getByRole('switch', { name: 'Scripts' }).click()
  await expect(page.getByLabel('Time limit in seconds')).toHaveCount(0)
  await page.locator('#project-actions').getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByRole('switch', { name: 'Scripts' })).toBeChecked()
  expect(sent).toHaveLength(3)
})

test('One that fails says which, keeps the change, and leaves the others saved', async ({ page }) => {
  const { sent, app } = await serve(page, 'Owner', 'frame-domains')
  await open(page, 'settings?tab=options')
  await page.getByRole('switch', { name: 'Has Application' }).click()
  await page.getByRole('switch', { name: 'Allowed sites for iframes' }).click()
  await saveIn(page).click()
  await expect(page.getByText('Allowed sites for iframes: That site isn\'t one.')).toBeVisible()
  expect(app.hasApplication).toBe(false)
  await expect(page.getByRole('switch', { name: 'Allowed sites for iframes' })).toBeChecked()
  await saveIn(page).click()
  await expect.poll(() => sent).toEqual(['application {"hasApplication":false}', 'frame-domains {"domains":[]}', 'frame-domains {"domains":[]}'])
})

test('A Builder sees them and changes none, with the model\'s footer; a phone fits', async ({ page }) => {
  await serve(page, 'Builder')
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await expect(page.getByTestId('about')).toContainText('No description.')
  await expect(page.getByTestId('project')).toHaveCount(0)
  await expect(page.locator('[data-slot=page-footer]')).toContainText('No model changes')
  for (const tab of ['Options', 'File Sharing', 'Connectors']) {
    await page.getByRole('tab', { name: tab }).click()
    await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true')
    if (tab === 'Options') for (const s of await page.getByTestId('options').getByRole('switch').all()) await expect(s).toBeDisabled()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), tab).toBeLessThanOrEqual(0)
    await page.screenshot({ path: test.info().outputPath(`phone-${tab}.png`) })
  }
})
