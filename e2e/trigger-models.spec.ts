import { expect, test, type Page, type Route } from '@playwright/test'
import { choose, groupsOf, optionsOf } from './select'

// Trigger-Models-Plan step 5: a Manual trigger picks its model from a grouped list (Models, External
// Data Sources, File Types, Shapes); its window shows what it sends in that model's shape, and
// Generate test data fills its Starting values, which are the flow's test data: an unsaved change,
// saved with it, and where the Run dialog starts. A small fake Gears server answers here.

const at = '2026-11-29T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const project = { id: 'p1', name: 'Shop', slug: 'shop', description: null, rootNamespace: 'Shop', provider: 'Sqlite', role: 'Owner', created: at }
const field = (name: string, label: string, extra: Record<string, unknown> = {}) => ({ name, type: 'text', label, description: null, required: false, ...extra })
const nodeTypes = [
  { key: 'ManualTrigger', name: 'Manual', category: 'Triggers', description: 'Starts a run by hand.', gather: 'Item', changesShape: false, outputs: ['Success'],
    settings: [field('model', 'Model', { picks: 'anyModel' })], assembly: null, kind: 'Trigger', standard: true },
  { key: 'ExplorerActionTrigger', name: 'Explorer action', category: 'Triggers', description: 'Starts a run from the File Explorer.', gather: 'Item', changesShape: false,
    outputs: ['Success'], assembly: null, kind: 'Trigger', standard: true,
    settings: [
      { ...field('takes', 'Takes'), type: 'choice', options: ['files', 'folders'], default: 'files' },
      field('fileType', 'File type', { picks: 'fileType', when: { setting: 'takes', values: ['files'] } })
    ] },
  { key: 'PageActionTrigger', name: 'Page action', category: 'Triggers', description: 'Starts a run from a page.', gather: 'Item', changesShape: false, outputs: ['Success'],
    settings: [field('model', 'Model', { picks: 'anyModel' }), { ...field('runs', 'Runs'), type: 'choice', options: ['oncePerRow', 'onceForAllRows'], default: 'oncePerRow' }],
    assembly: null, kind: 'Trigger', standard: true },
  { key: 'WebHookTrigger', name: 'Web hook', category: 'Triggers', description: 'Starts a run when another system calls its address.', gather: 'Item', changesShape: false, outputs: ['Success'],
    settings: [
      field('path', 'Path', { required: true }), { ...field('check', 'Authentication'), type: 'choice', options: ['none', 'secret', 'signature', 'apiKey'], default: 'none' },
      field('secret', 'Secret', { picks: 'secret', when: { setting: 'check', values: ['secret', 'signature'] } }),
      { ...field('signature', 'Signature format', { when: { setting: 'check', values: ['signature'] } }), type: 'choice', options: ['standard', 'stripe'], default: 'standard' },
      field('header', 'Header', { when: { setting: 'check', values: ['secret', 'signature'] } }),
      { ...field('algorithm', 'Algorithm', { when: { setting: 'signature', values: ['standard'] } }), type: 'choice', options: ['sha256', 'sha1'], default: 'sha256' },
      { ...field('reply', 'Reply'), type: 'choice', options: ['whenDone', 'atOnce', 'respondNode'], default: 'whenDone' },
      { ...field('responseCode', 'Response code', { group: 'Options', when: { setting: 'reply', values: ['whenDone', 'atOnce'] } }), type: 'choice',
        options: ['default', 'ok', 'notFound'], labels: [null, '200 OK', '404 Not Found'], default: 'default' },
      { ...field('noBody', 'No response body', { group: 'Options', when: { setting: 'reply', values: ['whenDone', 'atOnce'] } }), type: 'boolean', default: false },
      field('responseData', 'Response data', { group: 'Options', picks: 'template', fixed: 'responseDataFixed', long: true,
        when: { setting: 'reply', values: ['whenDone', 'atOnce'], and: { setting: 'noBody', values: ['false'] } } }),
      { ...field('responseDataFixed', 'Response data is fixed', { group: 'Options' }), type: 'boolean', default: false },
      field('responseField', 'Response data field name', { group: 'Options', when: { setting: 'reply', values: ['whenDone'], and: { setting: 'noBody', values: ['false'] } } }),
      { ...field('responseHeaders', 'Response headers', { group: 'Options', picks: 'pairs' }), type: 'json' },
      field('allowedOrigins', 'Allowed origins', { group: 'Options' }), field('fileField', 'Field name for binary data', { group: 'Options' })
    ], assembly: null, kind: 'Trigger', standard: true,
    sends: { body: { name: 'Jordan Lee' }, query: { page: '1' }, headers: { 'content-type': 'application/json' }, method: 'POST' } },
  { key: 'Respond', name: 'Respond', category: 'Core', description: 'Answers the web hook call.', gather: 'Item', changesShape: false, outputs: ['Success', 'Failure'],
    settings: [
      { ...field('respondsWith', 'Responds with'), type: 'choice', options: ['json', 'text', 'noData', 'redirect'] },
      { ...field('status', 'Status', { when: { setting: 'respondsWith', values: ['json', 'text', 'noData'] } }), type: 'number' },
      field('contentType', 'Content type', { when: { setting: 'respondsWith', values: ['text'] } }),
      field('body', 'Body', { picks: 'template', fixed: 'bodyFixed', long: true, when: { setting: 'respondsWith', values: ['json', 'text'] } }),
      { ...field('bodyFixed', 'Body is fixed'), type: 'boolean' },
      field('address', 'Address', { picks: 'template', when: { setting: 'respondsWith', values: ['redirect'] } }),
      { ...field('redirectCode', 'Code', { when: { setting: 'respondsWith', values: ['redirect'] } }), type: 'number', default: 302 }
    ], assembly: null, kind: 'Core', standard: true },
  { key: 'FileSearch', name: 'File search', category: 'Storage', description: 'Searches the files.', gather: 'Item', changesShape: false, outputs: ['Success', 'Failure', 'Files'],
    settings: [{ ...field('search', 'Search', { picks: 'fileSearch', description: 'As JSON: { "text": "words" }' }), type: 'json' }, { ...field('limit', 'Most files'), type: 'number', default: 100 }],
    assembly: null, kind: 'Core', standard: true, usage: 'Any' },
  { key: 'SetValues', name: 'Set values', category: 'Transform & Map', description: 'Sets values.', gather: 'Item', changesShape: true, outputs: ['Success', 'Failure'],
    settings: [{ ...field('values', 'Values', { picks: 'assignments' }), type: 'json' }], assembly: null, kind: 'Transform', standard: true }
]
const workflow = {
  name: 'greet', description: null, stages: [], connections: [{ from: 'start', output: 'Success', to: 'set' }],
  nodes: [
    { id: 'start', type: 'ManualTrigger', name: 'Start', worker: 'default', settings: {}, retry: { attempts: 1, delaySeconds: 5, whenQuiet: false }, position: { x: 40, y: 40 } },
    { id: 'set', type: 'SetValues', name: 'Greet', worker: 'default', settings: {}, retry: { attempts: 1, delaySeconds: 5, whenQuiet: false }, position: { x: 320, y: 40 } }
  ]
}
const review = {
  name: 'review', description: null, stages: [], connections: [],
  nodes: [{ id: 'picked', type: 'ExplorerActionTrigger', name: 'Picked', worker: 'default', settings: { takes: 'files' }, retry: { attempts: 1, delaySeconds: 5, whenQuiet: false }, position: { x: 40, y: 40 } }]
}
const retry = { attempts: 1, delaySeconds: 5, whenQuiet: false }
// Two triggers into one step: Manual with no test data, and a Page action with its rows.
const mail = {
  name: 'mail', description: null, stages: [],
  connections: [{ from: 'start', output: 'Success', to: 'set' }, { from: 'page', output: 'Success', to: 'set' }],
  nodes: [
    { id: 'start', type: 'ManualTrigger', name: 'Start', worker: 'default', settings: {}, retry, position: { x: 40, y: 40 } },
    { id: 'page', type: 'PageActionTrigger', name: 'From a page', worker: 'default', settings: { model: 'Customer' }, retry, position: { x: 40, y: 240 },
      testData: { rows: [{ Name: 'Felix Nguyen' }] } },
    { id: 'set', type: 'SetValues', name: 'Greet', worker: 'default', settings: {}, retry, position: { x: 320, y: 140 } }
  ]
}
const hook = {
  name: 'hello', description: null, stages: [], connections: [{ from: 'hook', output: 'Success', to: 'reply' }],
  nodes: [
    { id: 'hook', type: 'WebHookTrigger', name: 'Called', worker: 'default', settings: { path: 'hello', check: 'secret', header: 'X-Shop-Key' }, retry, position: { x: 40, y: 40 } },
    { id: 'reply', type: 'Respond', name: 'Answer', worker: 'default', settings: {}, retry, position: { x: 320, y: 40 } },
    // Saved before Responds with: its content type says what it is.
    { id: 'old', type: 'Respond', name: 'Page', worker: 'default', settings: { contentType: 'text/html', body: '<b>Hi</b>' }, retry, position: { x: 320, y: 240 } }
  ]
}
const finds = {
  name: 'finds', description: null, stages: [], connections: [{ from: 'hook', output: 'Success', to: 'search' }],
  nodes: [
    { id: 'hook', type: 'WebHookTrigger', name: 'Asked', worker: 'default', settings: { path: 'find' }, retry, position: { x: 40, y: 40 },
      testData: { body: { number: 'INV-7', customer: 'Acme' }, query: {}, headers: {}, method: 'POST' } },
    { id: 'search', type: 'FileSearch', name: 'Find files', worker: 'default', retry, position: { x: 320, y: 40 },
      settings: { search: { criteria: [{ field: 'Tags', operator: 'In', values: ['invoice', 'paid'] }] } } }
  ]
}
const text = ['Equals', 'NotEquals', 'Contains', 'In', 'IsEmpty']
const searchSchema = { models: [
  { name: 'Customer', label: 'Customer', kind: 'Records', titleField: 'Name', fields: [{ name: 'Name', label: 'Name', type: 'Text', operators: text }] },
  { name: 'Files', label: 'Files', kind: 'Files', titleField: 'FileName', linkable: ['Customer'], fields: [
    { name: 'FileName', label: 'Name', type: 'Text', operators: text },
    { name: 'FileType', label: 'File type', type: 'Text', operators: ['Equals', 'In', 'IsEmpty'], choices: [{ key: 'Contract', name: 'Contract' }] },
    { name: 'Tags', label: 'Tags', type: 'Text', operators: ['Equals', 'In', 'IsEmpty'], special: 'tags' },
    { name: 'Metadata', label: 'Metadata', type: 'Text', operators: ['Equals', 'Contains'], special: 'metadata' },
    { name: 'UploadedAt', label: 'Uploaded', type: 'DateTime', operators: ['GreaterThan', 'Between'] }
  ] }
] }
const call = (id: string, environment: string, trigger: string) => ({ id, workflow: 'hello', environment, trigger, status: 'Completed', startedBy: null, started: at, finished: at, milliseconds: 4, error: null, trace: null })
const customer = (n: number) => ({ Id: `${n}`.padStart(32, '0'), Name: `Ada ${n}`, Email: `ada${n}@example.com` })

