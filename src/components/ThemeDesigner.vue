<script setup lang="ts">
// The App Builder's Theme Designer: the Application's look (accent color, logo, font, corner
// radius, theme base, the menu's colors) and layout (navigation on the left or top and how it
// behaves, density, default, fluid or boxed, and the footer with its colors), beside a live preview of an application in that theme, light or dark, at a
// laptop's width scaled to fit (or larger, in a window). Only the Application takes the theme; the
// Studio keeps its own. Changes are a draft until saved: the theme and logo are committed to
// Development with the project's files (.gears/theme.json, .gears/assets/logo.*), and promoted.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createReusableTemplate } from '@vueuse/core'
import {
  Alert, AlertTitle, AppLayout, Avatar, AvatarFallback, Badge, Button, Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle,
  Dialog, DialogContent, DialogHeader, DialogTitle, FormField, Icon, ImageUpload, Input, Progress, ScaledFrame, SelectMenu, Switch, Table, TableBody,
  TableCell, TableHead, TableHeader, TableRow, ThemePanel, ThemeScope, Tooltip, TooltipContent, TooltipTrigger, useToast, type NavItem
} from '@ternarytech-io/gears-ui'
import { api, errorText, type AppBuilderSettings, type Project } from '../api'
import { defaultTheme, withDefaults, type FullTheme } from '../appTheme'
import { initials } from '../format'
import SaveBuildGroup from './SaveBuildGroup.vue'
import DraftNotice from './DraftNotice.vue'
import ThemeColorField from './ThemeColorField.vue'
import { draftKey, useEditorDraft } from '../editorDraft'
import { projectSaved } from '../projectBuild'
import type { TabItem } from '../tabs'
import Segmented from './Segmented.vue'

const props = defineProps<{ project: Project }>()
const toast = useToast()

const theme = ref<FullTheme>({ ...defaultTheme })
const saved = ref('')
// The logo: the chosen file (checked by ImageUpload), the saved one's address, or none.
const logo = ref<File | string | null>(null)
const savedLogo = ref<string | null>(null)
const loaded = ref(false)
const busy = ref(false)
const error = ref('')
const canEdit = computed(() => ['Builder', 'Developer', 'Owner'].includes(props.project.role))
const dirty = computed(() => loaded.value && (JSON.stringify(theme.value) !== saved.value || logo.value !== savedLogo.value))
// The theme's unsaved changes kept in this browser while you move around (editorDraft.ts); a
// logo chosen but not saved is a file, which the browser's storage doesn't keep.
const draft = useEditorDraft<FullTheme>(() => canEdit.value && loaded.value ? draftKey(props.project.id, 'theme') : null,
  () => theme.value, () => loaded.value ? saved.value : null, () => loaded.value && JSON.stringify(theme.value) !== saved.value,
  value => { theme.value = withDefaults(value) })

function apply(settings: AppBuilderSettings) {
  theme.value = withDefaults(settings.theme)
  saved.value = JSON.stringify(theme.value)
  savedLogo.value = settings.logo ? api.logoUrl(props.project.id, settings.commit) : null
  logo.value = savedLogo.value
}

onMounted(async () => {
  try {
    apply(await api.appBuilder(props.project.id))
  } catch (e) {
    error.value = errorText(e, 'The theme could not be loaded.')
  } finally {
    loaded.value = true
  }
  draft.check()
})

async function save() {
  busy.value = true
  error.value = ''
  try {
    let settings: AppBuilderSettings | null = null
    if (logo.value !== savedLogo.value)
      settings = logo.value instanceof File ? await api.saveLogo(props.project.id, logo.value) : await api.removeLogo(props.project.id)
    if (JSON.stringify(theme.value) !== saved.value)
      settings = await api.saveTheme(props.project.id, theme.value)
    if (settings) apply(settings)
    draft.clear()
    toast.add({ title: 'Theme saved.', description: 'Committed to Development.', color: 'success', icon: 'check' })
    void projectSaved(props.project.id)
  } catch (e) {
    error.value = errorText(e, 'The theme could not be saved.')
  } finally {
    busy.value = false
  }
}
function discard() {
  draft.clear()
  theme.value = JSON.parse(saved.value)
  logo.value = savedLogo.value
}
function reset() {
  if (!confirm('Put the theme and layout back to the defaults, and remove the logo? Nothing changes until you save.')) return
  theme.value = { ...defaultTheme }
  logo.value = null
}

