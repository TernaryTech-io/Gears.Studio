import { expect, test, type Page, type Route } from '@playwright/test'

// An External Database's connection, in the Data Sources wizard: Details fills the database's own
// fields and builds the connection string (Test sends it), Connection string shows it to change
// as it is, and a string pasted there is read back into the fields. A small fake Gears server
// answers here.

const at = '2026-12-15T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const project = { id: 'p1', name: 'Project Tracker', slug: 'project-tracker', description: null, rootNamespace: 'ProjectTracker', provider: 'Sqlite', role: 'Owner', created: at }

async function serve(page: Page, tested: string[]) {
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1') return json(route, project)
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/projects/p1/app-builder') return json(route, { hasApplication: true })
    if (path === '/api/projects/p1/environments/development/vault') return json(route, { available: true, message: null, secrets: [] })
    if (path === '/api/projects/p1/environments/development/data-sources/test-connection') {
      tested.push(route.request().postDataJSON().connectionString)
      return json(route, { database: 'crm', serverVersion: '17.2', milliseconds: 12 })
    }
    return json(route, route.request().method() === 'GET' ? [] : {})
  })
  await page.setViewportSize({ width: 1280, height: 1000 })
  page.setDefaultTimeout(15_000)
}

test('An External Database\'s connection is filled in as details, and a pasted string is read back into them', async ({ page }) => {
  const tested: string[] = []
  await serve(page, tested)
  await page.goto('/projects/p1/sources?new=1')
  await page.getByText('External Database', { exact: true }).click()
  await page.getByText('PostgreSQL', { exact: true }).click()
  await page.getByRole('button', { name: 'Next', exact: true }).click()

  // Details: nothing to test until the required fields are in.
  const testButton = page.getByRole('button', { name: 'Test connection' })
  await expect(testButton).toBeDisabled()
  await page.getByLabel('Host').fill('crm.example.com')
  await page.getByLabel('Port').fill('5433')
  await expect(page.getByText('Connection string: fill in the required fields')).toBeVisible()
  await page.getByRole('textbox', { name: 'Database', exact: true }).fill('crm')
  await page.getByLabel('Username').fill('gears_reader')
  await page.getByLabel('Password').fill('s3cret;x')
  // The password is hidden in the string shown, but sent whole.
  await expect(page.locator('.connection-string')).toHaveText('Host=crm.example.com;Port=5433;Database=crm;Username=gears_reader;Password=****')
  await testButton.click()
  await expect(page.getByText('Connected to crm in 12 ms.')).toBeVisible()
  expect(tested).toEqual(['Host=crm.example.com;Port=5433;Database=crm;Username=gears_reader;Password="s3cret;x"'])
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeEnabled()

  // Connection string: the one the details make, to change as it is; and back to the details.
  await page.getByRole('button', { name: 'Connection string', exact: true }).click()
  const pasted = page.getByLabel('Connection string')
  await expect(pasted).toHaveValue('Host=crm.example.com;Port=5433;Database=crm;Username=gears_reader;Password="s3cret;x"')
  await pasted.fill('Host=db.internal;Database=sales;Username=pat;SSL Mode=Require;Timeout=30')
  await page.getByRole('button', { name: 'Details', exact: true }).click()
  await expect(page.getByLabel('Host')).toHaveValue('db.internal')
  await expect(page.getByRole('textbox', { name: 'Database', exact: true })).toHaveValue('sales')
  await expect(page.getByLabel('Other options')).toHaveValue('Timeout=30')
  await expect(page.locator('.connection-string')).toHaveText('Host=db.internal;Database=sales;Username=pat;SSL Mode=Require;Timeout=30')
})

test('Snowflake and Azure Cosmos DB have their own details', async ({ page }) => {
  const tested: string[] = []
  await serve(page, tested)
  await page.goto('/projects/p1/sources?new=1')
  await page.getByText('External Database', { exact: true }).click()
  await page.getByText('Snowflake', { exact: true }).click()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await page.getByRole('textbox', { name: 'Account', exact: true }).fill('myorg-crm')
  await page.getByRole('textbox', { name: 'User', exact: true }).fill('GEARS_READER')
  await page.getByLabel('Password').fill('pw')
  await page.getByRole('textbox', { name: 'Database', exact: true }).fill('CRM')
  await page.getByLabel('Warehouse').fill('REPORTING')
  await page.getByRole('button', { name: 'Test connection' }).click()
  await expect.poll(() => tested).toEqual(['account=myorg-crm;user=GEARS_READER;password=pw;db=CRM;warehouse=REPORTING'])

  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByText('Azure Cosmos DB', { exact: true }).click()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  // A new database's form starts empty.
  await expect(page.getByLabel('Account endpoint')).toHaveValue('')
  await page.getByLabel('Account endpoint').fill('https://crm.documents.azure.com:443/')
  await page.getByLabel('Account key').fill('abc==')
  await page.getByRole('textbox', { name: 'Database', exact: true }).fill('crm')
  await expect(page.locator('.connection-string')).toHaveText('AccountEndpoint=https://crm.documents.azure.com:443/;AccountKey=****;Database=crm')
})

