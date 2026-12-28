<script setup lang="ts">
// Recovery codes, shown this once (AU10): each signs in once in place of the authenticator's code.
import { IconAlertTriangle, IconCopy, IconDownload } from '@tabler/icons-vue'
import { Alert, AlertDescription, AlertTitle, Button, useToast } from '@ternarytech-io/gears-ui'

const props = defineProps<{ codes: string[] }>()
const toast = useToast()

async function copy() {
  await navigator.clipboard.writeText(props.codes.join('\n'))
  toast.add({ title: 'Copied.', color: 'success', icon: 'copy' })
}

function download() {
  const url = URL.createObjectURL(new Blob([`Gears recovery codes\n\n${props.codes.join('\n')}\n`], { type: 'text/plain' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: 'gears-recovery-codes.txt' })
  a.click()
  URL.revokeObjectURL(url)
}
</script>

<template>
  <div class="flex flex-col gap-2">
    <Alert variant="warning">
      <IconAlertTriangle />
      <AlertTitle>Save these recovery codes now: they aren't shown again.</AlertTitle>
      <AlertDescription>Each one signs you in once without your authenticator. Keep them somewhere safe, away from your phone.</AlertDescription>
    </Alert>
    <ul class="grid grid-cols-2 gap-1 font-mono" data-testid="recovery-codes">
      <li v-for="c in codes" :key="c">{{ c }}</li>
    </ul>
    <div class="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" @click="copy"><IconCopy />Copy</Button>
      <Button size="sm" variant="outline" @click="download"><IconDownload />Download</Button>
    </div>
  </div>
</template>
