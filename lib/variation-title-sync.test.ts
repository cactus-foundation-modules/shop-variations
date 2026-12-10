// The tab title and the heading line as a shopper changes options without a
// reload. Pure parts only: the DOM writing is two assignments.
import { describe, it, expect } from 'vitest'
import { chosenValueLabels, nextDocumentTitle } from './variation-title-sync'
import type { VariantSelectorPayload } from './types'

const payload = {
  productId: 'p', basePrice: 100, baseImages: [], addons: [],
  options: [
    { id: 'A', name: 'Arms', controlType: 'PILL', requiresPreviousOption: false, values: [
      { id: 'A1', label: 'No Arms', slug: 'no-arms', swatch: null },
      { id: 'A2', label: 'Loop Arms', slug: 'loop-arms', swatch: null },
    ] },
    { id: 'C', name: 'Colour', controlType: 'SWATCH', requiresPreviousOption: false, values: [
      { id: 'C1', label: 'Black', slug: 'black', swatch: null },
      { id: 'C2', label: 'Tansy Purple', slug: 'tansy-purple', swatch: null },
    ] },
  ],
  variants: [
    { id: 'a', childProductId: 'c-a', optionValueIds: ['C2', 'A2'], enabled: true, inStock: true, price: 1, compareAtPrice: null, imageUrls: [] },
    { id: 'b', childProductId: 'c-b', optionValueIds: ['A1', 'C1'], enabled: false, inStock: true, price: 1, compareAtPrice: null, imageUrls: [] },
  ],
} as unknown as VariantSelectorPayload

describe('chosenValueLabels', () => {
  it('names a complete selection in display order', () => {
    expect(chosenValueLabels(payload, { A: 'A2', C: 'C2' })).toEqual(['Loop Arms', 'Tansy Purple'])
  })

  it('names nothing for a partial selection', () => {
    expect(chosenValueLabels(payload, { A: 'A2' })).toEqual([])
  })

  it('names nothing for a combination that is switched off', () => {
    expect(chosenValueLabels(payload, { A: 'A1', C: 'C1' })).toEqual([])
  })
})

describe('nextDocumentTitle', () => {
  const rendered = { base: 'Prism Chair', renderedTitle: 'Prism Chair', renderedDocumentTitle: 'Prism Chair | Example Shop' }

  it("keeps the site's suffix and names the choices", () => {
    expect(nextDocumentTitle({ ...rendered, labels: ['Loop Arms', 'Black'] })).toBe('Prism Chair, Loop Arms, Black | Example Shop')
  })

  it('goes back to the listing title when the selection is undone', () => {
    expect(nextDocumentTitle({ ...rendered, renderedTitle: 'Prism Chair, Loop Arms', renderedDocumentTitle: 'Prism Chair, Loop Arms | Example Shop', labels: [] }))
      .toBe('Prism Chair | Example Shop')
  })

  it('leaves the tab alone when the rendered title is not where it expects', () => {
    expect(nextDocumentTitle({ ...rendered, renderedDocumentTitle: 'Something else', labels: ['Black'] })).toBeNull()
  })
})
