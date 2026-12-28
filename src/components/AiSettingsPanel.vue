<script setup lang="ts">
// Administration › Settings › AI (AI-Studio-Plan step 1): the install's AI provider, one for everyone. A base
// address, the API it speaks (Anthropic's Messages, or OpenAI's Chat Completions, which OpenRouter,
// Azure, Ollama, LM Studio and vLLM speak too), the key (never shown again once saved; empty keeps
// it) and the model; who may use it, and a monthly token limit. The connection test asks the model
// to call a tool and say a sentence, as it must to build. This month's use is below.
import { computed, onMounted, ref } from 'vue'
import { Alert, AlertDescription, AlertTitle, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, FormField, Icon, Input, Progress, SelectMenu, Spinner, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, useToast } from '@ternarytech-io/gears-ui'
import { api, errorText, type AiAccess, type AiProtocol, type AiSettings, type AiSettingsInput, type AiTestResult, type AiUsage } from '../api'
import AiTurnsCard from './ai/AiTurnsCard.vue'
import { refreshAiStatus } from './ai/aiStatus'

interface Form { enabled: boolean; protocol: AiProtocol; baseAddress: string; apiKey: string; clearKey: boolean; model: string; maxOutputTokens: string; access: AiAccess; monthlyTokenLimit: string }
const toast = useToast()
const form = ref<Form>(blank())
const hasKey = ref(false)
const saved = ref('')
const error = ref('')
const busy = ref(false)
const testing = ref(false)
const result = ref<AiTestResult | null>(null)
const usage = ref<AiUsage | null>(null)

function blank(): Form {
  return { enabled: false, protocol: 'Messages', baseAddress: '', apiKey: '', clearKey: false, model: '', maxOutputTokens: '', access: 'Builders', monthlyTokenLimit: '' }
}
function apply(s: AiSettings) {
  form.value = {
    enabled: s.enabled, protocol: s.protocol, baseAddress: s.baseAddress ?? '', apiKey: '', clearKey: false, model: s.model,
    maxOutputTokens: s.maxOutputTokens?.toString() ?? '', access: s.access, monthlyTokenLimit: s.monthlyTokenLimit?.toString() ?? ''
  }
  hasKey.value = s.hasKey
  saved.value = JSON.stringify(form.value)
}
async function loadUsage() {
  try {
    usage.value = await api.aiUsage()
  } catch {
    usage.value = null
  }
}
onMounted(async () => {
  try {
    apply(await api.aiSettings())
  } catch (e) {
    error.value = errorText(e, 'The AI settings couldn\'t be read.')
  }
  await loadUsage()
})
const dirty = computed(() => JSON.stringify(form.value) !== saved.value)

const protocolItems = [
  { value: 'Messages', label: 'Messages (Anthropic)' },
  { value: 'ChatCompletions', label: 'Chat Completions (OpenAI and compatible)' }
]
const accessItems = [
  { value: 'Builders', label: 'Builders: anyone who can build a project' },
  { value: 'Administrators', label: 'Administrators only' }
]
const defaultAddress = computed(() => form.value.protocol === 'ChatCompletions' ? 'https://api.openai.com/v1' : 'https://api.anthropic.com')
const modelHint = computed(() => form.value.protocol === 'ChatCompletions' ? 'The model as the endpoint names it.' : 'claude-opus-5-5, say.')
const keyKept = computed(() => hasKey.value && !form.value.clearKey)

/** A number field's value: none when empty, NaN (which the server refuses) when it isn't a number. */
const numberOf = (text: string) => text.trim() === '' ? null : Number(text.replace(/[,\s]/g, ''))
function input(): AiSettingsInput {
  const f = form.value
  return {
    enabled: f.enabled, protocol: f.protocol, baseAddress: f.baseAddress.trim() || null, apiKey: f.apiKey.trim() || null, model: f.model.trim(),
    maxOutputTokens: numberOf(f.maxOutputTokens), access: f.access, monthlyTokenLimit: numberOf(f.monthlyTokenLimit), clearKey: f.clearKey
  }
}

async function save() {
  busy.value = true
  error.value = ''
  try {
    apply(await api.saveAiSettings(input()))
    // The builders' chats follow what's saved.
    void refreshAiStatus()
    toast.add({ title: 'The AI settings are saved.', color: 'success', icon: 'check' })
  } catch (e) {
    error.value = errorText(e, 'The AI settings couldn\'t be saved.')
  } finally {
    busy.value = false
  }
}
async function test() {
  testing.value = true
  result.value = null
  error.value = ''
  try {
    result.value = await api.testAi(input())
    await loadUsage()
  } catch (e) {
    error.value = errorText(e, 'The connection couldn\'t be tested.')
  } finally {
    testing.value = false
  }
}
const tokens = (n: number) => n.toLocaleString()
const month = computed(() => usage.value ? new Date(usage.value.from).toLocaleDateString(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }) : '')
const used = computed(() => usage.value ? usage.value.inputTokens + usage.value.outputTokens : 0)
</script>

