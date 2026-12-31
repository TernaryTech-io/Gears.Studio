import { expect, test, type Locator, type Page, type Route } from '@playwright/test'

// The pipeline canvas (PipelineCanvas.vue, on Vue Flow): what's dragged, connected, deleted, dropped
// and resized on it is what's saved. A small fake Gears server answers here.

const at = '2026-12-25T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const retry = { attempts: 1, delaySeconds: 5, whenQuiet: false }
const type = (key: string, name: string, kind: string, outputs: string[]) => ({
  key, name, category: kind, description: `${name}.`, gather: 'Item', changesShape: false, outputs, settings: [], assembly: null, kind, standard: true
})
const nodeTypes = [type('ManualTrigger', 'Manual', 'Trigger', ['Success']), type('SetValues', 'Set values', 'Transform', ['Success', 'Failure']),
  { ...type('WebHookTrigger', 'Web hook', 'Trigger', ['Success']), usage: 'Workflow' }, { ...type('Respond', 'Respond', 'Core', ['Success']), usage: 'Workflow' },
  { ...type('Code', 'Code', 'Core', ['Success']), usage: 'Pipeline', workerOnly: true }]
const node = (id: string, x: number, y: number, extra: Record<string, unknown> = {}) =>
  ({ id, type: id === 'start' ? 'ManualTrigger' : 'SetValues', name: id, worker: 'default', settings: {}, retry, position: { x, y }, ...extra })
/** Three nodes, one connection, and a group around the last node. */
const open = {
  name: 'open', description: null, stages: [], connections: [{ from: 'start', output: 'Success', to: 'first' }],
  nodes: [node('start', 40, 40), node('first', 360, 40), node('last', 360, 320)],
  groups: [{ id: 'group-1', label: 'Around', x: 320, y: 264, width: 320, height: 240, color: null }]
}
const staged = {
  name: 'staged', description: null, stages: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }], connections: [],
  nodes: [node('first', 32, 80, { stage: 'one' })]
}
/** A pipeline with a trigger only workflows have, from before it wasn't offered there. */
const hooked = { name: 'hooked', description: null, stages: [], connections: [], nodes: [{ ...node('first', 40, 40), type: 'WebHookTrigger' }] }
type Flow = {
  nodes: { id: string; type: string; stage?: string; position: { x: number; y: number } }[]
  connections: { from: string; output: string; to: string }[]
  groups: { id: string; x: number; y: number; width: number; height: number }[] | null
}

async function serve(page: Page, role = 'Owner') {
  const saved: Flow[] = []
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1') return json(route, { id: 'p1', name: 'Shop', slug: 'shop', description: null, rootNamespace: 'Shop', provider: 'Sqlite', role, created: at })
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/projects/p1/app-builder') return json(route, { hasApplication: true })
    if (path === '/api/projects/p1/page-builder/data') return json(route, { sources: [], queries: [] })
    if (path === '/api/projects/p1/model')
      return json(route, { document: { interface: 'IShop', models: [] }, provider: 'Sqlite', canEdit: true, build: { builtCommit: 'abc', saves: 0, since: null, changes: [], needsConfirmation: false } })
    if (path === '/api/projects/p1/nodes') return json(route, { commit: 'abc', described: true, since: null, builtAt: null, nodeTypes, pipelines: [], unreadable: [], packages: [] })
    if (path === '/api/projects/p1/workflows')
      return json(route, { commit: 'abc', pipelines: [open, staged].map(f => ({ name: f.name, description: null, nodes: f.nodes.length, connections: f.connections.length, workers: [] })), unreadable: [] })
    if (path === '/api/projects/p1/pipelines')
      return json(route, { commit: 'abc', pipelines: [{ name: 'hooked', description: null, nodes: 1, connections: 0, workers: [] }], unreadable: [] })
    if (path === '/api/projects/p1/pipelines/hooked') return json(route, { commit: 'abc', pipeline: hooked, issues: [] })
    for (const flow of [open, staged]) {
      if (path !== `/api/projects/p1/workflows/${flow.name}`) continue
      if (request.method() === 'GET') return json(route, { commit: 'abc', pipeline: flow, issues: [] })
      const { workflow } = request.postDataJSON() as { workflow: Flow }
      saved.push(workflow)
      return json(route, { commit: 'def', pipeline: workflow, issues: [] })
    }
    if (path.endsWith('/check')) return json(route, [])
    if (path === '/api/projects/p1/converters') return json(route, { commit: 'abc', converters: [], uses: [] })
    if (path === '/api/projects/p1/environments/development/storages') return json(route, { commit: 'abc', kinds: [], storages: [] })
    if (path.startsWith('/api/projects/p1/automation-groups/')) return json(route, { groups: [] })
    return json(route, request.method() === 'GET' ? [] : {})
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  page.setDefaultTimeout(15_000)
  return saved
}

