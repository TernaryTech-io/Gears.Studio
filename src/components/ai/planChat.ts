// Planning a new project by chat (AI-Studio-Plan step 6), as one conversation wherever it's shown: the
// Projects page's Ask AI sheet starts it, and "What do you want to build?" (AiScaffoldView) carries it
// on, with its plan to change and approve. The database is chosen before the first message, and kept:
// the plan is made for it.
import { computed, ref, watch } from 'vue'
import { api, errorText, type AiChatMessage, type AiPlan, type Provider, type ProviderInfo } from '../../api'
import { session } from '../../session'
import { applyEvent, replyEntry, userEntry, type AiEntry } from './aiEntries'

export const providerNames: Record<Provider, string> = { PgSql: 'PostgreSQL', MsSql: 'SQL Server', MySql: 'MySQL', Sqlite: 'SQLite', MongoDb: 'MongoDB', LiteDb: 'LiteDB' }

const normalize = (p: AiPlan): AiPlan => ({
  name: p.name ?? '', description: p.description ?? null, sampleData: p.sampleData !== false,
  ...Object.fromEntries((['models', 'pickLists', 'pages', 'workflows'] as const).map(k => [k, (p[k] ?? []).map(i => ({ name: i.name ?? '', description: i.description ?? null, details: [...(i.details ?? [])] }))]))
} as AiPlan)

/** A planning conversation of its own. */
export function createPlanChat() {
  const entries = ref<AiEntry[]>([])
  const draft = ref('')
  const running = ref(false)
  const plan = ref<AiPlan | null>(null)
  const name = ref('')
  // SQLite unless they choose another (which needs its connection string).
  const provider = ref<Provider>('Sqlite')
  const connectionString = ref('')
  const connectionReady = ref(false)
  const providers = ref<ProviderInfo[]>([])
  const providerItems = computed(() => providers.value.map(p => ({ value: p.provider, label: providerNames[p.provider] + (p.provider === 'Sqlite' ? ' (a file Gears keeps)' : '') })))
  const started = computed(() => entries.value.length > 0)
  const canSend = computed(() => !!draft.value.trim() && connectionReady.value)
  let turn: AbortController | null = null

  async function loadProviders() {
    if (!providers.value.length) providers.value = await api.providers().catch(() => [])
  }

  async function send(text = draft.value) {
    const message = text.trim()
    if (!message || running.value || !connectionReady.value) return
    const history: AiChatMessage[] = entries.value.filter(e => e.text.trim()).map(e => ({ role: e.role, text: e.text }))
    // The plan as it is now, changed or not, so "make it smaller" means this one.
    if (plan.value) history.push({ role: 'user', text: `The plan as it is now: ${JSON.stringify(plan.value)}` })
    entries.value.push(userEntry(message))
    entries.value.push(replyEntry())
    // The reactive one, so what the events change shows.
    const entry = entries.value[entries.value.length - 1]!
    draft.value = ''
    running.value = true
    const mine = turn = new AbortController()
    try {
      await api.aiPlan({ history, message, provider: provider.value }, event => {
        if (mine.signal.aborted) return
        if (event.type === 'plan' && event.text) {
          plan.value = normalize(JSON.parse(event.text) as AiPlan)
          name.value = plan.value.name
        } else applyEvent(entry, event)
      }, mine.signal)
    } catch (e) {
      entry.error = e instanceof DOMException && e.name === 'AbortError' ? 'Stopped.' : errorText(e, 'The AI couldn\'t be reached.')
    } finally {
      entry.working = false
      // Not when a new chat has started since.
      if (turn === mine) {
        running.value = false
        turn = null
      }
    }
  }

  const stop = () => turn?.abort()

  /** Starts over: a new conversation, with no plan and the default database. */
  function reset() {
    stop()
    turn = null
    running.value = false
    entries.value = []
    draft.value = ''
    plan.value = null
    name.value = ''
    provider.value = 'Sqlite'
    connectionString.value = ''
    connectionReady.value = false
  }

  return { entries, draft, running, plan, name, provider, connectionString, connectionReady, providers, providerItems, started, canSend, loadProviders, send, stop, reset }
}

let shared: ReturnType<typeof createPlanChat> | null = null

/** The conversation the Projects page and the plan's page share, kept while the Studio is open. */
export function usePlanChat() {
  if (!shared) {
    const chat = shared = createPlanChat()
    // It can hold a connection string: never the next person's to see.
    watch(() => session.user?.id, () => chat.reset(), { flush: 'sync' })
  }
  return shared
}
