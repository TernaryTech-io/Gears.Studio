<script setup lang="ts">
// The Studio frame: AppShell (shadcn-vue's sidebar-07), in your density (compact by default). The sidebar has the
// project and environment switcher at its top, the navigation, and the user's menu at its foot; the
// top bar has the breadcrumbs, then search, the page's own actions (StudioPage puts them in
// #studio-page-actions) and the theme. Sign-in, setup and password pages, built apps and the public
// pages render bare.
// Inside a project the navigation is the project's (its dashboard, then its menu groups), with Gears'
// own (Administration) at the foot; without one, Administration is the navigation. Someone given apps
// but on no project (AU11) has only their apps, and Account in the user's menu.
import { computed, ref, watch, watchEffect } from 'vue'
import { useRoute } from 'vue-router'
import { useMediaQuery } from '@vueuse/core'
import {
  AppShell, Breadcrumbs, ColorModeButton, CommandPalette, SearchButton, Toaster, TooltipProvider, useCommandPalette,
  type BreadcrumbStep, type CommandPaletteGroup, type NavItem, type NavSection
} from '@ternarytech-io/gears-ui'
import { FileViewer } from '@ternarytech-io/gears-ui/viewers'
import { api, type Project } from './api'
import { fileViewer, type StudioFile } from './fileViewer'
import SharePanel from './components/SharePanel.vue'
import StudioSwitcher from './components/StudioSwitcher.vue'
import UserMenu from './components/UserMenu.vue'
import { sectionGroups } from './projectSections'
import { fontFamily, studioLook } from './preferences'
import { session } from './session'
import { toasterPosition } from './toaster'

// Given apps but on no project: no projects, no Administration.
const appsOnly = computed(() => session.studio === false)

const route = useRoute()

const bare = computed(() => route.meta.bare === true)
const projects = ref<Project[]>([])

// The frame in your density and font (Account › Preferences; compact and Inter unless you choose),
// and so are its dialogs and menus, which open at the end of <body>. Bare pages keep their own
// density (a built app's comes from its theme, whose ThemeScope sets its own font too).
watchEffect(() => {
  if (bare.value) delete document.documentElement.dataset.density
  else document.documentElement.dataset.density = studioLook.density
  document.documentElement.style.setProperty('--gears-font', fontFamily(studioLook.font))
})

const licenseWarning = computed(() => {
  const license = session.license
  if (!license) return null
  if (license.readOnly) return 'Expired: read-only'
  if (license.state === 'Expired' || license.state === 'Invalid') return 'Expired'
  if (license.state === 'Warning') return 'Check-ins failing'
  return null
})

// The project open now, from the route; its name comes from the project page once it's loaded.
const projectId = computed(() => route.name === 'project' ? String(route.params.id) : null)
const projectName = computed(() => session.project?.id === projectId.value ? session.project?.name ?? 'Project' : 'Project')

// The Page Builder and the automation canvases need the room: the sidebar folds while one is open,
// and can be opened for a while (not remembered).
const canvasOpen = computed(() => route.name === 'project' && ['pages', 'pipelines', 'workflows'].includes(String(route.params.section)))
const canvasSidebar = ref(false)
watch(canvasOpen, () => { canvasSidebar.value = false })
const sidebarOpen = computed(() => canvasOpen.value ? canvasSidebar.value : undefined)

// The project's dashboard, then its menu groups; a group of one section is a plain link. The App
// Builder shows only when the project has an Application.
const projectItems = computed<NavItem[]>(() => {
  const id = projectId.value
  if (!id) return []
  const link = (section: { id: string; label: string; icon: string }) => ({ label: section.label, icon: section.icon, to: `/projects/${id}/${section.id}` })
  return [
    { label: 'Dashboard', icon: 'layout-dashboard', to: `/projects/${id}`, exact: true },
    ...sectionGroups
      .filter(g => !g.application || session.hasApplication)
      .map(g => g.sections.length === 1 ? link(g.sections[0]!) : { label: g.label, icon: g.icon, children: g.sections.map(link) })
  ]
})

const adminItems = computed<NavItem[]>(() => [
  ...(session.user?.isAdmin
    ? [
        { label: 'Authentication', icon: 'user-shield', to: '/authentication' },
        { label: 'Settings', icon: 'settings', to: '/settings' }
      ]
    : []),
  { label: 'Projects & Plan', icon: 'license', to: '/projects-and-plan', badge: licenseWarning.value ? '!' : undefined }
])

const appItems: NavItem[] = [{ label: 'Apps', icon: 'apps', to: '/apps' }]

const nav = computed<NavSection[]>(() => appsOnly.value
  ? [{ items: appItems }]
  : projectId.value
    ? [{ label: 'Project', items: projectItems.value }]
    : [{ label: 'Administration', items: adminItems.value }])
