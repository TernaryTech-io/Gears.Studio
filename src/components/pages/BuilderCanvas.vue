<script setup lang="ts">
// The Page Builder's canvas: the page's 12-column grid at its max width, its split panels beside
// it, and the side or modal panel that's selected (or holds the selection) open over it, as the
// app will show them. Clicking an empty spot selects the page; the zoom scales it all but the
// open panel. Components are the app's own (runtime/page), drawn under a design host
// (designHost.ts), with the builder's surfaces where they hold others (design.ts).
import { computed, provide, ref } from 'vue'
import type { PageComponent } from '../../api'
import type { FullTheme } from '../../appTheme'
import { PAGE, cssSize, useBuilder } from './builder'
import { buttonColor, toastLook, toastPlace } from './look'
import PageButton from './PageButton.vue'
import './look.css'
import GridSurface from './GridSurface.vue'
import StackSurface from './StackSurface.vue'
import { createDesignHost } from './designHost'
import { usePageData } from './pageData'
import { pageRuntimeKey } from '../runtime/page/pageRuntime'
import { designKey } from '../runtime/page/design'
import { Button, Icon, ThemeScope } from '@ternarytech-io/gears-ui'

// Drawn in the Application's theme (its accent, font, corner radius and density), as the app shows it.
const props = defineProps<{ theme: FullTheme }>()
const builder = useBuilder()
const page = builder.page
const column = { flexDirection: 'column' }

provide(pageRuntimeKey, createDesignHost(builder, usePageData()?.projectId ?? ''))
provide(designKey, {
  editable: true, Grid: GridSurface, Stack: StackSurface,
  rows: (id, items) => {
    if (items.length) builder.rowPreviews[id] = items
    else delete builder.rowPreviews[id]
  }
})

const sizeOf = (component: PageComponent | null, key: string) =>
  cssSize(builder.typeOf(component).properties.find(p => p.key === key), builder.prop(component, key))

// The app's page is capped at 80rem (padding in) unless the theme's width is fluid: so is the sheet.
const maxWidth = computed(() => sizeOf(null, 'maxWidth') ?? (props.theme.container === 'fluid' ? '100%' : '80rem'))
// The device the page is shown on: its width decides the Columns' (a container query on the
// sheet, as on the app's page). A desktop is at least 1200 px, or the app's capped width, as in a
// wide window (the canvas scrolls, or zoom out), unless the page is narrower; a tablet 834 px; a
// phone 390 px. The density can be previewed too.
// With split panels, the desktop's width is the row's: the panels take their share of it and the
// page the rest, as in the app.
const desktop = computed(() => builder.device.value !== 'phone' && builder.device.value !== 'tablet')
const sheetStyle = computed(() => builder.device.value === 'phone' ? { width: '390px', maxWidth: '390px' }
  : builder.device.value === 'tablet' ? { width: '834px', maxWidth: '834px' }
  : splits.value.length ? { maxWidth: maxWidth.value }
  : { maxWidth: maxWidth.value, minWidth: maxWidth.value === '100%' ? '1200px' : maxWidth.value })
const rowStyle = computed(() => (desktop.value && splits.value.length ? { minWidth: '1200px' } : {}))
const canvasTheme = computed(() => ({ ...props.theme, density: builder.previewDensity.value ?? props.theme.density }))
const pagePadding = computed(() => builder.prop(null, 'padding') !== 'none')
const title = computed(() => String(builder.shown(null, 'title') ?? ''))

// Split panels: hidden ones show only while they're selected or hold the selection.
const splits = computed(() => (page.value.frames ?? []).filter(f => f.type === 'splitPanel'
  && (builder.shown(f, 'hidden') !== true || builder.selectionIn(f))))
const split = (side: string) => splits.value.find(f => String(builder.prop(f, 'position')) === side) ?? null

