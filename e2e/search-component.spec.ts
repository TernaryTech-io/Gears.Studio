import { readFileSync } from 'node:fs'
import { expect, test, type Page, type Route } from '@playwright/test'

// The Search component (Search-Plan SR2) in an app, over a fake server: criteria on Invoice's
// fields, run with Search; its results below it (a result's Select goes to its page), or a table's,
// whose page data then carries the criteria (Set criteria with {{ finder.filter }}).

const at = '2026-12-23T10:00:00Z'
const catalog = readFileSync(new URL('../src/kitchen-sink/catalog.json', import.meta.url), 'utf8')
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
const ordered = ['Equals', 'NotEquals', 'GreaterThan', 'GreaterThanOrEqual', 'LessThan', 'LessThanOrEqual', 'IsEmpty', 'IsNotEmpty']
const schema = {
  models: [{
    name: 'Invoice', label: 'Invoice', kind: 'Records', source: null, titleField: 'Number',
    fields: [
      { name: 'Number', label: 'Number', type: 'Text', operators: ['Equals', 'Contains'] },
      { name: 'Vendor', label: 'Vendor', type: 'Text', operators: ['Equals', 'Contains'] },
      { name: 'InvoiceDate', label: 'Invoice Date', type: 'Date', operators: ordered }
    ]
  }]
}
const invoices = [
  { id: 'i1', Number: 'INV-1', Vendor: 'Acme Corp', InvoiceDate: '2026-02-15' },
  { id: 'i2', Number: 'INV-2', Vendor: 'Bold Ltd', InvoiceDate: '2026-03-01' }
]

const finder = {
  name: 'Find',
  data: [],
  components: [{
    id: 's', type: 'search', name: 'finder', layout: { x: 0, y: 0, w: 12, h: 30 }, props: { model: 'Invoice', title: 'Find an invoice' },
    events: [{ id: 'h', event: 'select', action: 'goTo', params: { page: 'Invoice', values: { id: '{{ finder.selectedResult.id }}' } } }]
  }]
}
const invoice = { name: 'Invoice', params: [{ name: 'id', type: 'text' }], props: { title: 'Invoice {{ page.params.id }}' }, data: [], components: [] }
const driven = {
  name: 'Ledger',
  data: [{ id: 'd-invoices', name: 'invoices', source: null, model: 'Invoice', query: null, filters: [] }],
  components: [
    {
      id: 's2', type: 'search', name: 'filterer', layout: { x: 0, y: 0, w: 12, h: 12 }, props: { model: 'Invoice', showResults: false, anyText: false },
      events: [{ id: 'h2', event: 'search', action: 'controlComponent', target: 'invoiceTable', method: 'setCriteria', params: { criteria: '{{ filterer.filter }}' } }]
    },
    { id: 't', type: 'table', name: 'invoiceTable', layout: { x: 0, y: 12, w: 12, h: 30 }, props: { data: { item: 'invoices', pageSize: 25 } } }
  ]
}

