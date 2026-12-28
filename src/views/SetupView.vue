<script setup lang="ts">
// First-run setup as a three-step wizard: name the instance, create the first admin (always with a
// password: the break-glass account), then activate the license with a Ternary account or an
// offline license file. The Ternary account only activates; it doesn't sign anyone in.
import { onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { IconAlertCircle, IconArrowLeft, IconArrowRight, IconCheck, IconFileCertificate, IconKey } from '@tabler/icons-vue'
import {
  Alert, AlertTitle, Button, Card, CardContent, FileUpload, FormField, Input, Spinner, Stepper, StepperDescription,
  StepperIndicator, StepperItem, StepperSeparator, StepperTitle, StepperTrigger, Tabs, TabsList, TabsTrigger, Textarea
} from '@ternarytech-io/gears-ui'
import { api, errorText, type Device, type Poll } from '../api'
import AuthCard from '../components/AuthCard.vue'
import DeviceSignIn from '../components/DeviceSignIn.vue'
import { loadLicense, session } from '../session'

const route = useRoute()
const router = useRouter()

// The Stepper counts from 1; `step` from 0. Only steps already passed can be gone back to.
const steps = [
  { step: 1, title: 'Instance', description: 'Setup code and name' },
  { step: 2, title: 'Admin', description: 'The first admin' },
  { step: 3, title: 'Activate', description: 'The license' }
]
const step = ref(0)

const setupCode = ref(typeof route.query.code === 'string' ? route.query.code : '')
const instanceName = ref('Gears')
const mode = ref('ternary')
const devMode = ref(false)
const device = ref<Device | null>(null)
const error = ref('')
const busy = ref(false)

const admin = ref({ email: '', name: '', password: '' })
const confirm = ref('')
const offline = ref({ license: '' })
const licenseFile = ref<File | null>(null)

onMounted(async () => {
  const state = await api.setupState()
  devMode.value = state.mode === 'Dev'
})

function adminDone() {
  error.value = confirm.value === admin.value.password ? '' : "The passwords don't match."
  if (!error.value) step.value = 2
}

async function start() {
  error.value = ''
  busy.value = true
  try {
    device.value = await api.startActivation({ setupCode: setupCode.value, instanceName: instanceName.value, ...admin.value })
  } catch (e) {
    error.value = errorText(e, 'Activation failed to start.')
  } finally {
    busy.value = false
  }
}

const poll = () => api.completeActivation(setupCode.value, device.value!.deviceCode)

function failed(message: string) {
  error.value = message
  device.value = null
}

async function finished(result: Poll) {
  session.user = result.user
  session.setupComplete = true
  await loadLicense()
  router.push({ name: 'projects' })
}

// A chosen license file fills in the text box.
watch(licenseFile, async file => {
  if (file) offline.value.license = (await file.text()).trim()
})

async function activateOffline() {
  error.value = ''
  busy.value = true
  try {
    session.user = await api.offlineSetup({ setupCode: setupCode.value, instanceName: instanceName.value, license: offline.value.license, ...admin.value })
    session.setupComplete = true
    await loadLicense()
    router.push({ name: 'projects' })
  } catch (e) {
    error.value = errorText(e, 'Activation failed.')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <AuthCard wide title="Set up Gears" subtitle="Activate this instance and create the first admin.">
    <template #above>
      <Card>
        <CardContent>
          <Stepper :model-value="step + 1" class="flex w-full items-start gap-2"
            @update:model-value="value => { if (!device && value && value - 1 < step) step = value - 1 }">
            <StepperItem v-for="item in steps" :key="item.step" v-slot="{ state }" :step="item.step" class="relative flex w-full flex-col items-center justify-center">
              <StepperSeparator v-if="item.step !== steps.length"
                class="absolute top-4 right-[calc(-50%+20px)] left-[calc(50%+20px)] block h-0.5 shrink-0 rounded-full bg-muted group-data-[state=completed]:bg-primary" />
              <StepperTrigger as-child>
                <Button :variant="state === 'inactive' ? 'outline' : 'default'" size="icon-sm" class="z-10 shrink-0 rounded-full">
                  <IconCheck v-if="state === 'completed'" />
                  <StepperIndicator v-else class="bg-transparent text-inherit">{{ item.step }}</StepperIndicator>
                </Button>
              </StepperTrigger>
              <div class="mt-2 flex flex-col items-center text-center">
                <StepperTitle class="text-sm font-semibold">{{ item.title }}</StepperTitle>
                <StepperDescription class="text-xs text-muted-foreground">{{ item.description }}</StepperDescription>
              </div>
            </StepperItem>
          </Stepper>
        </CardContent>
      </Card>
    </template>

    <div class="flex flex-col gap-6">
      <Alert v-if="error" variant="destructive">
        <IconAlertCircle />
        <AlertTitle>{{ error }}</AlertTitle>
      </Alert>

      <form v-if="step === 0" class="flex flex-col gap-4" @submit.prevent="step = 1">
        <FormField label="Setup code" description="Printed in the server's log with the setup link." required v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="setupCode" autocomplete="off" required class="font-mono" />
        </FormField>
        <FormField label="Instance name" description="Shown in the Studio and on your Ternary account." required v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="instanceName" required />
        </FormField>
        <div class="flex justify-end">
          <Button type="submit" :disabled="!setupCode || !instanceName">Next<IconArrowRight /></Button>
        </div>
      </form>

      <form v-else-if="step === 1" class="flex flex-col gap-4" @submit.prevent="adminDone">
        <p class="text-muted-foreground">The first admin signs in with this email and password, whatever other sign-in is set up later. Keep the password somewhere safe.</p>
        <div class="grid gap-4 sm:grid-cols-2">
          <FormField label="Admin email" required v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="admin.email" type="email" autocomplete="email" required />
          </FormField>
          <FormField label="Admin name" required v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="admin.name" autocomplete="name" required />
          </FormField>
          <FormField label="Password" description="At least 12 characters." required v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="admin.password" type="password" autocomplete="new-password" minlength="12" required />
          </FormField>
          <FormField label="Confirm" required v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="confirm" type="password" autocomplete="new-password" required />
          </FormField>
        </div>
        <div class="flex justify-between">
          <Button type="button" variant="outline" @click="step = 0"><IconArrowLeft />Back</Button>
          <Button type="submit">Next<IconArrowRight /></Button>
        </div>
      </form>

      <template v-else-if="!device">
        <Tabs v-model="mode">
          <TabsList class="w-full">
            <TabsTrigger value="ternary"><IconKey />Ternary account</TabsTrigger>
            <TabsTrigger value="offline"><IconFileCertificate />Offline license</TabsTrigger>
          </TabsList>
        </Tabs>

        <div v-if="mode === 'ternary'" class="flex flex-col gap-4">
          <p class="text-muted-foreground">Sign in with your Ternary account. Its organization's license activates this instance. The account is used only for the license, not to sign in to Gears.</p>
          <div class="flex justify-between">
            <Button type="button" variant="outline" @click="step = 1"><IconArrowLeft />Back</Button>
            <Button type="button" :disabled="busy" @click="start"><Spinner v-if="busy" /><IconKey v-else />Sign in with Ternary</Button>
          </div>
        </div>

        <form v-else class="flex flex-col gap-4" @submit.prevent="activateOffline">
          <p class="text-muted-foreground">For servers without internet access. Download an offline license from the Ternary portal.</p>
          <FormField label="License file" required v-slot="{ attrs }">
            <div class="flex flex-col gap-2">
              <FileUpload v-model="licenseFile" accept=".ternary-license,.txt" label="Drop the license file here" />
              <Textarea v-bind="attrs" v-model="offline.license" placeholder="…or paste the license here" :rows="3" required class="font-mono text-sm"
                aria-label="License text" />
            </div>
          </FormField>
          <div class="flex justify-between">
            <Button type="button" variant="outline" @click="step = 1"><IconArrowLeft />Back</Button>
            <Button type="submit" :disabled="busy"><Spinner v-if="busy" />Activate</Button>
          </div>
        </form>
      </template>

      <DeviceSignIn v-else :device="device" :dev-mode="devMode"
        :poll="poll"
        @done="finished" @failed="failed" />
    </div>
  </AuthCard>
</template>
