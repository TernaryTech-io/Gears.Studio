import { expect, test, type Page, type Route } from '@playwright/test'

// The Studio frame's sidebar (AppShell, shadcn-vue's sidebar-07; Gears-UI-Plan U6.1): the project and
// environment switcher at its top, the navigation, and at its foot, keeping their place,
// Administration (inside a project) and the user's menu. Without a project, Administration is the
// navigation. A small fake Gears server answers here.

const at = '2026-11-29T10:00:00Z'
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
const project = { id: 'p1', name: 'Project Tracker', slug: 'project-tracker', description: null, rootNamespace: 'ProjectTracker', provider: 'Sqlite', role: 'Owner', created: at }
const environment = (slug: string, name: string, order: number) =>
  ({ slug, name, description: null, order, configured: true, isDefault: order === 0, connectionString: null, appliedCommit: order === 0 ? 'abc1234' : null, appliedAt: at, resultLimit: 2000 })

async function serve(page: Page, studio = true) {
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/apps') return json(route, { studio, apps: [] })
    if (path === '/api/projects') return json(route, [project, { ...project, id: 'p2', name: 'Online Shop' }])
    if (path === '/api/projects/p1') return json(route, project)
    if (path === '/api/projects/p1/environments') return json(route, [environment('development', 'Development', 0), environment('production', 'Production', 1)])
    if (path === '/api/projects/p1/app-builder') return json(route, { hasApplication: true })
    return json(route, [])
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  page.setDefaultTimeout(15_000)
}

const sidebar = (page: Page) => page.locator('[data-slot=sidebar]').first()
/** The navigation's top-level entries, and the foot's. */
async function entries(page: Page) {
  // A menu button's data-slot is its trigger's (a tooltip's, a collapsible's); data-sidebar stays.
  const names = (slot: string) => sidebar(page).locator(`[data-slot=${slot}] [data-sidebar=menu] > [data-sidebar=menu-item] > [data-sidebar=menu-button]`).allInnerTexts()
  return { top: (await names('sidebar-content')).map(t => t.trim()), foot: (await names('sidebar-footer')).map(t => t.trim().split('\n')[0]!) }
}

test('Without a project, Administration is the navigation', async ({ page }) => {
  await serve(page)
  await page.goto('/projects')
  await expect(sidebar(page).getByRole('link', { name: 'Authentication' })).toBeVisible()
  expect((await entries(page)).top).toEqual(['Authentication', 'Settings', 'Projects & Plan'])
  // The switcher is Gears' own; the user's menu has Account.
  await expect(sidebar(page).getByRole('button', { name: 'Switch project' })).toContainText('Gears')
  await sidebar(page).getByRole('button', { name: 'User menu' }).click()
  await expect(page.getByRole('menuitem', { name: 'Account' })).toHaveAttribute('href', '/account')
  await page.keyboard.press('Escape')
  await sidebar(page).screenshot({ path: test.info().outputPath('sidebar.png') })
})

test('With a project, its dashboard and menus are the navigation and Administration is at the foot', async ({ page }) => {
  await serve(page)
  await page.goto('/projects/p1/settings')
  await expect(sidebar(page).getByRole('link', { name: 'Dashboard' })).toBeVisible()
  const { top, foot } = await entries(page)
  expect(top.slice(0, 3)).toEqual(['Dashboard', 'Schema Builder', 'File Storage'])
  expect(top).not.toContain('Administration')
  // The Project menu is last: the environments, then the settings.
  expect(top.at(-1)).toBe('Project')
  const names = (await sidebar(page).locator('[data-sidebar=menu-sub]').getByRole('link').allInnerTexts()).map(t => t.trim())
  expect(names).toEqual(['Environments', 'Settings'])
  expect(foot[0]).toBe('Administration')
  await expect(sidebar(page).getByRole('link', { name: 'Dashboard' })).toHaveAttribute('href', '/projects/p1')
  // The breadcrumbs: the project, the menu group and the section.
  await expect(page.locator('[data-slot=breadcrumb]')).toContainText('Project Tracker')
  await expect(page.locator('[data-slot=breadcrumb-page]')).toHaveText('Settings')

  // Administration opens at the foot.
  await sidebar(page).getByRole('button', { name: 'Administration' }).click()
  await expect(sidebar(page).getByRole('link', { name: 'Authentication' })).toBeVisible()
  await sidebar(page).screenshot({ path: test.info().outputPath('sidebar.png') })
})

test('The switcher shows the project and environment, and switches either', async ({ page }) => {
  await serve(page)
  await page.goto('/projects/p1/storage')
  const switcher = sidebar(page).getByRole('button', { name: 'Switch project or environment' })
  await expect(switcher).toContainText('Project Tracker')
  await expect(switcher).toContainText('Development')

  await switcher.click()
  await page.getByRole('menuitemradio', { name: /Production/ }).click()
  await expect(switcher).toContainText('Production')

  // Another project opens at the same section.
  await switcher.click()
  await expect(page.getByRole('menuitem', { name: 'Online Shop' })).toHaveAttribute('href', '/projects/p2/storage')
  await expect(page.getByRole('menuitem', { name: 'New project' })).toHaveAttribute('href', '/projects/new')
})

test('On a short screen, the navigation scrolls on its own and the foot keeps its place', async ({ page }) => {
  await serve(page)
  await page.setViewportSize({ width: 1280, height: 560 })
  await page.goto('/projects/p1/settings')
  for (const group of ['Schema Builder', 'File Storage', 'Api Builder'])
    await sidebar(page).getByRole('button', { name: group }).click()

  const menus = sidebar(page).locator('[data-slot=sidebar-content]')
  const scroll = () => menus.evaluate(e => ({ top: e.scrollTop, overflows: e.scrollHeight > e.clientHeight }))
  expect((await scroll()).overflows).toBe(true)
  await menus.hover()
  await page.mouse.wheel(0, 400)
  await expect.poll(async () => (await scroll()).top).toBeGreaterThan(0)
  await expect(sidebar(page).getByRole('button', { name: 'Administration' })).toBeInViewport()
  await expect(sidebar(page).getByRole('button', { name: 'User menu' })).toBeInViewport()
  await sidebar(page).screenshot({ path: test.info().outputPath('sidebar.png') })
})

test('Someone given only apps (AU11) has Apps, and no projects or Administration', async ({ page }) => {
  await serve(page, false)
  await page.goto('/projects')
  await expect(page).toHaveURL(/\/apps$/)
  await expect(sidebar(page).getByRole('link', { name: 'Apps' })).toBeVisible()
  expect((await entries(page)).top).toEqual(['Apps'])
  await expect(sidebar(page).getByRole('button', { name: /Switch project/ })).toHaveCount(0)
  await expect(sidebar(page).getByText('Administration')).toHaveCount(0)
  await expect(page.locator('[data-slot=breadcrumb-page]')).toHaveText('Apps')
})

test('Schema Builder has no Event Triggers: old links open Workflows, whose Record changed trigger covers it', async ({ page }) => {
  await serve(page)
  await page.goto('/projects/p1/settings')
  await sidebar(page).getByRole('button', { name: 'Schema Builder' }).click()
  await expect(sidebar(page).getByRole('link', { name: 'Models' })).toBeVisible()
  await expect(sidebar(page).getByRole('link', { name: 'Event Triggers' })).toHaveCount(0)

  await page.goto('/projects/p1/triggers')
  await expect(page).toHaveURL(/\/projects\/p1\/workflows$/)
})
