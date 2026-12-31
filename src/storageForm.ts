// A storage as the Storages page edits it: its definition's form (.gears/storage.json) and its
// location's settings (StorageLocationForm, on the page and in the import's dialog).
import type { IndexSchedule, NodeSettingField, StorageDefinition, StorageKind, StorageView } from './api'

export interface StorageForm {
  kind: string; name: string; description: string; managed: boolean; readOnly: boolean; maxUploadMb: string; credential: string
  /** The scan filters (storage.json's scan): one folder or pattern a line. */
  scan: { folders: string; include: string; exclude: string; skipHidden: boolean; skipTemporary: boolean }
  /** Files arriving with no type under a path get a file type, the first match winning (storage.json's rules). */
  rules: { path: string; fileType: string }[]
  /** Its Index pipeline, made on saving when it's connected and nothing scans it yet. */
  index: { create: boolean; schedule: Exclude<IndexSchedule, 'none'>; at: string }
}

const listOf = (value: unknown) => Array.isArray(value) ? value.map(String).join('\n') : ''
const lines = (text: string) => text.split(/[\r\n,]+/).map(l => l.trim()).filter(Boolean)

/** The form for a storage, or for a new one. */
export function storageForm(storage?: StorageDefinition): StorageForm {
  const filters = storage?.scan ?? {}
  return {
    kind: storage?.kind ?? '', name: storage?.name ?? '', description: storage?.description ?? '', managed: storage?.managed ?? true,
    readOnly: storage?.readOnly ?? false, maxUploadMb: String(storage?.maxUploadMb ?? ''), credential: storage?.credential ?? '',
    scan: {
      folders: listOf(filters.folders), include: listOf(filters.include), exclude: listOf(filters.exclude),
      skipHidden: filters.skipHidden !== false, skipTemporary: filters.skipTemporary !== false
    },
    rules: Array.isArray(storage?.rules)
      ? (storage!.rules as { path?: unknown; fileType?: unknown }[]).map(r => ({ path: String(r.path ?? ''), fileType: String(r.fileType ?? '') }))
      : [],
    // One that has gone without a pipeline isn't given one by another change to it.
    index: { create: !storage, schedule: 'hourly', at: '02:00' }
  }
}

/** The definition a form says, to save. A managed storage isn't scanned: it keeps the filters it had (`was`). */
export function storageDefinition(form: StorageForm, was?: StorageDefinition): StorageDefinition {
  return {
    name: form.name.trim(), kind: form.kind, description: form.description.trim() || null, managed: form.managed, readOnly: form.readOnly,
    maxUploadMb: form.maxUploadMb.trim() === '' ? null : Number(form.maxUploadMb), credential: form.credential || null,
    scan: form.managed ? was?.scan ?? null : {
      folders: lines(form.scan.folders), include: lines(form.scan.include), exclude: lines(form.scan.exclude),
      skipHidden: form.scan.skipHidden, skipTemporary: form.scan.skipTemporary
    },
    // An empty list clears them.
    rules: form.rules.filter(r => r.path.trim() || r.fileType).map(r => ({ path: r.path.trim(), fileType: r.fileType }))
  }
}

/** What a storage's form still needs before it can be saved. */
export function storageMissing(form: StorageForm, kinds: StorageKind[]): string[] {
  const kind = kinds.find(k => k.kind.toLowerCase() === form.kind.toLowerCase())
  return [
    ...(form.name.trim() ? [] : ['a name']),
    ...(form.kind ? [] : ['a kind']),
    ...(kind?.credentials && !form.credential ? ['a credential'] : [])
  ]
}

/** A location's settings, as its kind describes them. */
export type LocationValues = Record<string, unknown>

/** The settings a location's form shows. A OneDrive's form has no Site; a SharePoint one no User. */
export function locationFields(view: StorageView, values: LocationValues): NodeSettingField[] {
  return shownFields(view.kind?.settings ?? [], values)
}

/**
 * The settings a form shows: each always, or while the setting it depends on shows and has one of
 * its values (any set value when it names none); with several conditions, while all hold.
 */
export function shownFields(fields: NodeSettingField[], values: Record<string, unknown>): NodeSettingField[] {
  return fields.filter(f => fieldShows(fields, f, (name, other) => values[other?.name ?? name]))
}

/** Whether a setting shows, by the values the others have (`valueOf`; undefined for one that isn't set, which has its default). */
export function fieldShows(fields: NodeSettingField[], field: NodeSettingField, valueOf: (name: string, field?: NodeSettingField) => unknown, depth = 0): boolean {
  for (let when = field.when; when; when = when.and) {
    const { setting, values } = when
    const other = fields.find(x => x.name.toLowerCase() === setting.toLowerCase())
    if (other && depth < 5 && !fieldShows(fields, other, valueOf, depth + 1)) return false
    const value = String(valueOf(setting, other) ?? other?.default ?? '').toLowerCase()
    if (values.length ? !values.some(v => v.toLowerCase() === value) : !value || value === 'none') return false
  }
  return true
}

/** The settings before one in its form, which its picker's choices can depend on. */
export function fieldsBefore(fields: NodeSettingField[], field: NodeSettingField): string[] {
  return fields.slice(0, fields.findIndex(f => f.name === field.name)).map(f => f.name)
}

/** The required settings a location doesn't have yet, by label. */
export function locationMissing(view: StorageView, values: LocationValues): string[] {
  return locationFields(view, values).filter(f => f.required && String(values[f.name] ?? '').trim() === '').map(f => f.label)
}
