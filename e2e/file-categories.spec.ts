import { expect, test, type Page, type Route } from '@playwright/test'

// File Storage › File Categories, laid out like the Schema Builder's sections: the project's
// categories in the panel, the reserved ones below them, and the chosen one's name, description,
// access and file types beside it. A small fake Gears server answers, keeping what the real one
// does: the categories at a commit, each file type's category in the model, and grants by environment.

const at = '2026-11-29T10:00:00Z'
const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
const project = { id: 'p1', name: 'Human Resources', slug: 'human-resources', description: null, rootNamespace: 'HumanResources', provider: 'Sqlite', role: 'Owner', created: at }
const environment = (slug: string, name: string, order: number) => ({ slug, name, description: null, order, configured: true, isDefault: order === 0, connectionString: null, appliedCommit: 'c1', appliedAt: at, resultLimit: 2000 })
const reserved = [
  { name: 'Unclassified', description: 'Files that haven\'t been classified.', fileTypes: ['Unclassified'] },
  { name: 'Data Sources', description: 'The external data sources\' files.', fileTypes: ['DataSourceFile'] }
]
const see = { see: true, add: false, change: false, move: false, delete: false, manageHolds: false }

interface Category { name: string; description?: string | null; originalName?: string | null }
interface Grant { grantee: string; kind: string; permissions: typeof see }

async function serve(page: Page, options: { role?: string; categories?: Category[]; types?: Record<string, string | null> } = {}) {
  const calls: { what: string; body: any }[] = []
  let commit = 1
  let categories: Category[] = options.categories ?? [{ name: 'HR Documents', description: null }, { name: 'Training', description: 'Courses' }]
  const types: Record<string, string | null> = options.types ?? { CandidateDocument: 'HR Documents', CourseMaterial: 'HR Documents' }
  const grants: Record<string, Record<string, Grant[]>> = {
    development: { 'HR Documents': [{ grantee: 'Recruiters', kind: 'Group', permissions: { ...see, add: true } }] },
    production: { 'Old Papers': [{ grantee: 'Viewer', kind: 'Role', permissions: see }] }
  }
  const model = () => ({
    baseCommit: `c${commit}`, interface: null, datasets: [], dataSources: [],
    models: Object.entries(types).map(([name, fileCategory]) => ({ name, originalName: name, fileType: true, fileCategory, properties: [] }))
  })
  const state = () => ({
    commit: `c${commit}`, reserved, unplaced: Object.keys(types).filter(t => !types[t]),
    categories: categories.map(c => ({ name: c.name, description: c.description ?? null, fileTypes: Object.keys(types).filter(t => types[t] === c.name).sort() }))
  })
  const names = (slug: string) => ['Unclassified', 'Data Sources', ...(slug === 'development' ? categories.map(c => c.name) : ['HR Documents'])]
  const granted = (slug: string) => ({
    available: true, message: null,
    categories: [...names(slug), ...Object.keys(grants[slug]!).filter(n => !names(slug).includes(n))].map(n => ({
      category: n, reserved: reserved.some(r => r.name === n), known: names(slug).includes(n), grants: grants[slug]![n] ?? []
    }))
  })
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname)
    const method = route.request().method()
    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me') return json(route, { id: 'u1', email: 'pat@example.com', name: 'Pat Builder', isAdmin: false, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license') return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    const mine = { ...project, role: options.role ?? 'Owner' }
    if (path === '/api/projects') return json(route, [mine])
    if (path === '/api/projects/p1') return json(route, mine)
    if (path === '/api/projects/p1/environments') return json(route, [environment('development', 'Development', 0), environment('production', 'Production', 1)])
    if (/\/environments\/\w+\/groups$/.test(path)) return json(route, [{ name: 'Recruiters' }, { name: 'Trainers' }])
    if (path === '/api/projects/p1/build') return json(route, { commit: 'c1', saves: 0, parts: [], changes: [], needsConfirmation: false })
    if (path === '/api/projects/p1/file-categories') {
      if (method !== 'PUT') return json(route, state())
      const list = (route.request().postDataJSON() as { categories: Category[] }).categories
      calls.push({ what: 'categories', body: list })
      const issues = list.flatMap((c, i) => c.name.trim() ? [] : [{ path: `categories[${i}].name`, message: 'Name the category.' }])
      const holding = categories.filter(c => !list.some(l => (l.originalName ?? l.name) === c.name) && Object.values(types).includes(c.name))
      issues.push(...holding.map(c => ({ path: 'categories', message: `${c.name} still holds file types.` })))
      if (issues.length) return json(route, { error: 'invalid_categories', title: 'Some File Categories have problems.', issues }, 400)
      for (const c of list) {
        if (!c.originalName || c.originalName === c.name) continue
        for (const t of Object.keys(types)) if (types[t] === c.originalName) types[t] = c.name
        const g = grants.development![c.originalName]
        delete grants.development![c.originalName]
        if (g) grants.development![c.name] = g
      }
      categories = list.map(c => ({ name: c.name, description: c.description ?? null }))
      commit++
      return json(route, state())
    }
    if (path === '/api/projects/p1/model') {
      if (method !== 'PUT') return json(route, { document: model() })
      const { document, build } = route.request().postDataJSON()
      calls.push({ what: 'model', body: { build, models: document.models } })
      if (document.baseCommit !== `c${commit}`) return json(route, { error: 'conflict', title: 'The model changed since you opened it.' }, 409)
      for (const m of document.models) types[m.name] = m.fileCategory
      return json(route, { run: { id: 'r1', status: 'Running' }, changes: [] })
    }
    if (path === '/api/projects/p1/builds/r1') {
      commit++
      return json(route, { id: 'r1', status: 'Succeeded' })
    }
    const grant = /\/environments\/(\w+)\/file-grants(?:\/(.+))?$/.exec(path)
    if (grant) {
      const [, slug, category] = grant
      if (method !== 'PUT') return json(route, granted(slug!))
      const body = (route.request().postDataJSON() as { grants: Grant[] }).grants
      calls.push({ what: `grants ${slug} ${category}`, body })
      if (!names(slug!).includes(category!) && body.length) return json(route, { error: 'not_found', title: `No ${category}.` }, 404)
      grants[slug!]![category!] = body
      return json(route, granted(slug!).categories.find(c => c.category === category) ?? { category, reserved: false, known: false, grants: [] })
    }
    return json(route, [])
  })
  await page.setViewportSize({ width: 1600, height: 900 })
  page.setDefaultTimeout(20_000)
  return { calls, grants, types, names: () => categories.map(c => c.name) }
}

