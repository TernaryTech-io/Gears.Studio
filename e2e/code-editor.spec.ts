import { expect, test, type Page, type Route } from '@playwright/test'

// A Script node's code editor: on the canvas's page and in the Page Builder the page has keys of its own
// (Space pans, Backspace and Delete remove), which typing in the editor must not set off; and a
// selection must show on its background, light or dark. A small fake Gears server answers here.

const at = '2027-01-01T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const project = { id: 'p1', name: 'Shop', slug: 'shop', description: null, rootNamespace: 'Shop', provider: 'Sqlite', role: 'Owner', created: at }
const field = (name: string, label: string, extra: Record<string, unknown> = {}) => ({ name, type: 'text', label, description: null, required: false, ...extra })
const node = (k: string, name: string, kind: string, settings: unknown[], extra: Record<string, unknown> = {}) =>
  ({ key: k, name, category: kind === 'Trigger' ? 'Triggers' : 'Extract', description: null, gather: 'Item', changesShape: false, outputs: ['Success', 'Failure'], settings, assembly: null, kind, standard: true, usage: 'Any', workerOnly: false, ...extra })
const pipelineOnly = { usage: 'Pipeline' }
const nodeTypes = [
  node('ManualTrigger', 'Manual', 'Trigger', []),
  node('Script', 'Code', 'Core', [field('script', 'Script', { picks: 'script' })])
]
const retry = { attempts: 1, delaySeconds: 5, whenQuiet: false }
const step = (id: string, type: string, name: string, y: number, settings = {}) => ({ id, type, name, worker: 'default', settings, retry, position: { x: 320, y } })
const flow = {
  name: 'load', description: null, stages: [], connections: [],
  nodes: [step('code', 'Script', 'Work it out', 40, { script: 'return item' })]
}
async function serve(page: Page) {
  const saved: { nodes: { id: string; settings: Record<string, unknown> }[] }[] = []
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
      return json(route, { document: { interface: 'IShop', dataSources: [], models: [] }, provider: 'Sqlite', canEdit: true, build: { builtCommit: 'abc', saves: 0, since: null, changes: [], needsConfirmation: false } })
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
    if (path.endsWith('/check')) return json(route, [])
    if (path === '/api/projects/p1/converters') return json(route, { commit: 'abc', converters: [], uses: [] })
    if (path === '/api/projects/p1/environments/development/storages') return json(route, { commit: 'abc', kinds: [], storages: [] })
    if (path.startsWith('/api/projects/p1/automation-groups/')) return json(route, { groups: [] })
    return json(route, request.method() === 'GET' ? [] : {})
  })
  await page.setViewportSize({ width: 1440, height: 1000 })
  page.setDefaultTimeout(10_000)
  return { saved }
}
test.setTimeout(40_000)

async function openScript(page: Page) {
  await page.goto('/projects/p1/pipelines', { timeout: 25_000 })
  await page.getByRole('button', { name: 'load', exact: true }).click()
  await page.getByText('Work it out', { exact: true }).first().dblclick()
  const dialog = page.getByRole('dialog')
  const lines = dialog.locator('.monaco-editor .view-lines').first()
  await expect(lines).toContainText('return')
  await lines.click()
  return { dialog, lines }
}

test('Space, Backspace and Delete type in the code editor, and do nothing to the canvas', async ({ page }) => {
  const { saved } = await serve(page)
  const { dialog, lines } = await openScript(page)
  await page.keyboard.press('Control+A')
  await page.keyboard.press('Delete')
  await page.keyboard.type('const  a = 1 2')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Space')
  await page.keyboard.type('+ 3')
  // Monaco draws a space as a no-break one.
  await expect.poll(async () => (await lines.innerText()).replace(/\u00a0/g, ' ')).toBe('const  a = 1 + 3')

  // The large editor is the same.
  await dialog.getByRole('button', { name: 'Open Script in a larger editor' }).click()
  const large = page.getByRole('dialog').last().locator('.monaco-editor .view-lines').first()
  await large.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Space')
  await page.keyboard.type('+ 4')
  await expect.poll(async () => (await large.innerText()).replace(/\u00a0/g, ' ')).toBe('const  a = 1 + 3 + 4')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await page.keyboard.press('Escape')

  await expect(page.getByText('Work it out', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => saved.length).toBe(1)
  expect(saved[0].nodes.map(n => n.settings)).toEqual([{ script: 'const  a = 1 + 3 + 4' }])
})

for (const scheme of ['light', 'dark'] as const)
  test(`Selected code stands out from the editor's background (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await serve(page)
    const { dialog } = await openScript(page)
    await page.keyboard.press('Control+A')
    const selected = dialog.locator('.monaco-editor .selected-text').first()
    await expect(selected).toBeVisible()
    await page.screenshot({ path: test.info().outputPath(`selection-${scheme}.png`), animations: 'disabled' })
    const { ratio, text } = await selected.evaluate(element => {
      const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!
      const draw = (...colors: string[]) => {
        canvas.clearRect(0, 0, 1, 1)
        for (const color of colors) { canvas.fillStyle = color; canvas.fillRect(0, 0, 1, 1) }
        const [r, g, b] = [...canvas.getImageData(0, 0, 1, 1).data].map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
      }
      const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      const editor = element.closest('.monaco-editor')!
      const back = getComputedStyle(editor.querySelector('.monaco-editor-background')!).backgroundColor
      const on = draw(back, getComputedStyle(element).backgroundColor)
      const word = getComputedStyle(editor.querySelector('.view-line span span')!).color
      return { ratio: contrast(draw(back), on), text: contrast(on, draw(word)) }
    })
    console.log(scheme, ratio.toFixed(2), text.toFixed(2))
    expect(ratio).toBeGreaterThan(1.5)
    expect(text).toBeGreaterThan(3)
  })