async function serve(page: Page) {
  const asked: { count?: number; seed?: number; settings?: Record<string, unknown> }[] = []
  const saved: unknown[] = []
  const steps: { node: string; inputs: { values: Record<string, unknown> }[] }[] = []
  /** Listening for a test call: what's asked for, and how it goes, which a test sets. */
  const listening = { asked: [] as { workflow: { nodes: { id: string; settings: Record<string, unknown> }[] }; node: string }[], stopped: 0, now: {} as Record<string, unknown> }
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
    // What record() completes in a {{ }} field (Related-Records-Plan step 6).
    if (path === '/api/projects/p1/page-builder/data')
      return json(route, { sources: [{ name: null, label: 'Project Database', kind: 'Database', models: [
        { name: 'Customer', fields: [{ name: 'Id', type: 'Key', nullable: false, operators: [] }, { name: 'Email', type: 'Text', nullable: true, operators: [] }] }
      ] }], queries: [] })
    if (path === '/api/projects/p1/model')
      return json(route, { document: { interface: 'IShop', models: [
        { name: 'Statement', shape: true, properties: [] }, { name: 'Invoice', fileType: true, properties: [] },
        { name: 'CustomerRow', source: 'Customer List', properties: [] }, { name: 'Customer', properties: [] }
      ] }, provider: 'Sqlite', canEdit: true, build: { builtCommit: 'abc', saves: 0, since: null, changes: [], needsConfirmation: false } })
    if (path === '/api/projects/p1/environments/development/search/schema') return json(route, searchSchema)
    if (path === '/api/projects/p1/nodes') return json(route, { commit: 'abc', described: true, since: null, builtAt: null, nodeTypes, pipelines: [], unreadable: [], packages: [] })
    if (path === '/api/projects/p1/workflows')
      return json(route, { commit: 'abc', pipelines: [{ name: 'greet', description: null, nodes: 2, connections: 1, workers: [] }, { name: 'review', description: null, nodes: 1, connections: 0, workers: [] },
        { name: 'mail', description: null, nodes: 3, connections: 2, workers: [] }, { name: 'hello', description: null, nodes: 2, connections: 1, workers: [] }, { name: 'finds', description: null, nodes: 2, connections: 1, workers: [] }], unreadable: [] })
    if (path === '/api/projects/p1/workflows/hello' && request.method() === 'GET') return json(route, { commit: 'abc', pipeline: hook, issues: [] })
    if (path === '/api/projects/p1/workflows/hello' && request.method() === 'PUT') {
      const body = request.postDataJSON() as { workflow: unknown }
      saved.push(body.workflow)
      return json(route, { commit: 'def', pipeline: body.workflow, issues: [] })
    }
    if (path === '/api/projects/p1/workflows/listen') {
      listening.asked.push(request.postDataJSON())
      listening.now = {}
    }
    if (path.startsWith('/api/projects/p1/workflows/listen')) {
      if (request.method() === 'DELETE') {
        listening.stopped++
        return route.fulfill({ status: 204 })
      }
      return json(route, { token: 't0ken', path: 'hello', state: 'Listening', expires: at, refused: [], status: null, values: null, run: null, error: null, ...listening.now })
    }
    if (path === '/api/projects/p1/workflows/runs')
      return json(route, [call('r1', 'development', 'Web hook hello'), call('r2', 'production', 'Web hook hello'), call('r3', 'development', 'Manual')])
    if (path === '/api/projects/p1/workflows/runs/r1') {
      const state = { values: { body: { name: 'Ada' }, query: {}, headers: { 'user-agent': 'Bruno', 'x-shop-key': 'kept-secret' }, method: 'POST' } }
      return json(route, { ...call('r1', 'development', 'Web hook hello'), trace: [{ node: 'hook', type: 'WebHookTrigger', started: at, milliseconds: 1,
        input: [{ input: 0, output: null, state, source: null, emitted: false }], inputTotal: 1, outcomes: [], items: [], total: 0 }] })
    }
    if (path === '/api/projects/p1/workflows/greet' && request.method() === 'GET') return json(route, { commit: 'abc', pipeline: workflow, issues: [] })
    if (path === '/api/projects/p1/workflows/finds' && request.method() === 'GET') return json(route, { commit: 'abc', pipeline: finds, issues: [] })
    if (path === '/api/projects/p1/workflows/finds' && request.method() === 'PUT') {
      const body = request.postDataJSON() as { workflow: unknown }
      saved.push(body.workflow)
      return json(route, { commit: 'def', pipeline: body.workflow, issues: [] })
    }
    if (path === '/api/projects/p1/workflows/mail' && request.method() === 'GET') return json(route, { commit: 'abc', pipeline: mail, issues: [] })
    if (path === '/api/projects/p1/pipelines/step') {
      const body = request.postDataJSON() as { node: string; inputs: { values: Record<string, unknown> }[] }
      steps.push(body)
      const inputs = body.inputs.length ? body.inputs : [{ values: {} }]
      return json(route, {
        outcomes: inputs.map((_, i) => ({ input: i, outcome: 'Success', output: 'Success', message: null })),
        items: inputs.map((s, i) => ({ input: i, output: 'Success', state: { values: body.node === 'set' ? { ...s.values, greeted: true } : s.values, fields: body.node === 'set' ? { greeted: { status: 'ok' } } : {} }, source: null, emitted: false })),
        total: inputs.length, writes: [], log: [], milliseconds: 3
      })
    }
    if (path === '/api/projects/p1/workflows/review' && request.method() === 'GET') return json(route, { commit: 'abc', pipeline: review, issues: [] })
    if (path === '/api/projects/p1/workflows/greet' && request.method() === 'PUT') {
      const body = request.postDataJSON() as { workflow: unknown }
      saved.push(body.workflow)
      return json(route, { commit: 'def', pipeline: body.workflow, issues: [] })
    }
    if (path.endsWith('/check')) return json(route, [])
    if (path === '/api/projects/p1/converters') return json(route, { commit: 'abc', converters: [], uses: [] })
    if (path === '/api/projects/p1/environments/development/storages') return json(route, { commit: 'abc', kinds: [], storages: [] })
    if (path.startsWith('/api/projects/p1/automation-groups/')) return json(route, { groups: [] })
    if (path === '/api/projects/p1/automation/trigger-items') {
      const body = request.postDataJSON() as { type: string; count?: number; seed?: number; settings: Record<string, unknown> }
      asked.push(body)
      if (body.type === 'ExplorerActionTrigger') {
        const file = { id: 'f1', name: 'Invoice 1.pdf', fileType: body.settings.fileType ?? null, ...(body.settings.fileType ? { fields: { Vendor: 'Contoso Ltd', Total: 12.5 } } : {}) }
        return json(route, { model: body.settings.fileType ?? null, sends: { file }, items: [{ file }], note: null })
      }
      if (!body.settings.model) return json(route, { model: null, sends: null, items: [], note: 'Choose its model to see what it sends and make test data.' })
      const items = Array.from({ length: body.count ?? 1 }, (_, i) => customer(i + 1))
      return json(route, { model: 'Customer', sends: items[0], items, note: null })
    }
    return json(route, request.method() === 'GET' ? [] : {})
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  page.setDefaultTimeout(15_000)
  return { asked, saved, steps, listening }
}

