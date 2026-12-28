<script setup lang="ts">
// The signed-in user's sessions (Authentication plan, AU2): where they're signed in, and signing
// out of one or all the others.
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import type { TableColumn } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type Session } from '../api'
import { describeAgent } from '../format'
import { session as current } from '../session'
import { Alert, AlertAction, AlertTitle, Badge, Button, Card, CardHeader, DataTable, Icon } from '@ternarytech-io/gears-ui'

const router = useRouter()
const sessions = ref<Session[]>([])
const error = ref('')
const notice = ref('')

const columns: TableColumn<Session>[] = [
  { key: 'device', label: 'Browser' },
  { key: 'created', label: 'Signed in' },
  { key: 'lastSeen', label: 'Last active' },
  { key: 'ip', label: 'From' },
  { key: 'actions', label: '', align: 'end' }
]

async function load() {
  try {
    sessions.value = await api.sessions()
  } catch (e) {
    error.value = errorText(e, 'Sessions could not be loaded.')
  }
}
onMounted(load)

async function end(row: Session) {
  if (row.current && !confirm('Sign out of this browser?')) return
  error.value = ''
  try {
    await api.endSession(row.id)
    if (row.current) {
      current.user = null
      await router.push({ name: 'login' })
      return
    }
    await load()
  } catch (e) {
    error.value = errorText(e, 'The session could not be ended.')
  }
}

async function endOthers() {
  error.value = ''
  try {
    const { ended } = await api.endOtherSessions()
    notice.value = ended ? `Signed out of ${ended} other session${ended === 1 ? '' : 's'}.` : 'You weren’t signed in anywhere else.'
    await load()
  } catch (e) {
    error.value = errorText(e, 'The other sessions could not be ended.')
  }
}
</script>

<template>
  <Card class="gap-0 pb-0"><CardHeader class="border-b">
      <div class="w-full">
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 class="font-heading text-base font-medium">Sessions</h3>
            <p class="text-sm text-muted-foreground">Where you're signed in to the Studio. Changing your password signs out the others.</p>
          </div>
          <Button variant="outline" :disabled="sessions.length < 2" @click="endOthers"><Icon name="logout" />Sign out other sessions</Button>
        </div>
        <div v-if="error || notice" class="flex flex-col gap-4 mt-4">
          <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
          <Alert variant="success" v-if="notice"><Icon name="circle-check" /><AlertTitle>{{ notice }}</AlertTitle><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="notice = ''"><Icon name="x" /></Button></AlertAction></Alert>
        </div>
      </div>
    </CardHeader>
    <DataTable :rows="sessions" :columns="columns" empty="No sessions." flush>
      <template #device-cell="{ row }">
        <div class="flex items-center gap-2">
          <span class="font-medium" :title="row.userAgent ?? undefined">{{ describeAgent(row.userAgent) }}</span>
          <Badge variant="secondary" v-if="row.provider">{{ `Through ${row.provider}` }}</Badge>
          <Badge variant="success" v-if="row.current">This browser</Badge>
        </div>
      </template>
      <template #created-cell="{ row }"><span class="whitespace-nowrap">{{ formatDate(row.created) }}</span></template>
      <template #lastSeen-cell="{ row }"><span class="whitespace-nowrap">{{ formatDate(row.lastSeen) }}</span></template>
      <template #ip-cell="{ row }"><span class="text-muted-foreground">{{ row.ip ?? '—' }}</span></template>
      <template #actions-cell="{ row }">
        <Button variant="ghost" size="sm"
          :aria-label="`End the session from ${describeAgent(row.userAgent)}`" @click="end(row)"><Icon name="logout" />{{ row.current ? 'Sign out' : 'End' }}</Button>
      </template>
    </DataTable>
  </Card>
</template>