const panel = builder.openPanel
// Dragging the open panel's edge sets its width (a modal's Size, a side panel's Width) in px.
const dragWidth = ref<number | null>(null)
const frame = ref<HTMLElement>()
function startResize(event: PointerEvent) {
  const open = panel.value
  if (!open || !frame.value || !builder.canEdit.value) return
  event.preventDefault()
  const start = event.clientX
  const width = frame.value.getBoundingClientRect().width
  // A modal is centred, so it grows on both sides; a side panel from the edge it's against.
  const sign = open.type === 'modalPanel' ? 2 : builder.prop(open, 'position') === 'left' ? 1 : -1
  const move = (e: PointerEvent) => { dragWidth.value = Math.max(200, Math.min(2000, Math.round(width + (e.clientX - start) * sign))) }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    if (dragWidth.value !== null) builder.setProp(open.id, open.type === 'modalPanel' ? 'size' : 'width', `${dragWidth.value}px`)
    dragWidth.value = null
    // The release isn't a click: outside the panel, that would close it.
    const swallow = (e: MouseEvent) => { e.stopPropagation(); e.preventDefault() }
    window.addEventListener('click', swallow, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}
const panelStyle = computed(() => {
  const open = panel.value
  if (!open) return {}
  if (dragWidth.value !== null) return { width: `min(${dragWidth.value}px, 100%)` }
  if (open.type === 'sidePanel') return { width: `min(${sizeOf(open, 'width') ?? '400px'}, 100%)` }
  return builder.prop(open, 'size') === 'full' ? { width: '100%', height: '100%' } : { width: `min(${sizeOf(open, 'size') ?? '540px'}, calc(100% - 2rem))` }
})
const footerButtons = computed(() => {
  const value = panel.value ? builder.prop(panel.value, 'footerButtons') : null
  return Array.isArray(value) ? value as { id: string; label: string; variant: string; color: string }[] : []
})
// A Toast, while it's selected: shown where the page's notifications go, as the app shows it.
const selectedToast = computed(() => (page.value.frames ?? []).find(f => f.type === 'toast' && builder.selected.value === f.id) ?? null)
const toastPreview = computed(() => {
  const t = selectedToast.value
  if (!t) return null
  const title = String(builder.shown(t, 'title') ?? ''), message = String(builder.shown(t, 'message') ?? '')
  const look = toastLook(builder.prop(t, 'look'), builder.prop(t, 'icon'), builder.prop(t, 'color'))
  const iconClass = look.accent ? 'accent-icon' : ({ success: 'text-success', warning: 'text-warning', error: 'text-destructive' } as Record<string, string>)[look.color] ?? 'text-muted-foreground'
  return { ...look, iconClass, title: title || message || t.name, message: title ? message : '', place: toastPlace(builder.prop(null, 'toastPosition')) }
})
</script>

<template>
  <ThemeScope :theme="canvasTheme" class="canvas-viewport" data-canvas @click="builder.select(null)">
    <div class="canvas-scroll">
      <div class="canvas-zoom" :style="{ transform: `scale(${builder.zoom.value})`, width: `${100 / builder.zoom.value}%` }">
        <div class="canvas-row" :style="rowStyle">
          <template v-for="side in ['left', 'right']" :key="side">
            <section v-if="split(side)" :class="['split-panel page-card', side, { selected: builder.selected.value === split(side)!.id, hidden: builder.shown(split(side), 'hidden') === true }]"
              :style="{ width: sizeOf(split(side), 'width') ?? '50%', order: side === 'left' ? 0 : 2 }" :data-component-id="split(side)!.id"
              @click.stop="builder.select(split(side)!.id)">
              <span class="frame-name"><Icon name="layout-columns" class="size-4" />{{ split(side)!.name }}</span>
              <div :class="['split-body', { 'no-padding': builder.prop(split(side), 'padding') === 'none' }]">
                <StackSurface :owner="split(side)!.id" :list="split(side)!.slots?.body ?? []" :stack-style="column" fill />
              </div>
            </section>
          </template>
          <section :class="['page-sheet', { flush: !pagePadding }]" :style="sheetStyle" data-full-bleed @click.stop="builder.select(null)">
            <h1 v-if="title" class="mb-6 font-heading text-2xl font-semibold tracking-tight">{{ title }}</h1>
            <StackSurface :owner="PAGE" :list="page.components ?? []" :stack-style="column" fill />
          </section>
        </div>
      </div>
    </div>

    <!-- The open side or modal panel, over the canvas. -->
    <div v-if="panel" :class="['panel-layer', panel.type, `at-${builder.prop(panel, 'position')}`]" @click.stop="builder.select(null)">
      <div v-if="builder.prop(panel, 'showOverlay') !== false" class="panel-overlay" />
      <section ref="frame" :class="['panel-frame page-card', { selected: builder.selected.value === panel.id }]" :style="panelStyle" :data-component-id="panel.id"
        @click.stop="builder.select(panel.id)">
        <div v-if="builder.canEdit.value && builder.prop(panel, 'size') !== 'full'"
          :class="['panel-resize', panel.type === 'sidePanel' && builder.prop(panel, 'position') !== 'left' ? 'start' : 'end']"
          title="Drag to resize" aria-hidden="true" @pointerdown.stop="startResize" @click.stop />
        <span v-if="dragWidth !== null" class="panel-width">{{ dragWidth }} px</span>
        <div v-if="builder.prop(panel, 'showHeader') !== false" class="page-card-header">
          <h3 class="page-card-title">{{ builder.shown(panel, 'title') }}</h3>
          <div class="flex items-center gap-2">
            <span class="frame-tag"><Icon :name="panel.type === 'sidePanel' ? 'layout-sidebar-right' : 'app-window'" class="size-4" />{{ panel.name }}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Close the panel" @click.stop="builder.select(null)"><Icon name="x" /></Button>
          </div>
        </div>
        <div :class="['panel-body', { 'no-padding': builder.prop(panel, 'padding') === 'none' }]">
          <StackSurface :owner="panel.id" :list="panel.slots?.body ?? []" />
        </div>
        <!-- As the app's: a footer only with buttons. -->
        <div v-if="builder.prop(panel, 'showFooter') !== false && footerButtons.length" class="page-card-footer">
          <PageButton v-for="button in footerButtons" :key="button.id" v-bind="buttonColor(button.color, button.variant)" :label="button.label" tabindex="-1" />
        </div>
        <span v-if="builder.prop(panel, 'showHeader') === false" class="frame-tag floating"><Icon :name="panel.type === 'sidePanel' ? 'layout-sidebar-right' : 'app-window'" class="size-4" />{{ panel.name }}</span>
      </section>
    </div>
    <!-- The selected Toast, where the page's notifications show. -->
    <div v-if="toastPreview && selectedToast" :class="['toast-preview', toastPreview.place]" :data-component-id="selectedToast.id" @click.stop="builder.select(selectedToast.id)">
      <span class="frame-tag selected-tag"><Icon name="message-2" class="size-4" />{{ selectedToast.name }}</span>
      <!-- As Gears UI's toasts are drawn (sonner): an icon, the title and message, and a close. -->
      <div :class="['toast', { accent: toastPreview.accent }]" :style="toastPreview.accent ? { '--toast-accent': toastPreview.accent } : undefined" role="status">
        <Icon :name="toastPreview.icon" :class="['mt-0.5 size-4 shrink-0', toastPreview.iconClass]" />
        <div class="min-w-0 flex-1">
          <div class="font-medium">{{ toastPreview.title }}</div>
          <div v-if="toastPreview.message" class="mt-0.5 text-muted-foreground">{{ toastPreview.message }}</div>
        </div>
        <Button variant="ghost" size="icon-xs" tabindex="-1" aria-label="Close" @click.stop="builder.select(null)"><Icon name="x" /></Button>
      </div>
    </div>
  </ThemeScope>
</template>

<style scoped>
.canvas-viewport { position: relative; height: 100%; min-height: 0; overflow: hidden; background: var(--muted); }
.canvas-scroll { height: 100%; overflow: auto; padding: 1.25rem; }
.canvas-zoom { transform-origin: top left; display: grid; min-height:100%; }
.canvas-row { display: flex; align-items: stretch; gap: calc(var(--spacing) * 4); min-height: calc(100vh - 12rem); }
.page-sheet {
  order: 1; flex: 1 1 24rem; min-width: 18rem; margin: 0 auto; width: 100%; display: flex; flex-direction: column;
  background: var(--card); border: 1px solid var(--border); border-radius: calc(var(--radius) * 1.4);
  box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05);
    /* The app's page padding (AppLayout's main: py-6, and px-6 at a desktop's width). */
  padding: calc(var(--spacing) * 6);
}
.page-sheet.flush { padding: 0; }
/* The page's width decides its Columns' (as the app's page does), and its stack fills the sheet. */
.page-sheet { container: page / inline-size; }
.page-sheet > .stack-surface, .split-body > .stack-surface { flex: 1 1 auto; }
.split-panel {
  position: relative; flex: 0 0 auto; min-width: 10rem; max-width: 75%; display: flex; flex-direction: column;
  cursor: default;
}
.split-panel.selected { outline: 2px solid var(--primary); }
.split-panel.hidden { opacity: 0.6; }
.split-body { padding: calc(var(--spacing) * 6) calc(var(--spacing) * 6); flex: 1 1 auto; display: flex; flex-direction: column; }
.split-body.no-padding { padding: 0; }
.frame-name {
  position: absolute; top: -0.6rem; left: 0.5rem; z-index: 5; display: inline-flex; align-items: center; gap: 0.25rem;
  padding: 0 0.4rem; border-radius: 3px; font-size: 0.6875rem; line-height: 1.15rem; white-space: nowrap;
  background: var(--card); color: var(--muted-foreground); border: 1px solid var(--border);
}
.selected > .frame-name { background: var(--primary); color: var(--primary-foreground); border-color: var(--primary); }