test('A Manual trigger picks its model, shows what it sends, and generates test data saved with the flow', async ({ page }) => {
  const { asked, saved } = await serve(page)
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name: 'greet', exact: true }).click()
  await page.getByText('Start', { exact: true }).first().dblclick()
  const dialog = page.getByRole('dialog')

  // No model yet: why there's nothing to show.
  await expect(dialog.getByTestId('trigger-note')).toHaveText('Choose its model to see what it sends and make test data.')

  // The model picker, grouped.
  const model = dialog.getByRole('combobox', { name: 'Model' })
  expect(await groupsOf(model)).toEqual(['Models', 'External Data Sources', 'File Types', 'Shapes'])
  await choose(model, 'Customer')

  // What it sends, in Customer's shape.
  await expect(dialog.getByText('What it sends', { exact: true })).toBeVisible()
  await expect(dialog.getByRole('cell', { name: 'Email', exact: true })).toBeVisible()

  // Generate: three records, as the flow's test data, an unsaved change.
  await dialog.getByLabel('How many records').fill('3')
  await dialog.getByRole('button', { name: 'Generate test data' }).click()
  const values = dialog.getByLabel('Starting values (JSON)')
  await expect(values).toHaveValue(/ada3@example\.com/)
  expect(asked.at(-1)).toMatchObject({ count: 3, seed: 1, settings: { model: 'Customer' } })
  // Again: it asks before replacing, with a new seed.
  page.once('dialog', d => d.accept())
  await dialog.getByRole('button', { name: 'Generate test data' }).click()
  await expect.poll(() => asked.at(-1)?.seed).toBe(2)

  await page.keyboard.press('Escape')
  await expect(page.getByText('Unsaved changes')).toBeVisible()

  // Saved with the flow, as its test data.
  await page.getByRole('button', { name: 'Save' }).first().click()
  await expect.poll(() => saved.length).toBe(1)
  const start = (saved[0] as typeof workflow & { nodes: { id: string; settings: Record<string, unknown>; testData?: unknown }[] }).nodes.find(n => n.id === 'start')!
  expect(start.settings).toEqual({ model: 'Customer' })
  expect((start.testData as unknown[]).length).toBe(3)
  await expect(page.getByText('Unsaved changes')).toHaveCount(0)

  // The Run dialog starts from its first record.
  await page.getByRole('button', { name: 'Run', exact: true }).first().click()
  await expect(page.getByRole('dialog').getByLabel('Starting values (JSON)')).toHaveValue(/ada1@example\.com/)
})

