import { expect, test, type Page, type Route } from '@playwright/test'

// The File Explorer (File-Storage-Plan S7 step 7): the Studio's File Storage › Files page and the
// app's built-in Files page, over a small Gears server kept here in memory. Its answers have the
// shapes of the explorer routes (FileExplorer.cs) and the app's storage routes (Gears.Data.Api),
// and it keeps what each test changes, so a rename, a move or an upload shows as it would. The
// routes themselves, and their rules, are FileExplorerTests' and FileExplorerAppTests'.

interface Item {
  id: string; name: string; folder: boolean; drive: string; parent: string | null; size: number | null; mimeType: string | null
  fileType: string | null; tags: string[]; locked?: boolean; links: { model: string; record: string; property: string | null }[]
  history: { action: string; at: string; by: string | null; detail: string | null }[]
}

const at = '2026-11-20T10:00:00Z'
let next = 1
function item(name: string, drive: string, parent: string | null, folder = false, extra: Partial<Item> = {}): Item {
  return {
    id: `i${next++}`, name, folder, drive, parent, size: folder ? null : 1024 * next, mimeType: folder ? null : name.endsWith('.pdf') ? 'application/pdf' : 'text/plain',
    fileType: null, tags: [], links: [], history: [{ action: folder ? 'created' : 'uploaded', at, by: 'Ada Admin', detail: null }], ...extra
  }
}

/** The fake server: the drives (App files and a read-only share) and their files. */
function world() {
  const items: Item[] = []
  const add = (i: Item) => (items.push(i), i)
  const contracts = add(item('Contracts', '', null, true))
  add(item('lease.pdf', '', contracts.id, false, { fileType: 'Contract', links: [{ model: 'Customer', record: 'c-1', property: 'Lease' }] }))
  add(item('deed.pdf', '', contracts.id, false, { locked: true }))
  add(item('Invoices', '', null, true))
  add(item('notes.txt', '', null, false, { tags: ['draft'] }))
  add(item('readme.txt', 'Share', null))
  return items
}

function entry(i: Item, readOnly: boolean) {
  const may = !readOnly && !i.locked
  return {
    id: i.id, name: i.name, folder: i.folder, size: i.size, modifiedAt: at, mimeType: i.mimeType, fileType: i.fileType,
    can: { rename: may, move: may, delete: may }
  }
}

/** The records files are linked to, for the search. */
const CUSTOMERS = [{ id: 'c-1', name: 'Acme Corp' }, { id: 'c-2', name: 'Bold Ltd' }]

/** The Page Builder's catalog, empty: the app runtime reads it, and the Files page needs none of it. */
const CATALOG = {
  columns: 12, rowHeight: 8, groups: [], sections: [], actions: [], types: [], presets: [], variableTypes: [], paramTypes: [],
  dataItem: { type: 'DataItem', label: 'Data item', group: '', props: [], events: [], methods: [] }, footer: { types: [], props: [] }
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: body === undefined ? '' : JSON.stringify(body) })

/**
 * Serves the Studio's reads for project p1 (an Owner, Development only) and the explorer over
 * `items`: the Studio's routes under /api/projects/p1/environments/development/, and the app's
 * under /apps/development/shop/api/shop/. Requests nothing here answers are kept in `unknown`.
 */
