import { expect, test, type Page, type Route } from '@playwright/test'

// File Storage › Storages, laid out like File Categories: the storages in the panel, App files
// below them, and the chosen one's location, definition, scans and folder rules in tabs beside it,
// all saved from the footer bar. A small fake Gears server answers, keeping what it's sent.

const at = '2026-11-29T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const project = { id: 'p1', name: 'Project Tracker', slug: 'project-tracker', description: null, rootNamespace: 'ProjectTracker', provider: 'Sqlite', role: 'Owner', created: at }
const environment = (slug: string, name: string, order: number) => ({ slug, name, description: null, order, configured: true, isDefault: order === 0, connectionString: null, appliedCommit: 'abcdef1234', appliedAt: at, resultLimit: 2000 })
const path = { name: 'path', label: 'Path', type: 'text', required: true, description: 'The folder it keeps files in.' }
const smb = { kind: 'smb', name: 'SMB share', description: 'A Windows share, a NAS or a Samba server, signed in with an account.', credentials: 'smb', settings: [path], connector: null }
const folder = { kind: 'local', name: 'Folder', description: null, credentials: null, settings: [path], connector: null, creatable: true }
const share = {
  name: 'FileShare-SMB', kind: 'smb', description: 'Orders older than a year', managed: false, readOnly: false, maxUploadMb: null, credential: 'FileShare-SMB',
  scan: { folders: ['/Projects'], include: ['*.pdf'], exclude: ['*.bak'], skipHidden: true, skipTemporary: true }, rules: [{ path: '/Invoices', fileType: 'Invoice' }]
}
const archive = { name: 'Archive', kind: 'local', description: null, managed: true, readOnly: false, maxUploadMb: 50, credential: null, scan: null, rules: null }

