<script setup lang="ts">
// The app runtime (/projects/{id}/app/{environment}/{page}): the pages built in the Page Builder
// (BuiltPage), at the environment's commit. It's the Application as the App Builder made it: the
// theme (accent, font, base, radius, density, navigation and container), the logo, and the menu
// (its order, sub-pages and hidden pages), and the footer under every page (while the theme has one,
// unless the page turns it off), all at the environment's commit. Its own frame, like an
// end-user app: the menu, the environment to switch to, and a way back to the Studio. The pages'
// components need no data from the environment's app yet, so they show whether or not it's running.
// The built-in Files page (File-Storage-Plan S7 step 6), when the app has one and it's the user's to
// open, is in the menu as the page named $files, and needs the app running.
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { IconStack2 } from '@tabler/icons-vue'
import {
  Alert, AlertTitle, AppLayout, Avatar, AvatarFallback, Breadcrumbs, Button, ColorModeButton, Dropdown, SidebarMenu, SidebarMenuButton,
  SidebarMenuItem, ThemeScope, Toaster, type BreadcrumbStep, type DropdownItem, type NavItem
} from '@ternarytech-io/gears-ui'
import { api, errorText, filesPageName, type ComponentCatalog, type EnvironmentSlug, type Runtime, type RuntimeEnvironment } from '../api'
import { withDefaults as themeWithDefaults } from '../appTheme'
import { arrange, defaultPageIcon, menuPages, type MenuNode } from '../appNavigation'
import BuiltPage from '../components/runtime/page/BuiltPage.vue'
import AppFilesPage from '../components/runtime/AppFilesPage.vue'
import EmptyState from '../components/EmptyState.vue'
import SkeletonLines from '../components/SkeletonLines.vue'
import { initials } from '../format'
import { session, signOut } from '../session'
import { toasterPosition } from '../toaster'

const props = defineProps<{ id: string; environment?: string; page?: string }>()
const router = useRouter()

const environment = computed<EnvironmentSlug>(() => props.environment?.toLowerCase() || 'development')
// The environments whose apps the caller can open (all of a member's; AU11, only those given), from the runtime.
const environments = ref<RuntimeEnvironment[]>([])
const environmentName = computed(() => environments.value.find(e => e.slug === environment.value)?.name ?? environment.value)
const isDevelopment = computed(() => environment.value === 'development')
const project = ref<{ id: string; name: string } | null>(null)
const runtime = ref<Runtime | null>(null)
const catalog = ref<ComponentCatalog | null>(null)
const error = ref('')

const builder = computed(() => runtime.value?.builder ?? null)
const theme = computed(() => themeWithDefaults(builder.value?.theme ?? {}))
const logo = computed(() => builder.value?.logo ? api.logoUrl(props.id, runtime.value?.commit, environment.value) : null)

const allPages = computed(() => runtime.value?.pages ?? [])
const files = computed(() => runtime.value?.files ?? null)
// The pages, and the Files page after them (until the menu places it).
const entries = computed(() => [...menuPages(allPages.value),
  ...(files.value ? [{ name: filesPageName, title: files.value.title, icon: files.value.icon, order: allPages.value.length }] : [])])
