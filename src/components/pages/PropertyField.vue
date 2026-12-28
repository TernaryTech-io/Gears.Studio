<script setup lang="ts">
// One property in the inspector, edited the way its kind needs (PropertyKind in ComponentCatalog.cs):
// text, Markdown, number, on/off, a choice (a switch of up to three, or a list), a size (a preset or
// a custom size in px or %), a color (the theme's or a custom one), an icon, or footer buttons.
import { computed, ref, watch } from 'vue'
import type { ContainerStep, FooterButton, JsonValue, PageComponent, PropertyDefinition, SelectOption, ValidationRule } from '../../api'
import { hasExpression } from './expressions'
import ExpressionInput from './ExpressionInput.vue'
// The code editor's own entry; Monaco loads the first time an editor is shown.
import { patterns, ruleKinds, ruleMessage } from './validation'
// The date picker itself (a plugin component, not in Gears UI's main entry).
import DateTimeInput from './DateTimeInput.vue'
import { usesHour12 } from './dateTimes'
import { newId } from './builder'
import { columnPresets, columnsOf, type ColumnWidth, type PageColumn } from './columns'
import { Button, DatePicker, Dropdown, Icon, IconPicker, Input, InputTags, SelectMenu, Switch, Textarea, TimeInput, Toggle, Tooltip, TooltipContent, TooltipTrigger } from '@ternarytech-io/gears-ui'
import { CodeEditor } from '@ternarytech-io/gears-ui/code-editor'
import NumberInput from '../NumberInput.vue'
import Segmented from '../Segmented.vue'

// `horizontal`: the property runs left to right (a row's Distribute, a column's Align), so its
// up and down icons turn to point left and right.
const props = defineProps<{
  definition: PropertyDefinition; value: JsonValue | undefined; disabled?: boolean; horizontal?: boolean
  /** The component it's on (null: the page), for what its expressions can read. */
  component?: PageComponent | null
}>()
const emit = defineEmits<{ change: [value: JsonValue | undefined] }>()
const d = computed(() => props.definition)
// A time (or a date and time) is typed the way its component shows it: its hours and seconds.
const hour12 = computed(() => usesHour12(props.component?.props?.hours))
// (A date and time is kept with seconds always, so only a time's own value says it has them.)
const withSeconds = computed(() => props.component?.props?.seconds === true || (d.value.kind === 'Time' && /:\d{2}:\d{2}$/.test(String(props.value ?? ''))))

// ---- Expressions: a bindable text takes {{ }} as it's typed; the other kinds switch to one (fx). ----
// (HTML too: its expressions are typed in its code.)
const textKind = computed(() => d.value.kind === 'Text' || d.value.kind === 'Markdown' || d.value.kind === 'Html')
const bound = computed(() => d.value.bindable && hasExpression(props.value))
const fx = ref(false)
const expressionMode = computed(() => d.value.bindable && !textKind.value && (bound.value || fx.value))
function toggleFx() {
  if (expressionMode.value) {
    fx.value = false
    if (bound.value) emit('change', undefined)
  } else fx.value = true
}
const text = computed(() => (typeof props.value === 'string' ? props.value : props.value == null ? '' : String(props.value)))
// A size's preset shows its size (Medium (400px)); a choice's hint is just its tooltip.
const options = computed(() => (d.value.options ?? []).map(o => ({ label: o.hint && d.value.kind === 'Size' ? `${o.label} (${o.hint})` : o.label, value: o.value })))
// A choice whose options all have icons is a row of icon buttons.
// Up to three short choices side by side; longer ones (Pages, Load more, As it scrolls) in a list.
const segmented = computed(() => d.value.kind === 'Choice' && (d.value.options?.length ?? 0) <= 3
  && (d.value.options ?? []).reduce((n, o) => n + o.label.length, 0) <= 20)
const iconChoice = computed(() => d.value.kind === 'Choice' && !!d.value.options?.length && d.value.options.every(o => o.icon))
const turned: Record<string, string> = { 'arrow-bar-to-up': 'arrow-bar-to-left', 'arrow-bar-to-down': 'arrow-bar-to-right' }
const iconOf = (icon: string | null | undefined) => (props.horizontal ? turned[icon ?? ''] : undefined) ?? icon ?? 'point'
const isOption = (value: JsonValue | undefined) => typeof value === 'string' && (d.value.options ?? []).some(o => o.value === value)