async function serve(page: Page, sent: { searches: unknown[]; reads: unknown[] }) {
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1') return json(route, { id: 'p1', name: 'Shop', slug: 'shop', description: null, rootNamespace: 'Shop', provider: 'Sqlite', role: 'Owner', created: at })
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/page-builder/components') return route.fulfill({ status: 200, contentType: 'application/json', body: catalog })
    if (path === '/api/projects/p1/environments/development/runtime')
      return json(route, {
        environment: 'development', commit: 'abc', role: 'Owner', models: [], pages: [finder, invoice, driven], modules: [], groups: [], footer: null, files: null, resultLimit: 2000,
        app: { kind: 'development', status: 'Running', commit: 'abc', started: at, message: null, wanted: true, address: 'http://localhost', stub: 'shop' },
        builder: { commit: 'abc', hasApplication: true, theme: {}, logo: false, frameDomains: null, navigation: { menu: [{ name: 'Find', children: [] }, { name: 'Ledger', children: [] }], hidden: ['Invoice'], access: {}, files: null } }
      })
    if (path === '/api/projects/p1/environments/development/search/schema') return json(route, schema)
    if (path === '/api/projects/p1/environments/development/search') {
      const body = request.postDataJSON() as { targets: { filter: { children: { field: string; value: string }[] } | null }[] }
      sent.searches.push(body)
      const vendor = body.targets[0]!.filter?.children.find(c => c.field === 'Vendor')?.value.toLowerCase() ?? ''
      const hits = invoices.filter(i => i.Vendor.toLowerCase().includes(vendor)).map(i => ({ id: i.id, title: i.Number, values: i }))
      return json(route, {
        provider: 'Database', capabilities: { relevance: false, fuzzy: false, facetCounts: false, highlights: false, contents: false },
        groups: [{ model: 'Invoice', kind: 'Records', source: null, titleField: 'Number', total: hits.length, truncated: false, hits }]
      })
    }
    if (path === '/api/projects/p1/environments/development/page-data') {
      sent.reads.push(request.postDataJSON())
      return json(route, { columns: [{ name: 'Id', type: 'Text' }, { name: 'Number', type: 'Text' }], rows: invoices.map(i => [i.id, i.Number]), total: 2 })
    }
    return json(route, [])
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  page.setDefaultTimeout(15_000)
}

test('a Search finds invoices by its criteria, and a result opens its page', async ({ page }) => {
  const sent = { searches: [] as unknown[], reads: [] as unknown[] }
  await serve(page, sent)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.goto('/projects/p1/app/development/Find')

  await expect(page.getByText('Find an invoice')).toBeVisible()
  const form = page.locator('[data-slot=search-form]')
  await form.getByRole('button', { name: 'Add criterion' }).click()
  await form.getByRole('button', { name: 'Field' }).click()
  await page.getByRole('option', { name: 'Vendor', exact: true }).click()
  await form.getByLabel('Value').fill('acme')
  await form.getByRole('button', { name: 'Search', exact: true }).click()

  const results = page.locator('[data-slot=search-results]')
  await expect(results.getByRole('button', { name: /INV-1/ })).toBeVisible()
  await expect(results.getByRole('button', { name: /INV-2/ })).toHaveCount(0)
  expect(sent.searches[0]).toEqual({
    text: null,
    targets: [{ model: 'Invoice', filter: { logic: 'And', children: [{ kind: 'condition', field: 'Vendor', operator: 'Contains', value: 'acme', values: null }] }, linked: null, sort: null }],
    skip: 0, take: 25
  })

  await results.getByRole('button', { name: /INV-1/ }).click()
  await expect(page).toHaveURL(/\/Invoice\?id=i1$/)
  expect(errors).toEqual([])
})

test('a Search without its own results gives a table its criteria', async ({ page }) => {
  const sent = { searches: [] as unknown[], reads: [] as unknown[] }
  await serve(page, sent)
  await page.goto('/projects/p1/app/development/Ledger')
  await expect(page.getByRole('cell', { name: 'INV-2' })).toBeVisible()
  const form = page.locator('[data-slot=search-form]')
  await expect(form.getByLabel('Any text')).toHaveCount(0)

  await form.getByRole('button', { name: 'Add criterion' }).click()
  await form.getByRole('button', { name: 'Field' }).click()
  await page.getByRole('option', { name: 'Invoice Date', exact: true }).click()
  await form.getByRole('combobox', { name: 'Comparison' }).click()
  await page.getByRole('option', { name: 'after', exact: true }).click()
  await form.getByLabel('Value').fill('2026-02-20')
  await form.getByRole('button', { name: 'Search', exact: true }).click()

  await expect(page.locator('[data-slot=search-results]')).toHaveCount(0)
  // The table reads again with the criteria beside its own.
  await expect.poll(() => JSON.stringify(sent.reads.at(-1))).toContain('"field":"InvoiceDate","operator":"GreaterThan","value":"2026-02-20"')
})
