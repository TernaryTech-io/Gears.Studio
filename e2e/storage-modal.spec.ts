import { expect, test, type Page, type Route } from '@playwright/test'

// A storage's dialog (File Storage › Storages): the storage, its scans and its folder rules have a
// tab each, Scans only for a connected storage. On a short window the tab's content scrolls between
// the tabs and the buttons, and the dialog stays inside the window. A small fake Gears server answers.

const at = '2026-11-29T10:00:00Z'
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
const project = { id: 'p1', name: 'Project Tracker', slug: 'project-tracker', description: null, rootNamespace: 'ProjectTracker', provider: 'Sqlite', role: 'Owner', created: at }
const environments = [
  { slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abcdef1234', appliedAt: at, resultLimit: 2000 }
]
const smb = { kind: 'smb', name: 'SMB share', description: 'A Windows share, a NAS or a Samba server, signed in with an account.', credentials: 'smb', settings: [], connector: null }
const folder = { kind: 'local', name: 'Folder', description: null, credentials: null, settings: [], connector: null, creatable: true }
const share = {
  storage: { name: 'FileShare-SMB', kind: 'smb', description: 'Orders older than a year', managed: false, readOnly: false, maxUploadMb: null, credential: 'FileShare-SMB',
    scan: { folders: ['/Projects'], include: ['*.pdf'], exclude: ['*.bak'], skipHidden: true, skipTemporary: true }, rules: [{ path: '/Invoices', fileType: 'Invoice' }] },
  kind: smb, locationSet: true, indexPipeline: 'index-smb'
}

async function serve(page: Page) {
  const saved: unknown[] = []
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    const method = route.request().method()
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects') return json(route, [project])
    if (path === '/api/projects/p1') return json(route, project)
    if (path === '/api/projects/p1/environments') return json(route, environments)
    if (path === '/api/projects/p1/environments/development/storages') return json(route, { commit: 'abcdef1234', storages: [share], kinds: [smb, folder] })
    if (path === '/api/projects/p1/environments/development/vault') return json(route, { secrets: [{ name: 'FileShare-SMB', shape: 'smb', description: null }] })
    if (path === '/api/projects/p1/model') return json(route, { document: { models: [{ name: 'Invoice', fileType: true }] } })
    if (path === '/api/projects/p1/storages/FileShare-SMB' && method === 'PUT') {
      saved.push(route.request().postDataJSON())
      return json(route, share)
    }
    return json(route, [])
  })
  page.setDefaultTimeout(15_000)
  return saved
}

test('A storage\'s dialog has a tab for the storage, its scans and its folder rules, and saves them all', async ({ page }) => {
  const saved = await serve(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/projects/p1/storages')
  await page.getByRole('button', { name: 'Edit FileShare-SMB' }).click()

  const dialog = page.getByRole('dialog', { name: 'Edit FileShare-SMB' })
  const tabs = dialog.getByRole('tab')
  await expect(tabs).toHaveText(['Storage', 'Scans', /^Folder rules\s*1$/])
  await expect(dialog.getByRole('tab', { name: 'Storage' })).toHaveAttribute('aria-selected', 'true')
  await expect(dialog.getByLabel('Description')).toHaveValue('Orders older than a year')
  await expect(dialog.getByText('Only these folders')).toHaveCount(0)
  // Wider than before (32rem).
  expect((await dialog.boundingBox())!.width).toBeGreaterThan(600)

  await dialog.getByRole('tab', { name: 'Scans' }).click()
  await expect(dialog.getByText('Scanned by index-smb')).toBeVisible()
  await dialog.getByLabel('Leave out', { exact: true }).fill('*.bak\nnode_modules')

  await dialog.getByRole('tab', { name: 'Folder rules' }).click()
  await expect(dialog.getByLabel('Rule 1\'s path')).toHaveValue('/Invoices')
  await dialog.getByRole('button', { name: 'Add a rule' }).click()
  await dialog.getByLabel('Rule 2\'s path').fill('/Contracts')
  await expect(dialog.getByRole('tab', { name: 'Folder rules' })).toContainText('2')

  // Managed by the app: nothing scans it, so Scans is off.
  await dialog.getByRole('tab', { name: 'Storage' }).click()
  await dialog.getByText('Managed by the app').click()
  await expect(dialog.getByRole('tab', { name: 'Scans' })).toBeDisabled()
  await dialog.getByText('Managed by the app').click()

  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  const body = saved[0] as { description: string; scan: { exclude: string[] }; rules: { path: string; fileType: string }[] }
  expect(body.description).toBe('Orders older than a year')
  expect(body.scan.exclude).toEqual(['*.bak', 'node_modules'])
  expect(body.rules.map(r => r.path)).toEqual(['/Invoices', '/Contracts'])
})

test('On a short window the dialog stays inside it: the tab scrolls between the tabs and the buttons', async ({ page }) => {
  await serve(page)
  await page.setViewportSize({ width: 1280, height: 500 })
  await page.goto('/projects/p1/storages')
  await page.getByRole('button', { name: 'Edit FileShare-SMB' }).click()

  const dialog = page.getByRole('dialog', { name: 'Edit FileShare-SMB' })
  await dialog.getByRole('tab', { name: 'Scans' }).click()
  const box = (await dialog.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(0)
  expect(box.y + box.height).toBeLessThanOrEqual(500)
  // The buttons and the tabs are on screen; the content between them scrolls to its last switch.
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeInViewport()
  await expect(dialog.getByRole('tab', { name: 'Scans' })).toBeInViewport()
  const scroller = dialog.locator('.overflow-y-auto').first()
  expect(await scroller.evaluate(e => e.scrollHeight > e.clientHeight)).toBe(true)
  await dialog.getByText('Leave out temporary files').scrollIntoViewIfNeeded()
  await expect(dialog.getByText('Leave out temporary files')).toBeInViewport()
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeInViewport()
})
