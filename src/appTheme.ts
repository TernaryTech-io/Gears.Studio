// An Application's theme, as the Theme Designer edits it: the saved theme (see AppBuilderEndpoints)
// through Gears UI's normalizeTheme() (a theme saved by 0.x has its values mapped to 1.0's), with
// every value filled in, the defaults for those not set. A color left as the theme's own is empty
// here (the server saves it unset).
import { defaultTheme as gearsDefaults, normalizeTheme, type ThemeSettings } from '@ternarytech-io/gears-ui'
import type { AppTheme } from './api'

type Look = Required<Pick<ThemeSettings, 'accent' | 'base' | 'font' | 'radius' | 'density' | 'nav' | 'navFoldable' | 'navVariant' | 'navSticky' | 'navFloating' | 'container'>>
export type FullTheme = Look & { navColor: string; navText: string; footer: boolean; footerColor: string; footerText: string }

// An app that never set its base grays keeps 0.x's default, gray, not 1.0's zinc.
export const defaultTheme: FullTheme = {
  ...gearsDefaults, base: 'gray',
  nav: 'left', navFoldable: true, navVariant: 'sidebar', navSticky: true, navFloating: false, container: 'default',
  navColor: '', navText: '', footer: false, footerColor: '', footerText: ''
}

/** The saved theme with 0.x's values mapped and the defaults filled in. */
export function withDefaults(theme: AppTheme): FullTheme {
  const set = Object.fromEntries(Object.entries(theme).filter(([, value]) => value != null))
  return { ...defaultTheme, ...normalizeTheme(set) } as FullTheme
}