test('An Explorer action takes files or folders, and one file type whose fields its item holds', async ({ page }) => {
  const { asked } = await serve(page)
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name: 'review', exact: true }).click()
  await page.getByText('Picked', { exact: true }).first().dblclick()
  const dialog = page.getByRole('dialog')

  // Files or folders, not either; file types only.
  const takes = dialog.getByRole('combobox', { name: 'Takes' })
  await expect(takes).toBeVisible()
  const taken = await optionsOf(takes)
  expect(taken).toEqual(expect.arrayContaining([expect.stringMatching(/files/i), expect.stringMatching(/folders/i)]))
  expect(taken.length).toBe(2)
  const type = dialog.getByRole('combobox', { name: 'File type' })
  expect(await optionsOf(type)).toEqual(['None', 'Invoice'])

  // A type picked: what it sends holds the type's fields.
  await choose(type, 'Invoice')
  await expect.poll(() => asked.at(-1)?.settings).toEqual({ takes: 'files', fileType: 'Invoice' })
  await expect(dialog.getByRole('cell', { name: 'file.fields.Vendor', exact: true })).toBeVisible()

  // Folders: no file type to pick.
  await choose(takes, taken[1])
  await expect(dialog.getByRole('combobox', { name: 'File type' })).toHaveCount(0)
})