async function serve(page: Page, options: { role?: string; storages?: any[]; fail?: string } = {}) {
  const calls: { what: string; body: any; query: string }[] = []
  let storages: any[] = structuredClone(options.storages ?? [share, archive])
  const locations: Record<string, Record<string, unknown>> = { 'development/FileShare-SMB': { path: '\\\\nas\\orders' } }
  const view = (s: any, slug: string) => ({ storage: s, kind: s.kind === 'smb' ? smb : folder, locationSet: !!locations[`${slug}/${s.name}`], indexPipeline: s.name === 'FileShare-SMB' ? 'index-smb' : null })
  const list = (slug: string) => ({ commit: 'abcdef1234', kinds: [smb, folder], storages: (slug === 'development' ? storages : [share]).map(s => view(s, slug)) })
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const url = new URL(route.request().url())
    const p = decodeURIComponent(url.pathname)
    const method = route.request().method()
    const mine = { ...project, role: options.role ?? 'Owner' }
    const call = (what: string, body: unknown = null) => { calls.push({ what, body, query: url.search }) }
    if (p === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (p === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: false, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (p === '/api/apps') return json(route, { studio: true, apps: [] })
    if (p === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (p === '/api/projects') return json(route, [mine])
    if (p === '/api/projects/p1') return json(route, mine)
    if (p === '/api/projects/p1/environments') return json(route, [environment('development', 'Development', 0), environment('production', 'Production', 1)])
    if (p === '/api/projects/p1/model') return json(route, { document: { models: [{ name: 'Invoice', fileType: true }] } })
    if (p === '/api/projects/p1/build') return json(route, { commit: 'c1', saves: 0, parts: [], changes: [], needsConfirmation: false })
    if (p.endsWith('/vault')) return json(route, { available: true, secrets: [{ name: 'FileShare-SMB', shape: 'smb', description: null }] })
    if (p.endsWith('/storages/scans')) return json(route, [{ storage: 'FileShare-SMB', pipeline: 'index-smb', startedAt: at, finishedAt: at, lastFinishedAt: at, seen: 1200, added: 4, changed: 2, removed: 1, error: null, unavailable: null }])
    const inEnvironment = /\/environments\/(\w+)\/storages(?:\/([^/]+)\/(\w+))?$/.exec(p)
    if (inEnvironment) {
      const [, slug, name, what] = inEnvironment
      if (!name) return json(route, list(slug!))
      const key = `${slug}/${name}`
      if (what === 'location' && method === 'GET') return json(route, { storage: name, kind: 'x', settings: locations[key] ?? {}, set: !!locations[key] })
      call(`${what} ${key}`, route.request().postDataJSON())
      if (options.fail === `${what} ${key}`) return json(route, { error: 'validation', title: 'The vault is locked.' }, 400)
      if (what === 'location') return json(route, { storage: name, kind: 'x', settings: locations[key] = route.request().postDataJSON().settings, set: true })
      if (what === 'scan') return json(route, { pipeline: 'index-smb', runId: 'r1' })
      return json(route, { succeeded: true, message: 'It lists 3 folders.' })
    }
    const one = /^\/api\/projects\/p1\/storages(?:\/(.+))?$/.exec(p)
    if (one) {
      if (method === 'DELETE') {
        call(`remove ${one[1]}`)
        storages = storages.filter(s => s.name !== one[1])
        return route.fulfill({ status: 204 })
      }
      const body = route.request().postDataJSON()
      call(`${method === 'POST' ? 'add' : 'save'} ${body.name}`, body)
      storages = method === 'POST' ? [...storages, body] : storages.map(s => s.name === body.name ? body : s)
      return json(route, view(body, 'development'))
    }
    return json(route, [])
  })
  await page.setViewportSize({ width: 1600, height: 900 })
  page.setDefaultTimeout(20_000)
  return { calls, locations }
}

const panelOf = (page: Page) => page.getByRole('complementary', { name: 'Storages', exact: true })
const itemsOf = (page: Page) => page.getByTestId('storages').locator('[data-slot=panel-list-item]')
const actions = (page: Page) => page.locator('#project-actions')
const saveIn = (page: Page) => actions(page).getByRole('button', { name: 'Save', exact: true })
/** Opens the page; the first load of a run is slow, as Vite prepares it. */
async function open(page: Page, query = '') {
  await page.goto(`/projects/p1/storages${query}`)
  await expect(panelOf(page)).toBeVisible({ timeout: 60_000 })
}

test('The panel lists the storages, then App files; the chosen one has a tab for each part', async ({ page }) => {
  const server = await serve(page)
  await open(page)
  await expect(itemsOf(page)).toHaveText([/FileShare-SMB\s*SMB share/, /Archive\s*No location/])
  await expect(page.getByRole('tab')).toHaveText(['Location', 'Storage', 'Scans', /^Folder rules\s*1$/])
  await expect(page.getByRole('tab', { name: 'Location' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Path')).toHaveValue('\\\\nas\\orders')
  await expect(saveIn(page)).toBeDisabled()
  await page.getByRole('button', { name: 'Test', exact: true }).click()
  await expect(page.getByText('It lists 3 folders.')).toBeVisible()
  expect(server.calls.map(c => c.what)).toEqual(['test development/FileShare-SMB'])
  await page.screenshot({ path: test.info().outputPath('location.png') })

  await page.getByRole('tab', { name: 'Storage' }).click()
  await expect(page.getByLabel('Name')).toBeDisabled()
  await expect(page.getByLabel('Description')).toHaveValue('Orders older than a year')
  await page.screenshot({ path: test.info().outputPath('storage.png') })
  await page.getByRole('tab', { name: 'Scans' }).click()
  await expect(page.getByTestId('last-scan')).toContainText('1,200 seen · 4 new · 2 changed · 1 gone')
  await expect(page.getByText('Scanned by index-smb')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('scans.png') })
  await page.getByRole('button', { name: 'Scan now' }).click()
  await expect(page.getByText('Scanning FileShare-SMB.')).toBeVisible()

  // One the app manages isn't scanned: Scans is off, and its first tab opens instead.
  await itemsOf(page).filter({ hasText: 'Archive' }).click()
  await expect(page.getByRole('tab', { name: 'Scans' })).toBeDisabled()
  await expect(page.getByText('It has no location in Development yet.')).toBeVisible()

  await page.getByTestId('storages-built-in').getByRole('button', { name: 'App files' }).click()
  await expect(page.getByRole('link', { name: 'Usage' })).toBeVisible()
  await expect(page.getByRole('tab')).toHaveCount(0)
  await page.screenshot({ path: test.info().outputPath('app-files.png') })
  // The address opens the storage and its tab.
  await open(page, '?storage=FileShare-SMB&tab=rules')
  await expect(page.getByLabel('Rule 1\'s path')).toHaveValue('/Invoices')
})

test('Save saves every storage and location changed; a new one goes on to its location', async ({ page }) => {
  const server = await serve(page)
  await open(page)
  await page.getByLabel('Path').fill('\\\\nas\\archive')
  await page.getByRole('tab', { name: 'Scans' }).click()
  await page.getByLabel('Leave out', { exact: true }).fill('*.bak\nnode_modules')
  await page.getByRole('tab', { name: 'Folder rules' }).click()
  await page.getByRole('button', { name: 'Add a rule' }).click()
  await page.getByLabel('Rule 2\'s path').fill('/Contracts')
  await page.screenshot({ path: test.info().outputPath('rules.png') })

  await panelOf(page).getByRole('button', { name: 'New storage' }).click()
  await expect(page.getByRole('tab', { name: 'Location' })).toBeDisabled()
  await expect(actions(page)).toContainText('The new storage needs a name, a kind')
  await expect(saveIn(page)).toBeDisabled()
  await page.getByLabel('Name').fill('Scans-In')
  await page.getByRole('combobox', { name: 'Kind' }).click()
  await page.getByRole('option', { name: /Folder/ }).click()
  await page.screenshot({ path: test.info().outputPath('new.png') })
  // Connected, with nothing scanning it: its Index pipeline is made with it.
  await page.getByText('Managed by the app').click()
  await expect(itemsOf(page)).toHaveText([/FileShare-SMB\s*Unsaved/, /Archive/, /Scans-In\s*Unsaved/])
  expect(server.calls).toEqual([])
  await saveIn(page).click()

  await expect(page.getByText('Saved the storages.')).toBeVisible()
  expect(server.calls.map(c => c.what)).toEqual(['save FileShare-SMB', 'add Scans-In', 'location development/FileShare-SMB'])
  expect(server.calls[0]!.query).toBe('')
  expect(server.calls[0]!.body.scan.exclude).toEqual(['*.bak', 'node_modules'])
  expect(server.calls[0]!.body.rules.map((r: any) => r.path)).toEqual(['/Invoices', '/Contracts'])
  expect(server.calls[1]!.query).toBe('?index=hourly')
  expect(server.locations['development/FileShare-SMB']).toEqual({ path: '\\\\nas\\archive' })
  await expect(page).toHaveURL(/storage=Scans-In/)
  await expect(page.getByRole('tab', { name: 'Location' })).toHaveAttribute('aria-selected', 'true')
  await expect(saveIn(page)).toBeDisabled()
  await page.getByLabel('Path').fill('D:\\in')
  await page.getByRole('button', { name: 'Save and test' }).click()
  await expect(page.getByText('It lists 3 folders.')).toBeVisible()
  await expect(itemsOf(page).nth(2)).toContainText('Folder')
})

test('What saved before a failure stays saved, and the rest is still there; Discard puts it back', async ({ page }) => {
  const server = await serve(page, { fail: 'location development/FileShare-SMB' })
  await open(page)
  await page.getByLabel('Path').fill('E:\\elsewhere')
  await itemsOf(page).filter({ hasText: 'Archive' }).click()
  await page.getByRole('tab', { name: 'Storage' }).click()
  await page.getByLabel('Description').fill('Closed projects')
  await saveIn(page).click()
  await expect(page.getByText('FileShare-SMB\'s location: The vault is locked.')).toBeVisible()
  // A change to one with no pipeline doesn't make one.
  expect(server.calls.map(c => c.what + c.query)).toEqual(['save Archive', 'location development/FileShare-SMB'])
  await expect(itemsOf(page)).toHaveText([/FileShare-SMB\s*Unsaved/, /Archive\s*No location/])
  await actions(page).getByRole('button', { name: 'Discard' }).click()
  await expect(saveIn(page)).toBeDisabled()
  await expect(page.getByLabel('Description')).toHaveValue('Closed projects')

  // Unsaved definitions come back after a reload.
  await page.getByLabel('Description').fill('Half done')
  await page.waitForTimeout(500)
  await open(page, '?storage=Archive&tab=storage')
  await expect(page.getByText(/Your unsaved changes to the storages .* are back/)).toBeVisible()
  await expect(page.getByLabel('Description')).toHaveValue('Half done')

  page.once('dialog', d => d.accept())
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(itemsOf(page)).toHaveCount(1)
  expect(server.calls.at(-1)!.what).toBe('remove Archive')
})

test('Another environment sets its own location, and only shows the rest', async ({ page }) => {
  const server = await serve(page)
  await page.addInitScript(() => localStorage.setItem('gears-studio:environment:p1', 'production'))
  await open(page)
  await expect(itemsOf(page)).toHaveText([/FileShare-SMB\s*No location/])
  await expect(panelOf(page).getByRole('button', { name: 'New storage' })).toBeDisabled()
  await page.getByLabel('Path').fill('\\\\prod\\orders')
  await saveIn(page).click()
  await expect.poll(() => server.locations['production/FileShare-SMB']).toEqual({ path: '\\\\prod\\orders' })
  expect(server.calls.map(c => c.what)).toEqual(['location production/FileShare-SMB'])
  await page.getByRole('tab', { name: 'Storage' }).click()
  await expect(page.getByText('This is changed in Development.')).toBeVisible()
  await expect(page.getByLabel('Description')).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Remove', exact: true })).toHaveCount(0)
})

test('A Viewer sees whether it\'s set and changes nothing; with no storages the page says so; a phone fits', async ({ page }) => {
  await serve(page, { role: 'Viewer' })
  await open(page)
  await expect(page.getByText('Its location is set in Development.')).toBeVisible()
  await expect(panelOf(page).getByRole('button', { name: 'New storage' })).toBeDisabled()

  await page.unrouteAll()
  await serve(page, { storages: [] })
  await open(page)
  await expect(page.getByText('No storages yet', { exact: true })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('empty.png') })

  await page.unrouteAll()
  await serve(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/projects/p1/storages?tab=rules')
  await expect(page.getByLabel('Rule 1\'s path')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: test.info().outputPath('phone.png') })
})
