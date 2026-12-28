import { expect, test, type Locator, type Page, type Route } from '@playwright/test'

// Environment › Members, Vault and Mail, in the centered column: Members with a tab for its users,
// groups and app access; Mail saved from the footer bar, its test email sent from the page.
// A small fake Gears server answers, keeping what it's sent.

const at = '2026-11-29T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const environment = (slug: string, name: string, order: number) => ({ slug, name, description: null, order, configured: true, isDefault: order === 0, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 })
const server = { host: 'smtp.example.com', port: 587, security: 'Auto', user: 'orders@example.com', passwordSecret: 'Smtp.Password', fromAddress: 'orders@example.com', fromName: 'Example Shop' }
const members = [
  { userId: 'u1', email: 'pat@example.com', name: 'Pat Builder', role: 'Owner', direct: 'Owner', via: [] },
  { userId: 'u2', email: 'a.rather.long.address@northern-region.example.com', name: 'Sam Rivers', role: 'Builder', direct: 'Viewer', via: [{ groupId: 'g1', name: 'Ops', role: 'Builder' }] }
]
const secrets = [
  { name: 'Smtp.Password', description: 'The mail server\'s password', hasValue: true, updatedAt: at, updatedBy: 'Pat Builder', shape: null },
  { name: 'Stripe.ApiKey', description: 'The live API key for payments, used by the checkout page', hasValue: false, updatedAt: null, updatedBy: null, shape: null }
]

async function serve(page: Page, role = 'Owner') {
  const sent: string[] = []
  const mail: Record<string, unknown> = { development: server, production: null }
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const method = request.method()
    const path = new URL(request.url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: false, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1/build') return json(route, { commit: 'c1', saves: 0, parts: [], changes: [], needsConfirmation: false })
    if (method !== 'GET') sent.push(`${method} ${path.replace('/api/projects/p1/', '')} ${request.postData() ?? ''}`.trim())
    if (path === '/api/projects/p1') return json(route, { id: 'p1', name: 'Expenses', slug: 'expenses', description: null, rootNamespace: 'Expenses', provider: 'Sqlite', role, created: at })
    if (path === '/api/projects/p1/environments') return json(route, [environment('development', 'Development', 0), environment('production', 'Production', 1)])
    if (path === '/api/projects/p1/members') return json(route, members)
    if (method === 'PUT' && path.startsWith('/api/projects/p1/members/')) return json(route, members[1])
    if (path === '/api/users/directory') return json(route, [...members.map(m => ({ id: m.userId, email: m.email, name: m.name })), { id: 'u3', email: 'kim@example.com', name: 'Kim Vale' }])
    if (path === '/api/groups/names') return json(route, [{ id: 'g1', name: 'Ops' }, { id: 'g2', name: 'Finance' }])
    if (path === '/api/projects/p1/groups') return json(route, [{ groupId: 'g1', name: 'Ops', role: 'Builder', members: 3 }])
    if (path === '/api/projects/p1/app-grants') return json(route, [{ id: 'a1', environment: 'development', userId: null, groupId: 'g2', name: 'Finance', email: null, members: 4 }])
    const [, slug, rest] = /^\/api\/projects\/p1\/environments\/(\w+)\/(.+)$/.exec(path) ?? []
    if (rest === 'groups') return json(route, [{ name: 'Finance', mapped: false, groups: [{ id: 'g2', name: 'Finance' }], members: ['u2'], used: true }])
    if (rest === 'vault') return json(route, { available: true, message: null, secrets })
    if (rest === 'mail/test') return json(route, { to: 'pat@example.com', server: 'smtp.example.com' })
    if (rest === 'mail') {
      if (method === 'PUT') mail[slug!] = request.postDataJSON()
      if (method === 'DELETE') { mail[slug!] = null; return route.fulfill({ status: 204 }) }
      return json(route, { settings: mail[slug!], updatedAt: mail[slug!] ? at : null, updatedBy: mail[slug!] ? 'Pat Builder' : null, problem: null })
    }
    return json(route, method === 'GET' ? [] : {}, method === 'GET' ? 200 : 404)
  })
  await page.setViewportSize({ width: 1600, height: 900 })
  page.setDefaultTimeout(20_000)
  return sent
}
const footer = (page: Page) => page.locator('#project-actions')
const saveIn = (page: Page) => footer(page).getByRole('button', { name: 'Save', exact: true })
/** Opens the page; the first load of a run is slow, as Vite prepares it. */
async function open(page: Page, address: string, title: string) {
  await page.goto(`/projects/p1/${address}`)
  await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible({ timeout: 60_000 })
}
/** In the column in the middle of the page, with nothing in it cut off or sticking out. */
async function centered(page: Page, card: Locator, last?: Locator) {
  const [c, main] = [(await card.boundingBox())!, (await page.locator('main').last().boundingBox())!]
  expect(c.width).toBeLessThanOrEqual(896)
  expect(Math.abs(c.x + c.width / 2 - (main.x + main.width / 2))).toBeLessThanOrEqual(8)
  if (last) {
    const l = (await last.boundingBox())!
    expect(l.x + l.width).toBeLessThanOrEqual(c.x + c.width)
  }
}
const shot = (page: Page, name: string) => page.screenshot({ path: test.info().outputPath(`${name}.png`) })

