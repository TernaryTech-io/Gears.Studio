// A 0.x status colour (success, warning, error, info, primary, neutral), as the Studio's status maps still give them,
// to Gears UI's Badge variant.
import type { BadgeVariants } from '@ternarytech-io/gears-ui'

const variants: Record<string, BadgeVariants['variant']> = {
  success: 'success', warning: 'warning', error: 'destructive', danger: 'destructive', info: 'info', primary: 'info',
  neutral: 'secondary', secondary: 'secondary'
}

export const badgeVariant = (color: string | null | undefined): BadgeVariants['variant'] => variants[color ?? ''] ?? 'secondary'
