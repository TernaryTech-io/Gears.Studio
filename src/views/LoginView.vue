<script setup lang="ts">
// Sign in: a button for each identity provider an admin turned on (Settings › Sign-in), and the
// password form. When passwords are for break-glass admins only, the form waits behind "Sign in
// with a password". A refused identity-provider sign-in comes back here with ?sso=<reason>. With
// a second factor (AU10), the right password asks next for the authenticator's code.
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { IconAlertCircle, IconAlertTriangle, IconInfoCircle, IconLogin } from '@tabler/icons-vue'
import { Alert, AlertDescription, AlertTitle, Button, FieldSeparator, FormField, Input, Spinner } from '@ternarytech-io/gears-ui'
import { api, errorText, type ProviderButton } from '../api'
import AuthCard from '../components/AuthCard.vue'
import { ssoProblem } from '../format'
import { loadLicense, session } from '../session'

const route = useRoute()
const router = useRouter()
const email = ref('')
const password = ref('')
const error = ref('')
const busy = ref(false)
// No admin has a password (an instance set up when Ternary accounts signed in): say where the way in is.
const recovery = ref(false)
const providers = ref<ProviderButton[]>([])
const breakGlassOnly = ref(false)
const showPassword = ref(true)
const leaving = ref('')
// The second factor's step: the challenge the right password gave, and the code for it.
const challenge = ref('')
const code = ref('')

const next = computed(() => typeof route.query.next === 'string' && route.query.next.startsWith('/') && !route.query.next.startsWith('//') ? route.query.next : '/projects')
const ssoError = computed(() => typeof route.query.sso === 'string' ? ssoProblem(route.query.sso) : '')

onMounted(async () => {
  const [setup, choices] = await Promise.all([
    api.setupState().catch(() => ({ recovery: false })),
    api.signInChoices().catch(() => ({ providers: [], passwordsForBreakGlassOnly: false }))
  ])
  recovery.value = setup.recovery === true
  providers.value = choices.providers
  breakGlassOnly.value = choices.passwordsForBreakGlassOnly
  showPassword.value = !breakGlassOnly.value || providers.value.length === 0
})

async function signedIn() {
  // With a temporary password only the password change answers; the license loads after it.
  if (session.user?.mustChangePassword) {
    await router.push({ name: 'change-password' })
    return
  }
  if (session.user?.mustSetUpSecondFactor) {
    await router.push({ name: 'second-factor' })
    return
  }
  await loadLicense()
  await router.push(next.value)
}

async function login() {
  error.value = ''
  busy.value = true
  try {
    const answer = await api.login(email.value, password.value)
    if ('challenge' in answer) {
      challenge.value = answer.challenge
      code.value = ''
      return
    }
    session.user = answer
    session.studio = null
    await signedIn()
  } catch (e) {
    error.value = errorText(e, 'Sign-in failed.')
  } finally {
    busy.value = false
  }
}

async function loginWithCode() {
  error.value = ''
  busy.value = true
  try {
    session.user = await api.loginWithCode(challenge.value, code.value.trim())
    session.studio = null
    await signedIn()
  } catch (e) {
    error.value = errorText(e, 'That code isn\'t right.')
    // Too many wrong codes, or too slow: the password again.
    if (/password again/.test(error.value)) {
      challenge.value = ''
      password.value = ''
    }
  } finally {
    busy.value = false
  }
}

function back() {
  challenge.value = ''
  password.value = ''
  error.value = ''
}

/** Off to the identity provider, which sends the browser back to Gears. */
function sso(provider: ProviderButton) {
  leaving.value = provider.slug
  window.location.assign(api.ssoStartUrl(provider.slug, next.value))
}
</script>

<template>
  <AuthCard v-if="challenge" title="Enter your code" subtitle="Open your authenticator app for the code for Gears. A recovery code works too.">
    <form class="flex flex-col gap-4" @submit.prevent="loginWithCode">
      <Alert v-if="error" variant="destructive">
        <IconAlertCircle />
        <AlertTitle>{{ error }}</AlertTitle>
      </Alert>
      <FormField label="Code" required v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="code" autocomplete="one-time-code" maxlength="11" required autofocus data-testid="login-code" />
      </FormField>
      <Button type="submit" class="w-full" :disabled="busy"><Spinner v-if="busy" />Sign in</Button>
      <Button type="button" variant="ghost" class="w-full" @click="back">Back</Button>
    </form>
  </AuthCard>
  <AuthCard v-else title="Sign in" subtitle="Welcome back. Sign in to design and build your apps.">
    <div class="flex flex-col gap-4">
      <Alert v-if="recovery" variant="warning">
        <IconAlertTriangle />
        <AlertTitle>No admin has a password yet.</AlertTitle>
        <AlertDescription>Open the recovery link from the server's log to set one.</AlertDescription>
      </Alert>
      <Alert v-if="ssoError" variant="destructive" data-testid="sso-error">
        <IconAlertCircle />
        <AlertTitle>{{ ssoError }}</AlertTitle>
      </Alert>

      <template v-if="providers.length">
        <Button v-for="p in providers" :key="p.slug" type="button" variant="outline" class="w-full" :disabled="!!leaving" @click="sso(p)">
          <Spinner v-if="leaving === p.slug" /><IconLogin v-else />Sign in with {{ p.name }}
        </Button>
        <FieldSeparator v-if="showPassword" class="*:data-[slot=field-separator-content]:bg-card">or</FieldSeparator>
        <Button v-else type="button" variant="ghost" class="w-full" @click="showPassword = true">Sign in with a password</Button>
      </template>

      <form v-if="showPassword" class="flex flex-col gap-4" @submit.prevent="login">
        <Alert v-if="breakGlassOnly" variant="info">
          <IconInfoCircle />
          <AlertTitle>Passwords are for break-glass admins only.</AlertTitle>
        </Alert>
        <Alert v-if="error" variant="destructive">
          <IconAlertCircle />
          <AlertTitle>{{ error }}</AlertTitle>
        </Alert>
        <FormField label="Email" required v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="email" type="email" autocomplete="username" required :autofocus="!providers.length" />
        </FormField>
        <FormField label="Password" required v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="password" type="password" autocomplete="current-password" required />
        </FormField>
        <Button type="submit" class="w-full" :disabled="busy"><Spinner v-if="busy" />Sign in</Button>
      </form>
    </div>
  </AuthCard>
</template>