// The logo the preview shows: the chosen file, or the saved one.
const logoUrl = ref<string | null>(null)
watch(logo, value => {
  if (logoUrl.value?.startsWith('blob:')) URL.revokeObjectURL(logoUrl.value)
  logoUrl.value = value instanceof File ? URL.createObjectURL(value) : value as string | null
}, { immediate: true })
onBeforeUnmount(() => { if (logoUrl.value?.startsWith('blob:')) URL.revokeObjectURL(logoUrl.value) })

// ThemePanel's tiles, but light or dark: the Application follows each person's choice, and the
// preview has its own.
const panelSettings: InstanceType<typeof ThemePanel>['$props']['settings'] = ['accent', 'base', 'font', 'radius', 'density', 'nav', 'navVariant', 'navFoldable', 'container', 'navColor']

const previewMode = ref<'light' | 'dark'>('light')
const modes: TabItem[] = [{ label: 'Light', value: 'light', icon: 'sun' }, { label: 'Dark', value: 'dark', icon: 'moon' }]
const previewTheme = computed(() => ({ ...theme.value, mode: previewMode.value }))
const folded = ref(false)
const expanded = ref(false)
// The sample application, drawn in the preview and in the larger window.
const [DefineSample, Sample] = createReusableTemplate()

// The sample application's menu and rows.
const pages: NavItem[] = [
  { label: 'Dashboard', icon: 'home', onSelect: () => {} },
  { label: 'Orders', icon: 'receipt', onSelect: () => {} },
  { label: 'Customers', icon: 'users', onSelect: () => {} },
  { label: 'Products', icon: 'package', onSelect: () => {} },
  { label: 'Settings', icon: 'settings', onSelect: () => {} }
]
const stats = [
  { label: 'Open orders', value: '24', progress: 62 }, { label: 'Shipped this week', value: '118', progress: 80 },
  { label: 'Returns', value: '3', progress: 12 }, { label: 'Revenue', value: '$48.2k', progress: 71 }
]
const rows = [
  { number: 'SO-1042', customer: 'Northwind', total: '$1,280.00', status: 'Shipped', color: 'success' as const },
  { number: 'SO-1043', customer: 'Contoso', total: '$342.50', status: 'Open', color: 'secondary' as const },
  { number: 'SO-1044', customer: 'Fabrikam', total: '$96.00', status: 'On hold', color: 'warning' as const },
  { number: 'SO-1045', customer: 'Litware', total: '$2,410.00', status: 'Shipped', color: 'success' as const },
  { number: 'SO-1046', customer: 'Adventure Works', total: '$58.20', status: 'Open', color: 'secondary' as const },
  { number: 'SO-1047', customer: 'Tailspin', total: '$730.00', status: 'Shipped', color: 'success' as const }
]
</script>