.panel-layer { position: absolute; inset: 0; z-index: 20; display: flex; padding: 0; }
.panel-overlay { position: absolute; inset: 0; background: rgba(24, 36, 51, 0.45); }
.panel-layer.sidePanel { justify-content: flex-end; }
.panel-layer.sidePanel.at-left { justify-content: flex-start; }
.panel-layer.modalPanel { align-items: center; justify-content: center; padding: 1rem; }
.panel-frame { position: relative; display: flex; flex-direction: column; max-height: 100%; border-radius: 0; box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1); }
.panel-layer.modalPanel .panel-frame { border-radius: calc(var(--radius) * 1.4); max-height: calc(100% - 2rem); }
.panel-layer.sidePanel .panel-frame { height: 100%; }
.panel-frame.selected { outline: 2px solid var(--primary); outline-offset: -2px; }
.panel-body { flex: 1 1 auto; min-height: 8rem; overflow: auto; padding: calc(var(--spacing) * 6) calc(var(--spacing) * 6); }
.panel-body.no-padding { padding: 0; }
.frame-tag {
  display: inline-flex; align-items: center; gap: 0.25rem; padding: 0 0.4rem; border-radius: 3px; font-size: 0.6875rem; line-height: 1.15rem;
  white-space: nowrap; background: var(--muted); color: var(--muted-foreground);
}
.selected .frame-tag { background: var(--primary); color: var(--primary-foreground); }
.panel-resize { position: absolute; top: 0; bottom: 0; width: 8px; z-index: 6; cursor: ew-resize; }
.panel-resize.end { right: -4px; }
.panel-resize.start { left: -4px; }
.panel-resize:hover { background: color-mix(in srgb, var(--primary) 35%, transparent); }
.panel-width { position: absolute; top: 0.4rem; left: 50%; transform: translateX(-50%); z-index: 7; padding: 0 0.4rem; border-radius: 3px; font-size: 0.6875rem;
  background: var(--primary); color: var(--primary-foreground); }
