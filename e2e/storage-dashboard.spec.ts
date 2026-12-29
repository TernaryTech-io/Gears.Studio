import { expect, test, type Page, type Route } from '@playwright/test'

// File Storage › Storage Dashboard: in the project dashboard's centered column, with four totals in a
// row (two by two where it's narrow). A small fake Gears server answers here.

const at = '2026-12-28T10:00:00Z'
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
const file = (id: string, fileName: string, size: number, dataSource: string) => ({ id, fileName, size, dataSource, mimeType: 'text/csv', uploadedAt: at, uploadedBy: 'Pat Builder' })

async function serve(page: Page) {
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1') return json(route, { id: 'p1', name: 'Field Desk', slug: 'field-desk', description: null, rootNamespace: 'FieldDesk', provider: 'Sqlite', role: 'Owner', created: at })
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/projects/p1/app-builder') return json(route, { hasApplication: true })
    if (path === '/api/projects/p1/environments/development/files/totals') return json(route, {
      available: true, message: null, files: 2, bytes: 22_100_000, deletedFiles: 1, deletedBytes: 165_888, orphanedFiles: 0, orphanedBytes: 0, dataSourceFiles: 2, dataSourceBytes: 22_100_000,
      byType: [{ label: 'text/csv', files: 2, bytes: 22_100_000 }], byMonth: [{ label: '2026-12', files: 2, bytes: 22_100_000 }],
      largest: [file('f1', 'MOCK_DATA.csv', 21_900_000, 'MOCK DATA'), file('f2', 'employee.csv', 165_888, 'employee-csv')]
    })
    return json(route, [])
  })
  page.setDefaultTimeout(15_000)
}

for (const [width, height, perRow] of [[1656, 932, 4], [900, 900, 2], [390, 844, 1]] as const) {
  test(`At ${width} wide, the totals are ${perRow} to a row, in the dashboard's column`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await serve(page)
    await page.goto('/projects/p1')
    const heading = (await page.getByTestId('dashboard-heading').boundingBox())!
    await page.goto('/projects/p1/storage')
    const cards = page.locator('[data-slot=stat-card]')
    await expect(cards).toHaveText([/^Files/, /^Total size/, /^Orphaned/, /^Deleted/])
    const boxes = await cards.evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, height: r.height } }))
    expect(boxes.filter(b => b.y === boxes[0]!.y)).toHaveLength(perRow)
    // All as tall, and no caption on a second line.
    expect(new Set(boxes.map(b => Math.round(b.height))).size).toBe(1)
    expect(boxes[0]!.height).toBeLessThan(110)
    expect(Math.abs(boxes[0]!.x - heading.x)).toBeLessThanOrEqual(1)
    expect(Math.abs(Math.max(...boxes.map(b => b.right)) - (heading.x + heading.width))).toBeLessThanOrEqual(1)
    await expect(page.locator('[data-slot=page-footer]')).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
    await page.waitForTimeout(1200)
    await page.screenshot({ path: test.info().outputPath(`storage-${width}.png`), fullPage: true })
  })
}
