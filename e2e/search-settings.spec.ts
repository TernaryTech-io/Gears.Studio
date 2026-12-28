import { expect, test, type Page, type Route } from '@playwright/test'
import { choose } from './select'

// The Model Builder's search settings and access (Search-Plan SR2), over a fake server: a model's
// Search dialog keeps only what differs from the defaults (.gears/search.json); its Access dialog
// grants Search beside Read (off only where it's turned off) and to a role as well as a group.

const at = '2026-12-23T10:00:00Z'
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
const property = (name: string, type: string) => ({ name, originalName: name, type, nullable: false, required: true, description: null, storedName: null })
const invoice = {
  name: 'Invoice', originalName: 'Invoice', description: null, storedName: null, relations: [],
  properties: [property('Number', 'String'), property('Vendor', 'String'), property('Amount', 'Decimal')]
}

async function serve(page: Page, saved: { search: unknown[]; access: unknown[] }) {
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const method = request.method()
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1') return json(route, { id: 'p1', name: 'Shop', slug: 'shop', description: null, rootNamespace: 'Shop', provider: 'Sqlite', role: 'Owner', created: at })
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/projects/p1/model')
      return json(route, {
        document: { baseCommit: 'abc', interface: 'IShop', models: [invoice], datasets: [], dataSources: [] }, provider: 'Sqlite', navigations: true, references: true,
        migrations: true, canEdit: true, build: { builtCommit: 'abc', saves: 0, since: null, changes: [], needsConfirmation: false }
      })
    if (path === '/api/projects/p1/environments/development/storages') return json(route, { storages: [] })
    if (path === '/api/projects/p1/file-categories') return json(route, { commit: 'abc', categories: [] })
    if (path === '/api/projects/p1/environments/development/groups') return json(route, [{ name: 'Finance', mapped: false, groups: [], members: [], used: false }])
    if (path === '/api/projects/p1/search-settings') {
      const settings = method === 'PUT' ? (saved.search.push(request.postDataJSON()), request.postDataJSON()) : { models: {} }
      return json(route, { commit: 'abc', settings, models: [{ name: 'Invoice', source: null, textFields: ['Number', 'Vendor'], fields: ['Number', 'Vendor', 'Amount'], defaultTitle: 'Number' }] })
    }
    if (path === '/api/projects/p1/model-access') {
      const access = method === 'PUT' ? (saved.access.push(request.postDataJSON()), request.postDataJSON()) : { models: {}, roles: null }
      return json(route, { commit: 'abc', access, models: ['Invoice'] })
    }
    return json(route, [])
  })
  await page.setViewportSize({ width: 1400, height: 900 })
  page.setDefaultTimeout(15_000)
}

test('a model\'s Search keeps what differs from the defaults, and its Access grants Search and roles', async ({ page }) => {
  const saved = { search: [] as unknown[], access: [] as unknown[] }
  await serve(page, saved)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('/projects/p1/model')

  // Search: the text in Vendor only, titled by Vendor.
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  const search = page.getByRole('dialog', { name: 'How Invoice is searched' })
  await expect(search.getByRole('switch', { name: 'Found by search' })).toBeChecked()
  await search.getByRole('checkbox', { name: 'Every text field' }).click()
  await search.getByRole('checkbox', { name: 'Number' }).click()
  await choose(search.getByRole('combobox'), 'Vendor')
  await search.getByRole('button', { name: 'Save' }).click()
  await expect(search).toHaveCount(0)
  expect(saved.search).toEqual([{ models: { Invoice: { searchable: null, fields: ['Vendor'], facets: null, title: 'Vendor' } } }])

  // Access: Finance reads without searching; every Viewer reads and searches.
  await page.getByRole('button', { name: 'Access', exact: true }).click()
  const access = page.getByRole('dialog', { name: 'Who can use Invoice' })
  await choose(access.getByRole('combobox', { name: 'Add a role' }), 'Every Viewer')
  await access.getByRole('button', { name: 'Add a group' }).click()
  await page.getByRole('option', { name: 'Finance', exact: true }).click()
  const finance = access.locator('div.border', { hasText: 'Finance' })
  await expect(finance.getByRole('checkbox', { name: 'Search' })).toBeChecked()
  await finance.getByRole('checkbox', { name: 'Search' }).click()
  await finance.getByRole('checkbox', { name: 'Read' }).click()
  await expect(finance.getByRole('checkbox', { name: 'Search' })).toBeDisabled()
  await finance.getByRole('checkbox', { name: 'Read' }).click()
  await expect(finance.getByRole('checkbox', { name: 'Search' })).not.toBeChecked()
  await access.getByRole('button', { name: 'Save' }).click()
  await expect(access).toHaveCount(0)
  expect(saved.access).toEqual([{
    models: { Invoice: { Finance: { create: false, read: true, update: false, delete: false, search: false } } },
    roles: { Invoice: { Viewer: { create: false, read: true, update: false, delete: false, search: null } } }
  }])
  expect(errors).toEqual([])
})
