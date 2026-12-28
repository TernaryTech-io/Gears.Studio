<script setup lang="ts">
// The Model Builder's Form tab for a property: what forms check (kept in the spec as
// DataAnnotations, so the generated API can check them too) and how forms show it (kept in
// .gears/model-forms.json). The forms Gears makes from the model follow them; an input bound to the
// field in a builder's own form starts with them, and its own settings win.
import { computed } from 'vue'
import type { DatabaseConnection, PropertyForm, PropertyModel, TextCheck } from '../api'
import { kindOf } from '../propertyKinds'
import { Alert, AlertDescription, AlertTitle, Checkbox, FormField, Icon, Input, InputGroup, InputGroupAddon, InputGroupInput, InputGroupText, SelectMenu } from '@ternarytech-io/gears-ui'
import NumberInput from './NumberInput.vue'

const props = defineProps<{
  property: PropertyModel; canEdit: boolean; issue: (path: string) => string | undefined; path: string
  /** For a Database Data Source's property: its connection, for whether forms can change it. */
  database?: DatabaseConnection | null
}>()
const p = computed(() => props.property)
const kind = computed(() => kindOf(p.value))
const whole = computed(() => p.value.type === 'Int' || p.value.type === 'Long')
const shortText = computed(() => kind.value === 'Text')
const textArea = computed(() => p.value.form?.input === 'textArea')

function setForm<K extends keyof PropertyForm>(key: K, value: PropertyForm[K] | '' | undefined) {
  const next: PropertyForm = { ...p.value.form, [key]: value === '' || value === undefined ? null : value }
  p.value.form = next
}
const blank = (v: unknown) => (String(v ?? '').trim() === '' ? null : String(v).trim())

const checkItems = [
  { label: 'Anything', value: '' }, { label: 'An email address', value: 'Email' }, { label: 'A phone number', value: 'Phone' },
  { label: 'A URL', value: 'Url' }, { label: 'A pattern…', value: 'Pattern' }
]
function setCheck(value: string) {
  p.value.check = (value || null) as TextCheck | null
  if (value !== 'Pattern') { p.value.pattern = null; p.value.patternMessage = null }
}
const textInputs = [{ label: 'Text input', value: '' }, { label: 'Text area', value: 'textArea' }]
const numberInputs = computed(() => [
  { label: whole.value ? 'Stepper (− and +)' : 'Number', value: '' },
  ...(whole.value ? [{ label: 'Number', value: 'number' }] : []),
  { label: 'Currency', value: 'currency' }, { label: 'Percent', value: 'percent' }
])
// A date and time's least and most are UTC, typed as the browser's date-and-time field gives them.
const rangeType = computed(() => ({ Date: 'date', DateTime: 'datetime-local', Time: 'time' } as Record<string, string>)[p.value.type] ?? 'text')
const rangeShown = (v: string | null | undefined) => (p.value.type === 'DateTime' && v ? v.replace(/Z$/, '').slice(0, 16) : v ?? '')
function setRange(key: 'minimum' | 'maximum', v: unknown) {
  const value = blank(v)
  p.value[key] = value && p.value.type === 'DateTime' && value.length === 16 ? `${value}:00` : value
}
const decimalsShown = computed(() => kind.value === 'Number' && !(whole.value && !p.value.form?.input))
</script>