.frame-tag.floating { position: absolute; top: 0.4rem; right: 0.5rem; z-index: 5; }
/* The selected Toast, in its place over the canvas. */
.toast-preview { position: absolute; z-index: 30; padding: 1rem; display: flex; flex-direction: column; gap: 0.25rem; max-width: calc(100% - 1rem); }
.toast-preview.top-left, .toast-preview.top-center, .toast-preview.top-right { top: 0; }
.toast-preview.bottom-left, .toast-preview.bottom-center, .toast-preview.bottom-right { bottom: 0; flex-direction: column-reverse; }
.toast-preview.top-left, .toast-preview.bottom-left { left: 0; align-items: flex-start; }
.toast-preview.top-right, .toast-preview.bottom-right { right: 0; align-items: flex-end; }
.toast-preview.top-center, .toast-preview.bottom-center { left: 50%; transform: translateX(-50%); align-items: center; }
.toast-preview .toast {
  display: flex; align-items: flex-start; gap: calc(var(--spacing) * 2); width: 22rem; max-width: 100%; padding: calc(var(--spacing) * 4);
  font-size: var(--text-sm); background: var(--popover); color: var(--popover-foreground); border: 1px solid var(--border);
  border-radius: var(--radius); box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1);
  outline: 2px solid var(--primary); outline-offset: 2px;
}
.toast-preview .toast.accent { border-inline-start: 3px solid var(--toast-accent); }
.toast-preview .accent-icon { color: var(--toast-accent); }
.selected-tag { background: var(--primary); color: var(--primary-foreground); }
</style>