test('With two triggers into a step, Execute step runs over the source shown, and the JSON is the values', async ({ page }) => {
  const { steps } = await serve(page)
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name: 'mail', exact: true }).click()
  await page.getByText('Greet', { exact: true }).first().dblclick()
  const dialog = page.getByRole('dialog')

  // The Page action's rows: picked as the source, then executed alone.
  await choose(dialog.getByRole('combobox', { name: 'From' }), 'From a page · Success')
  await dialog.getByRole('button', { name: 'Execute step' }).click()
  await expect.poll(() => steps.find(s => s.node === 'set')?.inputs.length).toBe(1)
  expect(steps.find(s => s.node === 'set')!.inputs[0].values).toEqual({ rows: [{ Name: 'Felix Nguyen' }] })

  // The output as JSON: the values, as {{ }} reads them, without the item's wrapper.
  const output = dialog.getByRole('region', { name: 'Output' })
  await output.getByRole('button', { name: 'JSON', exact: true }).click()
  const shown = JSON.parse(await output.locator('pre').innerText())
  expect(shown).toEqual([{ rows: [{ Name: 'Felix Nguyen' }], greeted: true }])

  // The Page action runs once per row, or once for all rows.
  await page.keyboard.press('Escape')
  await page.getByText('From a page', { exact: true }).first().dblclick()
  const runs = page.getByRole('dialog').getByRole('combobox', { name: 'Runs' })
  await expect(runs).toBeVisible()
  expect(await optionsOf(runs)).toEqual(['Once per row', 'Once for all rows'])
})

test('A {{ }} field completes the input\'s names, shows its value, and inserts a field', async ({ page }) => {
  await serve(page)
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name: 'mail', exact: true }).click()
  await page.getByText('Greet', { exact: true }).first().dblclick()
  const dialog = page.getByRole('dialog')
  // The Page action's test data is the input, before anything is executed.
  await choose(dialog.getByRole('combobox', { name: 'From' }), 'From a page · Success')
  await dialog.getByRole('button', { name: 'Add a value' }).click()
  const value = dialog.getByRole('combobox', { name: 'Value 1 value' })

  // {{ closes itself; the names are the input's, a list's first item too.
  await value.click()
  await value.pressSequentially('{{')
  await expect(value).toHaveValue('{{  }}')
  await value.pressSequentially('ro')
  const menu = dialog.locator('.flow-expression-menu')
  await expect(menu.getByRole('option').first()).toContainText('rows')
  await menu.getByRole('option', { name: /rows\[0\]/ }).click()
  await value.pressSequentially('.')
  await expect(menu.getByRole('option', { name: /Name/ })).toBeVisible()
  await value.press('Enter')
  await expect(value).toHaveValue('{{ rows[0].Name }}')

  // Its value on the first item; a name the input hasn't, said so.
  const result = dialog.getByTestId('expression-result').first()
  await expect(result).toContainText('"Felix Nguyen"')
  await value.fill('{{ values.rows[0].Name }}')
  await expect(result).toContainText('The input has no value named values: it has rows')

  // record(): the project's models in its quotes, then after the call the model's fields.
  await value.fill('')
  await value.pressSequentially("{{record('Cu")
  await expect(menu.getByRole('option', { name: /Customer/ })).toBeVisible()
  await value.press('Enter')
  await value.pressSequentially("', rows[0].CustomerId).Em")
  await expect(menu.getByRole('option', { name: /Email/ })).toBeVisible()
  await value.press('Enter')
  await expect(value).toHaveValue("{{ record('Customer', rows[0].CustomerId).Email }}")
  // Worked out here, it reads no records: null until it runs.
  await expect(result).toContainText('null')

  // Insert field puts {{ path }} in.
  await value.fill('Hello ')
  await dialog.getByRole('button', { name: 'Insert field' }).first().click()
  await page.getByRole('menuitem', { name: /rows\[0\]\.Name/ }).click()
  await expect(value).toHaveValue('Hello {{ rows[0].Name }}')
  await expect(result).toContainText('"Hello Felix Nguyen"')
  await dialog.screenshot({ path: test.info().outputPath('expression.png') })
})

test('Expand opens a workflow {{ }} field in a dialog over the step\'s, with its completion', async ({ page }) => {
  await serve(page)
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name: 'mail', exact: true }).click()
  await page.getByText('Greet', { exact: true }).first().dblclick()
  const step = page.getByRole('dialog').first()
  await choose(step.getByRole('combobox', { name: 'From' }), 'From a page · Success')
  await step.getByRole('button', { name: 'Add a value' }).click()
  const value = step.getByRole('combobox', { name: 'Value 1 value' })

  await step.getByRole('button', { name: 'Expand Value 1 value' }).click()
  const dialog = page.getByRole('dialog', { name: 'Value 1 value' })
  const large = dialog.getByRole('combobox', { name: 'Value 1 value' })
  await expect(large).toBeFocused()
  await large.pressSequentially('Hello {{ro')
  await dialog.locator('.flow-expression-menu').getByRole('option', { name: /rows\[0\]/ }).click()
  await large.pressSequentially('.Na')
  await large.press('Enter')
  await expect(large).toHaveValue('Hello {{ rows[0].Name }}')
  await expect(dialog.getByTestId('expression-result')).toContainText('"Hello Felix Nguyen"')
  // Escape closes the suggestions only; Ctrl+Enter is Done, back to the step with the value.
  await large.pressSequentially(' {{ro')
  await large.press('Escape')
  await expect(dialog).toBeVisible()
  await large.fill('Hello {{ rows[0].Name }}')
  await large.press('Control+Enter')
  await expect(dialog).toBeHidden()
  await expect(step).toBeVisible()
  await expect(value).toHaveValue('Hello {{ rows[0].Name }}')
})