const hidden = computed(() => new Set(builder.value?.navigation.hidden ?? []))
// The menu as the Navigation Builder saved it, for the pages there are now, without hidden ones.
const menu = computed(() => {
  const show = (nodes: MenuNode[]): MenuNode[] => nodes.filter(n => !hidden.value.has(n.name)).map(n => ({ ...n, children: show(n.children) }))
  return show(arrange(entries.value, builder.value?.navigation.menu ?? []))
})
// The pages in menu order, sub-pages after their parent; a hidden page still opens by its address.
const ordered = computed(() => menu.value.flatMap(n => [n, ...n.children]).map(n => n.name))
// The Files page: named in the address, or first in the menu when none is.
const showFiles = computed(() => !!files.value && (props.page ? props.page === filesPageName : ordered.value[0] === filesPageName))
const current = computed(() => {
  if (showFiles.value) return null
  const named = props.page ? allPages.value.find(p => p.name === props.page) : undefined
  return named ?? allPages.value.find(p => p.name === (ordered.value.find(n => n !== filesPageName))) ?? null
})
// A page named in the address that isn't here: deleted, or limited to groups the user isn't in.
const missing = computed(() => !!props.page && !!runtime.value?.commit && !showFiles.value && !allPages.value.some(p => p.name === props.page))
// The footer under the page: while the theme has one and one is built, unless the page turns it off.
const footer = computed(() => theme.value.footer && runtime.value?.footer && current.value?.props?.footer !== false ? runtime.value.footer : null)
const titleOf = (name: string) => entries.value.find(p => p.name === name)?.title ?? null
// The page's Title as its page works it out (it can hold an expression), once it's open.
// The page's header (its title or the breadcrumbs), unless the page turns it off.
const showHeader = computed(() => showFiles.value || missing.value || !current.value || current.value.props?.header !== false)
const heading = ref<string | null>(null)
watch(() => current.value?.name, () => { heading.value = null })
const currentTitle = computed(() => showFiles.value ? files.value!.title : heading.value || (current.value && titleOf(current.value.name)) || current.value?.name || project.value?.name || 'App')
// Breadcrumbs (the Navigation Builder's switch): the page's place in the menu, hidden pages by where they sit, ending in its title.
const breadcrumbs = computed(() => !!builder.value?.navigation.breadcrumbs)
const trail = computed<BreadcrumbStep[]>(() => {
  const name = showFiles.value ? filesPageName : current.value?.name
  const path = name ? pathTo(arrange(entries.value, builder.value?.navigation.menu ?? []), name) : null
  return [...(path ?? []).map(n => ({ label: titleOf(n) || n, to: pageLink(n) })), { label: currentTitle.value }]
})
function pathTo(nodes: MenuNode[], name: string): string[] | null {
  for (const node of nodes) {
    if (node.name === name) return []
    const below = pathTo(node.children, name)
    if (below) return [node.name, ...below]
  }
  return null
}
const iconOf = (name: string) => entries.value.find(p => p.name === name)?.icon ?? defaultPageIcon
const isBuilder = computed(() => !!runtime.value && ['Builder', 'Developer', 'Owner'].includes(runtime.value.role))
/** Why an Editable table can't change rows here: a Viewer only reads, and saving goes through the running app. */
const readOnly = computed(() => !runtime.value ? null
  : runtime.value.role === 'Viewer' ? 'You can view these rows, but not change them.'
    : runtime.value.app.status !== 'Running' ? `The app isn't running in ${environmentName.value}, so changes can't be saved.`
      : null)

// The brand goes to the app's first page.
const home = computed(() => ({ name: 'app', params: { id: props.id, environment: environment.value } }))
const appName = computed(() => project.value?.name ?? 'App')
// Down the left, folded to icons: the actions stand one above another, without the environment's name.
const narrowActions = computed(() => theme.value.nav !== 'top' && folded.value)

function pageLink(name: string) {
  return { name: 'app', params: { id: props.id, environment: environment.value, page: name } }
}
function navItem(node: MenuNode): NavItem {
  return { label: titleOf(node.name) || node.name, icon: iconOf(node.name), to: pageLink(node.name), exact: true }
}
// A page with sub-pages is a group: the page itself first, then its sub-pages.
const nav = computed<NavItem[]>(() => menu.value.map(node => node.children.length
  ? { ...navItem(node), to: undefined, children: [navItem(node), ...node.children.map(navItem)] }
  : navItem(node)))

// The menu folds to icons, remembered per project.
const foldKey = computed(() => `gears-app-folded-${props.id}`)
const folded = ref(false)
watch(foldKey, key => {
  try { folded.value = localStorage.getItem(key) === 'true' } catch { folded.value = false }
}, { immediate: true })
watch(folded, value => {
  try { localStorage.setItem(foldKey.value, String(value)) } catch { /* storage blocked */ }
})

