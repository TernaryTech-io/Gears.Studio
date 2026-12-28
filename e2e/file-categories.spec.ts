import { expect, test, type Page, type Route } from '@playwright/test'

// File Storage › File Categories, in the centered layout: the project's categories and the reserved
// ones share a tab, and access in the top bar's environment has its own (?tab=access). A small fake
// Gears server answers.

const at = '2026-11-29T10:00:00Z'
const json = (route: Route, body: unknown) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
const project = { id: 'p1', name: 'Human Resources', slug: 'human-resources', description: null, rootNamespace: 'HumanResources', provider: 'Sqlite', role: 'Owner', created: at }
const environments = [
  { slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abcdef1234', appliedAt: at, resultLimit: 2000 }
]
const categories = {
  commit: 'abcdef1234', unplaced: [],
  categories: [{ name: 'HR Documents', description: null, fileTypes: ['CandidateDocument', 'CourseMaterial'] }],
  reserved: [
    { name: 'Unclassified', description: 'Files that haven\'t been classified.', fileTypes: ['Unclassified'] },
    { name: 'Data Sources', description: 'The external data sources\' files.', fileTypes: ['DataSourceFile'] }
  ]
}
const grants = {
  available: true, message: null,
  categories: [
    { category: 'Unclassified', reserved: true, known: true, grants: [] },
    { category: 'HR Documents', reserved: false, known: true,
      grants: [{ grantee: 'Recruiters', kind: 'Group', permissions: { see: true, add: true, change: false, move: false, delete: false, manageHolds: false } }] }
  ]
}

async function serve(page: Page) {
  const saved: unknown[] = []
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = new URL(route.request().url()).pathname
    const method = route.request().method()
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects') return json(route, [project])
    if (path === '/api/projects/p1') return json(route, project)
    if (path === '/api/projects/p1/environments') return json(route, environments)
    if (path === '/api/projects/p1/file-categories') {
      if (method === 'PUT') {
        const body = route.request().postDataJSON() as { categories: unknown[] }
        saved.push(body)
        return json(route, { ...categories, categories: body.categories })
      }
      return json(route, categories)
    }
    if (path === '/api/projects/p1/environments/development/file-grants') return json(route, grants)
    return json(route, [])
  })
  await page.setViewportSize({ width: 1600, height: 900 })
  page.setDefaultTimeout(15_000)
  return saved
}

test('File Categories: the categories and the reserved ones on one tab, access on another, in the centered column', async ({ page }) => {
  const saved = await serve(page)
  await page.goto('/projects/p1/file-categories')

  await expect(page.getByRole('heading', { name: 'File Categories' })).toBeVisible()
  await expect(page.getByRole('tab')).toHaveText(['Categories', 'Access'])
  const list = page.getByTestId('file-categories')
  await expect(list.getByRole('textbox', { name: 'Name' })).toHaveValue('HR Documents')
  await expect(list.getByText('CandidateDocument')).toBeVisible()
  await expect(page.getByTestId('file-categories-reserved')).toContainText('Data source file')
  await expect(page.getByTestId('file-categories-access')).toHaveCount(0)
  // The centered column: at most 56rem (896px) wide, in the middle of a wide window.
  expect((await list.boundingBox())!.width).toBeLessThanOrEqual(900)

  // Saved from the footer bar.
  await list.getByRole('textbox', { name: 'Description' }).fill('Hiring and training')
  await page.locator('[data-slot=page-footer]').getByRole('button', { name: 'Save', exact: true }).click()
  await expect.poll(() => saved.length).toBe(1)
  expect((saved[0] as { categories: { description: string }[] }).categories[0]!.description).toBe('Hiring and training')

  await page.getByRole('tab', { name: 'Access' }).click()
  await expect(page).toHaveURL(/\?tab=access$/)
  const access = page.getByTestId('file-categories-access')
  await expect(access.getByText('Access in Development')).toBeVisible()
  await expect(access).toContainText('Recruiters')
  await expect(access.getByRole('button', { name: 'Access' })).toHaveCount(2)
  await expect(page.getByTestId('file-categories')).toHaveCount(0)

  // The address opens the tab.
  await page.goto('/projects/p1/file-categories?tab=access')
  await expect(page.getByRole('tab', { name: 'Access' })).toHaveAttribute('aria-selected', 'true')
})
