import { expect, test, type Page, type Route } from '@playwright/test'
import { choose, optionsOf } from './select'

// The Extract nodes: Extract Table reads one model of any kind of data source, in batches, all its
// rows or up to a number, or those a filter matches; Analyze's From takes {{ }}. They're for pipelines only, and Execute step
// still runs them. A small fake Gears server answers here.

const at = '2027-01-01T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const project = { id: 'p1', name: 'Shop', slug: 'shop', description: null, rootNamespace: 'Shop', provider: 'Sqlite', role: 'Owner', created: at }
const field = (name: string, label: string, extra: Record<string, unknown> = {}) => ({ name, type: 'text', label, description: null, required: false, ...extra })
const node = (k: string, name: string, kind: string, settings: unknown[], extra: Record<string, unknown> = {}) =>
  ({ key: k, name, category: kind === 'Trigger' ? 'Triggers' : 'Extract', description: null, gather: 'Item', changesShape: false, outputs: ['Success', 'Failure'], settings, assembly: null, kind, standard: true, usage: 'Any', workerOnly: false, ...extra })
const pipelineOnly = { usage: 'Pipeline' }
const nodeTypes = [
  node('ManualTrigger', 'Manual', 'Trigger', []),
  node('ExtractTable', 'Extract Table', 'Core', [
    field('source', 'Data source', { picks: 'dataSource', required: true }), field('model', 'Model', { picks: 'sourceModels', of: 'source', required: true }),
    field('file', 'File', { picks: 'file', of: 'source' }), { ...field('filter', 'Filter', { picks: 'filter', of: 'model' }), type: 'json' }, field('batchSize', 'Batch size', { type: 'number', default: 1000 }),
    field('readAllRows', 'Read all rows', { type: 'boolean', default: true }),
    field('maxRows', 'Max rows', { type: 'number', default: 1000, when: { setting: 'readAllRows', values: ['false'] } })
  ], { ...pipelineOnly, outputs: ['Success', 'Failure', 'Records'] }),
  node('Analyze', 'Analyze', 'Core', [field('target', 'Target', { picks: 'modelOrShape' }), field('from', 'From', { picks: 'template' })], pipelineOnly),
  node('DataSource', 'Data Source', 'Core', [field('source', 'Data source', { picks: 'dataSource', kinds: 'Csv,Xlsx' }), { ...field('models', 'Models', { picks: 'sourceModels', of: 'source' }), type: 'json' }],
    { ...pipelineOnly, outputsFrom: 'models', replacedBy: 'Extract Table' })
]
const retry = { attempts: 1, delaySeconds: 5, whenQuiet: false }
const step = (id: string, type: string, name: string, y: number, settings = {}) => ({ id, type, name, worker: 'default', settings, retry, position: { x: 320, y } })
const flow = {
  name: 'load', description: null, stages: [], connections: [],
  nodes: [step('read', 'ExtractTable', 'Read customers', 40), step('profile', 'Analyze', 'Profile it', 200, { from: 'body' }),
    step('old', 'DataSource', 'Old read', 360, { source: 'Branch Book', models: ['Branch', 'Note'] })]
}
const dataSources = [
  { name: 'Customer List', kind: 'Csv', fileName: 'customers.csv' }, { name: 'Branch Book', kind: 'Xlsx', fileName: 'branches.xlsx' },
  { name: 'CRM', kind: 'Database', database: { provider: 'Sqlite', secret: 'CRM.ConnectionString', readOnly: true } },
  { name: 'Lead Sheets', kind: 'Database', database: { provider: 'Api', connector: 'googleDrive', secret: 'Leads.Connection', readOnly: true } }
]

