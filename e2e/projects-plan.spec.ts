import { expect, test, type Page, type Route } from '@playwright/test'

// Administration › Projects & Plan: Projects (each environment's version, and Delete), Export and
// import, and License, once two pages, in the centered layout with the default tabs, as on Account.
// Someone not an admin has License alone. The tab is in the address; the old /export-import and
// /license addresses come here. Export and import has its own spec. A small fake Gears server answers.

const at = '2026-12-19T13:43:50Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const project = (id: string, name: string) => ({ id, name, slug: name.toLowerCase(), description: null, rootNamespace: name.replace(' ', ''), provider: 'Sqlite', role: 'Owner', created: at })

async function fakeServer(page: Page, admin = true) {
  const deleted: string[] = []
  let projects = [
    { project: project('p1', 'Project Tracker'), environments: [
      { slug: 'development', name: 'Development', release: 12, commit: 'abc1234def', at },
      { slug: 'production', name: 'Production', release: 3, commit: '9f8e7d6c5b', at }] },
    { project: project('p2', 'Online Shop'), environments: [{ slug: 'development', name: 'Development', release: null, commit: null, at: null }] }
  ]
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Admin', isAdmin: admin, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', instanceName: 'Example Gears', instanceId: 'inst-1', limits: { maxProjects: 10, maxSeats: 25, maxViewers: 100 }, usage: { projects: projects.length, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/versions') return json(route, projects)
    if (path === '/api/projects') return json(route, projects.map(p => p.project))
    if (request.method() === 'DELETE' && path.startsWith('/api/projects/')) {
      const id = path.split('/').pop()!
      deleted.push(id)
      projects = projects.filter(p => p.project.id !== id)
      return route.fulfill({ status: 204 })
    }
    return json(route, request.method() === 'GET' ? [] : {}, request.method() === 'GET' ? 200 : 404)
  })
  return deleted
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  page.setDefaultTimeout(15_000)
})

test('Projects, each environment\'s version, and Delete after asking', async ({ page }) => {
  const deleted = await fakeServer(page)
  await page.goto('/projects-and-plan')
  await expect(page.getByRole('heading', { name: 'Projects & Plan', level: 1 })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Projects' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('10 allowed by the license')).toBeVisible()
  const tracker = page.getByRole('row').filter({ hasText: 'Project Tracker' })
  await expect(tracker).toContainText('Development')
  await expect(tracker).toContainText('v12')
  await expect(tracker).toContainText('abc1234')
  await expect(tracker).toContainText('v3')
  await expect(page.getByRole('row').filter({ hasText: 'Online Shop' })).toContainText('—')
  await expect(tracker.getByRole('link', { name: 'Project Tracker' })).toHaveAttribute('href', '/projects/p1')

  // Delete asks first; Cancel keeps it.
  await page.getByRole('button', { name: 'Delete Online Shop' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText('Delete Online Shop?')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  expect(deleted).toEqual([])
  await page.getByRole('button', { name: 'Delete Online Shop' }).click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(page.getByText('Online Shop is deleted.')).toBeVisible()
  expect(deleted).toEqual(['p2'])
  await expect(page.getByRole('row').filter({ hasText: 'Online Shop' })).toHaveCount(0)
})

test('The tabs keep their place in the address, and the old addresses come to theirs', async ({ page }) => {
  await fakeServer(page)
  await page.goto('/projects-and-plan')
  await page.getByRole('tab', { name: 'Export and import' }).click()
  await expect(page).toHaveURL(/\?tab=transfer$/)
  await expect(page.getByText('Export a project')).toBeVisible()
  await page.getByRole('tab', { name: 'License' }).click()
  await expect(page).toHaveURL(/\?tab=license$/)
  await expect(page.getByText('Example Gears')).toBeVisible()
  await expect(page.getByText('Team edition')).toBeVisible()
  await page.reload()
  await expect(page.getByRole('tab', { name: 'License' })).toHaveAttribute('aria-selected', 'true')

  await page.goto('/export-import')
  await expect(page).toHaveURL(/\/projects-and-plan\?tab=transfer$/)
  await expect(page.getByRole('tab', { name: 'Export and import' })).toHaveAttribute('aria-selected', 'true')
  await page.goto('/license')
  await expect(page).toHaveURL(/\/projects-and-plan\?tab=license$/)
  await expect(page.getByRole('navigation', { name: 'breadcrumb' })).toContainText('Projects & Plan')
})

test('Someone not an admin has License alone', async ({ page }) => {
  await fakeServer(page, false)
  await page.goto('/projects-and-plan?tab=projects')
  await expect(page.getByRole('tab')).toHaveText(['License'])
  await expect(page.getByRole('tab', { name: 'License' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByText('Team edition')).toBeVisible()
  await expect(page.getByText('Renew')).toHaveCount(0)
})