// ---- Size: a preset, or Custom with a number and a unit. ----
const CUSTOM = '__custom'
const custom = ref(false)
const amount = ref<number | null>(null)
const unit = ref('px')
watch(() => props.value, value => {
  custom.value = d.value.kind === 'Size' && !isOption(value)
  const match = typeof value === 'string' ? /^(\d+(?:\.\d+)?)(px|%)$/.exec(value) : null
  if (match) {
    amount.value = Number(match[1])
    unit.value = match[2]!
  }
}, { immediate: true })
const sizeItems = computed(() => [...options.value, ...(d.value.units?.length ? [{ label: 'Custom…', value: CUSTOM }] : [])])
function chooseSize(value: string | null | undefined) {
  if (value === CUSTOM) {
    custom.value = true
    amount.value ??= unit.value === '%' ? 50 : 400
    emitSize()
  } else if (value) emit('change', value)
}
function emitSize() {
  if (amount.value != null && amount.value > 0) emit('change', `${amount.value}${unit.value}`)
}

// ---- Color: one of the theme's, or a custom one. ----
const colorItems = computed(() => [...options.value, { label: 'Custom…', value: CUSTOM }])
const customColor = computed(() => d.value.kind === 'Color' && typeof props.value === 'string' && props.value.startsWith('#'))
function chooseColor(value: string | null | undefined) {
  if (value === CUSTOM) emit('change', customColor.value ? props.value : '#206bc4')
  else if (value) emit('change', value)
}

// ---- Footer buttons ----
const buttons = computed<FooterButton[]>(() => (Array.isArray(props.value) ? props.value as unknown as FooterButton[] : []))
function setButtons(next: FooterButton[]) {
  emit('change', next as unknown as JsonValue)
}
function changeButton(index: number, change: Partial<FooterButton>) {
  setButtons(buttons.value.map((b, i) => (i === index ? { ...b, ...change } : b)))
}
// ---- A select's options ----
const optionList = computed<SelectOption[]>(() => (Array.isArray(props.value) ? props.value as unknown as SelectOption[] : []))
const setOptions = (next: SelectOption[]) => emit('change', next as unknown as JsonValue)
const changeOption = (index: number, change: Partial<SelectOption>) => setOptions(optionList.value.map((o, i) => (i === index ? { ...o, ...change } : o)))
function addOption() {
  const taken = new Set(optionList.value.map(o => o.value))
  let n = optionList.value.length + 1
  while (taken.has(`option${n}`)) n++
  setOptions([...optionList.value, { value: `option${n}`, label: `Option ${n}` }])
}
function moveOption(index: number, by: number) {
  const next = [...optionList.value]
  const [option] = next.splice(index, 1)
  next.splice(index + by, 0, option!)
  setOptions(next)
}

// ---- Validation rules ----
const rules = computed<ValidationRule[]>(() => (Array.isArray(props.value) ? props.value as unknown as ValidationRule[] : []))
const setRules = (next: ValidationRule[]) => emit('change', next as unknown as JsonValue)
const changeRule = (index: number, change: Partial<ValidationRule>) => setRules(rules.value.map((r, i) => (i === index ? { ...r, ...change } : r)))
// The rules that can still be added (each but Pattern once).
const ruleItems = computed(() => [ruleKinds
  .filter(k => !k.once || !rules.value.some(r => r.rule === k.rule))
  .map(k => ({
    label: k.label,
    onSelect: () => setRules([...rules.value, {
      id: newId(), rule: k.rule,
      ...(k.rule === 'minLength' ? { length: 1 } : k.rule === 'maxLength' ? { length: 100 } : k.rule === 'pattern' ? { pattern: 'email' as const } : {})
    }])
  }))])
const patternItems = [...Object.entries(patterns).map(([value, p]) => ({ label: p.label, value })), { label: 'Custom (regular expression)', value: 'custom' }]
const ruleLabel = (rule: ValidationRule) => ruleKinds.find(k => k.rule === rule.rule)?.label ?? rule.rule