const nodeOf = (page: Page, id: string) => page.locator(`.vue-flow__node[data-id="${id}"]`)
const edges = (page: Page) => page.locator('.vue-flow__edge')
async function box(locator: Locator) {
  const b = await locator.boundingBox()
  expect(b).not.toBeNull()
  return b!
}
/** Opens a flow, and waits until its first fit is over. */
async function show(page: Page, name = 'open') {
  await page.goto('/projects/p1/workflows')
  await page.getByRole('button', { name, exact: true }).click()
  await expect(nodeOf(page, 'first')).toBeVisible()
  let last = ''
  await expect.poll(async () => { const now = JSON.stringify(await box(nodeOf(page, 'first'))); const same = now === last; last = now; return same }, { intervals: [150] }).toBe(true)
}
/** The canvas's zoom: a node card is 220 wide at 1. */
const zoomOf = async (page: Page, id = 'first') => (await box(nodeOf(page, id))).width / 220
async function drag(page: Page, from: { x: number; y: number }, dx: number, dy: number, during?: () => Promise<void>) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 6 })
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 6 })
  await during?.()
  await page.mouse.up()
}
async function save(page: Page, saved: Flow[]) {
  const before = saved.length
  await page.getByRole('button', { name: 'Save' }).first().click()
  await expect.poll(() => saved.length).toBe(before + 1)
  return saved.at(-1)!
}
const at_ = (flow: Flow, id: string) => flow.nodes.find(n => n.id === id)!.position

test('A dragged node follows the pointer, stays where it is dropped, on the grid, and is saved there', async ({ page }) => {
  const saved = await serve(page)
  await show(page)
  const zoom = await zoomOf(page)
  const start = await box(nodeOf(page, 'first'))
  await drag(page, { x: start.x + 60, y: start.y + 14 }, 96 * zoom, 64 * zoom, async () => {
    const now = await box(nodeOf(page, 'first'))
    expect(now.x - start.x).toBeGreaterThan(60 * zoom)
  })
  const dropped = await box(nodeOf(page, 'first'))
  expect(Math.abs(dropped.x - start.x - 96 * zoom)).toBeLessThan(12 * zoom)
  const flow = await save(page, saved)
  const moved = at_(flow, 'first')
  expect(Math.abs(moved.x - 456)).toBeLessThanOrEqual(8)
  expect(Math.abs(moved.y - 104)).toBeLessThanOrEqual(8)
  expect([moved.x % 8, moved.y % 8]).toEqual([0, 0])
  expect(at_(flow, 'last')).toEqual({ x: 360, y: 320 })
})

test('A group moves with the nodes inside it, and only those', async ({ page }) => {
  const saved = await serve(page)
  await show(page)
  const zoom = await zoomOf(page)
  const group = await box(nodeOf(page, 'group:group-1'))
  const inside = await box(nodeOf(page, 'last'))
  await drag(page, { x: group.x + group.width - 40 * zoom, y: group.y + 12 * zoom }, 80 * zoom, 40 * zoom, async () => {
    expect((await box(nodeOf(page, 'last'))).x - inside.x).toBeGreaterThan(50 * zoom)
  })
  const flow = await save(page, saved)
  const g = flow.groups![0]!
  expect(g.x).toBeGreaterThan(376)
  expect({ x: at_(flow, 'last').x - 360, y: at_(flow, 'last').y - 320 }).toEqual({ x: g.x - 320, y: g.y - 264 })
  expect(at_(flow, 'first')).toEqual({ x: 360, y: 40 })
})

