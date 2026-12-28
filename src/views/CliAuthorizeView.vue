<script setup lang="ts">
// gears login in the browser (Authentication plan, AU8). The CLI opens this page with its
// loopback address, a PKCE challenge and a state; after signing in (by any method) the user
// allows it, and the code goes back to the CLI on this machine. The server checks the address
// and the challenge; the CLI checks the state.
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import { IconAlertCircle, IconCheck } from '@tabler/icons-vue'
import { Alert, AlertDescription, AlertTitle, Button, Spinner } from '@ternarytech-io/gears-ui'
import { api, errorText } from '../api'
import AuthCard from '../components/AuthCard.vue'
import { session } from '../session'

const route = useRoute()
const text = (key: string) => typeof route.query[key] === 'string' ? route.query[key] as string : ''
const redirectUri = computed(() => text('redirect_uri'))
const name = computed(() => text('name') || 'Gears CLI')
const error = ref('')
const busy = ref(false)
const done = ref<'allowed' | 'denied' | null>(null)
/** In another page's frame, a click on Allow could be someone else's: never offer it there. */
const framed = window.top !== window.self

/** Only the CLI's own listener on this machine: http, a loopback host and a port. */
const looksRight = computed(() => {
  try {
    const url = new URL(redirectUri.value)
    return url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.port !== ''
      && text('code_challenge') !== '' && text('code_challenge_method') === 'S256'
  } catch {
    return false
  }
})

async function decide(deny: boolean) {
  busy.value = true
  error.value = ''
  try {
    const { redirect } = await api.authorizeCli({
      redirectUri: redirectUri.value, codeChallenge: text('code_challenge'), codeChallengeMethod: text('code_challenge_method'),
      state: text('state') || null, name: text('name') || null, deny
    })
    done.value = deny ? 'denied' : 'allowed'
    window.location.assign(redirect)
  } catch (e) {
    error.value = errorText(e, 'The CLI couldn\'t be signed in.')
  } finally {
    busy.value = false
  }
}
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
        <Alert v-if="!looksRight" variant="destructive">
          <IconAlertCircle />
          <AlertTitle>This isn't a sign-in from gears login.</AlertTitle>
          <AlertDescription>Run gears login again in your terminal: it opens this page with what it needs.</AlertDescription>
        </Alert>
        <p v-else-if="done">{{ done === 'allowed' ? 'Going back to the CLI…' : 'Refused. You can close this tab.' }}</p>
        <template v-else>
          <p><strong>{{ name }}</strong> asks for a personal access token, to work with your projects as you.</p>
          <p class="text-sm text-muted-foreground">
            Allow it only if you just ran <code>gears login</code> on this computer. The token is listed on your Account page,
            where you can revoke it.
          </p>
          <div class="flex flex-wrap gap-2">
            <Button :disabled="busy" @click="decide(false)"><Spinner v-if="busy" /><IconCheck v-else />Allow</Button>
            <Button variant="outline" :disabled="busy" @click="decide(true)">Refuse</Button>
          </div>
        </template>
      </template>
    </div>
  </AuthCard>
</template>