test('A web hook shows what a call sends, takes a past call as its starting values, and Respond reads them', async ({ page }) => {
  await serve(page)
  page.on('dialog', d => d.accept())
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name: 'hello', exact: true }).click()

  // Respond with nothing tried yet: its fields are the trigger's example. Text needs no {{ }}.
  await page.getByText('Answer', { exact: true }).first().dblclick()
  const dialog = page.getByRole('dialog')
  const body = dialog.getByRole('combobox', { name: 'Body' })
  const result = dialog.getByTestId('expression-result')
  await body.fill('{ "ok": true }')
  await expect(dialog.getByText('Put the expression in')).toHaveCount(0)
  await body.fill('Hi {{ name }}')
  await expect(result).toContainText('The input has no value named name: it has body, query, headers, method')
  await body.fill('Hi {{ body.name }}')
  await expect(result).toContainText('"Hi Jordan Lee"')
  // A header's name isn't a name in an expression: it goes in brackets, inserted or completed.
  await body.fill('')
  await dialog.getByRole('button', { name: 'Insert field' }).click()
  await page.getByRole('menuitem', { name: /content-type/ }).click()
  await expect(body).toHaveValue("{{ headers['content-type'] }}")
  await expect(result).toContainText('"application/json"')
  await body.fill('')
  await body.pressSequentially('{{headers.con')
  await body.press('Enter')
  await expect(body).toHaveValue("{{ headers['content-type'] }}")
  await body.fill('Hi {{ body.name }}')
  await dialog.screenshot({ path: test.info().outputPath('respond.png') })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  // The trigger: values a call wouldn't have are said so.
  await page.getByText('Called', { exact: true }).first().dblclick()
  const starting = dialog.getByRole('textbox', { name: /Starting values/ })
  await starting.fill('{ "name": "Jacob" }')
  await expect(dialog.getByTestId('not-in-call')).toContainText('body.name')
  // Development's calls only, and only a web hook's. The trigger's secret, kept by an older run, stays out.
  await dialog.getByRole('button', { name: 'Use a past call' }).click()
  const calls = dialog.getByTestId('past-calls').getByRole('button', { name: /Web hook hello/ })
  await expect(calls).toHaveCount(1)
  await dialog.screenshot({ path: test.info().outputPath('past-calls.png') })
  await calls.click()
  await expect(starting).toHaveValue(/"name": "Ada"/)
  await expect(starting).toHaveValue(/"user-agent": "Bruno"/)
  expect(await starting.inputValue()).not.toContain('kept-secret')
  await expect(dialog.getByTestId('not-in-call')).toHaveCount(0)
  await dialog.screenshot({ path: test.info().outputPath('trigger.png') })
  await page.keyboard.press('Escape')

  // And Respond's preview is that call's.
  await page.getByText('Answer', { exact: true }).first().dblclick()
  await expect(result).toContainText('"Hi Ada"')
})

test('A web hook listens for a test call, fills its starting values with it, and draws its run', async ({ page }) => {
  const { listening } = await serve(page)
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name: 'hello', exact: true }).click()
  const open = () => page.getByText('Called', { exact: true }).first().dblclick()
  await open()
  const dialog = page.getByRole('dialog')
  const shown = dialog.getByTestId('listen')
  const starting = dialog.getByRole('textbox', { name: /Starting values/ })

  // The address is the server's, and a refused call says why.
  await dialog.getByRole('button', { name: 'Listen for a call' }).click()
  await expect(shown).toContainText('Waiting for a call (POST)')
  await expect(shown.locator('code')).toHaveText(/\/hooks-test\/t0ken\/hello$/)
  await expect(shown).toContainText('saved in the project\'s repository')
  expect(listening.asked[0]!.node).toBe('hook')
  listening.now = { refused: [{ at, reason: 'Send the secret in X-Shop-Key.' }] }
  await expect(shown).toContainText('Send the secret in X-Shop-Key.')
  await dialog.screenshot({ path: test.info().outputPath('listening.png') })

  // Another setting: what was drawn isn't any more.
  const path = dialog.getByRole('textbox', { name: 'Path' })
  await path.fill('hello-2')
  await expect(shown).toContainText('The workflow changed, so it stopped listening.')
  await expect.poll(() => listening.stopped).toBe(1)
  await path.fill('hello')

  // The call: its values, its answer, and its run on the canvas.
  await dialog.getByRole('button', { name: 'Listen again' }).click()
  await expect(shown).toContainText('Waiting for a call')
  const state = { values: { body: { name: 'Ada' }, query: {}, headers: { 'user-agent': 'Bruno' }, method: 'POST' } }
  const item = { input: 0, output: 'Success', state, source: null, emitted: false }
  const step = (node: string, type: string) => ({ node, type, started: at, milliseconds: 1, input: [item], inputTotal: 1,
    outcomes: [{ input: 0, outcome: 'Success', output: 'Success', message: null }], items: [item], total: 1 })
  const done = { state: 'Done', status: 200, values: state.values, run: { ...call('r9', 'development', 'Web hook hello (test)'), trace: [step('hook', 'WebHookTrigger'), step('reply', 'Respond')] } }
  listening.now = done
  await expect(shown).toContainText('answered with 200')
  await expect(starting).toHaveValue(/"name": "Ada"/)
  await expect(shown).toContainText('Starting values are what it sent')
  await dialog.screenshot({ path: test.info().outputPath('called.png') })

  // Values that are there already are replaced only when asked.
  await starting.fill('{ "body": { "name": "Mine" } }')
  await dialog.getByRole('button', { name: 'Listen again' }).click()
  await expect(shown).toContainText('Waiting for a call')
  listening.now = done
  await expect(shown).toContainText('answered with 200')
  await expect(starting).toHaveValue(/Mine/)
  await dialog.getByRole('button', { name: 'Use what it sent' }).click()
  await expect(starting).toHaveValue(/"name": "Ada"/)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await page.screenshot({ path: test.info().outputPath('canvas.png') })

  // Closing the window stops listening.
  await open()
  await dialog.getByRole('button', { name: 'Listen for a call' }).click()
  await expect(shown).toContainText('Waiting for a call')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toBeHidden()
  await expect.poll(() => listening.stopped).toBe(2)
})

