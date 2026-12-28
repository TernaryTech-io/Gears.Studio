// Saving the model (its models, datasets and data sources): checked, reviewed, then saved as a run
// that generates the code and commits it; Build compiles it later (Project-Build-Plan). One save per
// project, shared by the Model Builder and the footer bar of the pages without an editor of their own
// (ModelActions), so it carries on whichever page is open; ModelSaveDialogs shows it. The draft is
// cleared only once the save succeeds: one that fails loses nothing.
import { reactive } from 'vue'
import { api, ApiError, errorText, type BuildRun, type ModelChange, type ModelDocument, type ModelIssue } from './api'
import { clearDraft, keepDraft, normalize } from './modelDraft'
import { projectSaved } from './projectBuild'

interface ModelSave {
  document: ModelDocument | null
  changes: ModelChange[]
  needsConfirmation: boolean
  /** What stops the save, shown in the review. */
  issues: ModelIssue[]
  error: string
  reviewOpen: boolean
  /** Checking the document, or starting the save. */
  busy: boolean
  /** The save's run, until its log is closed; `running` until it ends. */
  runId: string | null
  running: boolean
  logOpen: boolean
  /** How many saves succeeded here: pages that show what's saved read it again when it changes. */
  saved: number
}

const saves = reactive<Record<string, ModelSave>>({})

export function useModelSave(projectId: string) {
  saves[projectId] ??= {
    document: null, changes: [], needsConfirmation: false, issues: [], error: '', reviewOpen: false, busy: false, runId: null, running: false, logOpen: false, saved: 0
  }
  // Read back: the reactive one, not the object just put in.
  const state = saves[projectId]!

  /** Checks the document and opens the review; its problems are returned, and `inline` leaves showing them to the caller. */
  async function review(document: ModelDocument, inline = false): Promise<ModelIssue[]> {
    state.busy = true
    try {
      const result = await api.previewModel(projectId, document)
      if (result.issues.length && inline) return result.issues
      Object.assign(state, {
        document: JSON.parse(JSON.stringify(document)), changes: result.changes, needsConfirmation: result.needsConfirmation, issues: result.issues, error: '', reviewOpen: true
      })
      return result.issues
    } finally {
      state.busy = false
    }
  }

  /** Saves what was reviewed: not built, which Build does. */
  async function save(message: string) {
    if (!state.document || state.busy || state.running) return
    state.busy = true
    state.error = ''
    try {
      const { run } = await api.saveModel(projectId, state.document, false, message.trim() || null, false)
      state.reviewOpen = false
      if (run) Object.assign(state, { runId: run.id, running: true, logOpen: true })
      // Nothing to write: what's saved is the same.
      else await done()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'invalid_model') state.issues = e.body?.issues ?? []
      state.error = errorText(e, 'The model could not be saved.')
    } finally {
      state.busy = false
    }
  }

  async function finished(run: BuildRun) {
    state.running = false
    // One that fails while its log is hidden shows it again.
    if (run.status !== 'Succeeded' && run.status !== 'Warning') { state.logOpen = true; return }
    if (!state.logOpen) state.runId = null
    await done()
  }

  async function done() {
    clearDraft(projectId)
    state.document = null
    state.saved++
    await projectSaved(projectId)
  }

  /** Closing the log leaves the run going; once it has ended, closing forgets it. */
  function closeLog() {
    state.logOpen = false
    if (!state.running) state.runId = null
  }

  return { state, review, save, finished, closeLog }
}

/** Why a save made by saveModelChange stopped, in words to show. */
export class ModelSaveError extends Error {}

/**
 * Saves one change to the model as it's saved, for a page whose own Save includes it (a file type's
 * category), without the review: not built, like every save. The draft of other changes is kept.
 */
export async function saveModelChange(projectId: string, change: (document: ModelDocument) => void, message: string) {
  const { state } = useModelSave(projectId)
  if (state.running || state.busy) throw new ModelSaveError('The model is being saved: try again once it\'s done.')
  await keepDraft(projectId, change, async () => {
    const document = normalize((await api.model(projectId)).document)
    change(document)
    const { run } = await api.saveModel(projectId, document, false, message, false)
    if (!run) return
    let last = run
    let missed = 0
    while (last.status === 'Queued' || last.status === 'Running') {
      await new Promise(resolve => setTimeout(resolve, 700))
      try {
        last = await api.build(projectId, run.id)
        missed = 0
      } catch {
        // Keeps on through brief errors.
        if (++missed >= 10) throw new ModelSaveError('The server stopped answering while the model was being saved. Reload the page to see whether it was.')
      }
    }
    if (last.status === 'Failed') throw new ModelSaveError('The model couldn\'t be saved: its log is in Environment › History.')
  })
  state.saved++
  await projectSaved(projectId)
}
