import { describe, it, expect } from 'vitest'
import { extraAdded, groupLabelOf, optionSections } from '@/modules/shop-variations/lib/option-groups'

const tick = (id: string, groupLabel: string | null, name = id) => ({
  id, name, controlType: 'CHECKBOX', groupLabel,
  values: [{ id: `${id}-off`, label: `No ${name}` }, { id: `${id}-on`, label: `With ${name}` }],
})
const pills = (id: string, groupLabel: string | null = null) => ({
  id, controlType: 'PILL', groupLabel, values: [{ id: `${id}-a`, label: 'A' }, { id: `${id}-b`, label: 'B' }],
})

describe('groupLabelOf', () => {
  it('groups a plain tick box with a label', () => {
    expect(groupLabelOf(tick('a', ' Optional extras '))).toBe('Optional extras')
  })
  it('leaves an unlabelled or blank-labelled tick box alone', () => {
    expect(groupLabelOf(tick('a', null))).toBeNull()
    expect(groupLabelOf(tick('a', '   '))).toBeNull()
  })
  it('never groups an option that is not a tick box', () => {
    expect(groupLabelOf(pills('p', 'Optional extras'))).toBeNull()
  })
  it('groups a tick box with several extras behind it', () => {
    const three = { ...tick('m', 'Optional extras'), values: [{ id: '0', label: 'No module' }, { id: '1', label: 'White' }, { id: '2', label: 'Black' }] }
    expect(groupLabelOf(three)).toBe('Optional extras')
  })
  it('never groups a three-value tick box with no "without" choice', () => {
    const three = { ...tick('m', 'Optional extras'), values: [{ id: '0', label: 'Red' }, { id: '1', label: 'White' }, { id: '2', label: 'Black' }] }
    expect(groupLabelOf(three)).toBeNull()
  })
})

describe('extraAdded', () => {
  it('counts the "with" half of a plain tick box', () => {
    expect(extraAdded(tick('a', 'x'), 'a-on')).toBe(true)
    expect(extraAdded(tick('a', 'x'), 'a-off')).toBe(false)
    expect(extraAdded(tick('a', 'x'), undefined)).toBe(false)
  })
  it('counts any choice but "without" on a tick box with choices', () => {
    const three = { ...tick('m', 'x'), values: [{ id: '0', label: 'No Monitor' }, { id: '1', label: 'Monitor' }, { id: '2', label: 'Monitor with Webcam' }] }
    expect(extraAdded(three, '2')).toBe(true)
    expect(extraAdded(three, '0')).toBe(false)
  })
})

describe('optionSections', () => {
  it('draws every option on its own when nothing is grouped', () => {
    const s = optionSections([pills('size'), tick('eth', null)])
    expect(s.map((x) => x.kind)).toEqual(['option', 'option'])
  })

  it('gathers labelled tick boxes into one section at the first member', () => {
    const s = optionSections([pills('finish'), tick('eth', 'Optional extras'), tick('glass', 'Optional extras'), tick('wheels', 'optional extras')])
    expect(s).toHaveLength(2)
    expect(s[0]).toMatchObject({ kind: 'option', key: 'finish' })
    expect(s[1]).toMatchObject({ kind: 'group', key: 'eth', label: 'Optional extras' })
    if (s[1]!.kind === 'group') expect(s[1]!.options.map((o) => o.id)).toEqual(['eth', 'glass', 'wheels'])
  })

  it('pulls a later member up into its group, wherever it sits', () => {
    const s = optionSections([tick('eth', 'Extras'), pills('size'), tick('glass', 'Extras')])
    expect(s.map((x) => x.key)).toEqual(['eth', 'size'])
  })

  it('keeps two differently labelled groups apart', () => {
    const s = optionSections([tick('a', 'Power'), tick('b', 'Power'), tick('c', 'Finishing'), tick('d', 'Finishing')])
    expect(s.map((x) => (x.kind === 'group' ? x.label : x.key))).toEqual(['Power', 'Finishing'])
  })

  it('draws a group of one as the plain tick box it is', () => {
    const s = optionSections([tick('eth', 'Optional extras'), pills('size')])
    expect(s[0]).toMatchObject({ kind: 'option', key: 'eth' })
  })
})