<template>
  <div class="flex flex-col gap-4">
    <Card><CardHeader><CardTitle>Provider</CardTitle><CardDescription>The model the Studio builds with: one provider for everyone. The key stays on the server; the Studio talks to Gears, and Gears to the provider.</CardDescription></CardHeader><CardContent>
      <Alert variant="destructive" v-if="error" class="mb-4"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
      <label class="mb-4 flex items-center gap-2"><Switch v-model="form.enabled" /><span>Offer AI in the Studio</span></label>
      <div class="flex flex-col gap-4">
        <FormField label="API" description="Messages is Anthropic's API. Chat Completions is OpenAI's, which OpenRouter, Azure OpenAI, Ollama, LM Studio and vLLM speak too.">
          <SelectMenu v-model="form.protocol" :items="protocolItems" aria-label="API" />
        </FormField>
        <FormField label="Base address" :description="`Empty for ${defaultAddress}. For another endpoint, its address${form.protocol === 'ChatCompletions' ? ' up to /v1' : ''}.`" v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.baseAddress" class="font-mono" :placeholder="defaultAddress" aria-label="Base address" />
        </FormField>
        <FormField label="API key" :description="keyKept ? 'Saved: empty keeps it.' : form.protocol === 'ChatCompletions' ? 'A local endpoint may need none.' : 'From the provider\'s console.'" v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.apiKey" type="password" autocomplete="off" :placeholder="keyKept ? '••••••••' : ''" aria-label="API key" />
        </FormField>
        <label v-if="hasKey" class="flex items-center gap-2"><Checkbox v-model="form.clearKey" /><span>Take the saved key off</span></label>
        <FormField label="Model" :description="modelHint" v-slot="{ attrs }">
          <Input v-bind="attrs" v-model="form.model" class="font-mono" :placeholder="form.protocol === 'Messages' ? 'claude-opus-5-5' : ''" aria-label="Model" />
        </FormField>
        <div class="flex gap-4">
          <FormField label="Longest reply" description="In tokens. Empty for 16,000." class="flex-1" v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.maxOutputTokens" inputmode="numeric" placeholder="16000" aria-label="Longest reply" />
          </FormField>
          <FormField label="Monthly limit" description="Tokens read and written, for everyone. Empty for none." class="flex-1" v-slot="{ attrs }">
            <Input v-bind="attrs" v-model="form.monthlyTokenLimit" inputmode="numeric" aria-label="Monthly limit" />
          </FormField>
        </div>
        <FormField label="Who can use it">
          <SelectMenu v-model="form.access" :items="accessItems" aria-label="Who can use it" />
        </FormField>
      </div>

      <Alert variant="success" v-if="result && !result.problem" class="mt-4"><Icon name="plug-connected" /><AlertTitle>Connected</AlertTitle><AlertDescription>{{ `${result.model} called the tool and replied: “${result.reply ?? ''}” (${tokens(result.inputTokens + result.outputTokens)} tokens, ${(result.milliseconds / 1000).toFixed(1)} s)` }}</AlertDescription></Alert>
      <Alert v-else-if="result" :color="result.answered ? 'warning' : 'error'" class="mt-4"><Icon name="plug-connected-x" /><AlertTitle>{{ result.answered ? 'It answered, but can\'t build' : 'It didn\'t connect' }}</AlertTitle><AlertDescription>{{ result.problem ?? '' }}</AlertDescription></Alert>

      <div class="flex justify-between mt-4">
        <Button variant="outline" @click="test"><Spinner v-if="testing" /><Icon v-else name="plug-connected" />Test the connection</Button>
        <Button :disabled="!dirty" @click="save"><Spinner v-if="busy" /><Icon v-else name="device-floppy" />Save</Button>
      </div>
    </CardContent></Card>

    <Card v-if="usage"><CardHeader><CardTitle>{{ `Use in ${month}` }}</CardTitle></CardHeader><CardContent>
      <p class="mb-2" data-testid="ai-usage">
        {{ usage.requests.toLocaleString() }} requests, {{ tokens(used) }} tokens<template v-if="usage.limit"> of {{ tokens(usage.limit) }}</template>
        ({{ tokens(usage.inputTokens) }} read, {{ tokens(usage.outputTokens) }} written).
      </p>
      <Progress v-if="usage.limit" :model-value="Math.min(100, used / usage.limit * 100)" aria-label="Monthly limit used"
        :class="['mb-4 h-1.5', used >= usage.limit && '[&>[data-slot=progress-indicator]]:bg-destructive']" />
      <Table v-if="usage.users.length" class="[&_td]:px-2 [&_td]:py-1.5 [&_th]:h-8 [&_th]:px-2 [&_th]:text-muted-foreground ">
        <TableHeader><TableRow><TableHead>Person</TableHead><TableHead class="text-right">Requests</TableHead><TableHead class="text-right">Tokens read</TableHead><TableHead class="text-right">Tokens written</TableHead></TableRow></TableHeader>
        <TableBody>
          <TableRow v-for="u in usage.users" :key="u.userName">
            <TableCell>{{ u.userName }}</TableCell>
            <TableCell class="text-right">{{ u.requests.toLocaleString() }}</TableCell>
            <TableCell class="text-right">{{ tokens(u.inputTokens) }}</TableCell>
            <TableCell class="text-right">{{ tokens(u.outputTokens) }}</TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </CardContent></Card>

    <AiTurnsCard />
  </div>
</template>