const environmentItems = computed<DropdownItem[][]>(() => [
  [{ type: 'label', label: 'Environment' }, ...environments.value.map(e => ({
    label: e.name, icon: e.slug === environment.value ? 'check' : 'point', onSelect: () => switchEnvironment(e.slug)
  }))]
])
const userItems = computed<DropdownItem[][]>(() => [
  [{ type: 'label', label: session.user?.name ?? '', description: runtime.value?.audience ? 'Viewer' : runtime.value?.role }],
  // Someone given the app (AU11) has no Studio here: their apps, and signing out.
  runtime.value?.audience
    ? [{ label: 'Your apps', icon: 'apps', to: '/apps' }, { label: 'Sign out', icon: 'logout', onSelect: () => { void signOut().then(() => router.push({ name: 'login' })) } }]
    : [{ label: 'Back to the Studio', icon: 'arrow-back-up', to: `/projects/${props.id}/pages` }]
])

async function load() {
  try {
    // The runtime says what the app is and where else it opens: people given an app (AU11) can't read the project's Studio side.
    const [r, types] = await Promise.all([api.runtime(props.id, environment.value), catalog.value ?? api.componentCatalog()])
    catalog.value = types
    project.value = { id: props.id, name: r.project ?? 'App' }
    runtime.value = r
    environments.value = r.environments ?? [{ slug: r.environment, name: r.environment }]
    error.value = ''
  } catch (e) {
    error.value = errorText(e, 'The app could not be loaded.')
  }
}
watch(() => [props.id, environment.value], load, { immediate: true })

// The browser tab names the app and the page (its browser title, or its title, or its name).
watch(() => [project.value?.name, current.value, showFiles.value], () => {
  const page = current.value
  const browserTitle = page?.props?.browserTitle
  const name = showFiles.value ? files.value!.title : typeof browserTitle === 'string' && browserTitle ? browserTitle : page ? titleOf(page.name) || page.name : null
  document.title = [name, project.value?.name ?? 'App'].filter(Boolean).join(' · ')
}, { immediate: true })
onBeforeUnmount(() => { document.title = 'Gears Studio' })

function switchEnvironment(slug: EnvironmentSlug) {
  router.push({ name: 'app', params: { id: props.id, environment: slug, page: showFiles.value ? filesPageName : current.value?.name } })
}
</script>

