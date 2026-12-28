// A tab or a segmented control's choice (TabBar, Segmented): its label and value, and optionally an
// icon (a Tabler name), a badge after the label, and whether it can't be chosen.
export interface TabItem {
  label: string
  value: string
  icon?: string
  badge?: string | number
  disabled?: boolean
}