// ---- Steps ----
const steps = computed<ContainerStep[]>(() => (Array.isArray(props.value) ? props.value as unknown as ContainerStep[] : []))
const setSteps = (next: ContainerStep[]) => emit('change', next as unknown as JsonValue)
// A Columns component's columns: each one's width on a desktop, a tablet (the desktop's unless set)
// and a phone (full unless set), and ready-made sets.
const columnList = computed(() => columnsOf(props.value))
const setColumns = (next: PageColumn[]) => emit('change', next.map(c => ({
  id: c.id, span: c.span, ...(c.tablet != null ? { tablet: c.tablet } : {}), ...(c.phone != null ? { phone: c.phone } : {})
})) as unknown as JsonValue)
const widthItems = [
  ...Array.from({ length: 12 }, (_, i) => ({ label: `${i + 1}/12`, value: String(i + 1) })),
  { label: 'Its content', value: 'auto' }, { label: 'The rest', value: 'fill' }
]
const asWidth = (v: string | number | null | undefined): ColumnWidth | null =>
  v === 'auto' || v === 'fill' ? v : v === '' || v == null ? null : Math.max(1, Math.min(12, Number(v) || 12))
function changeColumn(index: number, key: 'span' | 'tablet' | 'phone', v: string | number | null | undefined) {
  setColumns(columnList.value.map((c, i) => (i === index ? { ...c, [key]: key === 'span' ? asWidth(v) ?? 12 : asWidth(v) } : c)))
}
// A ready-made set keeps the columns there are (and what's in them), adding or dropping columns at the end.
function applyPreset(label: string | number | null | undefined) {
  const preset = columnPresets.find(p => p.label === label)
  if (!preset) return
  setColumns(preset.spans.map((span, i) => ({ id: columnList.value[i]?.id ?? newId(), span })))
}
const presetItems = columnPresets.map(p => ({ label: p.label, value: p.label }))

function moveStep(index: number, by: number) {
  const next = [...steps.value]
  const [step] = next.splice(index, 1)
  next.splice(index + by, 0, step!)
  setSteps(next)
}

const buttonVariants = [{ label: 'Solid', value: 'solid' }, { label: 'Outline', value: 'outline' }, { label: 'Ghost', value: 'ghost' }]
const buttonColors = [
  { label: 'Accent', value: 'primary' }, { label: 'Secondary', value: 'secondary' }, { label: 'Success', value: 'success' },
  { label: 'Warning', value: 'warning' }, { label: 'Danger', value: 'danger' }, { label: 'Info', value: 'info' }
]
</script>

