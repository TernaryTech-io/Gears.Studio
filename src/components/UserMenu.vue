<script setup lang="ts">
// The sidebar's footer, shadcn-vue's sidebar-07 user menu: who is signed in (Admin, or their email),
// with Account and Sign out.
import { useRouter } from 'vue-router'
import { IconLogout, IconSelector, IconUserCircle } from '@tabler/icons-vue'
import {
  Avatar, AvatarFallback, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuTrigger, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar
} from '@ternarytech-io/gears-ui'
import { initials } from '../format'
import { session, signOut } from '../session'

const router = useRouter()
const { isMobile } = useSidebar()

async function logout() {
  await signOut()
  router.push({ name: 'login' })
}
</script>

<template>
  <SidebarMenu v-if="session.user">
    <SidebarMenuItem>
      <DropdownMenu>
        <DropdownMenuTrigger as-child>
          <SidebarMenuButton size="lg" class="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground" aria-label="User menu">
            <Avatar class="size-8 rounded-lg"><AvatarFallback class="rounded-lg">{{ initials(session.user.name) }}</AvatarFallback></Avatar>
            <div class="grid flex-1 text-left text-sm leading-tight">
              <span class="truncate font-medium">{{ session.user.name }}</span>
              <span class="truncate text-xs text-muted-foreground">{{ session.user.isAdmin ? 'Admin' : session.user.email }}</span>
            </div>
            <IconSelector class="ml-auto" />
          </SidebarMenuButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent class="w-(--reka-dropdown-menu-trigger-width) min-w-56" :side="isMobile ? 'bottom' : 'right'" align="end" :side-offset="4">
          <DropdownMenuLabel class="grid font-normal">
            <span class="truncate font-medium">{{ session.user.name }}</span>
            <span class="truncate text-xs text-muted-foreground">{{ session.user.email }}</span>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem as-child>
            <RouterLink to="/account"><IconUserCircle />Account</RouterLink>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem @select="logout"><IconLogout />Sign out</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  </SidebarMenu>
</template>
