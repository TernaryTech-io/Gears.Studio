<script setup lang="ts">
// Provisioning over SCIM (Authentication plan AU9): the provider creates, updates, turns off and
// removes users before and between their sign-ins, and sends its groups, which count through the
// group mappings above. It authenticates with a token of its own, made here and shown once.
import { ref } from 'vue'
import { Alert, AlertDescription, AlertTitle, Badge, Button, FormField, Icon, Input, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type IdentityProvider, type ScimProvider } from '../api'

const props = defineProps<{ provider: IdentityProvider }>()
const emit = defineEmits<{ changed: [] }>()
const toast = useToast()

const scim = ref<ScimProvider>({ ...props.provider.scim })
const token = ref('')
const busy = ref(false)
const error = ref('')

async function makeToken() {
  if (scim.value.on && !confirm(`Make a new SCIM token for ${props.provider.name}? The old one stops working at once: give the new one to the provider.`)) return
  busy.value = true
  error.value = ''
  try {
    const made = await api.createScimToken(props.provider.id)
    token.value = made.token
    scim.value = made.provider.scim
    emit('changed')
  } catch (e) {
    error.value = errorText(e, 'The token couldn\'t be made.')
  } finally {
    busy.value = false
  }
}

async function stop() {
  if (!confirm(`Stop ${props.provider.name} provisioning? Its users, and the groups it sent, stay; its groups claim decides its mappings again.`)) return
  busy.value = true
  error.value = ''
  try {
    scim.value = (await api.removeScimToken(props.provider.id)).scim
    token.value = ''
    emit('changed')
  } catch (e) {
    error.value = errorText(e, 'Provisioning couldn\'t be stopped.')
  } finally {
    busy.value = false
  }
}

async function copy(text: string) {
  await navigator.clipboard.writeText(text)
  toast.add({ title: 'Copied.', color: 'success', icon: 'copy' })
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div>
      <h4 class="mb-1">Provisioning (SCIM)</h4>
      <p class="text-muted-foreground text-sm">
        The provider creates people here before their first sign-in, keeps their names and emails current, turns them off, and removes them,
        which disables and unlinks them and revokes their access tokens. Its groups count through the mappings above, and once it sends
        groups they decide instead of the groups claim. It sees only the people linked to it.
      </p>
    </div>
    <Alert variant="info" v-if="!scim.allowed"><Icon name="lock" /><AlertTitle>Provisioning over SCIM comes with the Department and Enterprise editions.</AlertTitle></Alert>
    <template v-else>
      <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <FormField label="SCIM address" description="The provider adds /Users and /Groups itself." v-slot="{ attrs }">
        <div class="flex gap-2">
          <Input v-bind="attrs" :model-value="scim.url" readonly class="font-mono" aria-label="SCIM address" />
          <Button variant="outline" size="icon" aria-label="Copy the SCIM address" @click="copy(scim.url)"><Icon name="copy" /></Button>
        </div>
      </FormField>
      <Alert variant="warning" v-if="token"><Icon name="key" /><AlertTitle>The new token, shown only now</AlertTitle><AlertDescription>
        <div class="flex gap-2 mt-2">
          <Input :model-value="token" readonly class="font-mono" aria-label="SCIM token" />
          <Button variant="outline" size="icon" aria-label="Copy the SCIM token" @click="copy(token)"><Icon name="copy" /></Button>
        </div>
      </AlertDescription></Alert>
      <div class="flex flex-wrap items-center gap-2">
        <Badge :variant="scim.on ? 'success' : 'secondary'">{{ scim.on ? 'On' : 'Off' }}</Badge>
        <span v-if="scim.on" class="text-sm text-muted-foreground">
          Token made {{ scim.created ? formatDate(scim.created) : '' }} · {{ scim.lastUsed ? `last used ${formatDate(scim.lastUsed)}` : 'not used yet' }}
        </span>
        <span class="ms-auto flex gap-2">
          <Button v-if="scim.on" variant="ghost" @click="stop" class="text-destructive"><Spinner v-if="busy" /><Icon v-else name="player-stop" />Stop provisioning</Button>
          <Button @click="makeToken"><Spinner v-if="busy" /><Icon v-else name="key" />{{ scim.on ? 'New token' : 'Make a token' }}</Button>
        </span>
      </div>
      <details class="text-sm text-muted-foreground">
        <summary>Setting it up at the provider</summary>
        <ul class="mt-2 list-disc ps-5">
          <li><strong>Pocket ID:</strong> the client's SCIM tab: the SCIM endpoint is the address above, the SCIM token is the token.</li>
          <li>
            <strong>Microsoft Entra ID:</strong> the enterprise application's Provisioning: Tenant URL is the address above, Secret Token the token.
            In its attribute mappings, map <code>objectId</code> to <code>externalId</code>: Gears knows Entra users by their object id.
          </li>
          <li>The provider's own id for each user (<code>externalId</code>) must be the one it signs them in with (the token's <code>sub</code>).</li>
        </ul>
      </details>
    </template>
  </div>
</template>
