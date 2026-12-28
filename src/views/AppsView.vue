<script setup lang="ts">
// The apps someone can open (Authentication plan AU11): every environment's of the projects
// they're on, and the ones given them or their server groups. People given apps and on no
// project land here; with just one app to open, it opens.
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api, errorText, type AppListItem } from '../api'
import StudioPage from '../components/StudioPage.vue'
import { session } from '../session'
import { Alert, AlertTitle, Avatar, AvatarFallback, Button, Card, CardContent, CardHeader, Icon } from '@ternarytech-io/gears-ui'
import EmptyState from '../components/EmptyState.vue'

const router = useRouter()
const apps = ref<AppListItem[] | null>(null)
const error = ref('')

onMounted(async () => {
  try {
    const answer = await api.apps()
    session.studio = answer.studio
    apps.value = answer.apps
    const only = answer.apps.length === 1 && answer.apps[0]!.environments.length === 1 ? answer.apps[0]! : null
    if (!answer.studio && only) await router.replace(open(only, only.environments[0]!.slug))
  } catch (e) {
    error.value = errorText(e, 'Your apps couldn\'t be read.')
  }
})

const open = (app: AppListItem, environment: string) => ({ name: 'app', params: { id: app.projectId, environment } })
</script>

<template>
  <StudioPage title="Apps" description="The apps you can open.">
    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <EmptyState v-else-if="apps && !apps.length" icon="apps" title="No apps yet"
      description="When someone gives you an app, it's here. Ask the person who shared it, or an admin." data-testid="no-apps" />
    <div v-else-if="apps" class="grid grid-cols-12 gap-4">
      <div v-for="app in apps" :key="app.projectId" class="col-span-12 sm:col-span-6 lg:col-span-4">
        <Card class="h-full" :data-testid="`app-${app.name}`"><CardHeader>
            <div class="flex items-center gap-2 min-w-0">
              <Avatar><AvatarFallback><Icon name="apps" class="size-4" /></AvatarFallback></Avatar>
              <div class="min-w-0">
                <h3 class="font-heading text-base font-medium truncate">{{ app.name }}</h3>
                <div v-if="app.description" class="text-muted-foreground text-sm truncate">{{ app.description }}</div>
              </div>
            </div>
          </CardHeader><CardContent>
          <div class="flex flex-wrap gap-2">
            <Button v-for="e in app.environments" :key="e.slug" as-child :variant="e.slug === app.environments[0]!.slug ? 'default' : 'outline'">
              <RouterLink :to="open(app, e.slug)"><Icon name="external-link" />{{ app.environments.length === 1 ? 'Open' : e.name }}</RouterLink>
            </Button>
          </div>
          <div v-if="app.member" class="mt-4"><RouterLink :to="`/projects/${app.projectId}`" class="link text-sm">Open the project</RouterLink></div>
        </CardContent></Card>
      </div>
    </div>
  </StudioPage>
</template>
