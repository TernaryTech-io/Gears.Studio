// Your look for Studio, in this browser: its density and font (light or dark is Gears UI's
// useColorMode, saved beside it). Account › Preferences sets them; App.vue applies them. Studio's own:
// a built app keeps its theme's. Kept in localStorage (the browser may refuse; best effort).
import { reactive, watch } from 'vue'
import { themeDensities, themeFonts, type ThemeDensity, type ThemeFont } from '@ternarytech-io/gears-ui'

export interface StudioLook { density: ThemeDensity; font: ThemeFont }

/** Compact, as shadcn-vue's Mira, in Inter, Mira's font: it stays readable at the density's 12px. */
export const studioLookDefaults: Readonly<StudioLook> = { density: 'compact', font: 'inter' }

const storageKey = 'gears-studio-look'

function stored(): StudioLook {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}') as Partial<StudioLook>
    return {
      density: themeDensities.some(d => d.value === saved.density) ? saved.density! : studioLookDefaults.density,
      font: themeFonts.some(f => f.value === saved.font) ? saved.font! : studioLookDefaults.font
    }
  } catch {
    return { ...studioLookDefaults }
  }
}

export const studioLook = reactive<StudioLook>(stored())

watch(studioLook, look => {
  try { localStorage.setItem(storageKey, JSON.stringify(look)) } catch { /* storage blocked */ }
})

/** The font's CSS font-family. */
export const fontFamily = (font: ThemeFont) => themeFonts.find(f => f.value === font)?.family ?? themeFonts[0].family