async function serve(page: Page, items: Item[], options: { files?: boolean; running?: boolean; publicLinks?: boolean; sent?: string[] } = {}) {
  const unknown: string[] = []
  // The share links made here, and what was sent about them (into options.sent).
  const shares: Record<string, unknown>[] = []
  const sent = options.sent ?? []
  const readOnlyDrive = (drive: string) => drive === 'Share'
  const find = (id: string) => items.find(i => i.id === decodeURIComponent(id))
  const app = { kind: 'development', status: options.running === false ? 'Stopped' : 'Running', commit: 'abc', started: at, message: null, wanted: true, address: '/apps/development/shop/', stub: 'shop' }
  const navigation = { menu: [], hidden: [], access: {}, files: options.files ? { title: 'Documents', icon: null } : null }
  const builder = { commit: 'abc', hasApplication: true, theme: {}, navigation, logo: false, frameDomains: null, makeForms: true, scripts: true, scriptSeconds: 5 }
  const models = [
    { name: 'Contract', fileType: true, properties: [{ name: 'Signed', type: 'Date' }], relations: [] },
    { name: 'Customer', properties: [{ name: 'Name', type: 'String' }], relations: [] }
  ]

  /** The explorer's routes, the Studio's and the app's alike; null when the path isn't one. */
  async function explorer(route: Route, method: string, path: string, query: URLSearchParams): Promise<boolean> {
    const body = () => route.request().postDataJSON() as Record<string, any>
    if (method === 'GET' && path === 'drives')
      return json(route, [
        { id: '', name: 'App files', kind: 'Database', readOnly: false, unavailable: null },
        { id: 'Share', name: 'Share', kind: 'Path', readOnly: true, unavailable: null },
        { id: 'Backup', name: 'Backup', kind: 'Path', readOnly: false, unavailable: null }
      ]).then(() => true)
    if (method === 'GET' && path === 'list') {
      const drive = query.get('drive') ?? '', folder = query.get('folder') || null
      const here = items.filter(i => i.drive === drive && i.parent === folder)
        .sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name))
      return json(route, { items: here.map(i => entry(i, readOnlyDrive(drive))), cursor: null }).then(() => true)
    }
    if (method === 'POST' && path === 'folders') {
      const { drive, parent, name } = body()
      const made = item(name, drive ?? '', parent ?? null, true)
      items.push(made)
      return json(route, entry(made, false)).then(() => true)
    }
    if (method === 'POST' && (path === 'move' || path === 'delete')) {
      const { items: ids, folder } = body()
      for (const id of ids as string[]) {
        const it = find(id)!
        if (path === 'move') {
          it.parent = folder ?? null
          it.history.push({ action: 'moved', at, by: 'Ada Admin', detail: null })
        } else items.splice(items.indexOf(it), 1)
      }
      return json(route, undefined, 204).then(() => true)
    }
    // Run workflow… (S8 step 5): one Explorer action, for files; running it tags each.
    if (method === 'GET' && path === 'actions')
      return json(route, [{ kind: 'workflow', automation: 'review', nodeId: 'picked', label: 'Mark reviewed', role: 'Editor', takes: 'Files', fileTypes: [] }]).then(() => true)
    if (method === 'POST' && path === 'actions/run') {
      const { items: ids } = body()
      const runs = (ids as string[]).map(id => {
        const it = find(id)!
        it.tags.push('reviewed')
        return { runId: `r-${id}`, status: 'Completed', error: null, items: 1, item: it.name }
      })
      return json(route, { kind: 'workflow', automation: 'review', runs }).then(() => true)
    }
    // Copy to… and Move to… (S8 step 4): one file a call, into a folder of any drive.
    if (method === 'POST' && (path === 'copy' || path === 'transfer')) {
      const { item: id, drive, folder } = body()
      const it = find(id)!
      if (path === 'copy') {
        const made = item(it.name, drive ?? '', folder ?? null, false, { fileType: it.fileType, tags: [...it.tags] })
        items.push(made)
        return json(route, entry(made, false)).then(() => true)
      }
      it.drive = drive ?? ''
      it.parent = folder ?? null
      it.history.push({ action: 'moved', at, by: 'Ada Admin', detail: `to ${drive}` })
      return json(route, entry(it, false)).then(() => true)
    }
    const named = /^items\/([^/]+)\/name$/.exec(path)
    if (method === 'PUT' && named) {
      const it = find(named[1])!
      it.history.push({ action: 'renamed', at, by: 'Ada Admin', detail: `${it.name} to ${body().name}` })
      it.name = body().name
      return json(route, entry(it, false)).then(() => true)
    }
    const details = /^items\/([^/]+)(\/history)?$/.exec(path)
    if (method === 'GET' && details) {
      const it = find(details[1])!
      if (details[2]) return json(route, it.history).then(() => true)
      return json(route, {
        entry: entry(it, readOnlyDrive(it.drive)), drive: it.drive, path: it.name, status: 'Attached', uploadedAt: at, uploadedBy: 'Ada Admin',
        tags: it.tags, metadata: { 'source.owner': 'finance' }, links: it.links.map(l => ({ ...l, linkedAt: at, linkedBy: 'Ada Admin' }))
      }).then(() => true)
    }
    return false
  }

  function upload(route: Route, query: URLSearchParams, name: string) {
    const made = item(name, query.get('storage') ?? '', query.get('folder') || null)
    items.push(made)
    return json(route, { id: made.id, fileName: made.name, size: made.size, mimeType: made.mimeType, status: 'Attached', uploadedAt: at }, 201)
  }

  await page.route(url => url.pathname.startsWith('/api/') || url.pathname.startsWith('/apps/'), async route => {
    const request = route.request()
    const url = new URL(request.url())
    const method = request.method()
    const path = url.pathname
    const studio = '/api/projects/p1/environments/development/'
    const ofApp = '/apps/development/shop/api/shop/'

    if (path === '/api/setup') return json(route, { complete: true, mode: 'Dev' })
    if (path === '/api/auth/me')
      return json(route, { id: 'u1', email: 'ada@example.com', name: 'Ada Admin', isAdmin: true, disabled: false, mustChangePassword: false, hasPassword: true, externalLogins: [] })
    if (path === '/api/apps') return json(route, { studio: true, apps: [] })
    if (path === '/api/license')
      return json(route, { state: 'Valid', readOnly: false, growthBlocked: false, edition: 'Team', organization: 'Example', limits: null, usage: { projects: 1, builderSeats: 1, editorSeats: 0, viewers: 0, seats: 1 }, offline: false })
    if (path === '/api/projects/p1')
      return json(route, { id: 'p1', name: 'Shop', slug: 'shop', description: null, rootNamespace: 'Shop', provider: 'Sqlite', role: 'Owner', created: at })
    if (path === '/api/projects/p1/environments')
      return json(route, [{ slug: 'development', name: 'Development', description: null, order: 0, configured: true, isDefault: true, connectionString: null, appliedCommit: 'abc', appliedAt: at, resultLimit: 2000 }])
    if (path === '/api/projects/p1/app-builder') return json(route, builder)
    if (path === '/api/projects/p1/app-stub') return json(route, { stub: 'shop', isDefault: true, default: 'shop' })
    if (path === '/api/projects/p1/model') return json(route, { document: { interface: 'IShop', models } })
    if (path === `${studio}runtime`)
      return json(route, {
        environment: 'development', commit: 'abc', role: 'Owner', app, builder, models: [], pages: [], modules: [], groups: [],
        files: options.files ? { title: 'Documents', icon: 'folders', api: 'api/shop' } : null
      })
    if (path === '/api/page-builder/components') return json(route, CATALOG)

    // The search (Search-Plan SR2): Link to record… finds a Customer by its name; a file's links show the records' names.
    if (method === 'GET' && path === `${studio}search/schema`)
      return json(route, {
        models: [
          { name: 'Customer', label: 'Customer', kind: 'Records', source: null, titleField: 'Name', fields: [{ name: 'Name', label: 'Name', type: 'Text', operators: ['Equals', 'Contains'] }] },
          {
            name: 'Files', label: 'Files', kind: 'Files', source: null, titleField: 'FileName', linkable: ['Customer'],
            fields: [
              { name: 'FileName', label: 'Name', type: 'Text', operators: ['Equals', 'Contains'] },
              { name: 'Tags', label: 'Tags', type: 'Text', operators: ['Equals', 'NotEquals'], special: 'tags' }
            ]
          }
        ]
      })
    if (method === 'POST' && path === `${studio}search`) {
      const { targets } = request.postDataJSON() as { targets: { model: string; filter: { children: { field: string; operator: string; value?: string; values?: string[] }[] } | null }[] }
      const conditions = targets[0]!.filter?.children ?? []
      if (targets[0]!.model === 'Files') {
        const found = items.filter(i => !i.folder && conditions.every(k => k.field === 'Tags' ? i.tags.includes(k.value!) : i.name.includes(k.value!)))
          .map(i => ({ id: i.id, title: i.name, values: { FileName: i.name, Size: i.size, MimeType: i.mimeType, FileType: i.fileType, Tags: i.tags } }))
        return json(route, {
          provider: 'Database', capabilities: { relevance: false, fuzzy: false, facetCounts: false, highlights: false, contents: false },
          groups: [{ model: 'Files', kind: 'Files', source: null, titleField: 'FileName', total: found.length, truncated: false, hits: found }]
        })
      }
      const hits = CUSTOMERS.filter(c => conditions.every(k => k.field === 'Id' ? k.values!.includes(c.id) : c.name.toLowerCase().includes(k.value!.toLowerCase())))
        .map(c => ({ id: c.id, title: c.name, values: { Name: c.name } }))
      return json(route, {
        provider: 'Database', capabilities: { relevance: false, fuzzy: false, facetCounts: false, highlights: false, contents: false },
        groups: [{ model: 'Customer', kind: 'Records', source: null, titleField: 'Name', total: hits.length, truncated: false, hits }]
      })
    }

    if (path.startsWith(`${studio}explorer/`) && await explorer(route, method, path.slice(`${studio}explorer/`.length), url.searchParams)) return
    if (path.startsWith(`${ofApp}storage/`) && await explorer(route, method, path.slice(`${ofApp}storage/`.length), url.searchParams)) return
    if (method === 'POST' && path === `${studio}files`) return upload(route, url.searchParams, url.searchParams.get('fileName') ?? 'file')
    if (method === 'POST' && path === `${ofApp}files`) {
      const name = /filename="([^"]+)"/.exec(request.postDataBuffer()?.toString('latin1') ?? '')?.[1] ?? 'file'
      return upload(route, url.searchParams, name)
    }
    const typed = new RegExp(`^${studio}files/([^/]+)/type$`).exec(path)
    if (typed) {
      const it = find(typed[1])!
      return json(route, { fileId: it.id, type: it.fileType ?? 'Unclassified', values: it.fileType ? { Signed: '2026-01-05' } : null })
    }
    const tagged = new RegExp(`^${studio}files/([^/]+)/tags$`).exec(path)
    if (tagged && method === 'PUT') {
      const it = find(tagged[1])!
      it.tags = (request.postDataJSON() as { tags: string[] }).tags
      return json(route, { id: it.id, fileName: it.name, tags: it.tags })
    }
    const linked = new RegExp(`^${studio}files/([^/]+)/links$`).exec(path)
    if (linked && method === 'POST') {
      const it = find(linked[1])!
      const { model, record, property } = request.postDataJSON() as { model: string; record: string; property: string | null }
      it.links.push({ model, record, property })
      return json(route, { fileId: it.id, model, record, property })
    }

    // A file's content (File-Viewer-Plan step 2), from the Studio's route or the app's: a CSV's
    // rows, or a line of text naming the file.
    const content = new RegExp(`^(?:${studio}files/([^/]+)/content|${ofApp}files/([^/]+))$`).exec(path)
    if (method === 'GET' && content) {
      const it = find(content[1] ?? content[2]!)
      if (!it) return route.fulfill({ status: 404 })
      return route.fulfill({ status: 200, contentType: it.mimeType ?? 'application/octet-stream', body: it.name.endsWith('.csv') ? 'Item,Amount\nTaxi,12.50\n' : `The text of ${it.name}.` })
    }

    // Share links (File-Viewer-Plan step 6): the switch, a file's links, a new one, revoking.
    if (path === '/api/projects/p1/sharing') return json(route, { publicLinks: options.publicLinks ?? true })
    const shared = new RegExp(`^${studio}files/([^/]+)/shares$`).exec(path)
    if (shared) {
      const fileId = decodeURIComponent(shared[1]!)
      if (method === 'POST') {
        const { public: isPublic, expiresInDays } = request.postDataJSON() as { public: boolean; expiresInDays: number | null }
        const made = {
          id: `s${shares.length + 1}`, environment: 'development', fileId, fileName: find(fileId)!.name, public: isPublic, created: at, createdBy: 'Ada Admin',
          expires: expiresInDays ? `2026-12-0${expiresInDays === 1 ? 1 : 7}T10:00:00Z` : null, opens: 0, lastOpened: null, revoked: null, revokedBy: null, state: 'Active', mine: true
        }
        shares.unshift(made)
        sent.push(`POST ${fileId} ${isPublic} ${expiresInDays}`)
        return json(route, { share: made, token: `tok-${made.id}` })
      }
      return json(route, shares.filter(s => s.fileId === fileId))
    }
    const revoking = /^\/api\/projects\/p1\/shares\/(\w+)$/.exec(path)
    if (revoking && method === 'DELETE') {
      const share = shares.find(s => s.id === revoking[1])!
      Object.assign(share, { state: 'Revoked', revoked: at, revokedBy: 'Ada Admin' })
      sent.push(`DELETE ${share.id}`)
      return json(route, share)
    }

    // Anything else the pages read in passing: nothing there.
    unknown.push(`${method} ${path}`)
    return json(route, method === 'GET' ? [] : {}, method === 'GET' ? 200 : 404)
  })
  return unknown
}

