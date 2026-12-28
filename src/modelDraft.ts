// The Model Builder's draft: unsaved edits to a project's model document, kept in the browser
// (across tabs and reloads) until they're saved and built. Other pages add to it too, such as the
// External Data Sources wizard, which drafts a data source and its model there.
import { reactive } from 'vue'
import { api, type ModelDocument, type RecordModel } from './api'

export interface Draft { baseCommit: string | null; document: ModelDocument; at: string }

const prefix = 'gears.model-draft.'
export const draftKey = (projectId: string) => `${prefix}${projectId}`

const versions = reactive<Record<string, number>>({})
/** Goes up each time the project's draft changes, here or in another tab: watch it to read the draft again. */
export const draftVersion = (projectId: string) => versions[projectId] ?? 0
const changed = (projectId: string) => { versions[projectId] = (versions[projectId] ?? 0) + 1 }
if (typeof window !== 'undefined') window.addEventListener('storage', e => { if (e.key?.startsWith(prefix)) changed(e.key.slice(prefix.length)) })

/** The stored draft, if any; drafts from before categories were removed list their models under categories. */
export function readDraft(projectId: string): Draft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(draftKey(projectId)) ?? 'null')
    const legacy = draft?.document as { categories?: { models: RecordModel[] }[] } | undefined
    if (draft && !Array.isArray(draft.document?.models))
      draft.document = { baseCommit: draft.document?.baseCommit ?? null, interface: null, models: legacy?.categories?.flatMap(c => c.models ?? []) ?? [] }
    if (draft) normalize(draft.document)
    return draft
  } catch { return null }
}

export function writeDraft(projectId: string, baseCommit: string | null, document: ModelDocument) {
  try {
    localStorage.setItem(draftKey(projectId), JSON.stringify({ baseCommit, document, at: new Date().toISOString() }))
  } catch { /* storage unavailable: the draft lives only in memory */ }
  changed(projectId)
}

export function clearDraft(projectId: string) {
  if (localStorage.getItem(draftKey(projectId)) === null) return
  localStorage.removeItem(draftKey(projectId))
  changed(projectId)
}

/** Fills what older drafts and documents don't have. */
export function normalize(document: ModelDocument): ModelDocument {
  document.datasets ??= []
  document.dataSources ??= []
  for (const d of document.datasets) {
    d.values ??= []
    d.sort ??= 'None'
    for (const v of d.values) v.display ??= null
  }
  for (const s of document.dataSources) s.columns ??= []
  return document
}

/**
 * The saved document and what the Model Builder shows: the draft when it was made on the saved
 * commit, else the saved document.
 */
export async function currentDocument(projectId: string): Promise<{ saved: ModelDocument; current: ModelDocument; drafted: boolean }> {
  const saved = normalize((await api.model(projectId)).document)
  const draft = readDraft(projectId)
  return draft && draft.baseCommit === saved.baseCommit
    ? { saved, current: { ...draft.document, interface: saved.interface }, drafted: true }
    : { saved, current: structuredClone(saved), drafted: false }
}

/** Changes the Models draft (made from the saved document when there's none), for the next save. */
export async function changeDraft(projectId: string, change: (document: ModelDocument) => void) {
  const { saved, current } = await currentDocument(projectId)
  change(current)
  writeDraft(projectId, saved.baseCommit, current)
}

/** A document's content, however its keys are ordered and whether what's empty is said; its commit aside. */
function content(document: ModelDocument): string {
  const sorted = (value: unknown): unknown => Array.isArray(value) ? value.map(sorted)
    : value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined).sort(([a], [b]) => a < b ? -1 : 1).map(([k, v]) => [k, sorted(v)]))
      : value
  return JSON.stringify(sorted({ ...document, baseCommit: null }))
}

/**
 * Runs a save that isn't the draft's but commits to the project (a File Category's rename, say),
 * and keeps the draft: a draft is made on a commit, so any other commit would leave it out of date.
 * `change` is what the save does to the model, made to the draft too. If anything else changed the
 * model meanwhile, the draft is left as it was, for Models to offer.
 */
export async function keepDraft<T>(projectId: string, change: (document: ModelDocument) => void, save: () => Promise<T>): Promise<T> {
  const made = readDraft(projectId)
  const before = made ? normalize((await api.model(projectId)).document) : null
  const result = await save()
  if (!made || !before || made.baseCommit !== before.baseCommit) return result
  const after = normalize((await api.model(projectId)).document)
  change(before)
  const draft = readDraft(projectId)
  if (draft && draft.baseCommit === made.baseCommit && content(before) === content(after)) {
    change(draft.document)
    writeDraft(projectId, after.baseCommit, { ...draft.document, baseCommit: after.baseCommit })
  }
  return result
}