test('Members has its users, groups and app access in tabs, in the centered column', async ({ page }) => {
  const sent = await serve(page)
  await open(page, 'members', 'Members')
  await expect(page.getByRole('tab')).toHaveText(['Users', 'Groups', 'App Access'])
  const users = page.getByTestId('members')
  await expect(users).toContainText('Builder through Ops')
  await centered(page, users, page.getByRole('button', { name: 'Remove Sam Rivers' }))
  await expect(page.getByText('Groups with a role')).toHaveCount(0)
  await shot(page, 'users')

  await users.getByRole('button', { name: 'User to add' }).click()
  await page.getByRole('option', { name: /Kim Vale/ }).click()
  await users.getByRole('button', { name: 'Add', exact: true }).click()
  await expect.poll(() => sent).toEqual(['PUT members/u3 {"role":"Viewer"}'])

  await expect(page.getByText('Request failed')).toHaveCount(0)

  await page.getByRole('tab', { name: 'Groups' }).click()
  await expect(page).toHaveURL(/\?tab=groups$/)
  await expect(page.getByText('Groups with a role')).toBeVisible()
  await expect(page.getByText('Groups in Development')).toBeVisible()
  await expect(page.getByText('3 people')).toBeVisible()
  // Who's in a group is named, from the members.
  await expect(page.getByText('Sam Rivers')).toBeVisible()
  await expect(users).toHaveCount(0)
  await shot(page, 'groups')

  await page.getByRole('tab', { name: 'App Access' }).click()
  await expect(page.getByTestId('app-grants')).toContainText('Finance')
  await centered(page, page.getByTestId('app-grants'))
  await shot(page, 'apps')
  await page.reload()
  await expect(page.getByTestId('app-grants')).toContainText('Finance')
})

test('The Vault is in the centered column, its table inside its card', async ({ page }) => {
  await serve(page)
  await open(page, 'vault', 'Vault')
  await expect(page.getByRole('tab')).toHaveCount(0)
  const card = page.locator('[data-slot=card]', { hasText: 'Stripe.ApiKey' }).first()
  await centered(page, card, page.getByRole('button', { name: 'Delete Stripe.ApiKey' }))
  await shot(page, 'vault')
})

