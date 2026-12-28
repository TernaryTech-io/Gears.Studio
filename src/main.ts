import './assets/main.css'

import { createApp } from 'vue'
import { useColorMode } from '@ternarytech-io/gears-ui'
import App from './App.vue'
import router from './router'
import { startPwa } from './pwa'

// Applies the saved light or dark theme before the first page renders.
useColorMode()

createApp(App).use(router).mount('#app')
startPwa()
