<script setup lang="ts">
// Sets an admin's password when no admin has one: instances set up when Ternary accounts signed
// in. Needs the recovery code the server logs with this page's link.
import { ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { IconAlertCircle } from '@tabler/icons-vue'
import { Alert, AlertTitle, Button, FormField, Input, Spinner } from '@ternarytech-io/gears-ui'
import { api, errorText } from '../api'
import AuthCard from '../components/AuthCard.vue'
import { loadLicense, session } from '../session'

const route = useRoute()
const router = useRouter()
const recoveryCode = ref(typeof route.query.code === 'string' ? route.query.code : '')
const email = ref('')
const password = ref('')
const confirm = ref('')
const error = ref('')
const busy = ref(false)

async function save() {
  error.value = ''
  if (password.value !== confirm.value) {
    error.value = "The passwords don't match."
    return
  }
  busy.value = true
  try {
    session.user = await api.recover({ recoveryCode: recoveryCode.value, email: email.value, password: password.value })
    await loadLicense()
    await router.push({ name: 'projects' })
  } catch (e) {
    error.value = errorText(e, 'The password could not be set.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AuthCard title="Set an admin password" subtitle="No admin of this instance has a password. Set one for an admin to sign in.">
    <form class="flex flex-col gap-4" @submit.prevent="save">
      <Alert v-if="error" variant="destructive">
        <IconAlertCircle />
        <AlertTitle>{{ error }}</AlertTitle>
      </Alert>
      <FormField label="Recovery code" description="Printed in the server's log with the recovery link." required v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="recoveryCode" autocomplete="off" required class="font-mono" />
      </FormField>
      <FormField label="Admin email" required v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="email" type="email" autocomplete="username" required autofocus />
      </FormField>
      <FormField label="New password" description="At least 12 characters." required v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="password" type="password" autocomplete="new-password" minlength="12" required />
      </FormField>
      <FormField label="Confirm" required v-slot="{ attrs }">
        <Input v-bind="attrs" v-model="confirm" type="password" autocomplete="new-password" required />
      </FormField>
      <Button type="submit" class="w-full" :disabled="busy"><Spinner v-if="busy" />Set password and sign in</Button>
    </form>
  </AuthCard>
</template>
