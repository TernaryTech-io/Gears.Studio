<script setup lang="ts">
// The dashboard's Versions and Recent changes, one card with a tab each. Both are read when the card
// opens, so the Versions tab can say how much is behind from either. Beside the tabs: whether the
// environment is up to date (on Versions), or the way to its History or Releases (on Recent changes).
// `refreshed` reads both again (after the AI saves a change).
import { computed, ref } from 'vue'
import { Badge, Button, Card, CardAction, CardContent, CardHeader, Icon } from '@ternarytech-io/gears-ui'
import type { EnvironmentSlug } from '../../api'
import TabBar from '../TabBar.vue'
import DashboardChanges from './DashboardChanges.vue'
import DashboardVersions from './DashboardVersions.vue'
import { session } from '../../session'
import type { TabItem } from '../../tabs'

const props = defineProps<{ projectId: string; kind: EnvironmentSlug; canBuild: boolean; refreshed: number }>()

const tab = ref<'versions' | 'changes'>('versions')
const behind = ref<number | null>(null)
const tabs = computed<TabItem[]>(() => [
  { label: 'Versions', value: 'versions', icon: 'versions', badge: behind.value || undefined },
  { label: 'Recent changes', value: 'changes', icon: 'history' }
])
const isDevelopment = computed(() => {
  const env = session.environments.find(e => e.slug === props.kind)
  return env ? env.order === 0 : props.kind === 'development'
})
</script>

<template>
  <Card data-testid="dashboard-activity"><CardHeader class="items-center">
    <TabBar v-model="tab" :items="tabs" />
    <CardAction class="self-center">
      <template v-if="tab === 'versions'">
        <Badge v-if="behind !== null" :variant="behind ? 'warning' : 'success'">{{ behind ? `${behind} behind` : 'Up to date' }}</Badge>
      </template>
      <Button v-else as-child variant="ghost" size="sm">
        <RouterLink :to="`/projects/${projectId}/${isDevelopment ? 'history' : 'environments?tab=releases'}`"><Icon name="arrow-right" />{{ isDevelopment ? 'History' : 'Releases' }}</RouterLink>
      </Button>
    </CardAction>
  </CardHeader><CardContent>
    <DashboardVersions v-show="tab === 'versions'" :key="`versions-${refreshed}`" :project-id="projectId" :kind="kind" :can-build="canBuild"
      @behind="count => behind = count" />
    <DashboardChanges v-show="tab === 'changes'" :key="`changes-${refreshed}`" :project-id="projectId" :kind="kind" />
  </CardContent></Card>
</template>
