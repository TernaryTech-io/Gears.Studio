import { expect, test, type Page, type Route } from '@playwright/test'

// External Data Sources: the data sources are listed in the section's panel, and the one chosen
// shows its properties in tabs: a file's File (its details, replacing it) and Data, a database's
// Connection (shown on asking, its password hidden) and Tables (read into models). The address keeps
// the data source and the tab. A small fake Gears server answers here.

const at = '2026-12-15T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const text = (name: string, more = {}) => ({ name, type: 'String', nullable: true, required: false, maxLength: 255, ...more })
const csv = {
  rowsToSkip: 0, separator: ';', trimData: false, headerMode: 'HeaderPresent', validateColumnCount: false, returnEmptyForMissingColumn: false, aliases: [],
  allowNewLineInEnclosedFieldValues: false, allowBackSlashToEscapeQuote: false, allowSingleQuoteToEncloseFieldValues: false, allowEnclosedFieldValues: true, autoRenameHeaders: true, newLine: ''
}
const customers = { name: 'Customer List', originalName: 'Customer List', description: 'Exported from the CRM each week.', kind: 'Csv', csv, fileName: 'customers.csv', columns: ['Name', 'Email'] }
const crm = {
  name: 'CRM', originalName: 'CRM', description: null, kind: 'Database', csv: null, fileName: null, columns: [],
  database: { provider: 'PgSql', readOnly: true, secret: 'Crm.ConnectionString' }
}
const models = [
  { name: 'Customer', originalName: 'Customer', source: 'Customer List', properties: [text('Name', { column: 0 }), text('Email', { column: 1 })], relations: [] },
  { name: 'Account', originalName: 'Account', source: 'CRM', schema: 'public', storedName: 'accounts', properties: [text('Title')], relations: [] }
]
const load = {
  source: 'Customer List', model: 'Customer', sheet: null, fileName: 'customers.csv', fileUploadedAt: at, fileChanged: false, take: 1000, rows: 2, complete: true, milliseconds: 5,
  bytes: 2048, loadedAt: at, csv, xlsx: null, properties: models[0]!.properties.map((p, i) => ({ name: p.name, type: 'String', column: i, required: false })), problemCount: 0, problems: []
}

