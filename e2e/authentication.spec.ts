import { expect, test, type Page, type Route } from '@playwright/test'

// Administration › Authentication: Settings (once the Sign-in page), Users, Groups and Log (the
// sign-ins), in the centered layout with the default tabs, as on Account. The tab is in the address,
// and the old /users and /sign-in-settings addresses come here. A small fake Gears server answers.

const at = '2026-12-19T13:43:50Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const user = (id: string, name: string, email: string, more: object = {}) => ({
  id, email, name, isAdmin: false, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [], seat: 'Builder',
  breakGlass: false, lastSignIn: at, secondFactor: false, ...more
})

async function fakeServer(page: Page) {
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, user('u1', 'Pat Admin', 'pat@example.com', { isAdmin: true }))
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 2, editorSeats: 0, viewers: 0, seats: 2 }, offline: false })
    if (path === '/api/sign-in-settings') return json(route, { passwordsForBreakGlassOnly: false, redirectBase: 'http://localhost:5180', ssoTokenDays: 90, requireSecondFactorForBreakGlass: false })
    if (path === '/api/users') return json(route, [user('u1', 'Pat Admin', 'pat@example.com', { isAdmin: true, breakGlass: true }), user('u2', 'Sam Builder', 'sam@example.com', { externalLogins: ['PocketId'] })])
    if (path === '/api/users/sign-ins') return json(route, [
      { at, userId: 'u2', email: 'sam@example.com', method: 'sso', outcome: 'Success', ip: '127.0.0.1', userAgent: null, provider: 'PocketId', detail: null },
      { at, userId: null, email: '', method: 'sso', outcome: 'SsoFailed', ip: '::1', userAgent: null, provider: 'PocketId', detail: 'invalid_request' }
    ])
    if (path === '/api/groups') return json(route, [{ id: 'g1', name: 'gears-builders', description: null, members: [{ userId: 'u2', source: null }], projects: [] }])
    return json(route, request.method() === 'GET' ? [] : {}, request.method() === 'GET' ? 200 : 404)
  })
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  page.setDefaultTimeout(15_000)
})

test('Settings, Users, Groups and Log, the tab kept in the address', async ({ page }) => {
  await fakeServer(page)
  await page.goto('/authentication')
  await expect(page.getByRole('heading', { name: 'Authentication', level: 1 })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('Passwords', { exact: true })).toBeVisible()
  await expect(page.getByText('Identity providers', { exact: true })).toBeVisible()

  await page.getByRole('tab', { name: 'Users' }).click()
  await expect(page).toHaveURL(/\?tab=users$/)
  await expect(page.getByText('All users')).toBeVisible()
  await expect(page.getByText('sam@example.com')).toBeVisible()
  await page.getByRole('button', { name: 'New user' }).click()
  await expect(page.getByRole('dialog', { name: 'New user' })).toBeVisible()
  await page.keyboard.press('Escape')

  await page.getByRole('tab', { name: 'Groups' }).click()
  await expect(page).toHaveURL(/\?tab=groups$/)
  await expect(page.getByText('gears-builders')).toBeVisible()

  await page.getByRole('tab', { name: 'Log' }).click()
  await expect(page).toHaveURL(/\?tab=log$/)
  await expect(page.getByText('Sign-ins', { exact: true })).toBeVisible()
  await expect(page.getByText('Failed a check')).toBeVisible()

  await page.reload()
  await expect(page.getByRole('tab', { name: 'Log' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'Settings' }).click()
  await expect(page).toHaveURL(/\/authentication$/)
})

test('The old Users and Sign-in addresses come to their tabs', async ({ page }) => {
  await fakeServer(page)
  await page.goto('/users')
  await expect(page).toHaveURL(/\/authentication\?tab=users$/)
  await expect(page.getByRole('tab', { name: 'Users' })).toHaveAttribute('aria-selected', 'true')
  await page.goto('/sign-in-settings')
  await expect(page).toHaveURL(/\/authentication$/)
  await expect(page.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true')
  // The breadcrumbs name it.
  await expect(page.getByRole('navigation', { name: 'breadcrumb' })).toContainText('Authentication')
  await page.screenshot({ path: test.info().outputPath('authentication.png') })
})
