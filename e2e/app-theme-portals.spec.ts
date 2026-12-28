import { readFileSync } from 'node:fs'
import { expect, test, type Page, type Route } from '@playwright/test'

// An app's menus, dialogs and selects are put at the page's end (portaled), outside the app's
// ThemeScope. The scope keeps a layer there with its theme, and they go into it: they take the app's
// font, accent, corners and density, not the Studio's. The Studio's own stay as they were.
// A small fake Gears server answers here.

const at = '2026-11-20T10:00:00Z'
const catalog = readFileSync(new URL('../src/kitchen-sink/catalog.json', import.meta.url), 'utf8')
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
const theme = { accent: 'rose', font: 'lora', density: 'spacious', radius: 'large' }

async function serve(page: Page) {
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects') return json(route, [{ id: 'p1', name: 'Tracker', slug: 'tracker', description: null, rootNamespace: 'Tracker', provider: 'Sqlite', role: 'Owner', created: at }])
    if (path === '/api/projects/p1') return json(route, { id: 'p1', name: 'Tracker', slug: 'tracker', description: null, rootNamespace: 'Tracker', provider: 'Sqlite', role: 'Owner', created: at })
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/page-builder/components') return route.fulfill({ status: 200, contentType: 'application/json', body: catalog })
    if (path === '/api/projects/p1/environments/development/runtime')
      return json(route, {
        environment: 'development', environments: [{ slug: 'development', name: 'Development' }], commit: 'abc', role: 'Owner', models: [],
        pages: [{ name: 'Home', props: { title: 'Home' }, components: [] }], modules: [], groups: [], footer: null, files: null, resultLimit: 2000,
        app: { kind: 'development', status: 'Running', commit: 'abc', started: at, message: null, wanted: true, address: 'http://localhost', stub: 'tracker' },
        builder: { commit: 'abc', hasApplication: true, theme, logo: false, frameDomains: null, navigation: { menu: [{ name: 'Home', children: [] }], hidden: [], access: {}, files: null } }
      })
    return json(route, [])
  })
  await page.setViewportSize({ width: 1280, height: 800 })
  page.setDefaultTimeout(15_000)
}

const lookOf = (page: Page, menu: string) => page.locator(menu).evaluate(el => {
  const style = getComputedStyle(el)
  const layer = el.closest('[data-slot=theme-scope-layer]')
  return { font: style.fontFamily, radius: style.borderRadius, primary: style.getPropertyValue('--primary').trim(), layer: layer?.getAttribute('data-accent') ?? null }
})

test('an app\'s menu takes the app\'s theme, not the Studio\'s', async ({ page }) => {
  await serve(page)
  await page.goto('/projects/p1/app/development/Home')
  const scope = page.locator('[data-slot=theme-scope]').first()
  await expect(scope).toHaveAttribute('data-accent', 'rose')
  const scopePrimary = await scope.evaluate(el => getComputedStyle(el).getPropertyValue('--primary').trim())

  await page.getByRole('button', { name: 'Pat Builder' }).click()
  await expect(page.getByRole('menu')).toBeVisible()
  const menu = await lookOf(page, '[role=menu]')
  expect(menu.layer).toBe('rose')
  expect(menu.font).toContain('Lora')
  expect(menu.primary).toBe(scopePrimary)
  // The layer has the scope's density.
  expect(await page.locator('[data-slot=theme-scope-layer]').getAttribute('data-density')).toBe('spacious')
  // Its notifications show in its scope, and only there.
  await expect(page.locator('section[aria-label^="Notifications"]')).toHaveCount(1)
  await expect(scope.locator('section[aria-label^="Notifications"]')).toHaveCount(1)
})

test('the Studio\'s own menus stay at the page\'s end, in the Studio\'s look', async ({ page }) => {
  await serve(page)
  await page.goto('/projects')
  await page.locator('[data-sidebar=footer] [data-sidebar=menu-button]').click()
  await expect(page.getByRole('menu')).toBeVisible()
  const menu = await lookOf(page, '[role=menu]')
  expect(menu.layer).toBeNull()
  expect(menu.font).toContain('Inter')
})
