<script setup lang="ts">
// Ask AI on a dashboard (a project's, and Projects): a round button at the foot of the screen, on
// the right, opens the chat in a sheet. What's said, and to whom, is the page's: it keeps the
// entries and answers `send`; this is how they look.
//
// The thread is shadcn-vue's chat (Message Scroller, Message, Bubble): it starts at the foot, by the
// field, and moves up; the builder's message is the scroll anchor, so a new question settles near
// the top and the reply comes in under it.
import type { AiEntry } from './aiEntries'
import {
  Bubble, BubbleContent, Button, Icon, InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea, Message, MessageContent,
  MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerItem, MessageScrollerProvider, MessageScrollerViewport,
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle
} from '@ternarytech-io/gears-ui'

const props = defineProps<{
  entries: AiEntry[]
  running: boolean
  description: string
  placeholder: string
  /** Nothing can be typed now. */
  blocked?: boolean
  /** What's typed can't be sent yet. */
  unready?: boolean
}>()
const emit = defineEmits<{ send: []; stop: []; clear: [] }>()
defineSlots<{
  /** Beside New chat, under the title. */
  actions?(): unknown
  /** One of the AI's replies. */
  reply(props: { entry: AiEntry; at: number }): unknown
  /** Above the field. */
  default?(): unknown
}>()
const open = defineModel<boolean>('open', { default: false })
const draft = defineModel<string>('draft', { default: '' })

function keydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    if (draft.value.trim() && !props.running && !props.blocked && !props.unready) emit('send')
  }
}
</script>

<template>
  <!-- 52px whatever the density (3.25rem, not the spacing scale), its icon 20px. -->
  <Button class="fixed right-6 bottom-[calc(var(--page-footer,0px)+1.5rem)] z-40 size-[3.25rem] rounded-full shadow-lg" aria-label="Ask AI" data-testid="dashboard-ai-button" @click="open = true">
    <Icon name="sparkles" class="size-[1.25rem]" />
  </Button>

  <Sheet v-model:open="open">
    <SheetContent side="right" class="w-full gap-0 sm:max-w-md" data-testid="dashboard-ai">
      <SheetHeader class="border-b pe-14">
        <SheetTitle>Ask AI</SheetTitle>
        <SheetDescription>{{ description }}</SheetDescription>
        <div class="flex gap-2 empty:hidden">
          <slot name="actions" />
          <Button v-if="entries.length && !running" variant="ghost" size="sm" @click="emit('clear')"><Icon name="eraser" />New chat</Button>
        </div>
      </SheetHeader>

      <MessageScrollerProvider auto-scroll>
        <MessageScroller class="flex-1">
          <MessageScrollerViewport>
            <MessageScrollerContent class="justify-end gap-6 p-6" :aria-busy="running">
              <MessageScrollerItem v-for="(entry, at) in entries" :key="at" :message-id="`turn-${at}`" :scroll-anchor="entry.role === 'user'">
                <Message :align="entry.role === 'user' ? 'end' : 'start'">
                  <MessageContent>
                    <Bubble v-if="entry.role === 'user'" align="end" variant="muted"><BubbleContent class="whitespace-pre-wrap">{{ entry.text }}</BubbleContent></Bubble>
                    <slot v-else name="reply" :entry="entry" :at="at" />
                  </MessageContent>
                </Message>
              </MessageScrollerItem>
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>

      <div class="flex max-h-[75%] flex-col gap-3 border-t p-4">
        <!-- What's above the field scrolls when it's long, so the field stays in view (room around it for focus rings). -->
        <div class="-m-1 flex min-h-0 flex-col gap-3 overflow-y-auto p-1 empty:hidden"><slot /></div>
        <InputGroup class="shrink-0">
          <InputGroupTextarea v-model="draft" class="max-h-40" :placeholder="placeholder"
            aria-label="Message to the AI" :disabled="running || blocked" @keydown="keydown" />
          <InputGroupAddon align="block-end">
            <InputGroupButton v-if="running" class="ms-auto" variant="outline" size="sm" @click="emit('stop')"><Icon name="player-stop" />Stop</InputGroupButton>
            <InputGroupButton v-else class="ms-auto" variant="default" size="icon-sm" aria-label="Send" :disabled="!draft.trim() || blocked || unready" @click="emit('send')"><Icon name="arrow-up" /></InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      </div>
    </SheetContent>
  </Sheet>
</template>