const footerNav = computed<NavItem[]>(() => projectId.value && !appsOnly.value
  ? [{ label: 'Administration', icon: 'shield', badge: licenseWarning.value ? '!' : undefined, children: adminItems.value }]
  : [])

// Where the page is: the project, its menu group and section; or Administration and the page. On a
// phone the group (which isn't a link) is left out, so the trail fits beside the top bar's buttons.
const phone = useMediaQuery('(max-width: 639px)')
const trail = computed<BreadcrumbStep[]>(() => {
  const id = projectId.value
  if (id) {
    const sectionId = route.params.section ? String(route.params.section) : null
    const steps: BreadcrumbStep[] = [{ label: projectName.value, to: `/projects/${id}` }]
    if (!sectionId) return [...steps, { label: 'Dashboard' }]
    const group = sectionGroups.find(g => g.sections.some(s => s.id === sectionId))
    if (group && group.sections.length > 1 && !phone.value) steps.push({ label: group.label })
    return [...steps, { label: group?.sections.find(s => s.id === sectionId)?.label ?? sectionId }]
  }
  const admin = adminItems.value.find(item => item.to === route.path)
  if (admin) return [{ label: 'Administration' }, { label: admin.label }]
  const projectsStep: BreadcrumbStep = { label: 'Projects', to: '/projects' }
  switch (route.name) {
    case 'projects': return [{ label: 'Projects' }]
    case 'apps': return [{ label: 'Apps' }]
    case 'new-project': return [projectsStep, { label: 'New project' }]
    case 'ai-scaffold': return [projectsStep, { label: 'Build with AI' }]
    case 'account': return [{ label: 'Account' }]
    default: return []
  }
})

// The search: every page of the navigation (and All projects and Account, which aren't in it), and
// the projects.
const account: NavItem = { label: 'Account', icon: 'user-circle', to: '/account' }
const searchGroups = computed<CommandPaletteGroup[]>(() => {
  const links = (items: NavItem[]): NavItem[] => items.flatMap(item => [item, ...links(item.children ?? [])]).filter(item => item.to)
  return [
    {
      id: 'pages',
      label: 'Go to',
      items: (appsOnly.value
        ? [...appItems, account]
        : [{ label: 'All projects', icon: 'packages', to: '/projects' }, ...links(projectItems.value), ...links(adminItems.value), account])
        .map(item => ({ label: item.label, icon: item.icon, to: item.to }))
    },
    {
      id: 'projects',
      label: 'Projects',
      items: appsOnly.value ? [] : projects.value.map(p => ({ label: p.name, suffix: p.rootNamespace, icon: 'box', to: `/projects/${p.id}` }))
    }
  ]
})

// The project list for the search is loaded when it opens, so it's never stale.
const { open: searchOpen } = useCommandPalette()
watch(searchOpen, async open => {
  if (open && !appsOnly.value) projects.value = await api.projects().catch(() => projects.value)
})
</script>

<template>
  <TooltipProvider>
    <RouterView v-if="bare" />
    <AppShell v-else :nav="nav" :footer-nav="footerNav" brand="Gears" tagline="Studio" logo="/gears-logo.png" :brand-to="appsOnly ? '/apps' : '/projects'"
      storage-key="gears-studio" :open="sidebarOpen" @update:open="open => { if (canvasOpen) canvasSidebar = open }">
      <template v-if="!appsOnly" #header>
        <StudioSwitcher />
      </template>
      <template #footer>
        <UserMenu />
      </template>
      <template #topbar>
        <!-- One line: where it's narrow, the steps before the page shorten. -->
        <Breadcrumbs :items="trail" class="min-w-0 [&_li]:whitespace-nowrap [&_li:has([data-slot=breadcrumb-link])]:min-w-0 [&_ol]:flex-nowrap [&_[data-slot=breadcrumb-link]]:block [&_[data-slot=breadcrumb-link]]:truncate" />
      </template>
      <template #actions>
        <!-- Inside a project the section's actions need the room: search is an icon. -->
        <SearchButton v-if="!projectId" label="Search…" class="hidden lg:inline-flex" />
        <SearchButton collapsed :class="{ 'lg:hidden': !projectId }" />
        <div id="studio-page-actions" class="flex items-center gap-2 empty:hidden" />
        <ColorModeButton />
      </template>
      <RouterView />
    </AppShell>
    <CommandPalette :groups="searchGroups" placeholder="Search pages and projects…" />
    <!-- The app runtime has its own, inside its ThemeScope, so its notifications take its theme. -->
    <Toaster v-if="route.name !== 'app'" :position="toasterPosition" />
    <FileViewer v-model="fileViewer.index" v-model:panel="fileViewer.panel" :files="fileViewer.files" :share="f => !!(f as StudioFile).share">
      <template #panel="{ file, close }">
        <SharePanel :target="(file as StudioFile).share!" :file-name="file.name" @close="close" />
      </template>
    </FileViewer>
  </TooltipProvider>
</template>
