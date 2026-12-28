<script setup lang="ts">
// The Change password page, for a temporary password (it must be changed before anything else) and
// for links here. Account changes it in place too.
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { Button } from '@ternarytech-io/gears-ui'
import AuthCard from '../components/AuthCard.vue'
import PasswordForm from '../components/PasswordForm.vue'
import { session, signOut } from '../session'

const router = useRouter()
const forced = computed(() => session.user?.mustChangePassword === true)

async function cancel() {
  if (forced.value) {
    await signOut()
    router.push({ name: 'login' })
  } else {
    router.back()
  }
}
</script>

<template>
  <AuthCard title="Change your password"
    :subtitle="forced ? 'Your password is temporary. Choose your own to continue.' : undefined">
    <PasswordForm @saved="router.push({ name: 'projects' })">
      <Button type="button" variant="outline" @click="cancel">{{ forced ? 'Sign out' : 'Cancel' }}</Button>
    </PasswordForm>
  </AuthCard>
</template>