test('Respond shows the fields of what it answers with, and a Fixed body is left as it is typed', async ({ page }) => {
  const { saved } = await serve(page)
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name: 'hello', exact: true }).click()
  const dialog = page.getByRole('dialog')
  const label = (text: string) => dialog.getByText(text, { exact: true })
  const responds = dialog.getByRole('combobox', { name: 'Responds with' })
  /** Closes the window, once a list open in it has closed. */
  const close = async () => {
    await expect(page.getByRole('listbox')).toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
  }

  // JSON until it's set. An expression that doesn't read is said so; the same text, Fixed, is just text.
  await page.getByText('Answer', { exact: true }).first().dblclick()
  await expect(responds).toContainText('JSON')
  await expect(label('Content type')).toHaveCount(0)
  await expect(label('Body is fixed')).toHaveCount(0)
  // JSON shows as it's sent: text in quotes, wherever it goes. One that isn't JSON is said so.
  await dialog.getByRole('combobox', { name: 'Body' }).fill('{ "hi": "Hi {{ body.name }}", "name": {{ body.name }} }')
  await expect(dialog.getByTestId('expression-result')).toContainText('{"hi":"Hi Jordan Lee","name":"Jordan Lee"}')
  await dialog.screenshot({ path: test.info().outputPath('json.png') })
  await dialog.getByRole('combobox', { name: 'Body' }).fill('{ "name": {{ body.name }}, }')
  await expect(dialog.getByTestId('expression-result')).toContainText("It isn't JSON")
  await dialog.getByRole('combobox', { name: 'Body' }).fill('Hi {{ body. }}')
  await expect(dialog.getByText("It doesn't read")).toBeVisible()
  await dialog.getByRole('group', { name: 'Body is' }).getByText('Fixed', { exact: true }).click()
  await expect(dialog.getByText("It doesn't read")).toHaveCount(0)
  await expect(dialog.getByTestId('expression-result')).toHaveCount(0)
  await expect(dialog.getByRole('textbox', { name: 'Body' })).toHaveValue('Hi {{ body. }}')
  await dialog.screenshot({ path: test.info().outputPath('fixed.png') })
  await choose(responds, 'Redirect')
  await expect(label('Address')).toBeVisible()
  await expect(label('Code')).toBeVisible()
  await expect(label('Body')).toHaveCount(0)
  await expect(label('Status')).toHaveCount(0)
  await dialog.screenshot({ path: test.info().outputPath('redirect.png') })
  await choose(responds, 'No data')
  await expect(label('Status')).toBeVisible()
  await expect(label('Address')).toHaveCount(0)
  await choose(responds, 'Text')
  await expect(label('Content type')).toBeVisible()
  await close()

  // One saved with only a content type is Text; picking JSON is kept, though it's what an unset one is.
  await page.getByText('Page', { exact: true }).first().dblclick()
  await expect(responds).toContainText('Text')
  await choose(responds, 'JSON')
  await expect(label('Content type')).toHaveCount(0)
  await close()

  // Authentication shows what each choice uses.
  await page.getByText('Called', { exact: true }).first().dblclick()
  const authentication = dialog.getByRole('combobox', { name: 'Authentication' })
  await expect(label('Secret').first()).toBeVisible()
  await expect(label('Algorithm')).toHaveCount(0)
  await choose(authentication, 'Signature')
  await expect(label('Algorithm')).toBeVisible()
  await dialog.screenshot({ path: test.info().outputPath('signature.png') })
  await choose(dialog.getByRole('combobox', { name: 'Signature format' }), 'Stripe')
  await expect(label('Algorithm')).toHaveCount(0)
  await choose(authentication, 'API key')
  await expect(label('Header')).toHaveCount(0)
  await expect(label('Signature format')).toHaveCount(0)
  await close()

  await page.keyboard.press('Control+s')
  await expect.poll(() => saved.length).toBe(1)
  const nodes = Object.fromEntries((saved[0] as { nodes: { id: string; settings: Record<string, unknown> }[] }).nodes.map(n => [n.id, n.settings]))
  expect(nodes.reply).toEqual({ body: 'Hi {{ body. }}', bodyFixed: true, respondsWith: 'text' })
  expect(nodes.old).toEqual({ contentType: 'text/html', body: '<b>Hi</b>', respondsWith: 'json' })
  expect(nodes.hook).toMatchObject({ check: 'apiKey', signature: 'stripe' })
})

