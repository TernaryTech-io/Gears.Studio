<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, errorText, type Project } from '../api'
import StudioPage from '../components/StudioPage.vue'
import { useAiStatus } from '../components/ai/aiStatus'
import { session } from '../session'
import { Alert, AlertTitle, Badge, Button, Card, CardContent, Icon, StatCard, Textarea } from '@ternarytech-io/gears-ui'
import EmptyState from '../components/EmptyState.vue'
import SkeletonLines from '../components/SkeletonLines.vue'

// "What do you want to build?" (AI-Studio-Plan step 6): with AI on, it starts a project from a description.
const router = useRouter()
const aiStatus = useAiStatus()
const idea = ref('')
function start() {
  if (idea.value.trim()) router.push({ name: 'ai-scaffold', query: { q: idea.value.trim() } })
}
function ideaKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    start()
  }
}

const projects = ref<Project[] | null>(null)
const error = ref('')

const license = computed(() => session.license)
const atLimit = computed(() => {
  const max = license.value?.limits?.maxProjects ?? -1
  return license.value?.growthBlocked || (max !== -1 && (license.value?.usage.projects ?? 0) >= max)
})
const limit = (max: number | undefined) => max === undefined || max === -1 ? 'unlimited' : `of ${max}`

onMounted(async () => {
  try {
    projects.value = await api.projects()
  } catch (e) {
    error.value = errorText(e, 'Projects could not be loaded.')
  }
})
</script>

<template>
  <StudioPage title="Projects" description="Each project is a model library, its git repository and its environments.">
    <template #actions>
      <Button as-child :disabled="atLimit"><RouterLink to="/projects/new"><Icon name="plus" />New project</RouterLink></Button>
    </template>

    <div v-if="license?.usage" class="grid grid-cols-12 gap-4">
      <div class="col-span-12 sm:col-span-6 xl:col-span-3">
        <StatCard label="Projects" :value="license.usage.projects" :detail="limit(license.limits?.maxProjects)" icon="packages" />
      </div>
      <div class="col-span-12 sm:col-span-6 xl:col-span-3">
        <StatCard label="Builder seats" :value="license.usage.builderSeats" detail="Builder roles and admins" icon="hammer" color="info" />
      </div>
      <div class="col-span-12 sm:col-span-6 xl:col-span-3">
        <StatCard label="Editor seats" :value="license.usage.editorSeats"
          :detail="`${license.usage.seats} seat${license.usage.seats === 1 ? '' : 's'} ${limit(license.limits?.maxSeats)}`" icon="pencil" color="success" />
      </div>
      <div class="col-span-12 sm:col-span-6 xl:col-span-3">
        <StatCard label="Viewers" :value="license.usage.viewers" :detail="limit(license.limits?.maxViewers)" icon="eye" color="warning" />
      </div>
    </div>

    <Card v-if="aiStatus?.available && !atLimit" class="ai-start"><CardContent>
      <h3 class="mb-1">What do you want to build?</h3>
      <p class="text-muted-foreground mb-4">Describe it in your own words. The AI proposes a plan you can change, then builds the project in Gears.</p>
      <div class="flex gap-2 items-end">
        <Textarea v-model="idea" class="flex-1" :rows="2" autoresize aria-label="What do you want to build?"
          placeholder="A field service desk: customers, jobs with a status and a technician, and an email when a job is done." @keydown="ideaKeydown" />
        <Button :disabled="!idea.trim()" @click="start"><Icon name="sparkles" />Plan it</Button>
      </div>
    </CardContent></Card>

    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <div v-else-if="projects === null" class="grid grid-cols-12 gap-4">
      <div v-for="i in 3" :key="i" class="col-span-12 md:col-span-6 xl:col-span-4">
        <Card><CardContent><SkeletonLines avatar :lines="3" /></CardContent></Card>
      </div>
    </div>
    <Card v-else-if="projects.length === 0"><CardContent>
      <EmptyState icon="packages" title="No projects yet" description="Create a project to start designing its data models.">
        <Button as-child :disabled="atLimit"><RouterLink to="/projects/new"><Icon name="plus" />Create a project</RouterLink></Button>
      </EmptyState>
    </CardContent></Card>
    <div v-else class="grid grid-cols-12 gap-4">
      <div v-for="project in projects" :key="project.id" class="col-span-12 md:col-span-6 xl:col-span-4">
        <RouterLink :to="{ name: 'project', params: { id: project.id } }" class="flex h-full flex-col rounded-2xl bg-card text-sm text-card-foreground ring-1 ring-foreground/10 transition-shadow hover:shadow-md">
          <div class="p-6">
            <div class="flex items-start justify-between gap-4">
              <div class="flex items-center gap-4 min-w-0">
                <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-info/10 text-info"><Icon name="box" class="size-5" /></span>
                <div class="min-w-0">
                  <h3 class="font-heading text-base font-medium truncate">{{ project.name }}</h3>
                  <div class="font-mono text-sm text-muted-foreground truncate">{{ project.rootNamespace }}</div>
                </div>
              </div>
              <Badge variant="secondary">{{ project.role }}</Badge>
            </div>
            <p class="text-muted-foreground mt-4 mb-4" style="min-height: 2.5rem">{{ project.description || 'No description.' }}</p>
            <div class="flex items-center gap-1 text-sm text-muted-foreground">
              <Icon name="database" class="size-4" /> {{ project.provider }}
            </div>
          </div>
        </RouterLink>
      </div>
    </div>
  </StudioPage>
</template>
