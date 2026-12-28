<script setup lang="ts">
// A node on the pipeline canvas: its name and type, the worker that runs it when it isn't the
// default, whether it gathers (waits for a batch or the whole run), and one handle per output on
// its right. Items come in on the left. Problems the checks found mark it red (errors) or amber.
// Once it's been executed (Execute step), each output shows how many items it sent, and the
// header how it went: all through, some held for review, or some failed; faded once it's changed.
import { computed } from 'vue'
import { Handle, Position } from '@xyflow/vue'
import type { NodeTypeInfo, PipelineIssue, PipelineNode } from '../../api'
import { Badge, Icon } from '@ternarytech-io/gears-ui'

export type PipelineNodeData = {
  node: PipelineNode
  /** Its node type in the Worker's catalog; null when the catalog doesn't have it (or there's none). */
  info: NodeTypeInfo | null
  outputs: string[]
  issues: PipelineIssue[]
  readOnly: boolean
  /** Its last Execute step: items per output, how it went, and whether it's changed since. */
  ran?: { counts: Record<string, number>; status: 'ok' | 'review' | 'failed'; stale: boolean } | null
}

const props = defineProps<{ data: PipelineNodeData; selected?: boolean }>()

const title = computed(() => props.data.node.name || props.data.info?.name || props.data.node.type)
const severity = computed(() => props.data.issues.some(i => i.severity === 'Error') ? 'error'
  : props.data.issues.length ? 'warning' : null)
const gather = computed(() => props.data.info?.gather === 'Run' ? 'Waits for the whole run'
  : props.data.info?.gather === 'Batch' ? 'Works on a batch at a time' : null)
const ranIcon = computed(() => !props.data.ran ? null
  : { ok: { name: 'circle-check', cls: 'text-success', text: 'Executed: every item went through' },
      review: { name: 'alert-triangle', cls: 'text-warning', text: 'Executed: some items are held for review' },
      failed: { name: 'circle-x', cls: 'text-danger', text: 'Executed: some items failed' } }[props.data.ran.status])
const countOf = (output: string) => {
  const counts = props.data.ran?.counts
  if (!counts) return undefined
  const key = Object.keys(counts).find(k => k.toLowerCase() === output.toLowerCase())
  return key ? counts[key] : 0
}
const outputClass = (output: string) => output.toLowerCase() === 'failure' ? 'failure' : output.toLowerCase() === 'success' ? 'success' : 'named'
</script>

<template>
  <div :class="['pipeline-node', { selected, [`has-${severity}`]: severity }]">
    <Handle type="target" :position="Position.Left" class="pipeline-handle" :connectable="!data.readOnly" />
    <div class="pipeline-node-header">
      <Icon :name="data.info ? 'box' : 'box-off'" class="text-muted-foreground size-4" />
      <span class="font-medium truncate" :title="title">{{ title }}</span>
      <Icon v-if="ranIcon" :name="ranIcon.name" :class="['ms-auto', ranIcon.cls, { 'opacity-50': data.ran?.stale }]"
        :title="data.ran?.stale ? `${ranIcon.text} (changed since)` : ranIcon.text" :aria-label="ranIcon.text" />
      <Icon v-if="gather" name="hourglass" :class="[ranIcon ? '' : 'ms-auto', 'text-muted-foreground']" :title="gather" :aria-label="gather" />
      <Icon v-if="severity" :name="severity === 'error' ? 'alert-circle' : 'alert-triangle'"
        :class="[gather || ranIcon ? '' : 'ms-auto', severity === 'error' ? 'text-destructive' : 'text-warning']" :aria-label="data.issues[0]?.message" :title="data.issues[0]?.message" />
    </div>
    <div class="pipeline-node-meta">
      <code class="truncate">{{ data.node.id }}</code>
      <span v-if="!data.info" class="truncate">{{ data.node.type }}</span>
      <Badge variant="secondary" v-if="data.node.worker && data.node.worker !== 'default'" class="ms-auto"><Icon name="cpu" />{{ data.node.worker }}</Badge>
    </div>
    <div class="pipeline-node-outputs">
      <div v-for="output in data.outputs" :key="output" :class="['pipeline-node-output', outputClass(output)]">
        <span v-if="countOf(output) !== undefined" :class="['pipeline-node-count', { 'opacity-50': data.ran?.stale }]">{{ countOf(output) }}</span>
        <span>{{ output }}</span>
        <Handle :id="output" type="source" :position="Position.Right" :class="['pipeline-handle', outputClass(output)]" :connectable="!data.readOnly" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.pipeline-node {
  width: 220px;
  background: var(--card);
  border: 1px solid var(--border);
  border-radius: calc(var(--radius) * 1.4);
  box-shadow: 0 1px 2px 0 rgb(0 0 0 / 0.05);
  font-size: 0.8125rem;
  color: var(--foreground);
}
.pipeline-node.selected { border-color: var(--ring); box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 40%, transparent); }
.pipeline-node.has-error { border-color: var(--destructive); }
.pipeline-node.has-warning:not(.selected) { border-color: var(--warning); }
.pipeline-node-header { display: flex; align-items: center; gap: 0.375rem; padding: 0.5rem 0.625rem 0.125rem; min-width: 0; }
.pipeline-node-meta { display: flex; align-items: center; gap: 0.375rem; padding: 0 0.625rem 0.5rem; color: var(--muted-foreground); min-width: 0; font-size: 0.75rem; }
.pipeline-node-meta code { padding: 0; background: none; color: inherit; }
.pipeline-node-outputs { border-top: 1px solid var(--border); padding: 0.25rem 0; }
.pipeline-node-output { position: relative; text-align: end; padding: 0.125rem 0.75rem; font-size: 0.75rem; color: var(--muted-foreground); }
.pipeline-node-count { display: inline-block; min-width: 1.25rem; margin-inline-end: 0.375rem; padding: 0 0.3rem; border-radius: 999px; text-align: center;
  font-size: 0.6875rem; font-weight: 600; color: var(--foreground); background: var(--muted); }
.pipeline-handle { width: 10px; height: 10px; background: var(--card); border: 2px solid var(--muted-foreground); }
.pipeline-handle.success { border-color: var(--primary); }
.pipeline-handle.failure { border-color: var(--destructive); }
.pipeline-handle.named { border-color: oklch(0.627 0.265 303.9); }
</style>
