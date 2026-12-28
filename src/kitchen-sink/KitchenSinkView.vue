<script setup lang="ts">
// The kitchen sink (only in `npm run dev`, at /kitchen-sink): every component type on one page, in
// an app's frame and theme, reading fixed data instead of the server's. ?density=compact,
// comfortable or spacious; ?mode=light or dark; ?builder=1 draws it on the Page Builder's canvas
// instead of in the app (&device=tablet or phone: at that device's width). The density tests
// (e2e/density.spec.ts) open it at each density, width and mode, and in both.
import { onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { AppLayout, ThemeScope } from '@ternarytech-io/gears-ui'
import { api, type ComponentCatalog, type PageDataRequest } from '../api'
import { defaultTheme } from '../appTheme'
import BuiltPage from '../components/runtime/page/BuiltPage.vue'
import KitchenSinkCanvas from './KitchenSinkCanvas.vue'
// As text: a 700 kB JSON module would give TypeScript a type of every value in it.
import catalogText from './catalog.json?raw'
import { choices, pageData, schema } from './fixtures'
import { kitchenSink } from './kitchenSink'

const route = useRoute()
const densities = ['compact', 'comfortable', 'spacious'] as const
const density = densities.find(d => d === route.query.density) ?? 'comfortable'
const mode = route.query.mode === 'dark' ? 'dark' : 'light'
const theme = { ...defaultTheme, density, mode } as const

// Its reads answered here; put back when it closes.
const real = { pageData: api.pageData, pageDataChoices: api.pageDataChoices, pageDataSchema: api.pageDataSchema, searchSchema: api.searchSchema }
api.pageData = async (_id: string, _kind: string, body: PageDataRequest) => pageData(body)
api.pageDataChoices = async (_id: string, _kind: string, _model: string, field: string) => choices(field)
api.pageDataSchema = async () => schema
// The Search component's form: people, by name and status.
api.searchSchema = async () => ({
  models: [{
    name: 'Person', label: 'People', kind: 'Records', titleField: 'name',
    fields: [
      { name: 'name', label: 'Name', type: 'Text', operators: ['Contains', 'Equals', 'StartsWith'] },
      { name: 'status', label: 'Status', type: 'Text', operators: ['Equals', 'NotEquals'], choices: [{ key: 'Active', name: 'Active' }, { key: 'Away', name: 'Away' }] }
    ]
  }]
})
onBeforeUnmount(() => Object.assign(api, real))

const catalog = JSON.parse(catalogText) as ComponentCatalog
const page = kitchenSink(catalog)
const builder = route.query.builder === '1'
const device = (['desktop', 'tablet', 'phone'] as const).find(d => d === route.query.device) ?? 'desktop'
const nav = [{ label: 'Kitchen sink', icon: 'layout-dashboard', to: '/kitchen-sink' }, { label: 'People', icon: 'users', to: '/kitchen-sink' }]
</script>

<template>
  <KitchenSinkCanvas v-if="builder" :page="page" :catalog="catalog" :theme="theme" :device="device" />
  <ThemeScope v-else :theme="theme" class="kitchen-sink">
    <AppLayout :theme="theme" :items="nav" brand="Kitchen sink" data-app-frame>
      <div class="flex flex-col gap-6">
        <header class="app-header">
          <div class="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">{{ density }} · {{ mode }}</div>
          <h1 class="font-heading text-2xl font-semibold tracking-tight">Every component</h1>
        </header>
        <BuiltPage :page="page" :catalog="catalog" project-id="kitchen-sink" environment="Development" :result-limit="2000" :models="[]" :read-only="null" />
      </div>
    </AppLayout>
  </ThemeScope>
</template>

<style scoped>
.kitchen-sink { min-height: 100svh; }
</style>
