<script setup lang="ts">
// Your ways to sign in (Authentication plan, AU3): your password, and your links to identity
// providers. Linking goes to the provider and back (to /account?link=<outcome>), signed in as
// you the whole way; unlinking keeps at least one way in.
import { onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Alert, AlertTitle, Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Icon, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type ProviderButton, type SignInMethods, type LinkedLogin } from '../api'
import { ssoProblem } from '../format'
import { loadSession } from '../session'

const route = useRoute()
const router = useRouter()
const toast = useToast()
const methods = ref<SignInMethods | null>(null)
const error = ref('')
const leaving = ref('')

onMounted(async () => {
  // Back from linking: say how it went, then drop the query.
  const outcome = typeof route.query.link === 'string' ? route.query.link : null
  if (outcome === 'Linked') {
    toast.add({ title: 'Linked. You can sign in with it now.', color: 'success', icon: 'link' })
    await loadSession()
  } else if (outcome) {
    error.value = ssoProblem(outcome)
  }
  if (outcome) await router.replace({ query: { ...route.query, link: undefined, provider: undefined } })
  try {
    methods.value = await api.signInMethods()
  } catch (e) {
    error.value = errorText(e, 'Your sign-in methods could not be loaded.')
  }
})

async function link(provider: ProviderButton) {
  error.value = ''
  leaving.value = provider.slug
  try {
    window.location.assign((await api.startLink(provider.slug)).url)
  } catch (e) {
    leaving.value = ''
    error.value = errorText(e, 'The link could not be started.')
  }
}

async function unlink(login: LinkedLogin) {
  if (!confirm(`Unlink ${login.name}? You won't be able to sign in with it until you link it again.`)) return
  error.value = ''
  try {
    methods.value = await api.unlink(login.providerId)
    await loadSession()
  } catch (e) {
    error.value = errorText(e, 'It could not be unlinked.')
  }
}
</script>

<template>
  <Card><CardHeader><CardTitle>Sign-in methods</CardTitle><CardDescription>Sign in with your password or an identity provider. Gears knows you at a provider by its id for you, not your email.</CardDescription></CardHeader><CardContent>
    <Alert variant="destructive" v-if="error" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <div v-if="methods" class="flex flex-col gap-2">
      <div class="flex items-center gap-2">
        <Icon name="key" class="size-4" />
        <span class="font-medium">Password</span>
        <Badge variant="warning" v-if="methods.breakGlass">Break-glass</Badge>
        <span class="text-muted-foreground text-sm ms-auto">{{ methods.hasPassword ? 'Set' : 'None' }}</span>
      </div>
      <div v-for="l in methods.links" :key="l.providerId" class="flex items-center gap-2">
        <Icon name="link" class="size-4" />
        <span class="font-medium">{{ l.name }}</span>
        <Badge variant="secondary" v-if="!l.enabled">Turned off</Badge>
        <span class="text-muted-foreground text-sm ms-auto">Linked {{ formatDate(l.linked) }}</span>
        <Button variant="ghost" size="sm" :aria-label="`Unlink ${l.name}`" @click="unlink(l)"><Icon name="unlink" />Unlink</Button>
      </div>
      <p v-if="methods.breakGlass" class="text-muted-foreground text-sm">A break-glass admin signs in only with a password, so it isn't linked to identity providers.</p>
      <div v-else-if="methods.available.length" class="flex flex-wrap gap-2 mt-2">
        <Button v-for="p in methods.available" :key="p.slug" variant="outline" :disabled="!!leaving" @click="link(p)"><Spinner v-if="leaving === p.slug" /><Icon v-else name="link" />{{ `Link ${p.name}` }}</Button>
      </div>
    </div>
  </CardContent></Card>
</template>