async function serve(page: Page) {
  const saved: { nodes: { id: string; settings: Record<string, unknown> }[] }[] = []
  const steps: { node: string }[] = []
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1') return json(route, project)
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/projects/p1/app-builder') return json(route, { hasApplication: true })
    if (path === '/api/projects/p1/page-builder/data') return json(route, { sources: [], queries: [] })
    if (path === '/api/projects/p1/model')
      return json(route, { document: { interface: 'IShop', dataSources, models: [
        { name: 'Customer', properties: [] }, { name: 'CustomerRow', source: 'Customer List', projectModel: 'Customer', properties: [] },
        { name: 'Branch', source: 'Branch Book', properties: [] }, { name: 'Note', source: 'Branch Book', properties: [] },
        { name: 'Contact', source: 'CRM', properties: [] }, { name: 'Deal', source: 'CRM', properties: [] }, { name: 'Lead', source: 'Lead Sheets', properties: [] }
      ] }, provider: 'Sqlite', canEdit: true, build: { builtCommit: 'abc', saves: 0, since: null, changes: [], needsConfirmation: false } })
    if (path === '/api/projects/p1/nodes') return json(route, { commit: 'abc', described: true, since: null, builtAt: null, nodeTypes, pipelines: [], unreadable: [], packages: [] })
    for (const folder of ['pipelines', 'workflows']) {
      if (path === `/api/projects/p1/${folder}`) return json(route, { commit: 'abc', pipelines: [{ name: 'load', description: null, nodes: 3, connections: 0, workers: [] }], unreadable: [] })
      if (path === `/api/projects/p1/${folder}/load` && request.method() === 'GET') return json(route, { commit: 'abc', pipeline: flow, issues: [] })
    }
    if (path === '/api/projects/p1/pipelines/load' && request.method() === 'PUT') {
      const body = request.postDataJSON() as { pipeline: (typeof saved)[number] }
      saved.push(body.pipeline)
      return json(route, { commit: 'def', pipeline: body.pipeline, issues: [] })
    }
    if (path === '/api/projects/p1/pipelines/step') {
      steps.push(request.postDataJSON() as { node: string })
      return json(route, { outcomes: [{ input: 0, outcome: 'Success', output: 'Success', message: null }],
        items: [{ input: 0, output: 'Records', state: { values: { Name: 'Ada' }, fields: {} }, source: null, emitted: true }], total: 1, writes: [], log: [], milliseconds: 3 })
    }
    if (path.endsWith('/check')) return json(route, [])
    if (path === '/api/projects/p1/converters') return json(route, { commit: 'abc', converters: [], uses: [] })
    if (path === '/api/projects/p1/query/schema') {
      const at = (name: string, type: string, operators: string[]) => ({ name, type, nullable: true, operators })
      const source = new URL(request.url()).searchParams.get('dataSource')
      return json(route, { provider: null, dialect: 'Memory', language: '', canWrite: false, canRaw: false, datasets: [], sources: [
        { name: source === 'CRM' ? 'Deal' : 'CustomerRow', relations: [], fields: [at('Name', 'Text', ['Equals', 'Contains', 'In']), at('Since', 'Date', ['Equals', 'GreaterThan', 'Between'])] }
      ] })
    }
    if (path === '/api/projects/p1/environments/development/storages') return json(route, { commit: 'abc', kinds: [], storages: [] })
    if (path.startsWith('/api/projects/p1/automation-groups/')) return json(route, { groups: [] })
    return json(route, request.method() === 'GET' ? [] : {})
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  page.setDefaultTimeout(10_000)
  return { saved, steps }
}
test.setTimeout(40_000)

async function open(page: Page, folder: 'pipelines' | 'workflows') {
  await page.goto(`/projects/p1/${folder}`, { timeout: 25_000 })
  await page.getByRole('button', { name: 'load', exact: true }).click()
}
async function openNode(page: Page, name: string) {
  await page.getByText(name, { exact: true }).first().dblclick()
  return page.getByRole('dialog')
}

test('Extract Table reads one model of any data source, in batches, all rows or some', async ({ page }) => {
  const { saved, steps } = await serve(page)
  await open(page, 'pipelines')
  const dialog = await openNode(page, 'Read customers')
  const source = dialog.getByRole('combobox', { name: 'Data source' })
  const model = dialog.getByRole('combobox', { name: 'Model', exact: true })
  const file = dialog.getByRole('combobox', { name: 'File', exact: true })
  await expect(dialog.getByText('Pick the data source first.')).toBeVisible()
  await expect(file).toHaveCount(0)
  // Files, databases and APIs alike.
  expect(await optionsOf(source)).toEqual(['None', 'Customer List', 'Branch Book', 'CRM', 'Lead Sheets'])

  // A source with one model has it picked; a file can be named.
  await choose(source, 'Customer List')
  await expect(model).toContainText('CustomerRow')
  await expect(dialog.getByTestId('stored-in')).toContainText('Its rows are stored in Customer first.')
  await expect(file).toBeVisible()

  // Another source's models take its place: one of them at a time, and no file for a database.
  await choose(source, 'CRM')
  await expect(model).toContainText('Pick a model')
  await expect(file).toHaveCount(0)
  expect(await optionsOf(model)).toEqual(['Pick a model', 'Contact', 'Deal'])
  await choose(model, 'Contact')
  await choose(model, 'Deal')
  await expect(model).toContainText('Deal')
  await expect(dialog.getByTestId('stored-in')).toContainText("Its rows aren't stored.")

  // Max rows shows while Read all rows is off.
  const all = dialog.getByRole('switch', { name: 'Read all rows' })
  await expect(dialog.getByText('Batch size', { exact: true })).toBeVisible()
  await expect(all).toBeChecked()
  await expect(dialog.getByText('Max rows', { exact: true })).toHaveCount(0)
  await all.click()
  await expect(all).not.toBeChecked()
  await expect(dialog.getByText('Max rows', { exact: true })).toBeVisible()
  await expect(all).toHaveAttribute('data-state', 'unchecked')
  await page.screenshot({ path: test.info().outputPath('extract-table.png'), animations: 'disabled' })

  // For pipelines only, and still run here.
  await dialog.getByRole('button', { name: 'Execute step' }).click()
  await expect.poll(() => steps.map(s => s.node)).toEqual(['read'])

  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => saved.length).toBe(1)
  expect(saved[0].nodes.find(n => n.id === 'read')!.settings).toEqual({ source: 'CRM', model: 'Deal', readAllRows: false })
})

