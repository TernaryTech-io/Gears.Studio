<script setup lang="ts">
// The signed-in user's own account: who you are above three tabs. Account is your name, picture
// (to come) and password; Access, how you sign in (sign-in methods, second factor, access tokens and
// sessions); Preferences, Studio's look for you and what the AI remembers about you. ?tab= opens
// one; back from linking an identity provider (?link=) opens Access, whose panel says how it went.
// The page is StudioPage's centered layout, and its tabs Studio's default TabBar.
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  Alert, AlertTitle, Avatar, AvatarFallback, Badge, Button, Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle,
  FormField, Icon, Input, ThemePanel, useColorMode, useToast, type ColorMode, type ThemeSettings
} from '@ternarytech-io/gears-ui'
import { api, errorText } from '../api'
import StudioPage from '../components/StudioPage.vue'
import PasswordForm from '../components/PasswordForm.vue'
import Segmented from '../components/Segmented.vue'
import TabBar from '../components/TabBar.vue'
import TokensPanel from '../components/TokensPanel.vue'
import SessionsPanel from '../components/SessionsPanel.vue'
import SignInMethodsPanel from '../components/SignInMethodsPanel.vue'
import SecondFactorPanel from '../components/SecondFactorPanel.vue'
import AiNotesCard from '../components/ai/AiNotesCard.vue'
import { useAiStatus } from '../components/ai/aiStatus'
import { initials } from '../format'
import { studioLook, studioLookDefaults } from '../preferences'
import { session } from '../session'
import type { TabItem } from '../tabs'

const route = useRoute()
const router = useRouter()
const toast = useToast()

// ---- The tabs ----
const tabs: TabItem[] = [
  { label: 'Account', value: 'account', icon: 'user-circle' },
  { label: 'Access', value: 'access', icon: 'shield-lock' },
  { label: 'Preferences', value: 'preferences', icon: 'adjustments-horizontal' }
]
const asked = typeof route.query.tab === 'string' && tabs.some(t => t.value === route.query.tab) ? route.query.tab : null
const tab = ref(asked ?? (route.query.link ? 'access' : 'account'))
// The address keeps the tab, so a reload or a shared link opens it.
watch(tab, value => router.replace({ query: { ...route.query, tab: value === 'account' ? undefined : value } }))

// ---- Account ----
const seatLabel = { None: 'Viewer (no seat)', Editor: 'Editor seat', Builder: 'Builder seat' } as const
const name = ref(session.user?.name ?? '')
const error = ref('')

async function saveName() {
  error.value = ''
  try {
    session.user = await api.updateMe(name.value)
    toast.add({ title: 'Saved.', color: 'success', icon: 'check' })
  } catch (e) {
    error.value = errorText(e, 'Your name could not be saved.')
  }
}

function passwordSaved() {
  toast.add({ title: 'Your password is changed.', color: 'success', icon: 'key' })
}

// ---- Preferences ----
const { preference: colorMode } = useColorMode()
const modes: (TabItem & { value: ColorMode })[] = [
  { label: 'Light', value: 'light', icon: 'sun' },
  { label: 'Dark', value: 'dark', icon: 'moon' },
  { label: 'System', value: 'system', icon: 'device-desktop' }
]
const isDefaultLook = computed(() => studioLook.density === studioLookDefaults.density && studioLook.font === studioLookDefaults.font && colorMode.value === 'system')
function setLook(theme: ThemeSettings) {
  if (theme.font) studioLook.font = theme.font
  if (theme.density) studioLook.density = theme.density
}
function resetLook() {
  Object.assign(studioLook, studioLookDefaults)
  colorMode.value = 'system'
}

// What the AI remembers about you (AI-Studio-Plan step 7), while AI is on.
const aiStatus = useAiStatus()
</script>