/** Opens the page; the first load of a run is slow, as Vite prepares it. */
async function open(page: Page) {
  await page.goto('/projects/p1/file-categories')
  await expect(panelOf(page)).toBeVisible({ timeout: 60_000 })
}
const panelOf = (page: Page) => page.getByRole('complementary', { name: 'File Categories', exact: true })
const itemsOf = (page: Page, list = 'file-categories') => page.getByTestId(list).locator('[data-slot=panel-list-item]')
const saveIn = (page: Page) => page.locator('#project-actions').getByRole('button', { name: 'Save', exact: true })

test('The panel lists the project\'s categories, then the reserved ones; the chosen one shows its settings', async ({ page }) => {
  await serve(page)
  await open(page)
  await expect(itemsOf(page)).toHaveText([/HR Documents\s*2 types/, /Training\s*0 types/])
  await expect(page.getByTestId('file-categories-reserved')).toContainText('Reserved')
  await expect(itemsOf(page, 'file-categories-reserved')).toHaveText([/Unclassified/, /Data Sources/])
  const [own, kept] = [(await page.getByTestId('file-categories').boundingBox())!, (await page.getByTestId('file-categories-reserved').boundingBox())!]
  expect(kept.y).toBeGreaterThanOrEqual(own.y + own.height)

  // The first is open.
  await expect(page.getByLabel('Name')).toHaveValue('HR Documents')
  await expect(page.getByRole('heading', { name: 'Access in Development' })).toBeVisible()
  await expect(page.getByRole('listitem', { name: 'Recruiters' }).getByRole('checkbox', { name: 'Add' })).toBeChecked()
  await expect(page.getByRole('listitem', { name: 'CandidateDocument' })).toBeVisible()
  await expect(saveIn(page)).toBeDisabled()
  await page.screenshot({ path: test.info().outputPath('own.png') })

  // A reserved one: only its access can be changed.
  await itemsOf(page, 'file-categories-reserved').filter({ hasText: 'Data Sources' }).click()
  await expect(page).toHaveURL(/category=Data(\+|%20)Sources/)
  await expect(page.getByRole('heading', { name: 'Data Sources' })).toBeVisible()
  await expect(page.getByLabel('Name')).toHaveCount(0)
  await expect(page.getByText('Data source file', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Give to a group or role' })).toBeVisible()
  await page.screenshot({ path: test.info().outputPath('reserved.png') })

  // The address opens it, and the search finds in both lists.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Data Sources' })).toBeVisible()
  await panelOf(page).getByRole('textbox', { name: 'Search categories' }).fill('un')
  await expect(itemsOf(page)).toHaveCount(0)
  await expect(itemsOf(page, 'file-categories-reserved')).toHaveText([/Unclassified/])
})

test('Save saves a rename, a file type moved to a new category, and access, and keeps the model draft', async ({ page }) => {
  const server = await serve(page)
  // A draft in Models, made on the saved commit.
  await page.addInitScript(() => {
    if (localStorage.getItem('gears.model-draft.p1')) return
    const models = ['CandidateDocument', 'CourseMaterial'].map(name => ({ name, originalName: name, fileType: true, fileCategory: 'HR Documents', properties: [] }))
    localStorage.setItem('gears.model-draft.p1', JSON.stringify({
      baseCommit: 'c1', at: '2026-11-29T10:00:00Z', document: { baseCommit: 'c1', interface: null, datasets: [], dataSources: [], models: [...models, { name: 'Drafted', properties: [] }] }
    }))
  })
  await open(page)
  await page.getByLabel('Name').fill('People')

  await panelOf(page).getByRole('button', { name: 'New category' }).click()
  await expect(page.getByLabel('Name')).toHaveValue('Category 3')
  await page.getByLabel('Name').fill('Courses')
  await page.getByLabel('Description').fill('What we teach')
  await page.getByRole('button', { name: 'Give to a group or role' }).click()
  await page.getByRole('option', { name: 'Trainers' }).click()
  await page.getByRole('listitem', { name: 'Trainers' }).getByRole('checkbox', { name: 'Change' }).click()

  // Moved with its Edit button; it says where it's going until it's saved, and can be put back.
  await itemsOf(page).filter({ hasText: 'People' }).click()
  const type = page.getByRole('listitem', { name: 'CourseMaterial' })
  await type.getByRole('button', { name: 'Edit CourseMaterial' }).click()
  await type.getByRole('combobox', { name: 'Category of CourseMaterial' }).click()
  await page.getByRole('option', { name: 'Courses' }).click()
  await expect(type).toContainText('Moves to Courses when you save')
  await page.screenshot({ path: test.info().outputPath('moving.png') })
  await type.getByRole('button', { name: 'Undo' }).click()
  await expect(type.getByRole('button', { name: 'Edit CourseMaterial' })).toBeVisible()
  await itemsOf(page).filter({ hasText: 'Courses' }).click()
  await page.getByRole('button', { name: 'Add a file type' }).click()
  await page.getByRole('option', { name: /CourseMaterial/ }).click()
  await expect(page.getByRole('listitem', { name: 'CourseMaterial' })).toContainText('Moves here from People when you save')
  expect(server.calls).toEqual([])

  await saveIn(page).click()
  await expect(page.getByText('Saved the File Categories.')).toBeVisible()
  await expect(page.locator('#project-actions')).toContainText('Saved')
  expect(server.calls.map(c => c.what)).toEqual(['categories', 'model', 'grants development Courses'])
  expect(server.calls[1]!.body.build).toBe(false)
  expect(server.names()).toEqual(['People', 'Training', 'Courses'])
  expect(server.types).toEqual({ CandidateDocument: 'People', CourseMaterial: 'Courses' })
  expect(server.grants.development).toMatchObject({ People: [{ grantee: 'Recruiters' }], Courses: [{ grantee: 'Trainers', permissions: { see: true, change: true, add: false } }] })
  await expect(page).toHaveURL(/category=Courses/)
  await expect(itemsOf(page)).toHaveText([/People\s*1 type/, /Training/, /Courses\s*1 type/])

  // The draft is on the new commit, with the categories' changes and its own.
  const draft = await page.evaluate(() => JSON.parse(localStorage.getItem('gears.model-draft.p1')!))
  expect(draft.baseCommit).toBe('c3')
  expect(draft.document.models.map((m: any) => [m.name, m.fileCategory])).toEqual([['CandidateDocument', 'People'], ['CourseMaterial', 'Courses'], ['Drafted', undefined]])
})

test('A category whose file types are moved out can be removed in the same save', async ({ page }) => {
  const server = await serve(page, { types: { CandidateDocument: 'HR Documents' } })
  await open(page)
  const remove = page.getByRole('button', { name: 'Remove HR Documents' })
  await expect(remove).toBeDisabled()
  await page.getByRole('button', { name: 'Edit CandidateDocument' }).click()
  await page.getByRole('combobox', { name: 'Category of CandidateDocument' }).click()
  await page.getByRole('option', { name: 'Training' }).click()
  await remove.click()
  await expect(page.getByLabel('Name')).toHaveValue('Training')
  await saveIn(page).click()
  await expect(page.getByText('Saved the File Categories.')).toBeVisible()
  expect(server.names()).toEqual(['Training'])
  expect(server.types).toEqual({ CandidateDocument: 'Training' })
})

test('Access is the environment\'s own; someone else\'s change isn\'t undone', async ({ page }) => {
  const server = await serve(page)
  await page.addInitScript(() => localStorage.setItem('gears-studio:environment:p1', 'production'))
  await open(page)
  await expect(page.getByRole('heading', { name: 'Access in Production' })).toBeVisible()

  // Grants left behind can only be cleared, and a category not promoted yet has none to give.
  await expect(page.getByTestId('file-categories-elsewhere')).toContainText('No longer in Production')
  await itemsOf(page).filter({ hasText: 'Training' }).click()
  await expect(page.getByText('Production doesn\'t have this category yet.')).toBeVisible()
  await itemsOf(page, 'file-categories-elsewhere').click()
  await expect(page.getByRole('button', { name: 'Give to a group or role' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Remove Viewer' }).click()
  await saveIn(page).click()
  await expect.poll(() => server.grants.production!['Old Papers']).toEqual([])

  await itemsOf(page).filter({ hasText: 'HR Documents' }).click()
  await page.getByRole('button', { name: 'Give to a group or role' }).click()
  await page.getByRole('option', { name: 'Every Viewer' }).click()
  server.grants.production!['HR Documents'] = [{ grantee: 'Trainers', kind: 'Group', permissions: see }]
  await saveIn(page).click()
  await expect(page.getByText(/Someone else changed who can use HR Documents in Production/)).toBeVisible()
  await expect(page.getByRole('listitem', { name: 'Trainers' })).toBeVisible()
  expect(server.grants.production!['HR Documents']).toHaveLength(1)
})

test('Builders don\'t give access; a problem is shown on its category; unsaved changes come back', async ({ page }) => {
  const server = await serve(page, { role: 'Builder', types: { CandidateDocument: 'HR Documents', Loose: null } })
  await open(page)
  await expect(page.getByText('Owners give access.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Give to a group or role' })).toHaveCount(0)
  await expect(page.getByRole('listitem', { name: 'Recruiters' }).getByRole('checkbox', { name: 'See' })).toBeDisabled()

  await expect(page.getByText('Loose isn\'t in a category yet.')).toBeVisible()
  await page.getByRole('button', { name: 'Add a file type' }).click()
  await page.getByRole('option', { name: /Loose/ }).click()
  await expect(page.getByText('Loose isn\'t in a category yet.')).toHaveCount(0)
  await page.getByLabel('Name').fill('')
  await itemsOf(page).filter({ hasText: 'Training' }).click()
  await saveIn(page).click()
  await expect(page.getByText('Name the category.')).toBeVisible()
  await expect(page.getByLabel('Name')).toHaveValue('')
  expect(server.types.Loose).toBeNull()

  await page.waitForTimeout(500)
  await page.reload()
  await expect(page.getByText(/Your unsaved changes to the File Categories .* are back/)).toBeVisible()
  await page.locator('#project-actions').getByRole('button', { name: 'Discard' }).click()
  await expect(page.getByLabel('Name')).toHaveValue('HR Documents')
  await expect(saveIn(page)).toBeDisabled()
})

test('With no categories, the page says what they are; on a phone nothing overflows', async ({ page }) => {
  await serve(page, { categories: [], types: {} })
  await open(page)
  await expect(page.getByText('No categories yet', { exact: true })).toBeVisible()
  await expect(itemsOf(page, 'file-categories-reserved')).toHaveCount(2)
  await page.screenshot({ path: test.info().outputPath('empty.png') })

  await page.unrouteAll()
  await serve(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  await expect(page.getByRole('heading', { name: 'File types' })).toBeVisible()
  await page.getByRole('heading', { name: 'File types' }).scrollIntoViewIfNeeded()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
  await page.screenshot({ path: test.info().outputPath('phone.png') })
})
