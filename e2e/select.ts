import type { Locator } from '@playwright/test'

/** Chooses an option of a Gears UI SelectMenu: a combobox that opens a list of options (not a native select). */
export async function choose(select: Locator, label: string) {
  await select.click()
  await select.page().getByRole('option', { name: label, exact: true }).click()
}

/** A SelectMenu's option labels, in order: it opens, reads them, and closes again. */
export async function optionsOf(select: Locator): Promise<string[]> {
  const list = await openList(select)
  const names = (await list.getByRole('option').allInnerTexts()).map(t => t.split('\n')[0].trim())
  await closeList(select, list)
  return names
}

/** A SelectMenu's group headings, in order (its items without a group have none). */
export async function groupsOf(select: Locator): Promise<string[]> {
  const list = await openList(select)
  const labels = await list.getByRole('group').evaluateAll(groups => groups
    .map(g => document.getElementById(g.getAttribute('aria-labelledby') ?? '')?.textContent?.trim() ?? '')
    .filter(Boolean))
  await closeList(select, list)
  return labels
}

async function openList(select: Locator) {
  await select.click()
  const list = select.page().getByRole('listbox')
  await list.waitFor()
  return list
}

async function closeList(select: Locator, list: Locator) {
  await select.page().keyboard.press('Escape')
  await list.waitFor({ state: 'hidden' })
}