<template>
  <div :class="['property-field', { stacked: expressionMode || bound || ['Markdown', 'Buttons', 'Steps', 'ColumnSpans', 'Rules', 'Options', 'TreeOptions', 'DateTime', 'Html', 'Css'].includes(d.kind) || (d.kind === 'Choice' && !iconChoice && (d.options?.length ?? 0) > 3) }]">
    <div class="flex items-center">
      <label class="property-label" :title="d.help ?? undefined">
        {{ d.label }}
        <Tooltip v-if="d.help"><TooltipTrigger as-child><Icon name="info-circle" class="text-muted-foreground size-4" /></TooltipTrigger><TooltipContent>{{ d.help }}</TooltipContent></Tooltip>
      </label>
      <Toggle v-if="d.bindable && !textKind" size="sm" :model-value="expressionMode" class="ms-auto fx-toggle" :disabled="disabled"
        :title="expressionMode ? 'Back to a value' : 'Use an expression ({{ }})'" :aria-label="`${d.label}: ${expressionMode ? 'use a value' : 'use an expression'}`"
        @update:model-value="toggleFx"><Icon name="math-function" /></Toggle>
      <Dropdown v-if="d.kind === 'Rules'" align="end" :items="ruleItems" class="ms-auto">
        <Button variant="ghost" size="icon-sm" aria-label="Add a rule" :disabled="disabled || !ruleItems[0]!.length || rules.length >= 10"><Icon name="plus" /></Button>
      </Dropdown>
    </div>

    <div class="property-control">
      <ExpressionInput v-if="expressionMode" :model-value="bound ? text : ''" whole :kind="d.kind" :from="component ?? null" placeholder="{{ … }}"
        :disabled="disabled" :aria-label="d.label" @update:model-value="v => emit('change', v.trim() ? v : undefined)" />

      <CodeEditor v-else-if="d.kind === 'Html' || d.kind === 'Css'" :model-value="text" :language="d.kind === 'Html' ? 'html' : 'css'" :read-only="disabled"
        :line-numbers="false" :label="d.label" class="property-code" @update:model-value="(v: string) => emit('change', v)" />

      <ExpressionInput v-else-if="d.bindable && textKind" :model-value="text" :multiline="d.kind === 'Markdown'" :kind="d.kind" :from="component ?? null"
        :disabled="disabled" :aria-label="d.label" @update:model-value="v => emit('change', v)" />

      <Input v-else-if="d.kind === 'Text'" :model-value="text" :disabled="disabled" :aria-label="d.label"
        @update:model-value="v => emit('change', String(v ?? ''))" class="h-8" />

      <Textarea v-else-if="d.kind === 'Markdown'" :model-value="text" :rows="3" :disabled="disabled" :aria-label="d.label" class="min-h-16 font-mono text-sm"
        @update:model-value="v => emit('change', String(v ?? ''))" />

      <div v-else-if="d.kind === 'Number'" class="flex items-center gap-2">
        <NumberInput :model-value="typeof value === 'number' ? value : null" :min="d.min ?? undefined" :max="d.max ?? undefined"
          :disabled="disabled" :aria-label="d.label" @update:model-value="v => emit('change', v ?? undefined)" />
        <span v-if="d.unit" class="text-sm text-muted-foreground">{{ d.unit }}</span>
      </div>

      <Switch v-else-if="d.kind === 'Boolean'" :model-value="value === true" :disabled="disabled" :aria-label="d.label"
        @update:model-value="v => emit('change', v)" />

      <Segmented v-else-if="iconChoice" :model-value="text" :items="d.options!.map(o => ({ label: o.label, value: o.value, icon: iconOf(o.icon) }))" icon-only
        :disabled="disabled" :aria-label="d.label" @update:model-value="v => emit('change', v)" />

      <Segmented v-else-if="segmented" :model-value="text" :items="options"
        :class="{ 'pointer-events-none opacity-50': disabled }" @update:model-value="v => emit('change', v)" />
      <SelectMenu v-else-if="d.kind === 'Choice'" :model-value="text" :items="options" :disabled="disabled" :aria-label="d.label"
        @update:model-value="v => v && emit('change', v)" size="sm" />

      <div v-else-if="d.kind === 'Size'" class="flex flex-col gap-1">
        <SelectMenu :model-value="custom ? CUSTOM : text" :items="sizeItems" :disabled="disabled" :aria-label="d.label" @update:model-value="chooseSize" size="sm" />
        <div v-if="custom" class="flex gap-1">
          <NumberInput v-model="amount" :min="unit === '%' ? 1 : d.min ?? 0" :max="unit === '%' ? 100 : d.max ?? undefined" :disabled="disabled"
            :aria-label="`${d.label}, custom`" @update:model-value="emitSize" />
          <SelectMenu v-model="unit" :items="d.units ?? ['px']" style="width: 5rem" :disabled="disabled" aria-label="Unit" @update:model-value="emitSize" size="sm" />
        </div>
      </div>

      <div v-else-if="d.kind === 'Color'" class="flex gap-1 items-center">
        <SelectMenu :model-value="customColor ? CUSTOM : text" :items="colorItems" :disabled="disabled" :aria-label="d.label" class="flex-1"
          @update:model-value="chooseColor" size="sm" />
        <input v-if="customColor" type="color" class="h-8 w-10 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5 disabled:opacity-50" :value="text" :disabled="disabled"
          :aria-label="`${d.label}, custom`" @input="e => emit('change', (e.target as HTMLInputElement).value)">
      </div>

      <IconPicker v-else-if="d.kind === 'Icon'" :model-value="text || null" placeholder="None" :disabled="disabled"
        :aria-label="d.label" @update:model-value="v => emit('change', v ?? '')" />

      <div v-else-if="d.kind === 'Date'" class="flex gap-1">
        <DatePicker :model-value="text || null" placeholder="None" format="iso" :disabled="disabled" class="flex-1" :aria-label="d.label"
          @update:model-value="(v: string | string[] | null | undefined) => emit('change', (Array.isArray(v) ? v[0] : v) || undefined)" />
        <Button v-if="text" variant="ghost" size="icon-sm" :aria-label="`Clear ${d.label}`" :disabled="disabled" @click="emit('change', undefined)"><Icon name="x" /></Button>
      </div>
      <div v-else-if="d.kind === 'Time'" class="flex gap-1">
        <TimeInput :model-value="text || null" :hour-cycle="hour12 ? 12 : 24" :seconds="withSeconds" :step="30" :disabled="disabled"
          class="flex-1" :aria-label="d.label" @update:model-value="(v: string | null | undefined) => emit('change', v || undefined)" />
        <Button v-if="text" variant="ghost" size="icon-sm" :aria-label="`Clear ${d.label}`" :disabled="disabled" @click="emit('change', undefined)"><Icon name="x" /></Button>
      </div>
      <div v-else-if="d.kind === 'DateTime'" class="flex flex-col gap-1">
        <div class="flex gap-1">
          <DateTimeInput :model-value="text || null" :hour12="hour12" :seconds="withSeconds" :step="30" format="iso" placeholder="None"
            :disabled="disabled" class="flex-1" :label="d.label" @update:model-value="(v: string | null | undefined) => emit('change', v || undefined)" />
          <Button v-if="text" variant="ghost" size="icon-sm" :aria-label="`Clear ${d.label}`" :disabled="disabled" @click="emit('change', undefined)"><Icon name="x" /></Button>
        </div>
        <span v-if="text" class="text-sm text-muted-foreground font-mono">{{ text }}</span>
      </div>
      <DatePicker v-else-if="d.kind === 'Dates'" :model-value="Array.isArray(value) ? value.map(String) : []" mode="multiple" placeholder="None"
        format="iso" :disabled="disabled" :aria-label="d.label" @update:model-value="(v: string | string[] | null | undefined) => emit('change', Array.isArray(v) ? v : v ? [v] : [])" />

      <InputTags v-else-if="d.kind === 'Tags'" :model-value="Array.isArray(value) ? value.map(String) : []" placeholder="Add a tag…" :disabled="disabled"
        :aria-label="d.label" @update:model-value="(v: string[]) => emit('change', v)" />

      <div v-else-if="d.kind === 'Options' || d.kind === 'TreeOptions'" class="flex flex-col gap-1">
        <div class="flex gap-1 text-sm text-muted-foreground option-head"><span class="flex-1">Value</span><span class="flex-1">Label</span></div>
        <div v-for="(option, index) in optionList" :key="index" :class="['flex flex-col gap-1', { 'option-block': d.optionIcons || d.kind === 'TreeOptions' }]">
          <div class="flex items-center gap-1">
            <Input :model-value="option.value" class="flex-1 font-mono h-8" :disabled="disabled" :aria-label="`Option ${index + 1} value`"
              @update:model-value="v => changeOption(index, { value: String(v ?? '') })" :aria-invalid="(!option.value || optionList.some((o, i) => i !== index && o.value === option.value)) || undefined" />
            <Input :model-value="option.label" class="flex-1 h-8" :disabled="disabled" :aria-label="`Option ${index + 1} label`"
              @update:model-value="v => changeOption(index, { label: String(v ?? '') })" />
            <Button variant="ghost" size="icon-sm" aria-label="Move up" :disabled="disabled || index === 0" @click="moveOption(index, -1)"><Icon name="arrow-up" /></Button>
            <Button variant="ghost" size="icon-sm" aria-label="Remove the option" :disabled="disabled"
              @click="setOptions(optionList.filter((_, i) => i !== index))"><Icon name="trash" /></Button>
          </div>
          <!-- A segment control's icon; a checkbox tree's parent. -->
          <IconPicker v-if="d.optionIcons" :model-value="option.icon || null" placeholder="No icon" :disabled="disabled"
            :aria-label="`Option ${index + 1} icon`" @update:model-value="v => changeOption(index, { icon: v || null })" />
          <div v-if="d.kind === 'TreeOptions'" class="flex items-center gap-2">
            <span class="text-sm text-muted-foreground whitespace-nowrap">Under</span>
            <SelectMenu :model-value="option.parent ?? ''" :disabled="disabled" :aria-label="`Option ${index + 1} parent`"
              :items="[{ label: 'The top', value: '' }, ...optionList.filter((o, i) => i !== index && o.value).map(o => ({ label: o.label || o.value, value: o.value }))]"
              @update:model-value="v => changeOption(index, { parent: v ? String(v) : null })" size="sm" />
          </div>
        </div>
        <Button variant="outline" size="sm" :disabled="disabled || optionList.length >= 500" @click="addOption"><Icon name="plus" />Add an option</Button>
      </div>

      <div v-else-if="d.kind === 'Rules'" class="flex flex-col gap-2">
        <div v-for="(rule, index) in rules" :key="rule.id" class="rule">
          <div class="flex items-center gap-1">
            <span class="font-medium text-sm flex-1">{{ ruleLabel(rule) }}</span>
            <Button variant="ghost" size="icon-sm" :aria-label="`Remove ${ruleLabel(rule)}`" :disabled="disabled"
              @click="setRules(rules.filter((_, i) => i !== index))"><Icon name="trash" /></Button>
          </div>
          <div v-if="rule.rule === 'minLength' || rule.rule === 'maxLength'" class="flex items-center gap-2">
            <NumberInput :model-value="rule.length ?? 0" :min="0" :max="100000" :disabled="disabled" :aria-label="`${ruleLabel(rule)}, characters`"
              @update:model-value="v => changeRule(index, { length: v ?? 0 })" />
            <span class="text-sm text-muted-foreground">characters</span>
          </div>
          <template v-if="rule.rule === 'pattern'">
            <SelectMenu :model-value="rule.pattern ?? 'email'" :items="patternItems" :disabled="disabled" aria-label="Pattern"
              @update:model-value="v => v && changeRule(index, { pattern: v as ValidationRule['pattern'] })" size="sm" />
            <Input v-if="rule.pattern === 'custom'" :model-value="rule.regex ?? ''" class="font-mono h-8" placeholder="^[A-Z]{2}\d{4}$"
              :disabled="disabled" aria-label="Regular expression" @update:model-value="v => changeRule(index, { regex: String(v ?? '') })" />
          </template>
          <Input :model-value="rule.message ?? ''" :placeholder="ruleMessage({ ...rule, message: null })" :disabled="disabled" aria-label="Message"
            @update:model-value="v => changeRule(index, { message: String(v ?? '') || null })" class="h-8" />
        </div>
        <p v-if="!rules.length" class="text-sm text-muted-foreground">No rules: anything can be typed.</p>
      </div>

      <div v-else-if="d.kind === 'Steps'" class="flex flex-col gap-1">
        <div v-for="(step, index) in steps" :key="step.id" class="flex items-center gap-1">
          <span class="step-number">{{ index + 1 }}</span>
          <Input :model-value="step.label" :disabled="disabled" :aria-label="`Step ${index + 1} label`" class="flex-1 h-8"
            @update:model-value="v => setSteps(steps.map((s, i) => (i === index ? { ...s, label: String(v ?? '') } : s)))" />
          <Button variant="ghost" size="icon-sm" aria-label="Move up" :disabled="disabled || index === 0" @click="moveStep(index, -1)"><Icon name="arrow-up" /></Button>
          <Button variant="ghost" size="icon-sm" aria-label="Move down" :disabled="disabled || index === steps.length - 1" @click="moveStep(index, 1)"><Icon name="arrow-down" /></Button>
          <Button variant="ghost" size="icon-sm" aria-label="Remove the step" :disabled="disabled || steps.length <= 1"
            @click="setSteps(steps.filter((_, i) => i !== index))"><Icon name="trash" /></Button>
        </div>
        <Button variant="outline" size="sm" :disabled="disabled || steps.length >= 12"
          @click="setSteps([...steps, { id: newId(), label: `Step ${steps.length + 1}` }])"><Icon name="plus" />Add a step</Button>
      </div>

      <div v-else-if="d.kind === 'ColumnSpans'" class="flex flex-col gap-1">
        <SelectMenu :model-value="null" :items="presetItems" placeholder="A ready-made set…" :disabled="disabled" aria-label="A ready-made set of columns"
          @update:model-value="applyPreset" size="sm" />
        <div class="column-spans text-sm text-muted-foreground"><span /><span>Desktop</span><span>Tablet</span><span>Phone</span><span /></div>
        <div v-for="(c, index) in columnList" :key="c.id" class="column-spans">
          <span class="step-number">{{ index + 1 }}</span>
          <SelectMenu :model-value="String(c.span)" :items="widthItems" :disabled="disabled" :aria-label="`Column ${index + 1} on a desktop`"
            @update:model-value="v => changeColumn(index, 'span', v)" size="sm" />
          <SelectMenu :model-value="c.tablet == null ? '' : String(c.tablet)" :items="[{ label: 'As desktop', value: '' }, ...widthItems]" :disabled="disabled"
            :aria-label="`Column ${index + 1} on a tablet`" @update:model-value="v => changeColumn(index, 'tablet', v)" size="sm" />
          <SelectMenu :model-value="c.phone == null ? '' : String(c.phone)" :items="[{ label: 'Full width', value: '' }, ...widthItems]" :disabled="disabled"
            :aria-label="`Column ${index + 1} on a phone`" @update:model-value="v => changeColumn(index, 'phone', v)" size="sm" />
          <Button variant="ghost" size="icon-sm" aria-label="Remove the column" :disabled="disabled || columnList.length <= 1"
            @click="setColumns(columnList.filter((_, i) => i !== index))"><Icon name="trash" /></Button>
        </div>
        <Button variant="outline" size="sm" :disabled="disabled || columnList.length >= 12"
          @click="setColumns([...columnList, { id: newId(), span: 'fill' }])"><Icon name="plus" />Add a column</Button>
      </div>

      <div v-else-if="d.kind === 'Buttons'" class="flex flex-col gap-2">
        <div v-for="(button, index) in buttons" :key="button.id" class="footer-button">
          <div class="flex gap-1">
            <Input :model-value="button.label" placeholder="Label" :disabled="disabled" aria-label="Button label" class="flex-1 h-8"
              @update:model-value="v => changeButton(index, { label: String(v ?? '') })" />
            <Button variant="ghost" size="icon-sm" aria-label="Remove the button" :disabled="disabled"
              @click="setButtons(buttons.filter((_, i) => i !== index))"><Icon name="trash" /></Button>
          </div>
          <div class="flex gap-1">
            <SelectMenu :model-value="button.variant" :items="buttonVariants" :disabled="disabled" aria-label="Button style"
              @update:model-value="v => v && changeButton(index, { variant: v as FooterButton['variant'] })" size="sm" />
            <SelectMenu :model-value="button.color" :items="buttonColors" :disabled="disabled" aria-label="Button color"
              @update:model-value="v => v && changeButton(index, { color: v })" size="sm" />
          </div>
          <div class="text-sm text-muted-foreground">Its click: <code>footerButtonClick</code>, button <code>{{ button.id }}</code></div>
        </div>
        <Button variant="outline" size="sm" :disabled="disabled || buttons.length >= 6"
          @click="setButtons([...buttons, { id: newId(), label: buttons.length ? 'Cancel' : 'Save', variant: buttons.length ? 'outline' : 'solid', color: buttons.length ? 'secondary' : 'primary' }])"><Icon name="plus" />Add a button</Button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.property-field { display: grid; grid-template-columns: 8.75rem minmax(0, 1fr); align-items: center; gap: 0.5rem; }
