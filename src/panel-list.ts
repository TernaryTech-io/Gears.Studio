// Gears UI's PanelList look, for a section panel's list whose items show more than PanelList draws
// (a status dot, a badge, a second line). The data-slots match PanelList's too.
export const panelList = 'flex flex-col gap-0.5 p-2'
export const panelListHeading = 'px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground'
export const panelListEmpty = 'px-2 py-1.5 text-sm text-muted-foreground'
export const panelListItem = (active: boolean) => [
  'flex min-h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-sm outline-hidden transition-colors',
  'hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-4 [&_svg]:shrink-0',
  active && 'bg-accent font-medium text-accent-foreground'
]
