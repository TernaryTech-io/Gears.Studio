<script setup lang="ts">
// gears login --device (Authentication plan, AU8): for a machine with no browser, the CLI shows a
// code and this page's address. Someone signed in here (by any method) enters the code and
// allows it, and the CLI, which is asking every few seconds, gets its token.
import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { IconAlertCircle, IconAlertTriangle, IconCheck } from '@tabler/icons-vue'
import { Alert, AlertDescription, AlertTitle, Button, FormField, Input, Spinner } from '@ternarytech-io/gears-ui'
import { api, errorText, type CliDeviceRequest } from '../api'
import AuthCard from '../components/AuthCard.vue'
import { session } from '../session'

const route = useRoute()
const code = ref(typeof route.query.code === 'string' ? route.query.code : '')
const request = ref<CliDeviceRequest | null>(null)
const error = ref('')
const busy = ref(false)
const done = ref<'allowed' | 'denied' | null>(null)
/** In another page's frame, a click on Allow could be someone else's: never offer it there. */
const framed = window.top !== window.self

async function find() {
  busy.value = true
  error.value = ''
  try {
    request.value = await api.cliDevice(code.value.trim())
  } catch (e) {
    error.value = errorText(e, 'That code couldn\'t be checked.')
  } finally {
    busy.value = false
  }
}

async function decide(deny: boolean) {
  if (!request.value) return
  busy.value = true
  error.value = ''
  try {
    await api.decideCliDevice(request.value.userCode, deny)
    done.value = deny ? 'denied' : 'allowed'
  } catch (e) {
    error.value = errorText(e, 'The CLI couldn\'t be signed in.')
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  if (code.value.trim()) find()
})
</script>

<template>
  <AuthCard title="Sign in the Gears CLI" :subtitle="session.user ? `As ${session.user.name} (${session.user.email})` : undefined">
    <div class="flex flex-col gap-4">
      <Alert v-if="framed" variant="destructive">
        <IconAlertCircle />
        <AlertTitle>Open this page on its own.</AlertTitle>
        <AlertDescription>It can't be used inside another page.</AlertDescription>
      </Alert>
      <template v-else>
        <Alert v-if="error" variant="destructive">
          <IconAlertCircle />
          <AlertTitle>{{ error }}</AlertTitle>
        </Alert>
        <template v-if="done">
          <Alert v-if="done === 'allowed'" variant="success">
            <IconCheck />
            <AlertTitle>The CLI is signed in.</AlertTitle>
            <AlertDescription>Go back to the terminal: it carries on in a few seconds. You can close this tab.</AlertDescription>
          </Alert>
          <p v-else>Refused: the CLI isn't signed in. You can close this tab.</p>
        </template>
        <template v-else-if="request">
          <p><strong>{{ request.name }}</strong> asks for a personal access token, to work with your projects as you.</p>
          <Alert variant="warning">
            <IconAlertTriangle />
            <AlertTitle>Allow it only if you ran gears login yourself and it showed this code.</AlertTitle>
            <AlertDescription>Someone who gives you a code to enter here would get your access.</AlertDescription>
          </Alert>
          <div class="flex flex-wrap gap-2">
            <Button :disabled="busy" @click="decide(false)"><Spinner v-if="busy" /><IconCheck v-else />Allow</Button>
            <Button variant="outline" :disabled="busy" @click="decide(true)">Refuse</Button>
          </div>
        </template>
        <form v-else class="flex flex-col gap-4" @submit.prevent="find">
          <FormField label="The code gears login shows" required v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="code" class="font-mono uppercase" placeholder="BCDF-GHJK" autocomplete="off" aria-label="Code" required />
          </FormField>
          <div><Button type="submit" :disabled="busy"><Spinner v-if="busy" />Continue</Button></div>
        </form>
      </template>
    </div>
  </AuthCard>
</template>
