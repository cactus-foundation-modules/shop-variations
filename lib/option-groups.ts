// How the picker lays a product's options out: one section per option, except
// that plain tick boxes sharing a group label are drawn together as one section
// under that label - "Optional extras", say, holding a tick box for each of an
// ethernet port, frosted glass and wheels. Display only: each extra stays its own
// two-value option, so selection, prices and availability are untouched.
//
// A group sits where its first member sits, and the rest of its members join it
// wherever they are in the list. Pure and server-safe.
import { tickBoxChoices, tickBoxValues } from '@/modules/shop-variations/lib/selection-logic'

export type OptionSection<O> =
  | { kind: 'option'; key: string; option: O }
  | { kind: 'group'; key: string; label: string; options: O[] }

type Groupable = { id: string; controlType: string; groupLabel?: string | null; values: { id: string; label: string }[] }

// The label an option is grouped under, or null when it draws on its own. A
// tick box can share a section: a plain take-it-or-leave-it one, or one with
// several extras behind it (tickBoxChoices - "No monitor", then a monitor or a
// monitor with a webcam), whose choices open under its box only once ticked.
// Anything else always has a row of choices to show, which a shared section has
// no room for.
export function groupLabelOf(option: Groupable): string | null {
  const label = option.groupLabel?.trim()
  if (!label) return null
  return tickBoxValues(option) || tickBoxChoices(option) ? label : null
}

// Whether a grouped extra has been added: its "with" half of a plain tick box, or
// any choice but the "without" one of a tick box with choices. What the
// accordion's "N added" counts.
export function extraAdded(option: Groupable, chosen: string | undefined): boolean {
  if (!chosen) return false
  const pair = tickBoxValues(option)
  if (pair) return chosen === pair.on.id
  const multi = tickBoxChoices(option)
  return !!multi && chosen !== multi.off.id
}

export function optionSections<O extends Groupable>(options: O[]): OptionSection<O>[] {
  const sections: OptionSection<O>[] = []
  const groups = new Map<string, { kind: 'group'; key: string; label: string; options: O[] }>()
  for (const option of options) {
    const label = groupLabelOf(option)
    if (!label) { sections.push({ kind: 'option', key: option.id, option }); continue }
    // Grouped case-insensitively, so "Optional extras" and "optional extras"
    // typed on two options are one section rather than two.
    const id = label.toLowerCase()
    const existing = groups.get(id)
    if (existing) { existing.options.push(option); continue }
    // Keyed by its first member's id: the accordion's open/closed state and its
    // "open the next one" step are both kept by option id, and the first member
    // stands in for the section there.
    const group = { kind: 'group' as const, key: option.id, label, options: [option] }
    groups.set(id, group)
    sections.push(group)
  }
  // A "group" of one is just a tick box: draw it as the option it is, under its
  // own name, rather than under a heading that promises several.
  return sections.map((s) => (s.kind === 'group' && s.options.length === 1 ? { kind: 'option', key: s.key, option: s.options[0]! } : s))
}