.property-field.stacked { grid-template-columns: minmax(0, 1fr); gap: 0.25rem; }
.property-label { display: inline-flex; align-items: center; gap: 0.25rem; font-size: 0.8125rem; color: var(--muted-foreground); margin: 0; }
.footer-button { display: flex; flex-direction: column; gap: 0.25rem; padding: 0.5rem; border: 1px solid var(--border); border-radius: var(--radius); }
.footer-button > .flex > * { min-width: 0; }
.property-code { height: 14rem; }
.fx-toggle { width: 1.5rem; height: 1.5rem; padding: 0; }
.rule { display: flex; flex-direction: column; gap: 0.35rem; padding: 0.5rem; border: 1px solid var(--border); border-radius: var(--radius); }
.option-head { padding-inline: 0.25rem 4.5rem; }
.option-block { padding: 0.375rem; border: 1px solid var(--border); border-radius: var(--radius); }
.column-spans { display: grid; grid-template-columns: 1.25rem repeat(3, minmax(0, 1fr)) 2rem; align-items: center; gap: 0.25rem; }
.step-number { width: 1.25rem; flex-shrink: 0; text-align: center; font-size: 0.75rem; color: var(--muted-foreground); }
.property-control :deep([data-slot=toggle-group]) { display: flex; width: 100%; flex-wrap: nowrap; }
/* Switch buttons' text a size down, so it has room inside the button. */
.property-control :deep([data-slot=toggle-group-item]) { flex: 1 1 0; justify-content: center; padding-inline: 0.25rem; white-space: nowrap; font-size: var(--text-xs); min-width: 0; }
</style>
