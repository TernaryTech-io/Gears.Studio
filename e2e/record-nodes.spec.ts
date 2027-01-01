import { expect, test, type Page, type Route } from '@playwright/test'
import { choose, groupsOf, optionsOf } from './select'

// The Create Record, Update Record and Upsert Record nodes: From Type says what comes in and gives
// the left side its sample data (or JSON pasted there); Into Type's properties are laid out, each
// taking {{ }} on the input. A small fake Gears server answers here.

const at = '2026-12-30T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const project = { id: 'p1', name: 'Shop', slug: 'shop', description: null, rootNamespace: 'Shop', provider: 'Sqlite', role: 'Owner', created: at }
const field = (name: string, label: string, extra: Record<string, unknown> = {}) => ({ name, type: 'text', label, description: null, required: false, ...extra })
const from = [
  { ...field('fromType', 'From Type'), type: 'choice', options: ['model', 'shape', 'fileType', 'json'], labels: [null, null, 'File type', 'JSON'], default: 'json' },
  field('fromModel', 'From model', { picks: 'anyModel', kinds: 'Model,External', when: { setting: 'fromType', values: ['model'] } }),
  field('fromShape', 'From shape', { picks: 'shape', when: { setting: 'fromType', values: ['shape'] } }),
  field('fromFileType', 'From file type', { picks: 'fileType', when: { setting: 'fromType', values: ['fileType'] } }),
  field('into', 'Into Type', { picks: 'model', required: true })
]
const key = [
  field('keyProperty', 'Match on', { picks: 'property', of: 'into', default: 'Id', when: { setting: 'match', values: ['key'] } }),
  field('key', 'Key', { picks: 'template', required: true, when: { setting: 'match', values: ['key'] } })
]
const values = { ...field('values', 'Properties', { picks: 'fields', of: 'into' }), type: 'json' }
const match = { ...field('match', 'Find by', { group: 'Options' }), type: 'choice', options: ['key', 'lineage'], default: 'key' }
const as = field('as', 'Save the result as', { group: 'Options', default: 'record' })
const node = (k: string, name: string, kind: string, settings: unknown[], extra: Record<string, unknown> = {}) =>
  ({ key: k, name, category: kind === 'Trigger' ? 'Triggers' : 'Load', description: null, gather: 'Item', changesShape: false, outputs: ['Success', 'Failure'], settings, assembly: null, kind, standard: true, ...extra })
const nodeTypes = [
  node('ManualTrigger', 'Manual', 'Trigger', []), node('CreateRecord', 'Create Record', 'Core', [...from, values, as]),
  node('UpdateRecord', 'Update Record', 'Core', [...from, ...key, values, match, as]), node('UpsertRecord', 'Upsert Record', 'Core', [...from, ...key, values, match, as]),
  node('Import', 'Import', 'Core', [field('model', 'Model', { picks: 'model' })], { replacedBy: 'Create Record, Update Record and Upsert Record' })
]
const retry = { attempts: 1, delaySeconds: 5, whenQuiet: false }
const step = (id: string, type: string, name: string, x: number, settings = {}) => ({ id, type, name, worker: 'default', settings, retry, position: { x, y: 40 } })
const workflow = {
  name: 'comments', description: null, stages: [], connections: ['create', 'update', 'old'].map(to => ({ from: 'start', output: 'Success', to })),
  nodes: [step('start', 'ManualTrigger', 'Start', 40), { ...step('create', 'CreateRecord', 'Add comment', 320) },
    { ...step('update', 'UpdateRecord', 'Change comment', 320, { into: 'Comment', values: [{ name: 'Mood', value: 'Happy' }] }), position: { x: 320, y: 200 } },
    { ...step('old', 'Import', 'Old import', 320, { model: 'Comment' }), position: { x: 320, y: 360 } }]
}
const prop = (name: string, type: string, extra: Record<string, unknown> = {}) => ({ name, type, array: false, required: false, maxLength: null, description: null, target: null, values: null, ...extra })
const shapes: Record<string, { fileType?: boolean; fields: unknown[]; item: (n: number) => Record<string, unknown> }> = {
  Comment: { fields: [prop('Text', 'String', { required: true, maxLength: 500 }), prop('Rating', 'Int'), prop('CustomerId', 'Key', { target: 'Customer' }), prop('StatusId', 'Key', { target: 'Status', values: ['open', 'closed'] })], item: n => ({ Id: `c${n}`, Text: `Hi ${n}` }) },
  Customer: { fields: [prop('Name', 'String')], item: n => ({ Id: `u${n}`, Name: `Ada ${n}`, Text: `Likes it ${n}` }) },
  CustomerRow: { fields: [prop('Name', 'String')], item: n => ({ Number: n, Name: `Row ${n}` }) },
  Receipt: { fileType: true, fields: [prop('Vendor', 'String')], item: n => ({ file: { id: `f${n}`, name: `Receipt ${n}.pdf`, fields: { Vendor: 'Contoso' } } }) }
}

