<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { TableColumn } from '@ternarytech-io/gears-ui'
import { api, errorText, formatDate, type Token } from '../api'
import { session } from '../session'
import { Alert, AlertAction, AlertDescription, AlertTitle, Button, Card, CardHeader, CopyButton, DataTable, FormField, Icon, Input, SelectMenu } from '@ternarytech-io/gears-ui'

const tokens = ref<Token[]>([])
const error = ref('')
const created = ref('')
const form = ref({ name: '', days: '90' })

// "Never" is a value of its own, so every choice is a string.
const expiries = [
  { label: '30 days', value: '30' }, { label: '90 days', value: '90' }, { label: '1 year', value: '365' }, { label: 'Never', value: 'never' }
]
const columns: TableColumn<Token>[] = [
  { key: 'name', label: 'Name' },
  { key: 'prefix', label: 'Token' },
  { key: 'created', label: 'Created' },
  { key: 'expires', label: 'Expires' },
  { key: 'lastUsed', label: 'Last used' },
  { key: 'actions', label: '', align: 'end' }
]

async function load() {
  try {
    tokens.value = await api.tokens()
  } catch (e) {
    error.value = errorText(e, 'Tokens could not be loaded.')
  }
}
onMounted(load)

async function create() {
  error.value = ''
  try {
    const result = await api.createToken(form.value.name, form.value.days === 'never' ? null : Number(form.value.days))
    created.value = result.token
    form.value = { name: '', days: '90' }
    await load()
  } catch (e) {
    error.value = errorText(e, 'The token could not be created.')
  }
}

async function revoke(token: Token) {
  if (!confirm(`Revoke ${token.name}? Anything using it stops working.`)) return
  try {
    await api.revokeToken(token.id)
    await load()
  } catch (e) {
    error.value = errorText(e, 'The token could not be revoked.')
  }
}
</script>

<template>
  <Card class="gap-0 pb-0"><CardHeader class="border-b">
      <div class="w-full">
        <h3 class="font-heading text-base font-medium">Access tokens</h3>
        <p class="text-sm text-muted-foreground">For the <code>gears</code> CLI. Tokens act as you ({{ session.user?.email }}).</p>
        <div class="flex flex-col gap-4 mt-4">
          <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
          <Alert variant="success" v-if="created"><Icon name="key" /><AlertTitle>Copy this token now. It won't be shown again.</AlertTitle><AlertDescription>
            <div class="flex flex-wrap items-center gap-2 mt-2">
              <code class="break-words">{{ created }}</code>
              <CopyButton variant="outline" icon-only size="icon-sm" :text="created" />
            </div>
          </AlertDescription><AlertAction><Button variant="ghost" size="icon-xs" aria-label="Dismiss" @click="created = ''"><Icon name="x" /></Button></AlertAction></Alert>
          <form class="flex flex-wrap items-end gap-2" @submit.prevent="create">
            <FormField label="Name" required class="flex-1" style="min-width: 15rem" v-slot="{ attrs }">
              <Input v-bind="attrs" v-model="form.name" placeholder="e.g. work laptop" required />
            </FormField>
            <FormField label="Expires">
              <SelectMenu v-model="form.days" :items="expiries" style="width: 9rem" />
            </FormField>
            <Button type="submit"><Icon name="plus" />Create token</Button>
          </form>
        </div>
      </div>
    </CardHeader>
    <DataTable :rows="tokens" :columns="columns" empty="No tokens yet." flush>
      <template #name-cell="{ row }"><span class="font-medium">{{ row.name }}</span></template>
      <template #prefix-cell="{ row }"><code class="text-muted-foreground">{{ row.prefix }}…</code></template>
      <template #created-cell="{ row }">{{ formatDate(row.created) }}</template>
      <template #expires-cell="{ row }">{{ row.expires ? formatDate(row.expires) : 'Never' }}</template>
      <template #lastUsed-cell="{ row }">{{ formatDate(row.lastUsed) }}</template>
      <template #actions-cell="{ row }">
        <Button variant="ghost" size="sm" type="button" @click="revoke(row)" class="text-destructive"><Icon name="trash" />Revoke</Button>
      </template>
    </DataTable>
  </Card>
</template>