test('A web hook\'s options are folded away, and show for the reply they are for', async ({ page }) => {
  const { saved } = await serve(page)
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name: 'hello', exact: true }).click()
  await page.getByText('Called', { exact: true }).first().dblclick()
  const dialog = page.getByRole('dialog')
  const label = (text: string) => dialog.getByText(text, { exact: true })
  const options = dialog.getByRole('button', { name: /^Options/ })
  const reply = dialog.getByRole('combobox', { name: 'Reply' })

  await expect(options).toHaveAttribute('aria-expanded', 'false')
  await expect(label('Allowed origins')).toHaveCount(0)
  await options.click()
  await expect(options).toHaveAttribute('aria-expanded', 'true')
  for (const name of ['Response code', 'No response body', 'Response data', 'Response data field name', 'Response headers', 'Allowed origins'])
    await expect(label(name)).toBeVisible()
  // Its Fixed switch is above the text, not a setting of its own.
  await expect(label('Response data is fixed')).toHaveCount(0)
  await choose(dialog.getByRole('combobox', { name: 'Response code' }), '404 Not Found')

  // When it's done, it reads the last step's item, not the call; at once, the call.
  const data = dialog.getByRole('combobox', { name: 'Response data', exact: true })
  await data.fill('{ "hi": {{ body.name }} }')
  await expect(dialog.getByText("Its value is worked out on the last step's first item, when the run is done.")).toBeVisible()
  await choose(reply, 'At once')
  await expect(dialog.getByTestId('expression-result')).toContainText('{"hi":"Jordan Lee"}')
  await expect(label('Response data field name')).toHaveCount(0)
  await dialog.screenshot({ path: test.info().outputPath('options.png') })

  // No body: nothing to say about one. A Respond node says it all itself.
  await dialog.getByRole('switch', { name: /No response body/ }).click()
  await expect(label('Response data')).toHaveCount(0)
  await choose(reply, 'Respond node')
  await expect(label('Response code')).toHaveCount(0)
  await expect(label('No response body')).toHaveCount(0)
  await expect(label('Response headers')).toBeVisible()
  await dialog.getByLabel('Allowed origins').fill('https://shop.example.com')
  await choose(reply, 'When done')
  await expect(options).toContainText('3 set')
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()

  await page.keyboard.press('Control+s')
  await expect.poll(() => saved.length).toBe(1)
  const settings = (saved[0] as { nodes: { id: string; settings: Record<string, unknown> }[] }).nodes.find(n => n.id === 'hook')!.settings
  expect(settings).toMatchObject({ responseCode: 'notFound', noBody: true, responseData: '{ "hi": {{ body.name }} }', allowedOrigins: 'https://shop.example.com' })

  // Something set: open when it's opened again.
  await page.getByText('Called', { exact: true }).first().dblclick()
  await expect(options).toHaveAttribute('aria-expanded', 'true')
})

test('File search has the File Explorer\'s search form, whose values can be expressions', async ({ page }) => {
  const { saved } = await serve(page)
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name: 'finds', exact: true }).click()
  await page.getByText('Find files', { exact: true }).first().dblclick()
  const dialog = page.getByRole('dialog')
  const form = dialog.getByTestId('file-search')
  const rows = form.locator('.search-criterion')
  const problems = form.getByTestId('file-search-problems')

  // What's saved is shown, as typed values; there's nothing to run here.
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('invoice')
  await expect(rows.first().getByRole('button', { name: 'Expression' })).toHaveAttribute('aria-pressed', 'false')
  await expect(form.getByRole('button', { name: 'Search', exact: true })).toHaveCount(0)
  await expect(problems).toHaveCount(0)

  // A new one needs a value; an expression shows its own, worked out on the call.
  await form.getByRole('button', { name: 'Add criterion' }).click()
  const name = rows.nth(1)
  await expect(name.getByRole('button', { name: 'Field' })).toContainText('Name')
  await expect(problems).toContainText('Name needs a value')
  await name.getByRole('button', { name: 'Expression' }).click()
  const value = name.getByRole('combobox', { name: 'Value' })
  await value.fill('{{ body.number }}')
  await expect(name.getByTestId('expression-result')).toContainText('INV-7')
  await expect(problems).toHaveCount(0)
  await value.fill('{{ body.number + }}')
  await expect(problems).toContainText("Name's value doesn't read")
  await value.fill('{{ body.number }}')
  await choose(name.getByRole('combobox', { name: 'Comparison' }), 'contains')
  await expect(value).toHaveValue('{{ body.number }}')

  // A record they're linked to, by an expression too.
  await form.getByRole('button', { name: /linked/i }).click()
  const link = form.locator('[data-slot="search-link"]')
  await link.getByRole('button', { name: 'Add criterion on the record' }).click()
  await expect(problems).toContainText("Customer's Name needs a value")
  await link.getByRole('button', { name: 'Expression' }).click()
  await link.getByRole('combobox', { name: 'Value' }).fill('{{ body.customer }}')
  await expect(problems).toHaveCount(0)
  await dialog.screenshot({ path: test.info().outputPath('file-search.png') })
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toBeHidden()

  await page.keyboard.press('Control+s')
  await expect.poll(() => saved.length).toBe(1)
  const settings = (saved[0] as { nodes: { id: string; settings: Record<string, unknown> }[] }).nodes.find(n => n.id === 'search')!.settings
  expect(settings.search).toEqual({
    criteria: [{ field: 'Tags', operator: 'In', values: ['invoice', 'paid'] }, { field: 'FileName', operator: 'Contains', value: '{{ body.number }}' }],
    linked: [{ model: 'Customer', criteria: [{ field: 'Name', operator: 'Contains', value: '{{ body.customer }}' }] }]
  })
})
