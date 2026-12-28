// How Text and Button look from their properties, shared by the builder's canvas and the app, so
// the two can't drift apart. Their shared styles are in look.css.
import type { DropdownItem, StatusColor } from '@ternarytech-io/gears-ui'
import type { JsonValue } from '../../api'
import { renderMarkdown } from '../../markdown'

export type PropReader = (key: string) => JsonValue | undefined

/**
 * A color property's value as CSS: a theme color as its token, one of Tabler's named colors (saved
 * by 0.x: tags, Rating, groups) as Tailwind's palette, #rrggbb as it is; `fallback` for default.
 */
export function cssColor(value: JsonValue | undefined, fallback: string) {
  const color = String(value ?? 'default')
  if (color.startsWith('#')) return color
  return themeTokens[color] ?? palette[color] ?? fallback
}

/** A color for text: the theme's primary lifted in dark mode, where --primary is a shade for fills (look.css). */
const asText = (color: string) => (color === 'var(--primary)' ? 'var(--page-primary-text)' : color)
export const textColor = (value: JsonValue | undefined, fallback: string) => asText(cssColor(value, fallback))

const themeTokens: Record<string, string> = {
  primary: 'var(--primary)', secondary: 'var(--muted-foreground)', muted: 'var(--muted-foreground)', success: 'var(--success)',
  warning: 'var(--warning)', danger: 'var(--destructive)', error: 'var(--destructive)', info: 'var(--info)'
}

/** Tabler's named colors as Tailwind's 500s (azure, which Tailwind hasn't, as sky; Tabler's dark and gray as zinc). */
const palette: Record<string, string> = {
  blue: 'oklch(0.623 0.214 259.815)', azure: 'oklch(0.685 0.169 237.323)', indigo: 'oklch(0.585 0.233 277.117)',
  purple: 'oklch(0.627 0.265 303.9)', pink: 'oklch(0.656 0.241 354.308)', red: 'oklch(0.637 0.237 25.331)',
  orange: 'oklch(0.705 0.213 47.604)', yellow: 'oklch(0.795 0.184 86.047)', lime: 'oklch(0.768 0.233 130.85)',
  green: 'oklch(0.723 0.219 149.579)', teal: 'oklch(0.704 0.14 182.503)', cyan: 'oklch(0.715 0.143 215.221)',
  gray: 'oklch(0.552 0.016 285.938)', dark: 'oklch(0.21 0.006 285.885)'
}

/** A soft badge's colors in a color (a tag's): its tint behind, and the color darkened toward the text. */
export function softColor(value: JsonValue | undefined) {
  const color = cssColor(value === 'secondary' ? 'gray' : value, 'var(--muted-foreground)')
  return { background: `color-mix(in oklab, ${color} 15%, transparent)`, color: `color-mix(in oklab, ${color}, var(--foreground) 35%)` }
}

/** Text that reads on a color: white on a dark one, black on a light one. */
export const textOn = (color: string) => `oklch(from ${color} clamp(0, (0.68 - l) * 1000, 1) 0 0)`

/** A Text component: its classes and style, and its content as HTML (Markdown) or plain text. */
export function textLook(prop: PropReader) {
  const color = String(prop('color') ?? 'default')
  const align = prop('align') === 'center' ? 'text-center' : prop('align') === 'right' ? 'text-right' : 'text-left'
  return {
    class: ['page-text', `size-${String(prop('size') ?? 'normal')}`, align],
    style: color === 'default' ? {} : { color: textColor(color, 'inherit') },
    html: prop('format') === 'plain' ? null : renderMarkdown(String(prop('value') ?? '')),
    plain: String(prop('value') ?? '')
  }
}

/** A button's style as saved (0.x's names): Solid, Outline or Ghost. */
export type ButtonVariant = 'solid' | 'outline' | 'ghost'
export const buttonVariant = (value: JsonValue | undefined): ButtonVariant =>
  value === 'outline' || value === 'ghost' ? value : 'solid'

/**
 * A button's color (a theme color or #rrggbb) and style (Solid, Outline, Ghost) as a Button's
 * variant and the style that colors it. 1.0's Button has no color, so a solid one sets the
 * tokens it's drawn with (a success button is the default variant with --primary as --success),
 * and an outline or ghost one takes the color as its text (and an outline's border).
 */
export function buttonColor(value: JsonValue | undefined, style: JsonValue | undefined = 'solid'): { variant: 'default' | 'secondary' | 'outline' | 'ghost'; style: Record<string, string> } {
  const name = String(value ?? 'primary')
  const look = buttonVariant(style)
  if (name === 'secondary') return { variant: look === 'solid' ? 'secondary' : look, style: {} }
  const color = name.startsWith('#') ? name : themeTokens[name] ?? 'var(--primary)'
  if (look === 'solid') return { variant: 'default', style: color === 'var(--primary)' ? {} : { '--primary': color, '--primary-foreground': textOn(color) } }
  return { variant: look, style: look === 'outline' ? { color: asText(color), borderColor: color } : { color: asText(color) } }
}

/** A container's card: its border (shown or not, its color and thickness). */
export function containerLook(prop: PropReader) {
  const width = typeof prop('borderWidth') === 'number' ? prop('borderWidth') as number : 1
  return {
    style: prop('showBorder') === false
      ? { border: '0', boxShadow: 'none' }
      : { borderColor: cssColor(prop('borderColor'), 'var(--border)'), borderWidth: `${width}px` }
  }
}