interface Asked { uploads: string[]; reveals: number; picked: unknown[]; tables: number }
async function serve(page: Page, { dataSources = [customers, crm] as unknown[], role = 'Owner', secretSet = true } = {}) {
  const asked: Asked = { uploads: [], reveals: 0, picked: [], tables: 0 }
  let file: Record<string, unknown> | null = { source: 'Customer List', fileName: 'customers.csv', size: 2048, uploadedAt: at, id: 'f1' }
  let loads: unknown[] = []
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const method = request.method()
    const env = '/api/projects/p1/environments/development'
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: role === 'Owner', disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1') return json(route, { id: 'p1', name: 'Project Tracker', slug: 'project-tracker', description: null, rootNamespace: 'ProjectTracker', provider: 'Sqlite', role, created: at })
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/projects/p1/app-builder') return json(route, { hasApplication: false })
    if (path === '/api/projects/p1/ai/builds/latest') return route.fulfill({ status: 204 })
    if (path === '/api/projects/p1/model') return json(route, {
      document: { interface: 'IProjectTracker', baseCommit: 'abc', models: dataSources.length ? models : [], datasets: [], dataSources },
      provider: 'Sqlite', navigations: true, references: true, migrations: true, canEdit: true, build: null
    })
    if (path === `${env}/vault`) return json(route, { available: true, message: null, secrets: [{ name: 'Crm.ConnectionString', description: null, hasValue: secretSet, updatedAt: at, updatedBy: null, shape: null }] })
    if (path === `${env}/vault/Crm.ConnectionString/value`) {
      asked.reveals++
      return json(route, { name: 'Crm.ConnectionString', value: 'Host=crm.example.com;Database=crm;Username=reader;Password=s3cret' })
    }
    if (path === `${env}/data-sources/test-connection`) return json(route, { database: 'crm', serverVersion: '17.2', milliseconds: 12 })
    if (path === `${env}/data-sources/schema`) {
      asked.tables++
      return json(route, [
        { schema: 'public', name: 'accounts', view: false, columns: 1, keyed: true, comment: null },
        ...Array.from({ length: 40 }, (_, i) => ({ schema: 'public', name: `table_${i + 1}`, view: false, columns: 3, keyed: true, comment: null }))
      ])
    }
    if (path === `${env}/data-sources/schema/models`) {
      asked.picked.push(request.postDataJSON().tables)
      return json(route, { models: [{ name: 'Table40', originalName: null, schema: 'public', storedName: 'table_40', properties: [text('Title')], relations: [] }], warnings: [] })
    }
    if (path === `${env}/data-source-files`) return json(route, file ? [file] : [])
    if (path === `${env}/data-source-files/Customer%20List` && method === 'PUT') {
      asked.uploads.push(url.searchParams.get('fileName')!)
      file = { source: 'Customer List', fileName: url.searchParams.get('fileName'), size: 4096, uploadedAt: at, id: 'f2' }
      return json(route, { file, run: null })
    }
    if (path === `${env}/data-source-loads` && method === 'POST') { loads = [load]; return json(route, loads) }
    if (path === `${env}/data-source-loads`) return json(route, loads)
    if (path.endsWith('/rows')) return json(route, { columns: ['Name', 'Email'], rows: [['Ann', 'ann@example.com'], ['Bo', 'bo@example.com']], total: 2 })
    return json(route, method === 'GET' ? [] : {})
  })
  await page.setViewportSize({ width: 1440, height: 900 })
  page.setDefaultTimeout(15_000)
  return asked
}
const panel = (page: Page) => page.getByRole('complementary', { name: 'Data Sources', exact: true })
const chosen = (page: Page) => panel(page).locator('[aria-current=true]')