test('The wizard has New project\'s size and place, on each step, and Cancel goes back to the list', async ({ page }) => {
  await serve(page, [])
  await page.setViewportSize({ width: 1700, height: 1000 })
  // The steps' card: where it starts across the page, and how wide it is (its height on the page follows the description's).
  const card = async () => {
    const box = (await page.locator('[data-slot=card]').first().boundingBox())!
    return [box.x, box.width].map(Math.round)
  }
  await page.goto('/projects/new')
  await expect(page.getByRole('heading', { name: 'New project', level: 1 })).toBeVisible()
  const newProject = await card()

  await page.goto('/projects/p1/sources')
  await page.getByRole('button', { name: 'New data source' }).first().click()
  await expect(page.getByText('Where the data comes from.', { exact: true })).toBeVisible()
  expect(await card()).toEqual(newProject)
  await page.screenshot({ path: test.info().outputPath('kind.png') })
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'CSV options' })).toBeVisible()
  expect(await card()).toEqual(newProject)
  await page.screenshot({ path: test.info().outputPath('options.png'), fullPage: true })

  await page.getByRole('button', { name: 'Back' }).click()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page).toHaveURL(/\/sources$/)
  await expect(page.getByRole('complementary', { name: 'Data Sources', exact: true })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('list.png') })
})

const sheets = {
  kind: 'GoogleSheets', name: 'Google Sheets', description: 'A spreadsheet: each of its sheets is a table.', provider: 'Api', credentials: 'google-service-account,google-sign-in',
  connector: 'Google Drive', api: true, settings: [
    { name: 'spreadsheet', type: 'text', label: 'Spreadsheet', description: null, required: true, picks: 'option', source: 'google-drive.spreadsheets' },
    { name: 'headerRow', type: 'number', label: 'Header row', description: null, required: false, default: 1 }
  ]
}
const excel = {
  kind: 'Excel', name: 'Excel', description: 'A workbook in OneDrive or SharePoint.', provider: 'Api', credentials: 'microsoft-365-sign-in', connector: 'OneDrive and SharePoint', api: true, settings: [
    { name: 'where', type: 'choice', label: 'Where', description: null, required: false, options: ['oneDrive', 'sharePoint'], default: 'oneDrive' },
    { name: 'site', type: 'text', label: 'Site', description: null, required: true, picks: 'option', source: 'microsoft-365.sites', when: { setting: 'where', values: ['sharePoint'] } },
    { name: 'workbook', type: 'text', label: 'Workbook', description: null, required: true, picks: 'option', source: 'microsoft-365.workbooks' }
  ]
}

/** The fake server's answers for API Data Sources, over `serve`'s: these come first. */
async function serveApis(page: Page, databases: unknown[]) {
  const asked = { options: [] as { source: string; settings: Record<string, unknown>; filter: string | null }[], tested: [] as Record<string, unknown>[], saved: [] as unknown[] }
  const env = '/api/projects/p1/environments/development'
  await page.route(url => url.pathname.startsWith(env) || url.pathname === '/api/projects/p1/model', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/projects/p1/model') return json(route, {
      document: { interface: 'IProjectTracker', baseCommit: 'abc', models: [], datasets: [], dataSources: [] },
      provider: 'Sqlite', navigations: true, references: true, migrations: true, canEdit: true, build: null
    })
    if (path === `${env}/connectors`) return json(route, { shapes: [], storages: [], connectors: databases.length
      ? [{ key: 'google-drive', name: 'Google Drive', description: null, icon: null, docsUrl: null, version: '1', assembly: 'x', credentials: [], storages: [], options: [], nodeTypes: [], shipped: false, databases }] : [] })
    if (path === `${env}/vault`) return json(route, { available: true, message: null, secrets: [
      { name: 'Google', description: null, hasValue: true, updatedAt: at, updatedBy: null, shape: 'google-service-account' },
      { name: 'Microsoft', description: null, hasValue: true, updatedAt: at, updatedBy: null, shape: 'microsoft-365-sign-in' },
      ...(asked.saved.length ? [{ name: 'SalesLeads.Connection', description: null, hasValue: true, updatedAt: at, updatedBy: null, shape: null }] : [])] })
    if (path.startsWith(`${env}/connectors/options/`)) {
      const { settings, filter } = request.postDataJSON()
      const source = path.split('/').at(-1)!
      asked.options.push({ source, settings, filter })
      const all = source.endsWith('sites') ? ['Sales'] : ['Leads', 'Budget']
      return json(route, { items: all.map(label => ({ value: label.toLowerCase(), label, description: null })), cursor: null })
    }
    if (path === `${env}/data-sources/test-connection`) {
      asked.tested.push(request.postDataJSON())
      return json(route, { database: null, serverVersion: '2 tables', milliseconds: 12 })
    }
    if (path.startsWith(`${env}/data-sources/connection/`)) {
      asked.saved.push({ path: path.split('/').at(-1), ...request.postDataJSON() })
      return json(route, { secret: 'SalesLeads.Connection', connector: 'GoogleSheets', settings: {} })
    }
    if (path === `${env}/data-sources/schema`) return json(route, [
      { schema: null, name: 'Leads', view: false, columns: 4, keyed: true, comment: null }, { schema: null, name: 'Notes', view: false, columns: 1, keyed: true, comment: null }])
    return route.fallback()
  })
  return asked
}
const choose = async (page: Page, label: string, option: string) => {
  // A connector's picker can be searched, so its list opens from a button.
  await page.getByRole('combobox', { name: label, exact: true }).or(page.getByRole('button', { name: label, exact: true })).click()
  await page.getByRole('option', { name: option }).click()
}