test('Mail is saved from the footer bar, and sends a test from the page', async ({ page }) => {
  const sent = await serve(page)
  await open(page, 'mail', 'Mail')
  const card = page.getByTestId('mail-server')
  await centered(page, card)
  await expect(card.getByRole('button', { name: 'Save' })).toHaveCount(0)
  await expect(footer(page)).toContainText('Saved')
  await expect(saveIn(page)).toBeDisabled()
  await shot(page, 'mail')
  const testing = card.getByRole('button', { name: 'Send a test email' })
  await testing.click()
  await expect(page.getByText('A test email is on its way to pat@example.com.').first()).toBeVisible()
  expect(sent.splice(0)).toEqual(['POST environments/development/mail/test'])

  // A change waits for the footer's Save, which says what's missing; the test waits too.
  await page.getByRole('textbox', { name: 'Server' }).fill('')
  await expect(footer(page)).toContainText('The server needs a host name')
  await expect(saveIn(page)).toBeDisabled()
  await expect(testing).toBeDisabled()
  await page.getByRole('textbox', { name: 'Server' }).fill('mail.example.com')
  await saveIn(page).click()
  await expect(page.getByText('The mail server is saved.').first()).toBeVisible()
  expect(sent).toEqual([`PUT environments/development/mail ${JSON.stringify({ ...server, host: 'mail.example.com' })}`])
  await expect(saveIn(page)).toBeDisabled()
  await expect(testing).toBeEnabled()

  // Discard puts back what's saved.
  await page.getByRole('spinbutton', { name: 'Port' }).fill('25')
  await footer(page).getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByRole('spinbutton', { name: 'Port' })).toHaveValue('587')
})

test('Each environment\'s unsaved mail server is its own, and is kept; one with none has nothing to save', async ({ page }) => {
  const sent = await serve(page)
  await open(page, 'mail', 'Mail')
  await page.getByRole('textbox', { name: 'Server' }).fill('draft.example.com')
  const change = async (name: string) => {
    await page.getByRole('button', { name: 'Switch project or environment' }).click()
    await page.getByRole('menuitemradio', { name }).or(page.getByRole('menuitem', { name })).first().click()
  }
  await change('Production')
  await expect(page.getByText('Production has no mail server yet')).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Server' })).toHaveValue('')
  await expect(footer(page)).toContainText('No mail server yet')
  await expect(saveIn(page)).toBeDisabled()
  await expect(footer(page).getByRole('button', { name: 'Discard' })).toBeDisabled()
  await change('Development')
  await expect(page.getByRole('textbox', { name: 'Server' })).toHaveValue('draft.example.com')
  await expect(page.getByText(/Your unsaved changes to the mail server/)).toBeVisible()
  await expect(saveIn(page)).toBeEnabled()
  expect(sent).toEqual([])
})

test('A Viewer changes none of them, and a phone fits', async ({ page }) => {
  await serve(page, 'Viewer')
  await open(page, 'members', 'Members')
  await expect(page.getByTestId('members')).toContainText('Sam Rivers')
  await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(0)
  await open(page, 'mail', 'Mail')
  await expect(page.getByRole('textbox', { name: 'Server' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Send a test email' })).toHaveCount(0)

  await page.unrouteAll({ behavior: 'ignoreErrors' })
  await serve(page)
  await page.setViewportSize({ width: 390, height: 844 })
  for (const [address, title] of [['members', 'Members'], ['members?tab=groups', 'Members'], ['members?tab=apps', 'Members'], ['vault', 'Vault'], ['mail', 'Mail']] as const) {
    await open(page, address, title)
    await page.waitForTimeout(500)
    await shot(page, `phone-${address.replace('?tab=', '-')}`)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), address).toBeLessThanOrEqual(0)
  }
})

test('Old links to the Database page open its tab on Environments', async ({ page }) => {
  await serve(page)
  await page.goto('/projects/p1/database')
  await expect(page).toHaveURL(/\/projects\/p1\/environments\?tab=database$/, { timeout: 60_000 })
  await expect(page.getByRole('tab', { name: 'Database' })).toHaveAttribute('aria-selected', 'true')
})
