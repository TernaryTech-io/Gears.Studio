import { expect, test, type Page, type Route } from '@playwright/test'

// Account: who you are above three tabs (Account, Access, Preferences). The tab is in the address;
// back from linking an identity provider opens Access; Preferences sets Studio's light or dark,
// font and density, in this browser; the password changes in place. A small fake Gears server
// answers here.

const at = '2026-12-19T13:43:50Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })

async function fakeServer(page: Page) {
  const sent: { method: string; path: string; body: unknown }[] = []
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() !== 'GET') sent.push({ method: request.method(), path, body: request.postData() ? request.postDataJSON() : null })
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: false, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [], seat: 'Builder', breakGlass: false, lastSignIn: at })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/ai/status') return json(route, { available: false, reason: null, model: null })
    if (path === '/api/auth/logins') return json(route, { hasPassword: true, breakGlass: false, links: [{ providerId: 'p1', name: 'PocketId', slug: 'pocketid', enabled: true, linked: at }], available: [] })
    if (path === '/api/auth/second-factor') return json(route, { enabled: false, enabledAt: null, recoveryCodesLeft: 0, required: false, canUse: true })
    if (path === '/api/auth/password') return route.fulfill({ status: 204 })
    return json(route, request.method() === 'GET' ? [] : {}, request.method() === 'GET' ? 200 : 404)
  })
  return sent
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  page.setDefaultTimeout(15_000)
})

test('The tabs: Account first, the choice kept in the address', async ({ page }) => {
  await fakeServer(page)
  await page.goto('/account')
  await expect(page.getByRole('heading', { name: 'Pat Builder' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Account' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByLabel('Email')).toHaveValue('pat@example.com')
  await expect(page.getByLabel('Email')).toHaveAttribute('readonly', '')
  await expect(page.getByRole('button', { name: 'Upload a picture' })).toBeDisabled()

  await page.getByRole('tab', { name: 'Access' }).click()
  await expect(page).toHaveURL(/\?tab=access$/)
  await expect(page.getByText('Sign-in methods')).toBeVisible()
  await expect(page.getByTestId('second-factor-panel')).toBeVisible()
  await expect(page.getByText('Access tokens')).toBeVisible()
  await expect(page.getByText('Sessions', { exact: true })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('tab', { name: 'Access' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: 'Account' }).click()
  await expect(page).toHaveURL(/\/account$/)
})

test('Back from linking an identity provider, Access says how it went', async ({ page }) => {
  await fakeServer(page)
  await page.goto('/account?link=Linked&provider=pocketid')
  await expect(page.getByRole('tab', { name: 'Access' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('Linked. You can sign in with it now.')).toBeVisible()
  await expect(page).not.toHaveURL(/link=/)
  await expect(page.getByText('Sign-in methods')).toBeVisible()
})

test('The password changes in place', async ({ page }) => {
  const sent = await fakeServer(page)
  await page.goto('/account')
  await page.getByLabel('Current password').fill('old password 1')
  await page.getByLabel('New password').fill('a new password 2')
  await page.getByLabel('Confirm').fill('a new password 2')
  await page.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByText('Your password is changed.')).toBeVisible()
  expect(sent.find(s => s.path === '/api/auth/password')?.body).toEqual({ currentPassword: 'old password 1', newPassword: 'a new password 2' })
  await expect(page.getByLabel('New password')).toHaveValue('')
})

test('Preferences: light or dark, font and density, kept in this browser', async ({ page }) => {
  await fakeServer(page)
  await page.goto('/account?tab=preferences')
  const html = page.locator('html')
  await expect(html).toHaveAttribute('data-density', 'compact')

  await page.getByRole('button', { name: 'Dark', exact: true }).click()
  await expect(html).toHaveClass(/\bdark\b/)

  await page.getByRole('button', { name: /^Density/ }).click()
  await page.getByRole('radio', { name: /Spacious/ }).click()
  await expect(html).toHaveAttribute('data-density', 'spacious')
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: /^Font/ }).click()
  await page.getByRole('dialog').getByText('Lora', { exact: true }).click()
  await page.keyboard.press('Escape')
  const font = () => page.evaluate(() => getComputedStyle(document.body).fontFamily)
  await expect.poll(font).toContain('Lora')

  await page.reload()
  await expect(html).toHaveAttribute('data-density', 'spacious')
  await expect(html).toHaveClass(/\bdark\b/)
  await expect.poll(font).toContain('Lora')

  // AI is off here: the card says so, with no settings link for someone who isn't an admin.
  await expect(page.getByText('What the AI remembers about you')).toBeVisible()
  await expect(page.getByRole('link', { name: 'AI settings' })).toHaveCount(0)

  await page.getByRole('button', { name: 'Reset' }).click()
  await expect(html).toHaveAttribute('data-density', 'compact')
  await expect.poll(font).toContain('Inter')
  await expect(page.getByRole('button', { name: 'Reset' })).toBeDisabled()
})