const flex: Record<string, string> = { start: 'flex-start', center: 'center', end: 'flex-end', 'space-between': 'space-between' }
/** The Gap choices (Small, Medium, Large) as the density's steps; a size typed in stays as it is. */
const gaps: Record<string, string> = { '8px': 'calc(var(--spacing) * 2)', '16px': 'calc(var(--spacing) * 4)', '24px': 'calc(var(--spacing) * 6)' }
export const gapOf = (value: unknown) => (typeof value === 'string' ? gaps[value] ?? value : gaps['8px']!)
/** A container's stack: its direction, how its components are spread along it and lined up across it, the gap, and wrapping. */
export function stackLook(prop: PropReader) {
  const row = prop('direction') === 'row'
  return {
    row,
    style: {
      flexDirection: row ? 'row' : 'column',
      justifyContent: flex[String(prop('distribute') ?? 'start')] ?? 'flex-start',
      alignItems: flex[String(prop('align') ?? 'start')] ?? 'flex-start',
      gap: gapOf(prop('gap')),
      flexWrap: prop('wrap') === true ? 'wrap' : 'nowrap'
    } as Record<string, string>
  }
}

/** A component's width in a stack: its columns, of 12. */
export const stackWidth = (columns: number | undefined, of = 12) => `${((columns ?? of) / of) * 100}%`

/** A Button component's props: a Button's variant and style (see buttonColor), its icon and label, and whether it's the place's width. */
export function buttonLook(prop: PropReader) {
  return {
    ...buttonColor(prop('color'), prop('variant')),
    label: String(prop('label') ?? ''),
    icon: str(prop('icon')),
    disabled: prop('disabled') === true,
    block: prop('fullWidth') !== false
  }
}

const list = (value: JsonValue | undefined) =>
  (Array.isArray(value) ? value : []).filter((v): v is Record<string, JsonValue> => !!v && typeof v === 'object' && !Array.isArray(v))
function str(value: JsonValue | undefined) { return typeof value === 'string' && value ? value : undefined }

/** A Button group's props: its buttons (Disabled turns them all off), color, style, size and direction. */
export function buttonGroupLook(prop: PropReader) {
  const off = prop('disabled') === true
  const size = prop('size')
  return {
    ...buttonColor(prop('color'), prop('variant')),
    items: list(prop('buttons')).map(b => ({ value: String(b.id ?? ''), label: str(b.label), icon: str(b.icon), tooltip: str(b.tooltip), disabled: off || b.disabled === true })),
    size: (size === 'sm' || size === 'lg' ? size : 'default') as 'sm' | 'default' | 'lg',
    vertical: prop('direction') === 'down',
    block: prop('fullWidth') === true
  }
}

/** A Split button's props, its menu's items in groups (split at its lines; a danger item in red). */
export function splitButtonLook(prop: PropReader) {
  const groups: DropdownItem[][] = [[]]
  const ids: string[][] = [[]]
  for (const item of list(prop('items'))) {
    if (item.divider === true) { groups.push([]); ids.push([]) }
    else {
      groups.at(-1)!.push({ label: str(item.label), icon: str(item.icon), disabled: item.disabled === true, color: item.danger === true ? 'error' : undefined })
      ids.at(-1)!.push(String(item.id ?? ''))
    }
  }
  return {
    ...buttonColor(prop('color'), prop('variant')),
    label: String(prop('label') ?? ''),
    icon: str(prop('icon')),
    disabled: prop('disabled') === true,
    block: prop('fullWidth') !== false,
    /** The menu's groups, each item with the id its item click names. */
    groups: groups.map((g, i) => g.map((item, j) => ({ ...item, id: ids[i]![j]! }))).filter(g => g.length)
  }
}

/** A Link: its text, icon and side, shown as text (with its underline) or a button, its color and alignment. */
export function linkLook(prop: PropReader) {
  return {
    text: String(prop('text') ?? ''),
    icon: str(prop('icon')),
    iconEnd: prop('iconPosition') === 'end',
    button: prop('look') === 'button',
    underline: prop('underline') === 'always' ? 'always' : 'hover',
    colorStyle: { color: textColor(prop('color') ?? 'primary', 'var(--primary)') },
    buttonColor: buttonColor(prop('color'), prop('variant')),
    align: String(prop('align') ?? 'start'),
    disabled: prop('disabled') === true
  }
}

/** Where a page's notifications show (its Notifications property, 0.x's names), as the Toaster's position. */
export type ToastPlace = 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'
const toastPlaces: Record<string, ToastPlace> = {
  'top-start': 'top-left', 'top-center': 'top-center', 'top-end': 'top-right',
  'bottom-start': 'bottom-left', 'bottom-center': 'bottom-center', 'bottom-end': 'bottom-right'
}
export const toastPlace = (value: JsonValue | undefined): ToastPlace => toastPlaces[String(value)] ?? 'bottom-right'

/**
 * A notification's look (Show notification's, and a Toast's): a preset's color and icon, or Custom's
 * own icon and color (a theme color or #rrggbb, as Gears UI's accent: the icon and the edge).
 */
export function toastLook(look: JsonValue | undefined, icon: JsonValue | undefined, color: JsonValue | undefined): { color: StatusColor; icon: string; accent?: string } {
  switch (String(look ?? 'neutral')) {
    case 'success': return { color: 'success', icon: 'circle-check' }
    case 'warning': return { color: 'warning', icon: 'alert-triangle' }
    case 'error': return { color: 'error', icon: 'alert-circle' }
    case 'custom': return { color: 'neutral', icon: String(icon || 'bell'), accent: cssColor(color ?? 'primary', 'var(--foreground)') }
    default: return { color: 'neutral', icon: 'info-circle' }
  }
}
