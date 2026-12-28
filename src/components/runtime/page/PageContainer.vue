<script setup lang="ts">
// A container in the app, and on the Page Builder's canvas: Container, Collapsible, Stepped or
// Tabbed container. Its body is a grid or a stack (on the canvas, the builder's surface to drop
// into); it scrolls inside its height unless it expands to fit. A collapsible one's header folds it (expand and collapse events); a stepped one shows one
// step, with its steps above and Previous and Next below (stepChange). Footer buttons report
// footerButtonClick with their id. Its filters (each a model's) apply to the components inside it
// reading a Model item of that model, with those of the containers it's in.
import { computed, inject, provide } from 'vue'
import type { FooterButton, PageComponent } from '../../../api'
import { IconArrowLeft, IconArrowRight, IconChevronDown, IconChevronRight } from '@tabler/icons-vue'
import { Button } from '@ternarytech-io/gears-ui'
import { buttonColor, containerLook, stackLook } from '../../pages/look'
import PageButton from '../../pages/PageButton.vue'
import { slotsOf } from '../../pages/slots'
import { containerFiltersKey, containerFiltersOf } from '../../pages/pageData'
import StepIndicator from '../../pages/StepIndicator.vue'
import TabStrip from '../../pages/TabStrip.vue'
import { stepsOf } from '../../pages/slots'
import { usePageRuntime } from './pageRuntime'
import { useDesign } from './design'
import PageGrid from './PageGrid.vue'
import PageStack from './PageStack.vue'

const props = defineProps<{ component: PageComponent; height: string }>()
const runtime = usePageRuntime()
const design = useDesign()
const prop = (key: string) => runtime.prop(props.component, key)
const type = computed(() => props.component.type)

const outer = inject(containerFiltersKey, null)
provide(containerFiltersKey, computed(() => [
  ...(outer?.value ?? []), ...containerFiltersOf(prop('filters')).map(filter => ({ owner: props.component.name, filter }))
]))

const look = computed(() => containerLook(prop))
const stack = computed(() => stackLook(prop))
// Fit content (the default) grows with what's in it; Fixed keeps its place's height, scrolling inside.
const expands = computed(() => prop('height') !== 'fixed')

const collapsible = computed(() => type.value === 'collapsibleContainer')
const collapsed = computed(() => collapsible.value && runtime.collapsed(props.component))
const showHeader = computed(() => collapsible.value || (type.value === 'container' && prop('showHeader') !== false))
const buttons = computed(() => (prop('showFooter') === true && Array.isArray(prop('footerButtons')) ? prop('footerButtons') as unknown as FooterButton[] : []))

const stepped = computed(() => type.value === 'steppedContainer')
const tabbed = computed(() => type.value === 'tabbedContainer')
const steps = computed(() => (stepped.value ? runtime.steps(props.component) : []))
const tabs = computed(() => (tabbed.value ? stepsOf(prop, 'tabs') : []))
const vertical = computed(() => tabbed.value && prop('tabPosition') === 'left')
const current = computed(() => runtime.step(props.component))
// The slot shown: the current step's or tab's, or the only one.
const slot = computed(() => {
  const all = slotsOf(runtime.types.get(type.value), prop)
  const shown = stepped.value ? steps.value[current.value] : tabbed.value ? tabs.value[current.value] : undefined
  return shown ? all.find(s => s.name === shown.id) ?? all[0] : all[0]
})
const list = computed(() => (slot.value ? props.component.slots?.[slot.value.name] ?? [] : []))

const style = computed(() => [look.value.style, collapsed.value ? {} : expands.value ? { minHeight: props.height } : { height: props.height }])
</script>