test('A Google spreadsheet is an API Data Source: its credential, spreadsheet and access, then its sheets to pick', async ({ page }) => {
  await serve(page, [])
  const asked = await serveApis(page, [sheets])
  await page.goto('/projects/p1/sources?new=1')
  await page.getByText('API Data Source', { exact: true }).click()
  await page.getByText('Google Sheets', { exact: true }).click()
  await page.getByRole('button', { name: 'Next', exact: true }).click()

  await expect(page.getByRole('button', { name: 'Test', exact: true })).toBeDisabled()
  await choose(page, 'Credential', 'Google')
  await choose(page, 'Spreadsheet', 'Leads')
  await expect(page.getByLabel('Header row')).toHaveValue('1')
  await page.getByRole('button', { name: 'Test', exact: true }).click()
  await expect(page.getByText('Connected in 12 ms.')).toBeVisible()
  await expect(page.getByText('It has 2 tables.')).toBeVisible()
  expect(asked.tested[0]).toMatchObject({ provider: 'Api', connector: 'GoogleSheets', settings: { spreadsheet: 'leads', headerRow: 1 }, credential: 'Google' })
  await page.getByText('Read and write', { exact: true }).click()
  await page.getByRole('button', { name: 'Next', exact: true }).click()

  await page.getByRole('textbox', { name: 'Name' }).fill('Sales Leads')
  await expect(page.getByRole('textbox', { name: 'Vault secret' })).toHaveValue('SalesLeads.Connection')
  await page.getByRole('button', { name: 'Add the data source' }).click()

  // Its sheets, to pick from; and its access and connector, as saved.
  await expect(page.getByRole('tab', { name: 'Sheets' })).toBeVisible()
  await expect(page.getByText('Each sheet you pick becomes a model')).toBeVisible()
  await page.getByRole('checkbox', { name: 'Notes' }).click()
  await expect(page.getByRole('button', { name: 'Read 1 into models' })).toBeEnabled()
  expect(asked.saved).toMatchObject([{ path: 'SalesLeads.Connection', connector: 'GoogleSheets', settings: { spreadsheet: 'leads' } }])
  await page.getByRole('tab', { name: 'Connection' }).click()
  await expect(page.getByText('Read and write', { exact: true })).toBeVisible()
  await expect(page.getByText('Google Sheets', { exact: true }).first()).toBeVisible()
})

test('A workbook\'s site shows for SharePoint only, its choices follow it, and a value can be typed', async ({ page }) => {
  await serve(page, [])
  const asked = await serveApis(page, [excel])
  await page.goto('/projects/p1/sources?new=1')
  await page.getByText('API Data Source', { exact: true }).click()
  await page.getByText('Excel', { exact: true }).click()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Site', exact: true })).toHaveCount(0)
  await choose(page, 'Credential', 'Microsoft')
  await choose(page, 'Where', 'Share Point')
  await choose(page, 'Site', 'Sales')
  // The workbooks are read again, of that site.
  await expect.poll(() => asked.options.filter(o => o.source === 'microsoft-365.workbooks').at(-1)?.settings.site).toBe('sales')
  await page.getByRole('button', { name: 'Type Workbook' }).click()
  await page.getByRole('textbox', { name: 'Workbook', exact: true }).fill('https://example.sharepoint.com/book.xlsx')
  await page.getByRole('button', { name: 'Test', exact: true }).click()
  await expect(page.getByText('Connected in 12 ms.')).toBeVisible()
  expect(asked.tested[0]).toMatchObject({ connector: 'Excel', settings: { where: 'sharePoint', site: 'sales', workbook: 'https://example.sharepoint.com/book.xlsx' } })
})

test('An API whose connector the project doesn\'t have says how to get it', async ({ page }) => {
  await serve(page, [])
  await serveApis(page, [])
  await page.goto('/projects/p1/sources?new=1')
  await page.getByText('API Data Source', { exact: true }).click()
  await page.getByText('Supabase', { exact: true }).click()
  await expect(page.getByText('Supabase needs the Supabase connector.')).toBeVisible()
  await expect(page.getByText('Gears.Connectors.Supabase', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled()
})
