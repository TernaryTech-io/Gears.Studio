<script setup lang="ts">
// Changing your password, or setting your first: the current one when you have one, then the new one
// twice. On Account, and on the Change password page (where a temporary password must be changed).
// The default slot goes beside Save (Cancel, Sign out).
import { computed, ref } from 'vue'
import { Alert, AlertTitle, Button, FormField, Icon, Input, Spinner } from '@ternarytech-io/gears-ui'
import { api, errorText } from '../api'
import { loadSession, session } from '../session'

const emit = defineEmits<{ saved: [] }>()

const current = ref('')
const next = ref('')
const confirm = ref('')
const error = ref('')
const busy = ref(false)
const needsCurrent = computed(() => session.user?.hasPassword !== false)

async function save() {
  error.value = ''
  if (next.value !== confirm.value) {
    error.value = "The new passwords don't match."
    return
  }
  busy.value = true
  try {
    await api.changePassword(needsCurrent.value ? current.value : null, next.value)
    await loadSession()
    current.value = next.value = confirm.value = ''
    emit('saved')
  } catch (e) {
    error.value = errorText(e, 'The password could not be changed.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="flex flex-col gap-4" @submit.prevent="save">
    <Alert v-if="error" variant="destructive"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
    <FormField v-if="needsCurrent" label="Current password" required v-slot="{ attrs }">
      <Input v-bind="attrs" v-model="current" type="password" autocomplete="current-password" required />
    </FormField>
    <FormField label="New password" description="At least 12 characters." required v-slot="{ attrs }">
      <Input v-bind="attrs" v-model="next" type="password" autocomplete="new-password" minlength="12" required />
    </FormField>
    <FormField label="Confirm" required v-slot="{ attrs }">
      <Input v-bind="attrs" v-model="confirm" type="password" autocomplete="new-password" required />
    </FormField>
    <div class="flex gap-2">
      <Button type="submit" :disabled="busy"><Spinner v-if="busy" />{{ needsCurrent ? 'Change password' : 'Set password' }}</Button>
      <slot />
    </div>
  </form>
</template>
