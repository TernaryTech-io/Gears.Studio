<script setup lang="ts">
// Setting up an authenticator (AU10): its QR code and secret, a code from it to confirm, then
// the recovery codes, shown this once. Used on Account and, for a break-glass admin who must
// have one, before anything else.
import { onMounted, ref } from 'vue'
import { IconAlertCircle, IconCopy } from '@tabler/icons-vue'
import { Alert, AlertTitle, Button, FormField, Input, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, type SecondFactorSetup } from '../api'
import QrCode from './QrCode.vue'
import RecoveryCodes from './RecoveryCodes.vue'

const emit = defineEmits<{ done: []; cancel: [] }>()
defineProps<{ cancelLabel?: string }>()

const toast = useToast()
const setup = ref<SecondFactorSetup | null>(null)
const code = ref('')
const codes = ref<string[] | null>(null)
const error = ref('')
const busy = ref(false)

onMounted(async () => {
  try {
    setup.value = await api.startSecondFactor()
  } catch (e) {
    error.value = errorText(e, 'Setting up an authenticator couldn\'t start.')
  }
})

async function confirm() {
  error.value = ''
  busy.value = true
  try {
    codes.value = (await api.confirmSecondFactor(code.value.trim())).recoveryCodes
  } catch (e) {
    error.value = errorText(e, 'That code isn\'t right.')
  } finally {
    busy.value = false
  }
}

async function copySecret() {
  await navigator.clipboard.writeText(setup.value!.secret)
  toast.add({ title: 'Copied.', color: 'success', icon: 'copy' })
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert v-if="error" variant="destructive">
      <IconAlertCircle />
      <AlertTitle>{{ error }}</AlertTitle>
    </Alert>

    <template v-if="codes">
      <RecoveryCodes :codes="codes" />
      <div><Button data-testid="second-factor-done" @click="emit('done')">Done</Button></div>
    </template>

    <form v-else-if="setup" class="flex flex-col gap-4" @submit.prevent="confirm">
      <p>Scan this with an authenticator app (1Password, Google Authenticator, Microsoft Authenticator, and the like), then enter the code it shows.</p>
      <QrCode :value="setup.uri" label="The authenticator's QR code" class="mx-auto" />
      <div class="text-center text-sm text-muted-foreground">
        Can't scan it? Enter this key:
        <code class="select-all" data-testid="second-factor-secret">{{ setup.secret.replace(/(.{4})/g, '$1 ').trim() }}</code>
        <Button type="button" size="icon-xs" variant="ghost" aria-label="Copy the key" @click="copySecret"><IconCopy /></Button>
      </div>
      <FormField label="Code from the app" required v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required autofocus
          data-testid="second-factor-code" />
      </FormField>
      <div class="flex flex-wrap gap-2">
        <Button type="submit" :disabled="busy"><Spinner v-if="busy" />Turn on</Button>
        <Button type="button" variant="outline" @click="emit('cancel')">{{ cancelLabel ?? 'Cancel' }}</Button>
      </div>
    </form>
  </div>
</template>