<template>
  <div class="flex flex-col gap-4 p-4">
    <div v-if="kind === 'Array'" class="text-sm text-muted-foreground">Lists aren't on forms yet.</div>
    <template v-else>
      <!-- What forms (and the generated API) check. -->
      <h4 class="form-tab-title">Checks</h4>
      <div class="text-sm text-muted-foreground">Kept in the model, so the app's API can check them too. Required is set on Properties (Value).</div>
      <template v-if="shortText">
        <FormField v-slot="{ attrs }" label="Least length" :error="issue(`${path}.minLength`)">
          <InputGroup class="w-44">
            <InputGroupInput v-bind="attrs" type="number" min="0" :model-value="p.minLength ?? ''" placeholder="None" :disabled="!canEdit"
              @update:model-value="v => p.minLength = v == null || v === '' ? null : Number(v)" />
            <InputGroupAddon align="inline-end"><InputGroupText>chars</InputGroupText></InputGroupAddon>
          </InputGroup>
        </FormField>
        <FormField label="Must be" :error="issue(`${path}.check`)">
          <SelectMenu :model-value="p.check ?? ''" :items="checkItems" :disabled="!canEdit" aria-label="Must be" @update:model-value="v => setCheck(String(v ?? ''))" />
        </FormField>
        <template v-if="p.check === 'Pattern'">
          <FormField label="Pattern" description="A regular expression the whole value matches, such as [A-Z]{3}-\d{4}." :error="issue(`${path}.pattern`)" v-slot="{ attrs }">
            <Input v-bind="attrs" :model-value="p.pattern ?? ''" :disabled="!canEdit" class="font-mono" placeholder="[A-Z]{3}-\d{4}"
              @update:model-value="v => p.pattern = blank(v)" />
          </FormField>
          <FormField label="Message" description="What forms say when it doesn't match." :error="issue(`${path}.patternMessage`)" v-slot="{ attrs }">
            <Input v-bind="attrs" :model-value="p.patternMessage ?? ''" :disabled="!canEdit" placeholder="Doesn't match the pattern."
              @update:model-value="v => p.patternMessage = blank(v)" />
          </FormField>
        </template>
      </template>
      <div v-else-if="kind === 'Number' || kind === 'Date'" class="grid grid-cols-12 gap-2">
        <div class="col-span-6">
          <FormField :label="kind === 'Date' ? 'Earliest' : 'Least'" :error="issue(`${path}.minimum`)" v-slot="{ attrs }">
            <Input v-bind="attrs" :type="kind === 'Date' ? rangeType : 'text'" :inputmode="kind === 'Number' ? 'decimal' : undefined" :model-value="rangeShown(p.minimum)"
              placeholder="None" :disabled="!canEdit" :aria-label="kind === 'Date' ? 'Earliest' : 'Least'" @update:model-value="v => setRange('minimum', v)" />
          </FormField>
        </div>
        <div class="col-span-6">
          <FormField :label="kind === 'Date' ? 'Latest' : 'Most'" :error="issue(`${path}.maximum`)" v-slot="{ attrs }">
            <Input v-bind="attrs" :type="kind === 'Date' ? rangeType : 'text'" :inputmode="kind === 'Number' ? 'decimal' : undefined" :model-value="rangeShown(p.maximum)"
              placeholder="None" :disabled="!canEdit" :aria-label="kind === 'Date' ? 'Latest' : 'Most'" @update:model-value="v => setRange('maximum', v)" />
          </FormField>
        </div>
        <div v-if="p.type === 'DateTime'" class="col-span-12 text-sm text-muted-foreground">In UTC, as date and time values are kept.</div>
      </div>
      <div v-else-if="kind === 'File' || kind === 'Files'" class="text-sm text-muted-foreground">Its accepted files and largest size are on Properties.</div>
      <div v-else class="text-sm text-muted-foreground">Nothing more to check for {{ kind === 'Boolean' ? 'yes/no' : kind === 'LongText' ? 'long text' : 'an identifier' }}.</div>

      <!-- How forms show it. -->
      <h4 class="form-tab-title mt-2">On forms</h4>
      <div class="text-sm text-muted-foreground">Gears' forms for this model follow these. An input bound to it in your own form starts with them.</div>
      <FormField v-if="shortText" label="Input" :error="issue(`${path}.form.input`)">
        <SelectMenu :model-value="p.form?.input ?? ''" :items="textInputs" :disabled="!canEdit" aria-label="Input" @update:model-value="v => setForm('input', String(v ?? ''))" />
      </FormField>
      <FormField v-else-if="kind === 'Number'" label="Input" :error="issue(`${path}.form.input`)">
        <SelectMenu :model-value="p.form?.input ?? ''" :items="numberInputs" :disabled="!canEdit" aria-label="Input" @update:model-value="v => setForm('input', String(v ?? ''))" />
      </FormField>
      <FormField v-if="kind !== 'Boolean'" label="Placeholder" :error="issue(`${path}.form.placeholder`)" v-slot="{ attrs }">
        <Input v-bind="attrs" :model-value="p.form?.placeholder ?? ''" :disabled="!canEdit" placeholder="None" @update:model-value="v => setForm('placeholder', blank(v))" />
      </FormField>
      <FormField label="Help text" description="A line under the input." :error="issue(`${path}.form.help`)" v-slot="{ attrs }">
        <Input v-bind="attrs" :model-value="p.form?.help ?? ''" :disabled="!canEdit" placeholder="None" @update:model-value="v => setForm('help', blank(v))" />
      </FormField>
      <FormField v-if="shortText && !textArea" label="Mask" description="0 a digit, a a letter, * either; other characters are typed for you, as in (000) 000-0000."
        :error="issue(`${path}.form.mask`)" v-slot="{ attrs }">
        <Input v-bind="attrs" :model-value="p.form?.mask ?? ''" :disabled="!canEdit" class="font-mono" placeholder="None" @update:model-value="v => setForm('mask', blank(v))" />
      </FormField>
      <FormField v-if="decimalsShown" label="Decimals" :error="issue(`${path}.form.decimals`)"
        :description="p.type === 'Decimal' || p.type === 'Double' ? 'Empty: the scale (2 without one).' : undefined">
        <NumberInput :model-value="p.form?.decimals ?? null" :min="0" :max="10" placeholder="Default" :disabled="!canEdit" class="w-40"
          @update:model-value="v => setForm('decimals', v ?? null)" />
      </FormField>
      <template v-if="database">
        <Alert variant="info" v-if="database.readOnly"><Icon name="lock" /><AlertTitle>Read-only on forms</AlertTitle><AlertDescription>The connection is read-only, so forms show its values and never change them.</AlertDescription></Alert>
        <Alert variant="info" v-else-if="p.key != null && p.generated === 'Database'"><Icon name="lock" /><AlertTitle>Read-only on forms</AlertTitle><AlertDescription>The database makes this key when a record is added.</AlertDescription></Alert>
        <FormField v-else label="On forms" description="Whether forms can change it. A column the other application keeps up to date is best read-only.">
          <SelectMenu :model-value="p.form?.readOnly ? 'read' : 'write'" :disabled="!canEdit" aria-label="On forms"
            :items="[{ label: 'Read and write', value: 'write' }, { label: 'Read-only', value: 'read' }]"
            @update:model-value="v => setForm('readOnly', v === 'read')" />
        </FormField>
      </template>
      <label class="flex items-center gap-2"><Checkbox :model-value="p.form?.hidden === true" :disabled="!canEdit"
        @update:model-value="v => setForm('hidden', v === true)" /><span>Leave it off Gears' forms</span></label>
    </template>
  </div>
</template>

<style scoped>
/* Room for "chars" at the end, without the number arrows (as on the Models list). */
.form-tab-title { font-size: 0.75rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted-foreground); }
</style>