test('Dragging from an output to a node connects them', async ({ page }) => {
  const saved = await serve(page)
  await show(page)
  await expect(edges(page)).toHaveCount(1)
  const from = await box(nodeOf(page, 'first').locator('.vue-flow__handle[data-handleid="Failure"]'))
  const to = await box(nodeOf(page, 'last').locator('.vue-flow__handle.target'))
  const a = { x: from.x + from.width / 2, y: from.y + from.height / 2 }
  await drag(page, a, to.x + to.width / 2 - a.x, to.y + to.height / 2 - a.y)
  await expect(edges(page)).toHaveCount(2)
  await expect(page.locator('.vue-flow__edge.pipeline-edge.failure')).toHaveCount(1)
  expect((await save(page, saved)).connections).toEqual([...open.connections, { from: 'first', output: 'Failure', to: 'last' }])
})

test('Delete removes the selected connection, and a node with its connections', async ({ page }) => {
  const saved = await serve(page)
  await show(page)
  // The connection: a click on the middle of its line.
  const line = await box(edges(page).locator('.vue-flow__edge-path'))
  await page.mouse.click(line.x + line.width / 2, line.y + line.height / 2)
  await expect(page.locator('.vue-flow__edge.selected')).toHaveCount(1)
  await page.keyboard.press('Delete')
  await expect(edges(page)).toHaveCount(0)
  await expect(page.getByText('Unsaved changes')).toBeVisible()

  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(edges(page)).toHaveCount(1)
  await nodeOf(page, 'first').click({ position: { x: 60, y: 14 } })
  await expect(nodeOf(page, 'first').locator('.pipeline-node.selected')).toBeVisible()
  await page.keyboard.press('Delete')
  await expect(nodeOf(page, 'first')).toHaveCount(0)
  await expect(edges(page)).toHaveCount(0)
  const flow = await save(page, saved)
  expect(flow.nodes.map(n => n.id)).toEqual(['start', 'last'])
  expect(flow.connections).toEqual([])
})

test('A click selects one node, the arrow keys move it, and the pane lets it go', async ({ page }) => {
  const saved = await serve(page)
  await show(page)
  await nodeOf(page, 'last').click({ position: { x: 60, y: 14 } })
  await expect(page.locator('.pipeline-node.selected')).toHaveCount(1)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowDown')
  await expect(nodeOf(page, 'last').locator('.pipeline-node.selected')).toBeVisible()
  const pane = await box(page.locator('.pipeline-canvas'))
  await page.mouse.click(pane.x + 30, pane.y + 30)
  await expect(page.locator('.pipeline-node.selected')).toHaveCount(0)
  expect(at_(await save(page, saved), 'last')).toEqual({ x: 368, y: 360 })
})

test('A node type dropped on the canvas is added under the pointer', async ({ page }) => {
  const saved = await serve(page)
  await show(page)
  const zoom = await zoomOf(page)
  const first = await box(nodeOf(page, 'first'))
  const to = { x: first.x - 250 * zoom, y: first.y + 330 * zoom }
  await page.locator('.pipeline-canvas').evaluate((el, p) => {
    const data = new DataTransfer()
    data.setData('application/x-gears-node-type', 'SetValues')
    for (const type of ['dragover', 'drop'])
      el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, dataTransfer: data }))
  }, to)
  await expect(page.locator('.vue-flow__node-pipeline')).toHaveCount(4)
  const flow = await save(page, saved)
  const added = flow.nodes[3]!
  expect(added.type).toBe('SetValues')
  // The pointer is over the middle of its top: 110 across and 24 down.
  expect(Math.abs(added.position.x - (360 - 250 - 110))).toBeLessThanOrEqual(8)
  expect(Math.abs(added.position.y - (40 + 330 - 24))).toBeLessThanOrEqual(8)
})