<template>
  <ThemeScope :theme="theme" class="app-root">
    <AppLayout v-model:folded="folded" :theme="theme" :items="nav" :brand="appName" data-app-frame>
      <template #brand>
        <SidebarMenu v-if="theme.nav !== 'top'">
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" as-child :tooltip="appName">
              <RouterLink :to="home">
                <img v-if="logo" :src="logo" alt="" class="size-8 shrink-0 rounded-lg object-contain">
                <span v-else class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-semibold text-primary-foreground">
                  {{ initials(appName) }}
                </span>
                <span class="truncate font-heading font-semibold">{{ appName }}</span>
              </RouterLink>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <RouterLink v-else :to="home" class="flex shrink-0 items-center gap-2 font-heading font-semibold">
          <img v-if="logo" :src="logo" alt="" class="size-7 object-contain">
          <span v-else class="flex size-7 items-center justify-center rounded-md bg-primary text-xs font-semibold text-primary-foreground">{{ initials(appName) }}</span>
          <span class="truncate">{{ appName }}</span>
        </RouterLink>
      </template>

      <template #actions>
        <div :class="['flex items-center gap-1', narrowActions && 'flex-col']">
          <Dropdown :items="environmentItems" :side="theme.nav === 'top' ? 'bottom' : 'top'">
            <Button variant="ghost" :size="narrowActions ? 'icon-sm' : 'sm'" :class="!isDevelopment && 'text-warning hover:text-warning'"
              :aria-label="`Environment: ${environmentName}`">
              <IconStack2 /><span v-if="!narrowActions" class="truncate">{{ environmentName }}</span>
            </Button>
          </Dropdown>
          <ColorModeButton :class="theme.nav !== 'top' && !narrowActions && 'ml-auto'" />
          <Dropdown :items="userItems" align="end" :side="theme.nav === 'top' ? 'bottom' : 'top'">
            <Button variant="ghost" size="icon-sm" class="rounded-full" :aria-label="session.user?.name ?? 'Account'">
              <Avatar class="size-7"><AvatarFallback class="text-xs">{{ initials(session.user?.name ?? '') }}</AvatarFallback></Avatar>
            </Button>
          </Dropdown>
        </div>
      </template>

      <div class="flex flex-col gap-6">
        <header v-if="showHeader" class="app-header">
          <Breadcrumbs v-if="breadcrumbs && runtime?.commit && (showFiles || current)" :items="trail" :max="4" class="app-trail" />
          <template v-else>
            <div class="app-pretitle mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{{ environmentName }}</div>
            <h1 v-if="showFiles || (current ? heading || titleOf(current.name) : true)" class="font-heading text-2xl font-semibold tracking-tight">
              {{ currentTitle }}
            </h1>
          </template>
        </header>

        <Alert v-if="error" variant="destructive"><AlertTitle>{{ error }}</AlertTitle></Alert>

        <template v-if="runtime && catalog">
          <EmptyState v-if="!runtime.commit" icon="package" :title="`Nothing is deployed to ${environmentName} yet.`"
            :description="isDevelopment ? 'Save the model first.' : 'A Builder promotes to it from the Environment section.'" />

          <AppFilesPage v-else-if="showFiles" :project-id="id" :environment="environment" :api="files!.api" :title="files!.title"
            :running="runtime.app.status === 'Running'" :environment-name="environmentName" />

          <EmptyState v-else-if="missing" icon="lock" :title="`There's no page ${page} for you here.`"
            description="It may have been deleted, or be open only to some groups." />

          <EmptyState v-else-if="!current" icon="layout-dashboard" title="This app has no pages yet.">
            <Button v-if="isBuilder" variant="outline" as-child>
              <RouterLink :to="`/projects/${id}/pages`">Open the Page Builder</RouterLink>
            </Button>
          </EmptyState>

          <BuiltPage v-else :key="`${environment}-${current.name}-${runtime.commit}`" :page="current" :catalog="catalog" :project-id="id"
            :environment="environment" :result-limit="runtime.resultLimit ?? 2000" :models="runtime.models" :read-only="readOnly" :modules="runtime.modules ?? []"
            :scripts="builder?.scripts !== false" :script-seconds="builder?.scriptSeconds ?? 5" :groups="runtime.groups ?? []"
            @heading="t => heading = t" />
        </template>
        <SkeletonLines v-else-if="!error" :lines="6" />
      </div>

      <template v-if="footer && catalog && runtime" #footer>
        <BuiltPage :key="`footer-${environment}-${runtime.commit}`" :page="footer" :catalog="catalog" :project-id="id" :environment="environment"
          :result-limit="runtime.resultLimit ?? 2000" :models="runtime.models" :read-only="readOnly" :modules="[]"
          :scripts="false" :groups="runtime.groups ?? []" footer class="app-footer" />
      </template>
    </AppLayout>
    <!-- The app's notifications, in its theme (the Studio's frame has its own Toaster elsewhere). -->
    <Toaster :position="toasterPosition" />
  </ThemeScope>
</template>

<style scoped>
.app-root { min-height: 100svh; }
/* Breadcrumbs: the trail is the page's title, its last step at the title's size and the steps before it quieter. */
.app-trail :deep([data-slot=breadcrumb-page]) {
  font-family: var(--gears-font-heading, var(--gears-font, inherit)); font-size: var(--text-2xl); font-weight: 600; letter-spacing: -0.025em; color: var(--foreground);
  max-width: 32rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
/* The footer's padding is the footer strip's own; None doesn't reach past it as a page's does. */
.app-footer.rt-page.flush { margin: 0; }
</style>
