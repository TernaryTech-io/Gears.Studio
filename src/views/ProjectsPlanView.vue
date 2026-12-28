<script setup lang="ts">
// Administration › Projects & Plan: every project (with each environment's version, and Delete),
// export and import, and the license, once two pages of their own. Projects and Export and import
// are admins'; anyone else has License alone, as before. ?tab= opens a tab other than the first;
// the old /export-import and /license addresses come here. It's StudioPage's centered layout with
// the default tabs, as on Account.
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ExportImportPanel from '../components/ExportImportPanel.vue'
import LicensePanel from '../components/LicensePanel.vue'
import ProjectsListPanel from '../components/ProjectsListPanel.vue'
import StudioPage from '../components/StudioPage.vue'
import TabBar from '../components/TabBar.vue'
import { session } from '../session'
import type { TabItem } from '../tabs'

const route = useRoute()
const router = useRouter()
const tabs = computed<TabItem[]>(() => [
  ...(session.user?.isAdmin
    ? [{ label: 'Projects', value: 'projects', icon: 'packages' }, { label: 'Export and import', value: 'transfer', icon: 'transfer' }]
    : []),
  { label: 'License', value: 'license', icon: 'license' }
])
const first = computed(() => tabs.value[0]!.value)
const asked = (query: unknown) => typeof query === 'string' && tabs.value.some(t => t.value === query) ? query : first.value
const tab = ref(asked(route.query.tab))
// The address keeps the tab, so a reload or a shared link opens it.
watch(tab, value => router.replace({ query: { ...route.query, tab: value === first.value ? undefined : value } }))
watch(() => route.query.tab, query => { tab.value = asked(query) })
</script>

<template>
  <StudioPage title="Projects & Plan" centered
    :description="session.user?.isAdmin ? 'Every project on this instance, moving them in and out as files, and the license they count against.' : 'This instance\'s license, and what it uses of it.'">
    <TabBar v-model="tab" :items="tabs" />
    <ProjectsListPanel v-if="tab === 'projects'" />
    <ExportImportPanel v-else-if="tab === 'transfer'" />
    <LicensePanel v-else-if="tab === 'license'" />
  </StudioPage>
</template>