async function signedIn(page: Page, path: string) {
  await page.setViewportSize({ width: 1440, height: 1000 })
  // A step that can't happen fails at its line, not at the test's timeout.
  page.setDefaultTimeout(15_000)
  await page.addInitScript(() => localStorage.setItem('gears-color-mode', 'light'))
  await page.goto(path)
}

const explorerOf = (page: Page) => page.locator('[data-slot=file-explorer]')
const row = (page: Page, name: string) => explorerOf(page).locator('[data-slot=file-explorer-items] [data-item]').filter({ has: page.getByText(name, { exact: true }) })
const names = (page: Page) => explorerOf(page).locator('[data-slot=file-explorer-items] [data-slot=file-explorer-name]')

test('the Studio\'s explorer browses, renames, moves, uploads, and shows a file\'s details', async ({ page }) => {
  const items = world()
  const unknown = await serve(page, items)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await signedIn(page, '/projects/p1/files')

  // The drives' tree and the list: folders first, then files.
  await expect(names(page)).toHaveText(['Contracts', 'Invoices', 'notes.txt'])
  await expect(explorerOf(page).getByRole('treeitem', { name: /Share/ })).toBeVisible()

  // Into a folder; a locked file can't be renamed; F2 renames another.
  await row(page, 'Contracts').dblclick()
  await expect(names(page)).toHaveText(['deed.pdf', 'lease.pdf'])
  await expect(explorerOf(page).locator('[data-slot=breadcrumb]')).toContainText('Contracts')
  await row(page, 'deed.pdf').click({ button: 'right' })
  // A blocked item says why on hover.
  const rename = page.locator('[data-slot=context-menu-content]').getByRole('menuitem', { name: /Rename/ })
  await expect(rename).toHaveAttribute('aria-disabled', 'true')
  await rename.hover()
  await expect(page.locator('[data-slot=tooltip-content]').getByText('You may not').first()).toBeVisible()
  // Escape closes the tooltip, then the menu.
  await page.keyboard.press('Escape')
  await expect(page.locator('[data-slot=tooltip-content]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(rename).toHaveCount(0)

  // The info panel: a file's details, its type and fields, tags, links and history.
  await row(page, 'lease.pdf').click()
  const info = explorerOf(page).locator('[data-slot=file-explorer-info]')
  await expect(info).toContainText('lease.pdf')
  await expect(info).toContainText('source.owner')
  await info.getByRole('tab', { name: 'Metadata' }).click()
  await expect(info).toContainText('Contract')
  await expect(info).toContainText('2026-01-05')
  await info.getByRole('tab', { name: 'Linked' }).click()
  // Linked records by their names; Link to record… finds one with the search form, and choosing it links the file.
  await expect(info).toContainText('Customer Acme Corp')
  await info.getByRole('button', { name: 'Link to record…' }).click()
  const linking = page.getByRole('dialog', { name: 'Link to record' })
  await linking.getByRole('button', { name: 'Add criterion' }).click()
  await linking.getByLabel('Value').fill('bold')
  await linking.getByRole('button', { name: 'Search', exact: true }).click()
  await linking.getByRole('button', { name: /Bold Ltd/ }).click()
  await expect(linking).toHaveCount(0)
  await expect(info).toContainText('Customer Bold Ltd')
  expect(items.find(i => i.name === 'lease.pdf')!.links.map(l => l.record)).toEqual(['c-1', 'c-2'])

  await explorerOf(page).locator('[data-slot=file-explorer-items]').press('F2')
  const input = explorerOf(page).getByLabel('New name for lease.pdf')
  await input.fill('lease-2026.pdf')
  await input.press('Enter')
  await expect(row(page, 'lease-2026.pdf')).toBeVisible()
  await info.getByRole('tab', { name: 'History' }).click()
  await expect(info).toContainText('renamed')

  // Back up; drag a file onto a folder.
  await explorerOf(page).locator('[data-slot=breadcrumb]').getByText('App files').click()
  await expect(row(page, 'notes.txt')).toBeVisible()
  await row(page, 'notes.txt').dragTo(row(page, 'Invoices'))
  await expect(row(page, 'notes.txt')).toHaveCount(0)
  expect(items.find(i => i.name === 'notes.txt')!.parent).toBe(items.find(i => i.name === 'Invoices')!.id)

  // Tags, from the context menu.
  await row(page, 'Invoices').dblclick()
  await row(page, 'notes.txt').click({ button: 'right' })
  await page.locator('[data-slot=context-menu-content]').getByText('Tags…').click()
  await expect(info.getByRole('tab', { name: 'Tags', selected: true })).toBeVisible()
  const tagInput = info.getByRole('textbox')
  await tagInput.fill('final')
  await tagInput.press('Enter')
  await info.getByRole('button', { name: 'Save tags' }).click()
  await expect.poll(() => items.find(i => i.name === 'notes.txt')!.tags).toEqual(['draft', 'final'])
  // Saving tags reloads the explorer: wait for it before the next step.
  await page.waitForLoadState('networkidle')
  await expect(row(page, 'notes.txt')).toBeVisible()

  // An upload into the folder that's open.
  await explorerOf(page).locator('input[type=file]').setInputFiles({ name: 'hello.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') })
  await expect(row(page, 'hello.txt')).toBeVisible()
  expect(items.find(i => i.name === 'hello.txt')!.parent).toBe(items.find(i => i.name === 'Invoices')!.id)

  // The read-only share: nothing to upload.
  await explorerOf(page).getByRole('treeitem', { name: /Share/ }).click()
  await expect(row(page, 'readme.txt')).toBeVisible()
  await expect(explorerOf(page).getByRole('button', { name: 'Upload' })).toBeDisabled()

  expect(errors).toEqual([])
  expect(unknown.filter(u => u.includes('/explorer/') || u.includes('/files'))).toEqual([])
})

test('Search finds files across the drives by tag, listed in the explorer until the results are closed', async ({ page }) => {
  const items = world()
  await serve(page, items)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await signedIn(page, '/projects/p1/files')
  await expect(names(page)).toHaveText(['Contracts', 'Invoices', 'notes.txt'])

  await explorerOf(page).getByRole('button', { name: 'Search' }).click()
  const form = page.locator('[data-slot=search-form]')
  await form.getByRole('button', { name: 'Add criterion' }).click()
  await form.getByRole('button', { name: 'Field' }).click()
  await page.getByRole('option', { name: 'Tags', exact: true }).click()
  await form.getByLabel('Value').fill('draft')
  await form.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(explorerOf(page)).toContainText('Search results: 1')
  await expect(names(page)).toHaveText(['notes.txt'])
  // A found file's details are there, as in its folder.
  await row(page, 'notes.txt').click()
  await expect(explorerOf(page).locator('[data-slot=file-explorer-info]')).toContainText('notes.txt')

  await explorerOf(page).getByRole('button', { name: 'Close results' }).click()
  await expect(names(page)).toHaveText(['Contracts', 'Invoices', 'notes.txt'])
  expect(errors).toEqual([])
})

test('Copy to… and Move to… send files to another drive through the queue', async ({ page }) => {
  const items = world()
  const unknown = await serve(page, items)
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await signedIn(page, '/projects/p1/files')
  await expect(names(page)).toHaveText(['Contracts', 'Invoices', 'notes.txt'])
  const dialog = page.getByRole('dialog')
  const queue = explorerOf(page).locator('[data-slot=file-explorer-jobs]')

  // A copy goes to the Backup drive; the original stays.
  await row(page, 'notes.txt').click({ button: 'right' })
  await page.locator('[data-slot=context-menu-content]').getByText('Copy to…').click()
  await dialog.getByRole('treeitem', { name: /Backup/ }).click()
  await dialog.getByRole('button', { name: 'Copy here' }).click()
  await expect(queue.getByText('Copied to Backup')).toBeVisible()
  await expect(row(page, 'notes.txt')).toBeVisible()
  expect(items.filter(i => i.name === 'notes.txt').map(i => i.drive).sort()).toEqual(['', 'Backup'])

  // A move leaves this drive; the read-only share can't be chosen; a folder stays on its drive.
  await row(page, 'Contracts').dblclick()
  await row(page, 'lease.pdf').click({ button: 'right' })
  await page.locator('[data-slot=context-menu-content]').getByText('Move to…').click()
  await expect(dialog.getByRole('treeitem', { name: /Share/ })).toBeDisabled()
  await dialog.getByRole('treeitem', { name: /Backup/ }).click()
  await dialog.getByRole('button', { name: 'Move here' }).click()
  await expect(queue.getByText('Moved to Backup')).toBeVisible()
  await expect(row(page, 'lease.pdf')).toHaveCount(0)
  expect(items.find(i => i.name === 'lease.pdf')!.drive).toBe('Backup')

  await explorerOf(page).locator('[data-slot=breadcrumb]').getByText('App files').click()
  await row(page, 'Invoices').click({ button: 'right' })
  await expect(page.locator('[data-slot=context-menu-content]').getByRole('menuitem', { name: /Copy to…/ })).toBeDisabled()
  await page.locator('[data-slot=context-menu-content]').getByText('Move to…').click()
  await dialog.getByRole('treeitem', { name: /Backup/ }).click()
  await expect(dialog.getByText('Folders move within their drive')).toBeVisible()
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  // In Backup: both are there.
  await explorerOf(page).getByRole('treeitem', { name: /Backup/ }).first().click()
  await expect(names(page)).toHaveText(['lease.pdf', 'notes.txt'])
  expect(errors).toEqual([])
  expect(unknown.filter(u => u.includes('/explorer/'))).toEqual([])
})

test('Run workflow… runs an Explorer action on the files chosen, and not on folders', async ({ page }) => {
  const items = world()
  await serve(page, items)
  await signedIn(page, '/projects/p1/files')
  await expect(names(page)).toHaveText(['Contracts', 'Invoices', 'notes.txt'])

  // A folder: the action takes files, so there's no Run workflow….
  await row(page, 'Invoices').click({ button: 'right' })
  await expect(page.locator('[data-slot=context-menu-content]').getByText('Run workflow…')).toHaveCount(0)
  await page.keyboard.press('Escape')

  await row(page, 'notes.txt').click({ button: 'right' })
  await page.locator('[data-slot=context-menu-content]').getByText('Run workflow…').hover()
  await page.locator('[data-slot=context-menu-content]').getByText('Mark reviewed').click()
  await expect(page.getByText('Mark reviewed ran')).toBeVisible()
  expect(items.find(i => i.name === 'notes.txt')!.tags).toEqual(['draft', 'reviewed'])
})

test('the app\'s Files page is the explorer over the app\'s own routes', async ({ page }) => {
  const items = world()
  const unknown = await serve(page, items, { files: true })
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await signedIn(page, '/projects/p1/app/development/$files')

  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Documents')
  await expect(page.getByRole('link', { name: 'Documents' })).toBeVisible()
  await expect(names(page)).toHaveText(['Contracts', 'Invoices', 'notes.txt'])

  // A new folder, an upload into it, through the app.
  await explorerOf(page).getByRole('button', { name: 'New folder' }).click()
  const folderName = explorerOf(page).getByLabel("New folder's name")
  await folderName.fill('Reports')
  await folderName.press('Enter')
  await row(page, 'Reports').dblclick()
  await explorerOf(page).locator('input[type=file]').setInputFiles({ name: 'q4.txt', mimeType: 'text/plain', buffer: Buffer.from('q4') })
  await expect(row(page, 'q4.txt')).toBeVisible()
  expect(items.find(i => i.name === 'q4.txt')!.parent).toBe(items.find(i => i.name === 'Reports')!.id)

  // Its details panel is the Studio's, with Link to record… where the file's category lets them change it.
  await row(page, 'q4.txt').click()
  const info = explorerOf(page).locator('[data-slot=file-explorer-info]')
  await expect(info).toContainText('q4.txt')
  await info.getByRole('tab', { name: 'Linked' }).click()
  await expect(info.getByRole('button', { name: 'Link to record…' })).toBeVisible()

  expect(errors).toEqual([])
  expect(unknown.filter(u => u.includes('/storage/') || u.includes('/files'))).toEqual([])
})

test('opening a file shows it in the viewer, beside its folder\'s others, in the Studio and the app', async ({ page }) => {
  const items = world()
  items.push(item('expenses.csv', '', null, false, { mimeType: 'text/csv' }))
  const unknown = await serve(page, items, { files: true })
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await signedIn(page, '/projects/p1/files')
  const notesId = items.find(i => i.name === 'notes.txt')!.id

  // Opened, it's shown rather than downloaded, with the folder's other file beside it.
  await row(page, 'notes.txt').dblclick()
  const notes = page.getByRole('dialog', { name: 'notes.txt' })
  await expect(notes.getByText('The text of notes.txt.')).toBeVisible()
  await expect(notes.getByText('2 of 2')).toBeVisible()
  // Download is still a download, of the same content.
  const download = notes.getByRole('link', { name: 'Download' })
  await expect(download).toHaveAttribute('download', 'notes.txt')
  await expect(download).toHaveAttribute('href', `/api/projects/p1/environments/development/files/${notesId}/content`)
  // The arrow keys step through; a CSV is a table; Escape closes.
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('dialog', { name: 'expenses.csv' }).getByRole('cell', { name: 'Taxi' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // The app's Files page opens it the same way, through the app's own route.
  await page.goto('/projects/p1/app/development/$files')
  await row(page, 'notes.txt').dblclick()
  const inApp = page.getByRole('dialog', { name: 'notes.txt' })
  await expect(inApp.getByText('The text of notes.txt.')).toBeVisible()
  await expect(inApp.getByRole('link', { name: 'Download' })).toHaveAttribute('href', `/apps/development/shop/api/shop/files/${notesId}`)

  expect(errors).toEqual([])
  expect(unknown.filter(u => u.includes('/content') || u.includes(`/files/${notesId}`))).toEqual([])
})

test('a file is shared from the viewer: a link to copy, and its links with Revoke', async ({ page }) => {
  const items = world()
  const sent: string[] = []
  const unknown = await serve(page, items, { files: true, sent })
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await signedIn(page, '/projects/p1/files')
  const notesId = items.find(i => i.name === 'notes.txt')!.id

  await row(page, 'notes.txt').dblclick()
  const viewer = page.getByRole('dialog', { name: 'notes.txt' })
  await viewer.getByRole('button', { name: 'Share' }).click()
  const panel = viewer.getByTestId('share-panel')
  await expect(panel.getByText('None yet.')).toBeVisible()

  // Anyone with the link: a week unless chosen; the link is shown once, to copy.
  await panel.getByText('Anyone with the link').click()
  await expect(panel.getByRole('combobox', { name: 'Expires' })).toHaveText('In a week')
  await panel.getByRole('button', { name: 'Make a link' }).click()
  await expect(panel.getByRole('textbox', { name: 'The link' })).toHaveValue(/\/share\/tok-s1$/)
  await expect(panel.getByText('Anyone with the link').first()).toBeVisible()
  // Another, signed in, never expiring.
  await panel.getByRole('button', { name: 'Make another link' }).click()
  await panel.getByText('People signed in').first().click()
  await expect(panel.getByRole('combobox', { name: 'Expires' })).toHaveText('Never')
  await panel.getByRole('button', { name: 'Make a link' }).click()
  await expect(panel.getByRole('textbox', { name: 'The link' })).toHaveValue(/\/share\/tok-s2$/)
  await expect(panel.locator('.share-link')).toHaveCount(2)

  // Revoking one.
  await panel.locator('.share-link').filter({ hasText: 'Anyone with the link' }).getByRole('button', { name: /Revoke/ }).click()
  await expect(panel.locator('.share-link').filter({ hasText: 'Anyone with the link' }).getByText('Revoked')).toBeVisible()
  expect(sent).toEqual([`POST ${notesId} true 7`, `POST ${notesId} false null`, 'DELETE s1'])

  // Escape closes the panel, then the viewer.
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  await expect(viewer).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)

  // The app's Files page shares the same file: its links are there too.
  await page.goto('/projects/p1/app/development/$files')
  await row(page, 'notes.txt').dblclick()
  await page.getByRole('dialog', { name: 'notes.txt' }).getByRole('button', { name: 'Share' }).click()
  await expect(page.getByTestId('share-panel').locator('.share-link')).toHaveCount(2)
  expect(errors).toEqual([])
  expect(unknown.filter(u => u.includes('share'))).toEqual([])
})

test('the app\'s Files page waits for the app to run', async ({ page }) => {
  await serve(page, world(), { files: true, running: false })
  await signedIn(page, '/projects/p1/app/development/$files')
  await expect(page.getByText("The app isn't running in Development.")).toBeVisible()
})

for (const density of ['compact', 'comfortable', 'spacious']) {
  test(`in the ${density} density, the search form's criteria fit their row`, async ({ page }) => {
    await serve(page, world())
    await page.addInitScript(d => localStorage.setItem('gears-studio-look', JSON.stringify({ density: d, font: 'inter' })), density)
    await page.setViewportSize({ width: 1100, height: 800 })
    await signedIn(page, '/projects/p1/files')
    await explorerOf(page).getByRole('button', { name: 'Search' }).click()
    const form = page.locator('[data-slot=search-form]')
    await form.getByRole('button', { name: 'Add criterion' }).click()
    await form.getByRole('button', { name: 'Add criterion' }).click()
    await form.getByRole('button', { name: 'Linked record' }).click()
    await form.locator('[data-slot=search-link]').getByRole('button', { name: 'Add criterion on the record' }).click()
    // Nothing wider than its place: the form, and each criterion's controls within their row.
    const overflow = await form.evaluate(f => {
      const wide = (e: Element) => e.scrollWidth > e.clientWidth + 1
      const rows = [...f.querySelectorAll('.search-criterion')]
      return { form: wide(f), rows: rows.length, rowsOverflow: rows.filter(r => [...r.children].some(c => c.getBoundingClientRect().right > r.getBoundingClientRect().right + 1)).length }
    })
    expect(overflow).toEqual({ form: false, rows: 3, rowsOverflow: 0 })
  })

  test(`in the ${density} density, the explorer's icons are at least 16px and the details panel's tabs fit`, async ({ page }) => {
    await serve(page, world())
    await page.addInitScript(d => localStorage.setItem('gears-studio-look', JSON.stringify({ density: d, font: 'inter' })), density)
    await signedIn(page, '/projects/p1/files')
    await row(page, 'notes.txt').click()
    const info = explorerOf(page).locator('[data-slot=file-explorer-info]')
    await expect(info).toContainText('notes.txt')

    const measured = await page.evaluate(() => {
      const explorer = document.querySelector('[data-slot=file-explorer]')!
      const smallest = (sel: string) => Math.min(...[...explorer.querySelectorAll(sel)].map(e => Math.round(e.getBoundingClientRect().width)))
      const list = explorer.querySelector('[data-slot=file-explorer-info] [role=tablist]')!
      return {
        tree: smallest('[role=treeitem] svg') >= 16, items: smallest('[data-slot=file-explorer-items] svg') >= 16, toolbar: smallest('button svg') >= 16,
        tabsFit: list.scrollWidth <= list.parentElement!.clientWidth
      }
    })
    expect(measured).toEqual({ tree: true, items: true, toolbar: true, tabsFit: true })
    await expect(info.getByRole('tab', { name: 'History' })).toBeInViewport({ ratio: 1 })
  })
}