<template>
  <StudioPage title="Account" centered>
    <!-- Who you are: your picture, name, seat and email. -->
    <Card v-if="session.user">
      <CardContent class="flex items-center gap-4">
        <Avatar class="size-14 text-lg"><AvatarFallback>{{ initials(session.user.name) }}</AvatarFallback></Avatar>
        <div class="grid min-w-0 gap-1">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="font-heading text-xl font-semibold tracking-tight">{{ session.user.name }}</h2>
            <Badge variant="secondary">{{ seatLabel[session.user.seat] }}</Badge>
            <Badge variant="secondary" v-if="session.user.isAdmin">Instance admin</Badge>
            <Badge variant="warning" v-if="session.user.breakGlass">Break-glass</Badge>
          </div>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span class="flex min-w-0 items-center gap-1.5"><Icon name="mail" :size="16" /><span class="truncate">{{ session.user.email }}</span></span>
            <span v-if="session.user.secondFactor" class="flex items-center gap-1.5"><Icon name="shield-check" :size="16" />Second factor on</span>
          </div>
        </div>
      </CardContent>
    </Card>

    <TabBar v-model="tab" :items="tabs" />

    <template v-if="tab === 'account'">
      <Card v-if="session.user">
        <CardHeader><CardTitle>Profile</CardTitle><CardDescription>Your name and picture, as others see them in Gears.</CardDescription></CardHeader>
        <CardContent>
          <form id="account-profile" class="flex flex-col gap-4" @submit.prevent="saveName">
            <Alert variant="destructive" v-if="error"><Icon name="alert-circle" /><AlertTitle>{{ error }}</AlertTitle></Alert>
            <div class="flex items-center gap-4">
              <Avatar size="lg"><AvatarFallback>{{ initials(session.user.name) }}</AvatarFallback></Avatar>
              <div class="grid gap-1">
                <div><Button variant="outline" size="sm" type="button" disabled><Icon name="upload" />Upload a picture</Button></div>
                <p class="text-sm text-muted-foreground">Pictures are coming. Until then, your initials stand in.</p>
              </div>
            </div>
            <div class="grid gap-4 sm:grid-cols-2">
              <FormField label="Name" required v-slot="{ attrs }">
                <Input v-bind="attrs" v-model="name" autocomplete="name" required />
              </FormField>
              <FormField label="Email" description="You sign in with it; it can't be changed here." v-slot="{ attrs }">
                <Input v-bind="attrs" :model-value="session.user.email" readonly />
              </FormField>
            </div>
          </form>
        </CardContent>
        <CardFooter class="justify-end">
          <Button type="submit" form="account-profile" :disabled="!name.trim() || name.trim() === session.user.name">Save</Button>
        </CardFooter>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>{{ session.user?.hasPassword ? 'Change the password you sign in with.' : 'You have no password yet. Set one to sign in with your email too.' }}</CardDescription>
        </CardHeader>
        <CardContent><PasswordForm class="max-w-sm" @saved="passwordSaved" /></CardContent>
      </Card>
    </template>

    <template v-if="tab === 'access'">
      <SignInMethodsPanel />
      <SecondFactorPanel />
      <TokensPanel />
      <SessionsPanel />
    </template>

    <template v-if="tab === 'preferences'">
      <Card>
        <CardHeader>
          <CardTitle>Studio's look</CardTitle>
          <CardDescription>How Studio looks to you, in this browser. A built app keeps its own theme.</CardDescription>
          <CardAction><Button variant="ghost" size="sm" :disabled="isDefaultLook" @click="resetLook"><Icon name="restore" />Reset</Button></CardAction>
        </CardHeader>
        <CardContent class="flex flex-col gap-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="grid gap-0.5">
              <span class="text-sm font-medium">Light or dark</span>
              <span class="text-sm text-muted-foreground">System follows your computer's setting.</span>
            </div>
            <Segmented v-model="colorMode" :items="modes" aria-label="Light or dark" />
          </div>
          <ThemePanel :model-value="studioLook" :settings="['font', 'density']" @update:model-value="setLook" />
        </CardContent>
      </Card>

      <AiNotesCard v-if="aiStatus?.available" />
      <Card v-else-if="aiStatus">
        <CardHeader>
          <CardTitle>What the AI remembers about you</CardTitle>
          <CardDescription>AI isn't on in this Gears. When it is, the preferences it keeps for your chats show here, for you to add to, change and delete.</CardDescription>
          <CardAction v-if="session.user?.isAdmin"><Button as-child variant="outline" size="sm"><RouterLink to="/settings?tab=ai"><Icon name="sparkles" />AI settings</RouterLink></Button></CardAction>
        </CardHeader>
      </Card>
    </template>
  </StudioPage>
</template>
