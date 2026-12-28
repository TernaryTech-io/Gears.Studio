// Where the frame's one Toaster shows notifications. Gears UI 1.0's toasts have no position of
// their own (0.x's per-toast position is gone): an app's page sets this from its Notifications
// property while it's open, and puts it back when it closes.
import { ref } from 'vue'
import type { ToastPlace } from './components/pages/look'

export const toasterPosition = ref<ToastPlace>('bottom-right')
