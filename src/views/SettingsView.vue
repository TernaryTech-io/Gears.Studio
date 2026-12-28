<script setup lang="ts">
// Administration › Settings: the install's package feeds, its connectors and its AI, once three
// pages of their own. ?tab= opens a tab other than Package feeds; the old /package-feeds,
// /connectors and /ai addresses come here. It's StudioPage's centered layout with the default
// tabs, as on Account.
import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AiSettingsPanel from '../components/AiSettingsPanel.vue'
import InstalledConnectorsPanel from '../components/InstalledConnectorsPanel.vue'
import PackageFeedsPanel from '../components/PackageFeedsPanel.vue'
import StudioPage from '../components/StudioPage.vue'
import TabBar from '../components/TabBar.vue'
import type { TabItem } from '../tabs'

const route = useRoute()
const router = useRouter()
const tabs: TabItem[] = [
  { label: 'Package feeds', value: 'package-feeds', icon: 'packages' },
  { label: 'Connectors', value: 'connectors', icon: 'plug' },
  { label: 'AI', value: 'ai', icon: 'sparkles' }
]
const first = tabs[0]!.value
const asked = (query: unknown) => typeof query === 'string' && tabs.some(t => t.value === query) ? query : first
const tab = ref(asked(route.query.tab))
// The address keeps the tab, so a reload or a shared link opens it; a link to another tab (the
// Connectors tab's to Package feeds) opens that one.
watch(tab, value => router.replace({ query: { ...route.query, tab: value === first ? undefined : value } }))
watch(() => route.query.tab, query => { tab.value = asked(query) })
</script>

<template>
  <StudioPage title="Settings" centered
    description="Where node packages and connectors come from, and the AI the Studio builds with.">
    <TabBar v-model="tab" :items="tabs" />
    <PackageFeedsPanel v-if="tab === 'package-feeds'" />
    <InstalledConnectorsPanel v-else-if="tab === 'connectors'" />
    <AiSettingsPanel v-else-if="tab === 'ai'" />
  </StudioPage>
</template>