test('A group is resized from its corner, and one is drawn with its label ready to type', async ({ page }) => {
  const saved = await serve(page)
  await show(page)
  const zoom = await zoomOf(page)
  const corner = await box(nodeOf(page, 'group:group-1').locator('.canvas-group-resize'))
  await drag(page, { x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 }, 80 * zoom, 40 * zoom)
  await page.getByRole('button', { name: 'Group', exact: true }).click()
  const start = await box(nodeOf(page, 'start'))
  await drag(page, { x: start.x - 20 * zoom, y: start.y + 160 * zoom }, 200 * zoom, 120 * zoom)
  const label = page.getByLabel('The group\'s label')
  await expect(label).toBeFocused()
  await page.keyboard.type('Drawn')
  await page.keyboard.press('Enter')
  await expect(page.locator('.canvas-group-label', { hasText: 'Drawn' })).toBeVisible()
  const flow = await save(page, saved)
  expect(flow.groups).toHaveLength(2)
  expect(Math.abs(flow.groups![0]!.width - 400)).toBeLessThanOrEqual(8)
  expect(Math.abs(flow.groups![0]!.height - 280)).toBeLessThanOrEqual(8)
  expect(Math.abs(flow.groups![1]!.x - 20)).toBeLessThanOrEqual(8)
  expect(Math.abs(flow.groups![1]!.width - 200)).toBeLessThanOrEqual(8)
})

test('Show the nodes brings everything into view, at no more than full size', async ({ page }) => {
  await serve(page)
  await show(page)
  const canvas = await box(page.locator('.pipeline-canvas'))
  const within = async () => {
    for (const id of ['start', 'first', 'last', 'group:group-1']) {
      const b = await box(nodeOf(page, id))
      if (b.x < canvas.x || b.y < canvas.y || b.x + b.width > canvas.x + canvas.width || b.y + b.height > canvas.y + canvas.height) return false
    }
    return await zoomOf(page) <= 1.001
  }
  expect(await within()).toBe(true)
  for (let i = 0; i < 4; i++) await page.locator('.vue-flow__controls-zoomin').click()
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(1.2)
  await page.getByRole('button', { name: 'Show the nodes' }).click()
  await expect.poll(within).toBe(true)
})

test('A node dragged into another lane moves to that stage', async ({ page }) => {
  const saved = await serve(page)
  await show(page, 'staged')
  await expect(page.locator('.pipeline-lane-title')).toHaveText(['One', 'Two'])
  const zoom = await zoomOf(page)
  const start = await box(nodeOf(page, 'first'))
  await drag(page, { x: start.x + 60, y: start.y + 14 }, 304 * zoom, 0)
  expect((await save(page, saved)).nodes[0]!.stage).toBe('two')
})

test('A viewer sees the canvas and can change nothing', async ({ page }) => {
  await serve(page, 'Viewer')
  await show(page)
  await expect(edges(page)).toHaveCount(1)
  const start = await box(nodeOf(page, 'group:group-1'))
  await drag(page, { x: start.x + start.width - 40, y: start.y + 12 }, 0, 0)
  await nodeOf(page, 'first').click({ position: { x: 60, y: 14 } })
  await page.keyboard.press('Delete')
  await expect(nodeOf(page, 'first')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add a node' })).toHaveCount(0)
  await expect(page.getByText('Unsaved changes')).toHaveCount(0)
})

test('The node list offers a pipeline and a workflow what each can run', async ({ page }) => {
  await serve(page)
  const list = page.getByRole('complementary', { name: 'Node types' })
  const offered = async (words: string) => {
    await list.getByRole('textbox', { name: 'Search nodes' }).fill(words)
    return list.locator('.node-panel-item')
  }
  // A workflow: the web hook and Respond, not Code.
  await show(page)
  await page.getByRole('button', { name: 'Add a node' }).click()
  await expect(await offered('web hook')).toHaveCount(1)
  await expect(await offered('respond')).toHaveCount(1)
  await expect(await offered('code')).toHaveCount(0)
  // A pipeline: the reverse. One that has a web hook already still shows what it is.
  await page.goto('/projects/p1/pipelines')
  await page.getByRole('button', { name: 'hooked', exact: true }).click()
  await nodeOf(page, 'first').dblclick({ position: { x: 60, y: 14 } })
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Web hook · Trigger')).toBeVisible()
  await expect(dialog.getByText('has no node type')).toHaveCount(0)
  // Not Escape: the window opens on Execute step, whose tooltip would take the first one.
  await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Add a node' }).click()
  await expect(await offered('code')).toHaveCount(1)
  await expect(await offered('manual')).toHaveCount(1)
  await expect(await offered('web hook')).toHaveCount(0)
  await expect(await offered('respond')).toHaveCount(0)
})
