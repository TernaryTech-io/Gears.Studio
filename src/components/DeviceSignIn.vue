<script setup lang="ts">
// Shows a device sign-in's code and link, and polls until it finishes.
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { IconExternalLink, IconFlask } from '@tabler/icons-vue'
import { Alert, AlertDescription, AlertTitle, Button, Spinner } from '@ternarytech-io/gears-ui'
import { errorText, pollDevice, type Device, type Poll } from '../api'

const props = defineProps<{ device: Device; poll: () => Promise<Poll>; devMode?: boolean }>()
const emit = defineEmits<{ done: [result: Poll]; failed: [message: string] }>()

const waiting = ref(true)
const host = (() => { try { return new URL(props.device.verificationUri).host } catch { return props.device.verificationUri } })()
let cancelled = false

onMounted(async () => {
  try {
    const result = await pollDevice(props.device, props.poll, () => cancelled)
    if (cancelled) return
    waiting.value = false
    if (result.status === 'Approved') emit('done', result)
    else emit('failed', result.status === 'Denied' ? 'The sign-in was declined.' : 'The code expired. Start again.')
  } catch (e) {
    waiting.value = false
    emit('failed', errorText(e, 'The sign-in failed.'))
  }
})
onBeforeUnmount(() => { cancelled = true })
</script>

<template>
  <div class="flex flex-col gap-4">
    <Alert v-if="devMode" variant="info">
      <IconFlask />
      <AlertTitle>Dev licensing stub</AlertTitle>
      <AlertDescription>The sign-in approves itself.</AlertDescription>
    </Alert>
    <template v-else>
      <p>Open the link, sign in with your Ternary account, and enter this code:</p>
      <div class="rounded-lg bg-muted py-4 text-center font-mono text-4xl font-semibold tracking-[0.15em]">
        {{ device.userCode }}
      </div>
      <Button as-child class="w-full">
        <a :href="device.verificationUriComplete ?? device.verificationUri" target="_blank">Open {{ host }}<IconExternalLink /></a>
      </Button>
    </template>
    <div v-if="waiting" class="flex items-center gap-2 text-sm text-muted-foreground" role="status">
      <Spinner />Waiting for approval…
    </div>
  </div>
</template>
