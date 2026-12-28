<script setup lang="ts">
// Administration › Projects & Plan › License: this instance's license, its edition and what this
// instance uses of it, for everyone; admins renew it (check in, or an offline license file).
import { computed, onMounted, ref, watch } from 'vue'
import { Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, FileUpload, Icon, Progress, Spinner, Textarea, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate } from '../api'
import { loadLicense, session } from '../session'
import { badgeVariant } from '../badge'

const toast = useToast()
const error = ref('')
const busy = ref(false)
const fileText = ref('')
const licenseFile = ref<File | null>(null)

const license = computed(() => session.license)
const state = computed(() => {
  switch (license.value?.state) {
    case 'Valid': return { label: 'Active', color: 'success' as const }
    case 'Warning': return { label: 'Check-ins failing', color: 'warning' as const }
    case 'Expired': return { label: 'Expired', color: 'error' as const }
    case 'Invalid': return { label: "Doesn't verify", color: 'error' as const }
    default: return { label: 'None', color: 'neutral' as const }
  }
})
const meters = computed(() => {
  const l = license.value
  if (!l?.limits) return []
  return [
    { label: 'Projects', used: l.usage.projects, max: l.limits.maxProjects },
    { label: 'Seats', used: l.usage.seats, max: l.limits.maxSeats, detail: `${l.usage.builderSeats} builder · ${l.usage.editorSeats} editor` },
    { label: 'Viewers', used: l.usage.viewers, max: l.limits.maxViewers }
  ].map(m => ({ ...m, full: m.max !== -1 && m.used >= m.max, percent: m.max === -1 ? 0 : Math.round(Math.min(100, (m.used / Math.max(m.max, 1)) * 100)) }))
})

onMounted(loadLicense)

async function run(action: () => Promise<unknown>, success: string) {
  error.value = ''
  busy.value = true
  try {
    await action()
    await loadLicense()
    toast.add({ title: success, color: 'success', icon: 'check' })
  } catch (e) {
    error.value = errorText(e, 'That didn’t work.')
  } finally {
    busy.value = false
  }
}

const refresh = () => run(() => api.refreshLicense(), 'Checked in; the license is up to date.')
const upload = () => run(async () => {
  await api.uploadLicense(fileText.value)
  fileText.value = ''
  licenseFile.value = null
}, 'License file applied.')

// A chosen license file fills in the text box.
watch(licenseFile, async file => {
  if (file) fileText.value = (await file.text()).trim()
})
</script>

<template>
  <div class="flex flex-col gap-4">
    <Card><CardHeader>
      <CardTitle>{{ license?.instanceName ?? 'This instance' }}</CardTitle>
      <CardDescription>Instance <span class="font-mono">{{ license?.instanceId }}</span></CardDescription>
      <CardAction><Badge :variant="badgeVariant(state.color)">{{ state.label }}</Badge></CardAction>
    </CardHeader></Card>

    <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <Alert variant="destructive" v-if="license?.readOnly"><Icon name="lock" /><AlertTitle>The license has expired, so this instance is read-only.</AlertTitle><AlertDescription>Refresh it or upload a new license file.</AlertDescription></Alert>
    <Alert variant="warning" v-else-if="license?.growthBlocked && license.state !== 'Missing'"><Icon name="alert-triangle" /><AlertTitle>The license has expired.</AlertTitle><AlertDescription>Existing work keeps running; new projects and seats wait for a renewed license.</AlertDescription></Alert>
    <Alert variant="info" v-if="license?.mode === 'Dev'"><Icon name="flask" /><AlertTitle>Dev licensing stub</AlertTitle><AlertDescription>Licenses are signed locally and only valid in development.</AlertDescription></Alert>

    <div v-if="license" class="grid grid-cols-12 gap-4">
      <div class="col-span-12 lg:col-span-5">
        <Card class="h-full"><CardHeader><CardTitle>{{ `${license.edition ?? 'No'} edition` }}</CardTitle><CardDescription>{{ license.offline ? 'Offline license file' : 'Activated with a Ternary account' }}</CardDescription></CardHeader><CardContent>
          <div class="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-4">
            <div class="grid min-w-0 content-start gap-1"><div class="text-sm text-muted-foreground">Organization</div><div class="flex min-w-0 items-center gap-1.5 text-sm">{{ license.organization ?? '—' }}</div></div>
            <div class="grid min-w-0 content-start gap-1"><div class="text-sm text-muted-foreground">Valid until</div><div class="flex min-w-0 items-center gap-1.5 text-sm">{{ formatDate(license.expires) }}</div></div>
            <div class="grid min-w-0 content-start gap-1"><div class="text-sm text-muted-foreground">Last check-in</div><div class="flex min-w-0 items-center gap-1.5 text-sm">{{ formatDate(license.lastCheckIn) }}</div></div>
            <div v-if="license.error" class="grid min-w-0 content-start gap-1"><div class="text-sm text-muted-foreground">Last error</div><div class="flex min-w-0 items-center gap-1.5 text-sm text-destructive">{{ license.error }}</div></div>
          </div>
        </CardContent></Card>
      </div>

      <div class="col-span-12 lg:col-span-7">
        <Card class="h-full"><CardHeader><CardTitle>Usage</CardTitle><CardDescription>What this instance uses of the license.</CardDescription></CardHeader><CardContent>
          <div class="flex flex-col gap-6">
            <div v-for="meter in meters" :key="meter.label">
              <div class="flex items-center justify-between mb-1">
                <span class="font-medium">{{ meter.label }}</span>
                <span class="text-sm text-muted-foreground">{{ meter.max === -1 ? `${meter.used} · unlimited` : `${meter.percent}%` }}</span>
              </div>
              <Progress :model-value="meter.max === -1 ? 0 : meter.percent" :aria-label="meter.label" :class="['h-1.5', meter.full && '[&>[data-slot=progress-indicator]]:bg-warning']" />
              <div class="flex justify-between text-sm text-muted-foreground mt-1">
                <span>{{ meter.detail ?? meter.used }}</span>
                <span v-if="meter.max !== -1">Limit: {{ meter.max }}</span>
              </div>
            </div>
          </div>
        </CardContent></Card>
      </div>

      <div v-if="session.user?.isAdmin" class="col-span-12">
        <Card><CardHeader><CardTitle>Renew</CardTitle></CardHeader><CardContent>
          <div class="grid grid-cols-12 gap-6">
            <div v-if="!license.offline" class="col-span-12 md:col-span-6 flex flex-col gap-4 items-start">
              <p class="text-muted-foreground">Gears checks in daily. Check in now to pick up a plan change from the portal.</p>
              <Button type="button" @click="refresh"><Spinner v-if="busy" /><Icon v-else name="refresh" />Check in now</Button>
            </div>
            <form class="col-span-12 md:col-span-6 flex flex-col gap-2" @submit.prevent="upload">
              <p class="text-muted-foreground mb-1">Or apply an offline license file for this instance.</p>
              <FileUpload v-model="licenseFile" accept=".ternary-license,.txt" label="Drop the license file here" />
              <Textarea v-model="fileText" placeholder="…or paste the license here" :rows="3" aria-label="License text" class="font-mono text-sm" />
              <div><Button variant="outline" type="submit" :disabled="busy || !fileText">Apply license file</Button></div>
            </form>
          </div>
        </CardContent></Card>
      </div>
    </div>
  </div>
</template>