<template>
  <section :class="['page-card rt-container', { expands, collapsed }]" :style="style">
    <div v-if="showHeader" class="page-card-header">
      <button v-if="collapsible" type="button" class="rt-toggle" data-design-live :aria-expanded="!collapsed" @click="runtime.call(component.name, 'toggleCollapse')">
        <IconChevronRight v-if="collapsed" class="size-4 shrink-0 text-muted-foreground" /><IconChevronDown v-else class="size-4 shrink-0 text-muted-foreground" />
        <span class="page-card-title">{{ prop('title') }}</span>
      </button>
      <h3 v-else class="page-card-title">{{ prop('title') }}</h3>
    </div>
    <StepIndicator v-if="stepped" :steps="steps" :current="current" :numbers="prop('showStepNumbers') !== false" :completed="prop('indicateCompleted') === true"
      clickable class="border-b" data-design-live @select="i => runtime.call(component.name, 'setStep', { step: steps[i]!.id })" />

    <div v-if="tabbed && !vertical" class="page-card-header tab-header" data-design-live>
      <TabStrip :tabs="tabs" :current="current" :vertical="false" :display="String(prop('tabDisplay') ?? 'both')"
        @select="i => runtime.call(component.name, 'setTab', { tab: tabs[i]!.id })" />
    </div>
    <div :class="['rt-container-main', { vertical }]">
      <TabStrip v-if="vertical" :tabs="tabs" :current="current" vertical :display="String(prop('tabDisplay') ?? 'both')" class="border-e" data-design-live
        @select="i => runtime.call(component.name, 'setTab', { tab: tabs[i]!.id })" />
      <div v-if="!collapsed && slot" :class="['rt-container-body', { flat: prop('padding') === 'none', design: design?.editable }]" :role="tabbed ? 'tabpanel' : undefined">
        <template v-if="design?.editable">
          <component :is="design.Stack" v-if="slot.layout === 'Stack'" :owner="component.id" :slot-name="slot.name" :list="list" :stack-style="stack.style" :row="stack.row" fill />
          <component :is="design.Grid" v-else :owner="component.id" :slot-name="slot.name" :list="list" fill />
        </template>
        <PageStack v-else-if="slot.layout === 'Stack'" :list="list" :stack-style="stack.style" :row="stack.row" />
        <PageGrid v-else :list="list" />
      </div>
    </div>

    <div v-if="stepped && prop('showFooter') !== false" class="page-card-footer justify-between!" data-design-live>
      <Button variant="outline" :disabled="current === 0" @click="runtime.call(component.name, 'previous')">
        <IconArrowLeft />{{ String(prop('previousLabel') ?? 'Previous') }}
      </Button>
      <Button :disabled="current >= steps.length - 1" @click="runtime.call(component.name, 'next')">
        {{ String(prop('nextLabel') ?? 'Next') }}<IconArrowRight />
      </Button>
    </div>
    <div v-else-if="buttons.length" class="page-card-footer">
      <PageButton v-for="b in buttons" :key="b.id" :label="b.label" v-bind="buttonColor(b.color, b.variant)"
        @click="runtime.fire(component, 'footerButtonClick', b.id)" />
    </div>
  </section>
</template>

<style scoped>
.rt-container { display: flex; flex-direction: column; }
.tab-header { padding: calc(var(--spacing) * 2) calc(var(--spacing) * 4) 0; min-height: 0; }
.rt-container-main { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.rt-container-main.vertical { flex-direction: row; }
.rt-container-main.vertical > .tab-strip { flex: 0 0 auto; max-width: 40%; }
.rt-container-body { flex: 1; min-height: 0; min-width: 0; overflow: auto; padding: calc(var(--spacing) * 6) calc(var(--spacing) * 6); }
.rt-container-body.flat { padding: 0; }
.rt-container.expands .rt-container-body { overflow: visible; }
/* On the canvas, the builder's surface fills the body. */
.rt-container-body.design { display: flex; flex-direction: column; }
.rt-toggle { display: flex; align-items: center; gap: calc(var(--spacing) * 2); width: 100%; margin: calc(-1 * calc(var(--spacing) * 1)) 0; padding: calc(var(--spacing) * 1) 0; border: 0; background: none; color: inherit; text-align: start; }
</style>
