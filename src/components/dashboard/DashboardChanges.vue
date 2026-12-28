<script setup lang="ts">
// The dashboard's Recent changes tab (Project-Dashboard-Plan step 5; DashboardActivity holds it,
// with the link to History or Releases): the environment's last 10 changes, newest first.
// Development's are its saves (commits) and build runs, merged: a run that made a commit shows on
// that commit with how it ended, and one that made none (a failed build) on its own. App and Worker
// starts aren't changes, so they're left out. Another environment's are its releases: the builds
// and promotions that brought its database to a commit. History has the rest.
import { computed, ref, watch } from 'vue'
import { api, formatDate, type BuildRun, type BuildStatus, type Commit, type EnvironmentSlug, type ReleaseInfo } from '../../api'
import { session } from '../../session'
import { Badge, Icon } from '@ternarytech-io/gears-ui'
import { badgeVariant } from '../../badge'

const props = defineProps<{ projectId: string; kind: EnvironmentSlug }>()
const shown = 10

const commits = ref<Commit[]>([])
const runs = ref<BuildRun[]>([])
const releases = ref<ReleaseInfo[]>([])
const loaded = ref(false)

const env = computed(() => session.environments.find(e => e.slug === props.kind) ?? null)
const isDevelopment = computed(() => env.value ? env.value.order === 0 : props.kind === 'development')

async function load() {
  loaded.value = false
  const asked = props.kind
  const development = isDevelopment.value
  const [c, r, rel] = await Promise.all([
    development ? api.commits(props.projectId).catch(() => []) : Promise.resolve([]),
    development ? api.builds(props.projectId).catch(() => []) : Promise.resolve([]),
    development ? Promise.resolve([]) : api.releases(props.projectId, asked).catch(() => [])
  ])
  if (asked !== props.kind) return
  commits.value = c
  runs.value = r
  releases.value = rel
  loaded.value = true
}
watch(() => props.kind, load, { immediate: true })
// A build or promotion moves the environment's commit: the log follows it.
watch(() => env.value?.appliedCommit, (now, before) => { if (before !== undefined && now !== before) load() })

interface Change { key: string; at: string; icon: string; title: string; detail: string; commit: string | null; status?: BuildStatus }

// Process runs, not changes.
const notAChange = (run: BuildRun) => run.title.startsWith('Start the ') || run.title.startsWith("List the Worker")
const statusColor: Record<BuildStatus, 'success' | 'warning' | 'neutral' | 'error' | 'info'> = {
  Queued: 'neutral', Running: 'info', Succeeded: 'success', Warning: 'warning', Failed: 'error'
}
const time = (value: string | null) => (value ? new Date(/(Z|[+-]\d\d:?\d\d)$/i.test(value) ? value : value + 'Z').getTime() : 0)

const changes = computed<Change[]>(() => {
  if (!isDevelopment.value) {
    return releases.value.slice(0, shown).map(r => ({
      key: `release-${r.number}`, at: r.at, icon: /promot/i.test(r.what) ? 'rocket' : 'hammer',
      title: `v${r.number} · ${r.what}`, detail: r.by, commit: r.commit
    }))
  }
  const byCommit = new Map(runs.value.filter(r => r.commit).map(r => [r.commit!, r]))
  const list: Change[] = commits.value.map(c => {
    const run = byCommit.get(c.commit)
    return {
      key: `commit-${c.commit}`, at: c.date, icon: run && run.title !== 'Save model' ? 'hammer' : 'device-floppy',
      title: c.subject, detail: run && run.title !== 'Save model' && run.title !== c.subject ? `${run.title} · ${c.author}` : c.author,
      commit: c.commit, status: run?.status
    }
  })
  const known = new Set(commits.value.map(c => c.commit))
  for (const run of runs.value) {
    if (notAChange(run) || (run.commit && known.has(run.commit))) continue
    list.push({ key: `run-${run.id}`, at: run.started ?? run.finished ?? '', icon: 'hammer', title: run.title, detail: run.commit ? '' : 'Nothing committed', commit: run.commit, status: run.status })
  }
  return list.sort((a, b) => time(b.at) - time(a.at)).slice(0, shown)
})
</script>

<template>
  <div data-testid="dashboard-changes">
    <div v-if="!loaded" class="text-muted-foreground">Loading…</div>
    <p v-else-if="!changes.length" class="text-muted-foreground">
      {{ isDevelopment ? 'Nothing saved yet.' : `Nothing built or promoted to ${env?.name ?? kind} yet.` }}
    </p>
    <div v-else class="flex flex-col divide-y">
      <div v-for="change in changes" :key="change.key" class="py-3 first:pt-0 last:pb-0 px-0 py-2 flex items-start gap-2" data-testid="change">
        <Icon :name="change.icon" class="text-muted-foreground shrink-0 mt-1 size-4" />
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-2">
            <span class="truncate">{{ change.title }}</span>
            <Badge :variant="badgeVariant(statusColor[change.status])" v-if="change.status && change.status !== 'Succeeded'">{{ change.status }}</Badge>
          </div>
          <div class="text-sm text-muted-foreground truncate">
            <code v-if="change.commit" class="me-1">{{ change.commit.slice(0, 7) }}</code>
            <template v-if="change.detail">{{ change.detail }} · </template>{{ formatDate(change.at) }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
