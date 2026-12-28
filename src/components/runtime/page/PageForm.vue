<script setup lang="ts">
// A Form in the app (and on the Page Builder's canvas, its body the builder's surface): a card with
// its title, its inputs (on its grid or in its stack), and Submit and Reset in its footer (with
// what went wrong, if it didn't save). It opens in its mode: creating, at its inputs' defaults;
// editing or viewing, its Record item's record, shown again whenever the item reads it again. The
// runtime keeps its state and does the work (pageRuntime's forms).
import { computed, onMounted } from 'vue'
import { Badge, Button, Spinner } from '@ternarytech-io/gears-ui'
import type { PageComponent } from '../../../api'
import { containerLook, stackLook } from '../../pages/look'
import { slotsOf } from '../../pages/slots'
import { usePageRuntime } from './pageRuntime'
import { useDesign } from './design'
import PageGrid from './PageGrid.vue'
import PageStack from './PageStack.vue'

const props = defineProps<{ component: PageComponent; height: string }>()
const runtime = usePageRuntime()
const design = useDesign()
const prop = (key: string) => runtime.prop(props.component, key)
const look = computed(() => containerLook(prop))
const stack = computed(() => stackLook(prop))
const expands = computed(() => prop('height') !== 'fixed')
const slot = computed(() => slotsOf(runtime.types.get(props.component.type), prop)[0])
const list = computed(() => props.component.slots?.[slot.value?.name ?? 'body'] ?? [])
const state = computed(() => runtime.forms[props.component.id])

onMounted(() => void runtime.openForm(props.component))

const submitLabel = computed(() => String(prop('submitLabel') ?? '') || 'Submit')
const resetLabel = computed(() => String(prop('resetLabel') ?? ''))
const style = computed(() => [look.value.style, expands.value ? { minHeight: props.height } : { height: props.height }])
</script>

<template>
  <form :class="['page-card rt-form', { expands }]" :style="style" novalidate :aria-busy="state?.loading || state?.saving" @submit.prevent="runtime.call(component.name, 'submit')">
    <div v-if="prop('showHeader') !== false" class="page-card-header">
      <h3 class="page-card-title">{{ prop('title') }}</h3>
      <Badge v-if="state?.mode === 'view'" variant="secondary">View</Badge>
    </div>
    <div :class="['rt-form-body', { flat: prop('padding') === 'none', design: design?.editable }]">
      <template v-if="design?.editable && slot">
        <component :is="design.Stack" v-if="slot.layout === 'Stack'" :owner="component.id" :slot-name="slot.name" :list="list" :stack-style="stack.style" :row="stack.row" fill />
        <component :is="design.Grid" v-else :owner="component.id" :slot-name="slot.name" :list="list" fill />
      </template>
      <PageStack v-else-if="slot?.layout === 'Stack'" :list="list" :stack-style="stack.style" :row="stack.row" />
      <PageGrid v-else :list="list" />
    </div>
    <div v-if="state?.error && prop('showFooter') === false" class="rt-form-error text-sm text-destructive" role="alert">{{ state.error }}</div>
    <div v-if="prop('showFooter') !== false && state?.mode !== 'view'" class="page-card-footer">
      <span v-if="state?.error" class="mr-auto text-sm text-destructive" role="alert">{{ state.error }}</span>
      <Button v-if="resetLabel" type="button" variant="outline" :disabled="state?.saving" @click="runtime.call(component.name, 'reset')">{{ resetLabel }}</Button>
      <Button type="submit" :disabled="state?.loading || state?.saving"><Spinner v-if="state?.saving" />{{ submitLabel }}</Button>
    </div>
  </form>
</template>

<style scoped>
.rt-form { display: flex; flex-direction: column; }
.rt-form-body { flex: 1; min-height: 0; overflow: auto; padding: calc(var(--spacing) * 6) calc(var(--spacing) * 6); }
.rt-form-error { padding: 0 calc(var(--spacing) * 6) calc(var(--spacing) * 2); }
.rt-form-body.flat { padding: 0; }
.rt-form.expands .rt-form-body { overflow: visible; }
/* On the canvas, the builder's surface fills the body. */
.rt-form-body.design { display: flex; flex-direction: column; }
</style>