async function serve(page: Page) {
  const saved: { nodes: { id: string; settings: Record<string, unknown>; testData?: unknown }[] }[] = []
  const steps: { node: string; inputs: { values: Record<string, unknown> }[] }[] = []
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
      return json(route, { document: { interface: 'IShop', models: [
        { name: 'Statement', shape: true, properties: [] }, { name: 'Receipt', fileType: true, properties: [] }, { name: 'CustomerRow', source: 'Customer List', properties: [] },
        { name: 'Comment', properties: [{ name: 'Text', type: 'String' }, { name: 'Number', type: 'Int' }] }, { name: 'Customer', properties: [] }
      ] }, provider: 'Sqlite', canEdit: true, build: { builtCommit: 'abc', saves: 0, since: null, changes: [], needsConfirmation: false } })
    if (path === '/api/projects/p1/nodes') return json(route, { commit: 'abc', described: true, since: null, builtAt: null, nodeTypes, pipelines: [], unreadable: [], packages: [] })
    if (path === '/api/projects/p1/workflows') return json(route, { commit: 'abc', pipelines: [{ name: 'comments', description: null, nodes: 4, connections: 3, workers: [] }], unreadable: [] })
    if (path === '/api/projects/p1/workflows/comments' && request.method() === 'GET') return json(route, { commit: 'abc', pipeline: workflow, issues: [] })
    if (path === '/api/projects/p1/workflows/comments' && request.method() === 'PUT') {
      const body = request.postDataJSON() as { workflow: (typeof saved)[number] }
      saved.push(body.workflow)
      return json(route, { commit: 'def', pipeline: body.workflow, issues: [] })
    }
    if (path === '/api/projects/p1/automation/record-shape') {
      const ask = request.postDataJSON() as { name: string; count?: number }
      const shape = shapes[ask.name]
      if (!shape) return json(route, { title: `There's no model, file type or shape ${ask.name}.` }, 400)
      return json(route, { name: ask.name, fileType: !!shape.fileType, fields: shape.fields, items: Array.from({ length: ask.count ?? 1 }, (_, i) => shape.item(i + 1)) })
    }
    if (path === '/api/projects/p1/pipelines/step') {
      const body = request.postDataJSON() as (typeof steps)[number]
      steps.push(body)
      const inputs = body.inputs.length ? body.inputs : [{ values: { body: { text: 'From the trigger' } } }]
      return json(route, { outcomes: inputs.map((_, i) => ({ input: i, outcome: 'Success', output: 'Success', message: null })),
        items: inputs.map((s, i) => ({ input: i, output: 'Success', state: { values: s.values, fields: {} }, source: null, emitted: false })), total: inputs.length, writes: [], log: [], milliseconds: 3 })
    }
    if (path.endsWith('/check')) return json(route, [])
    if (path === '/api/projects/p1/converters') return json(route, { commit: 'abc', converters: [], uses: [] })
    if (path === '/api/projects/p1/environments/development/storages') return json(route, { commit: 'abc', kinds: [], storages: [] })
    if (path.startsWith('/api/projects/p1/automation-groups/')) return json(route, { groups: [] })
    return json(route, request.method() === 'GET' ? [] : {})
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  page.setDefaultTimeout(10_000)
  return { saved, steps }
}
test.setTimeout(30_000)

async function openNode(page: Page, name: string) {
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name: 'comments', exact: true }).click()
  await page.getByText(name, { exact: true }).first().dblclick()
  return page.getByRole('dialog')
}

test('Create Record takes pasted JSON, lays out Into Type, and runs over its sample', async ({ page }) => {
  const { saved, steps } = await serve(page)
  const dialog = await openNode(page, 'Add comment')
  // JSON until another From Type is picked: pasted on the left. Nothing to lay out until Into Type is.
  await expect(dialog.getByRole('combobox', { name: 'From Type' })).toContainText('JSON')
  await expect(dialog.getByText('Pick Into Type first')).toBeVisible()
  const sample = dialog.getByLabel('Sample data (JSON)')
  await sample.fill('{ "body": ')
  await expect(dialog.getByRole('button', { name: 'Execute step' })).toBeDisabled()
  await sample.fill('{ "body": { "text": "Nice", "stars": 4 } }')

  expect(await groupsOf(dialog.getByRole('combobox', { name: 'Into Type' }))).toEqual(['Models', 'File Types'])
  await choose(dialog.getByRole('combobox', { name: 'Into Type' }), 'Comment')
  const fields = dialog.getByTestId('record-fields')
  await expect(fields.getByText('String(500)')).toBeVisible()
  await expect(fields.getByText("Customer's Id")).toBeVisible()
  await expect(fields.getByText('One of open, closed.')).toBeVisible()
  await expect(fields.getByText('Required', { exact: true })).toHaveCount(1)
  // By name, wherever the input has it; the rest by hand, tried on the sample.
  await fields.getByRole('button', { name: 'Fill from input' }).click()
  await expect(fields.getByRole('combobox', { name: 'Text' })).toHaveValue('{{ body.text }}')
  await expect(fields.getByRole('status')).toHaveText('Filled 1.')
  await fields.getByRole('combobox', { name: 'Rating' }).fill('{{ body.stars + 1 }}')
  await expect(fields.getByTestId('expression-result').nth(1)).toContainText('5')
  await page.screenshot({ path: test.info().outputPath('create-record.png') })

  // Over the sample, without executing the step before it.
  await dialog.getByRole('button', { name: 'Execute step' }).click()
  await expect.poll(() => steps.length).toBe(1)
  expect(steps[0]).toMatchObject({ node: 'create', inputs: [{ values: { body: { text: 'Nice', stars: 4 } } }] })
  // Over what the step before sends, once that's what's shown.
  await dialog.getByRole('button', { name: 'Step before' }).click()
  await dialog.getByRole('button', { name: 'Execute step' }).click()
  await expect.poll(() => steps.map(s => s.node)).toEqual(['create', 'start', 'create'])
  expect(steps[2]!.inputs).toEqual([{ values: { body: { text: 'From the trigger' } }, fields: {} }])

  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Save' }).first().click()
  await expect.poll(() => saved.length).toBe(1)
  const create = saved[0]!.nodes.find(n => n.id === 'create')!
  expect(create.settings).toEqual({ into: 'Comment', values: [{ name: 'Text', value: '{{ body.text }}' }, { name: 'Rating', value: '{{ body.stars + 1 }}' }] })
  expect(create.testData).toEqual({ body: { text: 'Nice', stars: 4 } })
  // A run starts at the trigger, not from a later step's sample.
  await page.getByRole('button', { name: 'Run', exact: true }).first().click()
  await expect(page.getByLabel('Starting values (JSON)')).toHaveValue('')
})