<template>
  <DefineSample>
    <ScaledFrame :width="1440">
      <ThemeScope :theme="previewTheme" class="min-h-full">
        <AppLayout v-model:folded="folded" :theme="theme" :items="pages" :brand="project.name" :logo="logoUrl ?? undefined">
          <template v-if="!logoUrl" #brand="{ folded: isFolded }">
            <span class="flex items-center gap-2 font-heading font-semibold">
              <span class="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary text-xs text-primary-foreground">{{ initials(project.name) }}</span>
              <span v-if="!isFolded" class="truncate">{{ project.name }}</span>
            </span>
          </template>
          <template #actions>
            <Avatar class="size-7"><AvatarFallback class="text-xs">JD</AvatarFallback></Avatar>
          </template>

          <div class="flex flex-col gap-6">
            <div class="flex items-end justify-between gap-2">
              <div>
                <div class="mb-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">Sales</div>
                <h1 class="font-heading text-2xl font-semibold tracking-tight">Orders</h1>
              </div>
              <div class="flex gap-2">
                <Button variant="outline">Export</Button>
                <Button><Icon name="plus" />New order</Button>
              </div>
            </div>
            <div class="grid grid-cols-4 gap-6">
              <Card v-for="stat in stats" :key="stat.label" size="sm">
                <CardHeader>
                  <CardDescription>{{ stat.label }}</CardDescription>
                  <CardTitle class="font-heading text-2xl">{{ stat.value }}</CardTitle>
                </CardHeader>
                <CardContent><Progress :model-value="stat.progress" class="h-1.5" /></CardContent>
              </Card>
            </div>
            <div class="grid grid-cols-3 gap-6">
              <Card class="col-span-2 gap-0 pb-0">
                <CardHeader class="border-b">
                  <CardTitle>Recent orders</CardTitle>
                  <CardAction><Button variant="link" size="sm" class="h-auto p-0">View all</Button></CardAction>
                </CardHeader>
                <Table>
                  <TableHeader><TableRow><TableHead class="pl-6">Order</TableHead><TableHead>Customer</TableHead><TableHead class="text-right">Total</TableHead><TableHead class="pr-6">Status</TableHead></TableRow></TableHeader>
                  <TableBody>
                    <TableRow v-for="r in rows" :key="r.number">
                      <TableCell class="pl-6 font-medium">{{ r.number }}</TableCell>
                      <TableCell class="text-muted-foreground">{{ r.customer }}</TableCell>
                      <TableCell class="text-right">{{ r.total }}</TableCell>
                      <TableCell class="pr-6"><Badge :variant="r.color">{{ r.status }}</Badge></TableCell>
                    </TableRow>
                  </TableBody>
                </Table>
              </Card>
              <Card>
                <CardHeader><CardTitle>New customer</CardTitle></CardHeader>
                <CardContent class="flex flex-col gap-6">
                  <FormField v-slot="{ attrs }" label="Name"><Input v-bind="attrs" model-value="Northwind" /></FormField>
                  <FormField label="Region"><SelectMenu model-value="West" :items="['West', 'East']" /></FormField>
                  <label class="flex items-center gap-2"><Switch :model-value="true" /><span>Send a welcome email</span></label>
                </CardContent>
                <CardFooter class="justify-end"><Button>Save</Button></CardFooter>
              </Card>
            </div>
          </div>
          <template v-if="theme.footer" #footer>
            <div class="flex items-center justify-between text-sm">
              <span>© {{ project.name }}</span>
              <span class="flex gap-6"><a href="#" class="hover:underline" @click.prevent>Privacy</a><a href="#" class="hover:underline" @click.prevent>Contact us</a></span>
            </div>
          </template>
        </AppLayout>
      </ThemeScope>
    </ScaledFrame>
  </DefineSample>

  <Teleport defer to="#project-actions">
    <template v-if="canEdit && loaded">
      <span class="text-sm text-muted-foreground whitespace-nowrap">{{ dirty ? 'Unsaved changes' : 'Saved' }}</span>
      <SaveBuildGroup :project-id="project.id" :dirty="dirty" :busy="busy" @save="save" @discard="discard" />
    </template>
  </Teleport>

  <div class="theme-designer">
    <Card class="settings gap-0 py-0">
      <CardHeader class="border-b py-6">
        <CardTitle>Theme Designer</CardTitle>
        <CardDescription>How the Application looks. The Studio keeps its own theme.</CardDescription>
        <CardAction><Button variant="ghost" size="sm" :disabled="!canEdit" @click="reset"><Icon name="restore" />Reset</Button></CardAction>
      </CardHeader>
      <CardContent class="settings-body flex flex-col gap-6 py-6">
        <Alert v-if="error" variant="destructive"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
        <DraftNotice :draft="draft" what="the theme" @discard="discard" />

        <!-- The theme's settings, each a tile that opens its picker (Gears UI's ThemePanel). -->
        <ThemePanel :model-value="theme" :settings="panelSettings" :disabled="!canEdit" @update:model-value="v => theme = { ...theme, ...v } as FullTheme" />

        <FormField label="Logo" description="Shown at the top of the Application's navigation.">
          <ImageUpload v-model="logo" square :min-size="128" :max-size="768" :disabled="!canEdit" label="Drop a logo here or click to choose" />
        </FormField>

        <div v-if="theme.nav === 'top'" class="flex flex-col gap-4">
          <label class="flex items-start gap-4"><Switch v-model="theme.navSticky" :disabled="!canEdit" class="mt-0.5" />
            <span><span class="font-medium">Sticky</span><span class="block text-muted-foreground">The menu stays at the top while the page scrolls.</span></span></label>
          <label class="flex items-start gap-4"><Switch v-model="theme.navFloating" :disabled="!canEdit" class="mt-0.5" />
            <span><span class="font-medium">Floating</span><span class="block text-muted-foreground">The menu floats apart from the page's edges.</span></span></label>
        </div>

        <div class="flex flex-col gap-4">
          <label class="flex items-start gap-4"><Switch v-model="theme.footer" :disabled="!canEdit" class="mt-0.5" />
            <span><span class="font-medium">Footer</span><span class="block text-muted-foreground">One footer under every page, built in the Page Builder. A page can turn it off.</span></span></label>
          <div v-if="theme.footer" class="grid grid-cols-2 gap-2">
            <ThemeColorField v-model="theme.footerColor" label="Background" :disabled="!canEdit" />
            <ThemeColorField v-model="theme.footerText" label="Text" :disabled="!canEdit" />
          </div>
        </div>

        <p class="text-sm text-muted-foreground">Saving commits the theme and logo to Development; other environments get them when promoted.</p>
      </CardContent>
    </Card>

    <Card class="preview gap-0 py-0">
      <CardHeader class="border-b py-6">
        <CardTitle>Preview</CardTitle>
        <CardDescription>At a laptop's width, scaled to fit.</CardDescription>
        <CardAction class="flex items-center gap-2">
          <Segmented v-model="previewMode" :items="modes" />
          <Tooltip><TooltipTrigger as-child>
            <Button variant="ghost" size="icon-sm" aria-label="View the preview larger" @click="expanded = true"><Icon name="arrows-maximize" /></Button>
          </TooltipTrigger><TooltipContent>View larger</TooltipContent></Tooltip>
        </CardAction>
      </CardHeader>
      <div class="preview-body">
        <Sample />
      </div>
    </Card>

    <Dialog v-model:open="expanded">
      <DialogContent class="flex h-[calc(100svh-4rem)] flex-col sm:max-w-[calc(100vw-4rem)]">
        <DialogHeader><DialogTitle>Preview</DialogTitle></DialogHeader>
        <div class="preview-large">
          <Sample />
        </div>
      </DialogContent>
    </Dialog>
  </div>
</template>

<style scoped>
.theme-designer {
  display: grid;
  grid-template-columns: minmax(21rem, 27rem) minmax(0, 1fr);
  gap: 1rem;
  height: 100%;
  min-height: 0;
  padding: 1rem;
}
.settings, .preview { min-height: 0; display: flex; flex-direction: column; }
.settings-body { flex: 1; min-height: 0; overflow: auto; }
.preview-body { flex: 1; min-height: 0; margin: 1rem; overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius); }
.preview-large { flex: 1; min-height: 0; overflow: hidden; border: 1px solid var(--border); border-radius: var(--radius); }
@media (max-width: 1100px) {
  .theme-designer { grid-template-columns: 1fr; height: auto; }
  .preview-body { height: 32rem; flex: none; }
}
</style>