test('A CSV has its file, to replace, and its data', async ({ page }) => {
  const asked = await serve(page)
  await page.goto('/projects/p1/sources')

  // Both are listed, the first chosen.
  await expect(panel(page).locator('[data-slot=panel-list-item]')).toHaveText([/Customer List\s*CSV/, /CRM\s*PostgreSQL/])
  await expect(chosen(page)).toContainText('Customer List')
  await expect(page.getByText('Exported from the CRM each week.')).toBeVisible()
  await expect(page.getByRole('tab')).toHaveText(['File', 'Data'])
  await expect(page.getByText('2.0 KB')).toBeVisible()
  await expect(page.getByText('Semicolon ( ; )')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('file.png') })

  // Replaced: the new file's details show.
  const choosing = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Replace file' }).click()
  await (await choosing).setFiles({ name: 'customers-2.csv', mimeType: 'text/csv', buffer: Buffer.from('Name;Email\nAnn;ann@example.com\n') })
  await expect(page.getByRole('definition').filter({ hasText: 'customers-2.csv' })).toBeVisible()
  await expect(page.getByText('4.0 KB')).toBeVisible()
  expect(asked.uploads).toEqual(['customers-2.csv'])

  // Its data, and the address keeps the tab.
  await page.getByRole('tab', { name: 'Data' }).click()
  await expect(page).toHaveURL(/tab=data/)
  await page.getByRole('button', { name: 'Load', exact: true }).click()
  await expect(page.getByRole('cell', { name: 'ann@example.com' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('data.png') })
  await page.reload()
  await expect(page.getByRole('tab', { name: 'Data' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('cell', { name: 'ann@example.com' })).toBeVisible()
})

test('A database has its connection, its password hidden, and its tables, read into models', async ({ page }) => {
  const asked = await serve(page)
  await page.goto('/projects/p1/sources')
  await panel(page).getByRole('button', { name: /CRM/ }).click()
  await expect(page).toHaveURL(/source=CRM/)
  await expect(page.getByRole('tab')).toHaveText([/^Connection\s*$/, /^Tables\s*1$/])

  // Nothing is read from the Vault until it's asked for.
  await expect(page.getByText('Crm.ConnectionString')).toBeVisible()
  expect(asked.reveals).toBe(0)
  await page.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(page.getByTestId('connection-shown')).toHaveText('Host=crm.example.com;Database=crm;Username=reader;Password=****')
  await page.getByRole('button', { name: 'Test connection' }).click()
  await expect(page.getByText('Connected to crm in 12 ms.')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('connection.png') })
  await page.getByRole('button', { name: 'Change connection' }).click()
  await expect(page.getByRole('dialog', { name: 'CRM\'s connection' })).toBeVisible()
  await page.keyboard.press('Escape')

  // The tables: one is a model already; another is picked, and what reads it stays in view.
  await page.getByRole('tab', { name: /Tables/ }).click()
  await expect(page.getByRole('link', { name: 'Account', exact: true })).toHaveAttribute('href', '/projects/p1/model?source=CRM&model=Account')
  await expect(page.getByRole('link', { name: 'Open Models' })).toHaveAttribute('href', '/projects/p1/model?source=CRM')
  await page.getByText('public.table_40').scrollIntoViewIfNeeded()
  await expect(page.getByRole('button', { name: 'Read into models' })).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: test.info().outputPath('tables-scrolled.png') })
  await page.getByRole('textbox', { name: 'Search tables' }).fill('table_40')
  await page.getByText('public.table_40').click()
  await page.getByRole('button', { name: 'Read 1 into models' }).click()
  await expect(page.getByText('Added Table40 to the Models draft.')).toBeVisible()
  expect(asked.picked).toEqual([[{ schema: 'public', name: 'table_40' }]])
  // Adding them says so and marks them, without reading the database again.
  await expect(page.getByRole('link', { name: 'Table40', exact: true })).toBeVisible()
  await expect(page.getByRole('tab', { name: /Tables/ })).toContainText('2')
  expect(asked.tables).toBe(1)
  await page.screenshot({ path: test.info().outputPath('tables.png') })
})

test('Without a connection in the environment, Tables leads to it', async ({ page }) => {
  const asked = await serve(page, { secretSet: false })
  await page.goto('/projects/p1/sources?source=CRM&tab=tables')
  await expect(page.getByText('No connection in Development yet')).toBeVisible()
  expect(asked.tables).toBe(0)
  await page.getByRole('button', { name: 'Go to Connection' }).click()
  await expect(page.getByText('Development has no connection string yet.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Test connection' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Set connection' })).toBeEnabled()
})

test('A viewer sees the file and the connection, and changes nothing', async ({ page }) => {
  await serve(page, { role: 'Viewer' })
  await page.goto('/projects/p1/sources')
  await expect(page.getByRole('tab')).toHaveText(['File'])
  await expect(page.getByRole('button', { name: 'Replace file' })).toHaveCount(0)
  await expect(panel(page).getByRole('button', { name: 'New data source' })).toBeDisabled()
  await panel(page).getByRole('button', { name: /CRM/ }).click()
  await expect(page.getByRole('tab')).toHaveText(['Connection'])
  await expect(page.getByRole('button', { name: 'Show', exact: true })).toHaveCount(0)
})

test('Removing the chosen one leaves the next; with none, the page says what they are', async ({ page }) => {
  await serve(page, { dataSources: [customers] })
  await page.goto('/projects/p1/sources')
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.getByText('No data sources yet', { exact: true })).toBeVisible()
  await expect(page.locator('[data-slot=page-footer]')).toContainText('Model draft · not saved')
  await page.screenshot({ path: test.info().outputPath('empty.png') })
  await panel(page).getByRole('button', { name: 'New data source' }).click()
  await expect(page.getByText('Where the data comes from.', { exact: true })).toBeVisible()
})