test('Extract Table filters the rows it reads, with values worked out on the item', async ({ page }) => {
  const { saved } = await serve(page)
  await open(page, 'pipelines')
  const dialog = await openNode(page, 'Read customers')
  await expect(dialog.getByText('Pick the model first.')).toBeVisible()
  await choose(dialog.getByRole('combobox', { name: 'Data source' }), 'Customer List')
  const filter = dialog.getByTestId('row-filter')
  await expect(filter).toContainText('Every row')
  await filter.getByRole('button', { name: 'Filter', exact: true }).click()
  await filter.getByRole('button', { name: 'Condition' }).click()
  await expect(filter).toContainText('Rows that match')
  await choose(filter.getByRole('combobox').nth(1), 'Since')

  // A value is a date, or an expression on the item; a date starts from one that reads.
  await filter.getByRole('button', { name: 'Expression' }).click()
  const expression = filter.getByRole('textbox', { name: 'Value' })
  await expect(expression).toHaveValue('{{ addDays(today, -30) }}')
  await expression.fill('{{ since }}')
  await page.screenshot({ path: test.info().outputPath('extract-filter.png'), animations: 'disabled' })

  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => saved.length).toBe(1)
  expect(saved[0].nodes.find(n => n.id === 'read')!.settings).toMatchObject({
    source: 'Customer List', model: 'CustomerRow', filter: { kind: 'group', logic: 'And', children: [{ kind: 'condition', field: 'Since', value: '{{ since }}' }] }
  })

  // Another source's model hasn't those fields, so the filter goes with the old one.
  const again = await openNode(page, 'Read customers')
  await choose(again.getByRole('combobox', { name: 'Data source' }), 'CRM')
  await expect(again.getByText('Pick the model first.')).toBeVisible()
  await choose(again.getByRole('combobox', { name: 'Model', exact: true }), 'Deal')
  await expect(again.getByTestId('row-filter')).toContainText('Every row')
})

test("Analyze's From takes an expression, and a path saved before still reads", async ({ page }) => {
  await serve(page)
  await open(page, 'pipelines')
  const dialog = await openNode(page, 'Profile it')
  const from = dialog.getByRole('combobox', { name: 'From' })
  await expect(from).toHaveValue('body')
  await expect(dialog.getByText("It doesn't read")).toHaveCount(0)
  await from.fill('{{ body.')
  await expect(dialog.getByText("It doesn't read")).toBeVisible()
  await from.fill('{{ body.customer }}')
  await expect(dialog.getByText("It doesn't read")).toHaveCount(0)
})

test('The Extract nodes are offered in pipelines, not in workflows, and Data Source in neither', async ({ page }) => {
  await serve(page)
  for (const [folder, offered] of [['pipelines', 1], ['workflows', 0]] as const) {
    await open(page, folder)
    await expect(page.getByText('Old read', { exact: true }).first()).toBeVisible()
    await page.getByRole('button', { name: 'Nodes', exact: true }).click()
    const nodes = page.getByRole('complementary', { name: 'Node types' })
    await nodes.getByLabel('Search nodes').fill('a')
    await expect(nodes.getByText('Manual', { exact: true })).toBeVisible()
    await expect(nodes.getByText('Extract Table', { exact: true })).toHaveCount(offered)
    await expect(nodes.getByText('Analyze', { exact: true })).toHaveCount(offered)
    await expect(nodes.getByText('Data Source', { exact: true })).toHaveCount(0)
  }
  // One a workflow already has still shows what it is, and a saved Data Source what replaced it.
  await openNode(page, 'Old read')
  await expect(page.getByTestId('replaced-node')).toContainText('Data Source is replaced by Extract Table.')
})
