<script setup lang="ts">
// The sidebar's header, shadcn-vue's sidebar-07 team switcher: the project open now with the selected
// environment under its name (Gears Studio without a project). Its menu chooses the environment (the
// choice is shared by every section) and opens New environment's wizard (owners; a project has at
// most five), then the other projects (opened at the same section), all projects and a new one.
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { IconBox, IconCheck, IconPackages, IconPlus, IconSelector } from '@tabler/icons-vue'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSeparator, DropdownMenuTrigger, Icon, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar
} from '@ternarytech-io/gears-ui'
import { api, type Project } from '../api'
import NewEnvironmentWizard from './NewEnvironmentWizard.vue'
import { environmentIcon, environmentName, selectEnvironment, session } from '../session'

const maxEnvironments = 5

const route = useRoute()
const { isMobile } = useSidebar()
const projects = ref<Project[]>([])
const wizardOpen = ref(false)

const current = computed(() => route.name === 'project' ? session.project : null)
// Another project opens at the same section, or at its dashboard from this one's.
const section = computed(() => route.name === 'project' && route.params.section ? String(route.params.section) : null)
const full = computed(() => session.environments.length >= maxEnvironments)
const isOwner = computed(() => session.project?.role === 'Owner')
const whyNoEnvironment = computed(() => !isOwner.value ? 'Project owners add environments.' : full.value ? `A project has at most ${maxEnvironments}.` : null)

const environment = computed({
  get: () => session.environment as string,
  set: slug => selectEnvironment(slug)
})


async function load(open: boolean) {
  if (open) projects.value = await api.projects().catch(() => projects.value)
}
</script>

<template>
  <SidebarMenu>
    <SidebarMenuItem>
      <DropdownMenu @update:open="load">
        <DropdownMenuTrigger as-child>
          <SidebarMenuButton size="lg" class="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            :aria-label="current ? 'Switch project or environment' : 'Switch project'">
            <img v-if="!current" src="/gears-logo.png" alt="" class="size-8 shrink-0 rounded-lg">
            <div v-else class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
              <IconBox class="size-4" />
            </div>
            <div class="grid flex-1 text-left text-sm leading-tight">
              <span class="truncate font-heading font-semibold">{{ current?.name ?? 'Gears' }}</span>
              <span class="truncate text-xs text-muted-foreground">{{ current ? environmentName(session.environment) : 'Studio' }}</span>
            </div>
            <IconSelector class="ml-auto" />
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent class="w-(--reka-dropdown-menu-trigger-width) min-w-64" :side="isMobile ? 'bottom' : 'right'" align="start" :side-offset="4">
          <template v-if="current">
            <DropdownMenuLabel class="text-xs text-muted-foreground">Environments</DropdownMenuLabel>
            <DropdownMenuRadioGroup v-model="environment">
              <DropdownMenuRadioItem v-for="e in session.environments" :key="e.slug" :value="e.slug" class="items-start">
                <Icon :name="environmentIcon(e.slug)" :size="16" class="mt-0.5" />
                <div class="grid">
                  <span>{{ e.name }}</span>
                  <span class="text-xs text-muted-foreground">
                    {{ e.appliedCommit ? `At ${e.appliedCommit.slice(0, 7)}` : e.order === 0 ? 'The working copy' : 'Nothing promoted yet' }}
                  </span>
                </div>
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
            <DropdownMenuItem :disabled="!!whyNoEnvironment" class="items-start" @select="wizardOpen = true">
              <IconPlus class="mt-0.5" />
              <div class="grid">
                <span>New environment</span>
                <span v-if="whyNoEnvironment" class="text-xs text-muted-foreground">{{ whyNoEnvironment }}</span>
              </div>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </template>
          <DropdownMenuLabel class="text-xs text-muted-foreground">Projects</DropdownMenuLabel>
          <DropdownMenuItem v-for="p in projects" :key="p.id" as-child>
            <RouterLink :to="section ? `/projects/${p.id}/${section}` : `/projects/${p.id}`">
              <IconBox />
              <span class="truncate">{{ p.name }}</span>
              <IconCheck v-if="p.id === current?.id" class="ml-auto" />
            </RouterLink>
          </DropdownMenuItem>
          <DropdownMenuSeparator v-if="projects.length" />
          <DropdownMenuItem as-child>
            <RouterLink to="/projects"><IconPackages />All projects</RouterLink>
          </DropdownMenuItem>
          <DropdownMenuItem as-child>
            <RouterLink to="/projects/new"><IconPlus />New project</RouterLink>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  </SidebarMenu>
  <NewEnvironmentWizard v-if="current && wizardOpen" v-model:open="wizardOpen" :existing="session.environments.map(e => e.name)" />
</template>