test('From Type gives the sample its shape: models internal and external, shapes, file types', async ({ page }) => {
  await serve(page)
  const dialog = await openNode(page, 'Add comment')
  const sample = dialog.getByLabel('Sample data (JSON)')
  await choose(dialog.getByRole('combobox', { name: 'From Type' }), 'Model')
  const model = dialog.getByRole('combobox', { name: 'From model' })
  expect(await groupsOf(model)).toEqual(['Models', 'External Data Sources'])
  await choose(model, 'Customer')
  await expect(sample).toHaveValue(/"Name": "Ada 1"/)
  // Another one replaces what was made; what was typed is kept.
  await choose(model, 'CustomerRow')
  await expect(sample).toHaveValue(/"Number": 1/)
  await sample.fill('{ "mine": 1 }')
  await choose(dialog.getByRole('combobox', { name: 'From Type' }), 'File type')
  expect((await optionsOf(dialog.getByRole('combobox', { name: 'From file type' }))).join(' ')).toContain('Receipt')
  await choose(dialog.getByRole('combobox', { name: 'From file type' }), 'Receipt')
  await expect(dialog.getByText("the file type Receipt's shape")).toBeVisible()
  await expect(sample).toHaveValue('{ "mine": 1 }')
  page.once('dialog', d => d.accept())
  await dialog.getByLabel('How many records').fill('2')
  await dialog.getByRole('button', { name: 'Generate sample data' }).click()
  await expect(sample).toHaveValue(/Receipt 2\.pdf/)
  await choose(dialog.getByRole('combobox', { name: 'Into Type' }), 'Receipt')
  await expect(dialog.getByText('Receipt is a file type: its record belongs to a file.')).toBeVisible()
  await dialog.getByRole('button', { name: 'Fill from input' }).click()
  await expect(dialog.getByRole('combobox', { name: 'Vendor' })).toHaveValue('{{ file.fields.Vendor }}')
})

test('Update Record takes a key expression; Import is no longer offered', async ({ page }) => {
  await serve(page)
  const dialog = await openNode(page, 'Change comment')
  await expect(dialog.getByRole('combobox', { name: 'Match on' })).toContainText('Id')
  await choose(dialog.getByRole('combobox', { name: 'Match on' }), 'Number')
  await dialog.getByLabel('Sample data (JSON)').fill('{ "body": { "id": 7 } }')
  await dialog.getByRole('combobox', { name: 'Key', exact: true }).fill('{{ body.id }}')
  await expect(dialog.getByTestId('expression-result').first()).toContainText('7')
  const fields = dialog.getByTestId('record-fields')
  await expect(fields.getByText('Required', { exact: true })).toHaveCount(0)
  // A property the model doesn't have stops the step, so it's said.
  await expect(fields.getByText('Comment has no Mood.')).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('update-record.png') })
  await fields.getByRole('button', { name: 'Remove it' }).click()
  await expect(fields.getByText('Comment has no Mood.')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await page.getByText('Old import', { exact: true }).first().dblclick()
  await expect(page.getByTestId('replaced-node')).toContainText('Import is replaced by Create Record, Update Record and Upsert Record.')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Nodes', exact: true }).click()
  const nodes = page.getByRole('complementary', { name: 'Node types' })
  await nodes.getByLabel('Search nodes').fill('import')
  await expect(nodes.getByText('Import', { exact: true })).toHaveCount(0)
  await nodes.getByLabel('Search nodes').fill('record')
  for (const name of ['Create Record', 'Update Record', 'Upsert Record']) await expect(nodes.getByText(name, { exact: true })).toBeVisible()
})
