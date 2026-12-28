import { expect, test, type Page, type Route } from '@playwright/test'

// Administration › Settings: Package feeds, Connectors and AI, once three pages, in the centered
// layout with the default tabs, as on Account. The tab is in the address; the old /package-feeds,
// /connectors and /ai addresses come here. The tabs' own work has its specs (package-feeds,
// ai-settings). A small fake Gears server answers here.

const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

async function fakeServer(page: Page) {
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Admin', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/package-feeds') return json(route, [{ name: 'nuget.org', source: 'https://api.nuget.org/v3/index.json', userName: null, hasPassword: false }])
    if (path === '/api/ai/settings') return json(route, { enabled: false, protocol: 'Messages', baseAddress: null, hasKey: false, model: null, maxOutputTokens: null, access: 'Builders', monthlyTokenLimit: null })
    if (path === '/api/ai/usage') return json(route, { from: '2026-12-01T00:00:00Z', requests: 0, inputTokens: 0, outputTokens: 0, limit: null, users: [] })
    return json(route, request.method() === 'GET' ? [] : {}, request.method() === 'GET' ? 200 : 404)
  })
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  page.setDefaultTimeout(15_000)
})

test('Package feeds, Connectors and AI, the tab kept in the address', async ({ page }) => {
  await fakeServer(page)
  await page.goto('/settings')
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Package feeds' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Name of feed 1')).toHaveValue('nuget.org')

  await page.getByRole('tab', { name: 'Connectors' }).click()
  await expect(page).toHaveURL(/\?tab=connectors$/)
  await expect(page.getByText('Install from a feed')).toBeVisible()
  await expect(page.getByText('No connectors are installed yet.')).toBeVisible()

  await page.getByRole('tab', { name: 'AI' }).click()
  await expect(page).toHaveURL(/\?tab=ai$/)
  await expect(page.getByText('Offer AI in the Studio')).toBeVisible()

  await page.reload()
  await expect(page.getByRole('tab', { name: 'AI' })).toHaveAttribute('aria-selected', 'true')

  // Connectors' link to the feeds opens their tab.
  await page.getByRole('tab', { name: 'Connectors' }).click()
  await page.getByRole('link', { name: 'Package feeds' }).click()
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByRole('tab', { name: 'Package feeds' })).toHaveAttribute('aria-selected', 'true')
})

test('The old Package feeds, Connectors and AI addresses come to their tabs', async ({ page }) => {
  await fakeServer(page)
  for (const [old, tab, url] of [['/package-feeds', 'Package feeds', /\/settings$/], ['/connectors', 'Connectors', /\/settings\?tab=connectors$/], ['/ai', 'AI', /\/settings\?tab=ai$/]] as const) {
    await page.goto(old)
    await expect(page).toHaveURL(url)
    await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true')
  }
  await expect(page.getByRole('navigation', { name: 'breadcrumb' })).toContainText('Settings')
})
