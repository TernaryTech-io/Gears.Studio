<script setup lang="ts">
// Your second factor on Account (AU10): an authenticator's code after your password. Turning it
// off needs your password; new recovery codes need a code. Signing in through an identity
// provider uses that provider's own multi-factor sign-in instead.
import { onMounted, ref } from 'vue'
import { Alert, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardHeader, CardTitle, FormField, Icon, Input, Spinner, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type SecondFactorStatus } from '../api'
import { loadSession } from '../session'
import RecoveryCodes from './RecoveryCodes.vue'
import SecondFactorSetup from './SecondFactorSetup.vue'

const toast = useToast()
const status = ref<SecondFactorStatus | null>(null)
const error = ref('')
const settingUp = ref(false)
// Asking for a code (new recovery codes) or the password (turning it off).
const asking = ref<'codes' | 'off' | null>(null)
const answer = ref('')
const busy = ref(false)
const codes = ref<string[] | null>(null)

async function load() {
  try {
    status.value = await api.secondFactor()
  } catch (e) {
    error.value = errorText(e, 'Your second factor couldn\'t be read.')
  }
}
onMounted(load)

async function setUp() {
  settingUp.value = false
  toast.add({ title: 'Second factor on.', color: 'success', icon: 'shield-check' })
  await Promise.all([load(), loadSession()])
}

function ask(what: 'codes' | 'off') {
  asking.value = what
  answer.value = ''
  error.value = ''
  codes.value = null
}

async function submit() {
  error.value = ''
  busy.value = true
  try {
    if (asking.value === 'codes') {
      codes.value = (await api.renewRecoveryCodes(answer.value.trim())).recoveryCodes
    } else {
      status.value = await api.disableSecondFactor(answer.value)
      toast.add({ title: 'Second factor off.', color: 'success', icon: 'check' })
      await loadSession()
    }
    asking.value = null
  } catch (e) {
    error.value = errorText(e, asking.value === 'codes' ? 'That code isn\'t right.' : 'That password isn\'t right.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Card v-if="status" data-testid="second-factor-panel"><CardHeader><CardTitle>Second factor</CardTitle><CardAction v-if="status.enabled || status.required" class="flex items-center gap-2">
      <Badge variant="success" v-if="status.enabled">On</Badge>
      <Badge variant="warning" v-else-if="status.required">Required</Badge>
    </CardAction></CardHeader><CardContent>
    <div class="flex flex-col gap-4">
      <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>

      <p v-if="!status.canUse" class="text-muted-foreground">
        You sign in through an identity provider: its multi-factor sign-in protects you. Set a password to use an authenticator here too.
      </p>

      <SecondFactorSetup v-else-if="settingUp" @done="setUp" @cancel="settingUp = false" />

      <template v-else-if="!status.enabled">
        <p class="text-muted-foreground">After your password, ask for a code from an authenticator app on your phone.</p>
        <div><Button type="button" data-testid="second-factor-start" @click="settingUp = true"><Icon name="shield-lock" />Set up an authenticator</Button></div>
      </template>

      <template v-else>
        <div class="grid grid-cols-[repeat(auto-fill,minmax(12rem,1fr))] gap-4">
          <div class="grid min-w-0 content-start gap-1">
            <div class="text-sm text-muted-foreground">Since</div>
            <div class="flex min-w-0 items-center gap-1.5 text-sm">{{ formatDate(status.enabledAt) }}</div>
          </div>
          <div class="grid min-w-0 content-start gap-1">
            <div class="text-sm text-muted-foreground">Recovery codes left</div>
            <div class="flex min-w-0 items-center gap-1.5 text-sm" :class="{ 'text-warning': status.recoveryCodesLeft < 3 }">{{ status.recoveryCodesLeft }}</div>
          </div>
        </div>

        <RecoveryCodes v-if="codes" :codes="codes" />

        <form v-if="asking" class="flex items-end gap-2" @submit.prevent="submit">
          <FormField :label="asking === 'codes' ? 'A code from your authenticator' : 'Your password'" required class="flex-1" v-slot="{ attrs }">
            <Input v-bind="attrs" v-if="asking === 'codes'" v-model="answer" inputmode="numeric" autocomplete="one-time-code" maxlength="7" required autofocus />
            <Input v-bind="attrs" v-else v-model="answer" type="password" autocomplete="current-password" required autofocus />
          </FormField>
          <Button type="submit" :disabled="busy" :variant="asking === 'off' ? 'destructive' : 'default'"><Spinner v-if="busy" />{{ asking === 'codes' ? 'New codes' : 'Turn off' }}</Button>
          <Button variant="outline" type="button" @click="asking = null">Cancel</Button>
        </form>
        <div v-else class="flex flex-wrap items-center gap-2">
          <Button variant="outline" type="button" @click="ask('codes')"><Icon name="refresh" />New recovery codes</Button>
          <Button variant="outline" type="button" :disabled="status.required"
            :title="status.required ? 'Break-glass admins need one here. An admin can stop requiring it in Settings › Sign-in.' : undefined"
            data-testid="second-factor-off" @click="ask('off')" class="text-destructive"><Icon name="shield-off" />Turn off</Button>
        </div>
      </template>
    </div>
  </CardContent></Card>
</template>
