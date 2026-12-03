import { describe, it, expect } from 'vitest'
import { valueUplift, valuePriceRange } from '@/modules/shop-variations/lib/selection-logic'
import type { VariantSelectorPayload } from '@/modules/shop-variations/lib/types'

// A booth: Finish (Black, Red) above an Ethernet tick box (No, Yes). Red costs
// more than black, and ethernet adds a flat 178 whichever finish it is on - the
// shape where the old hint printed the price of a booth with ethernet ("from
// 3,486") rather than what ticking the box adds.
//
//   Black+No = 3308   Black+Yes = 3486
//   Red+No   = 3600   Red+Yes   = 3778
type Row = { ids: string[]; price: number; inStock?: boolean }

function mkPayload(rows: Row[]): VariantSelectorPayload {
  return {
    productId: 'p', basePrice: 0, baseImages: [], addons: [],
    options: [
      { id: 'F', name: 'Finish', controlType: 'PILL', requiresPreviousOption: false, values: [{ id: 'F1', label: 'Black', swatch: null }, { id: 'F2', label: 'Red', swatch: null }] },
      { id: 'E', name: 'Ethernet', controlType: 'CHECKBOX', requiresPreviousOption: false, values: [{ id: 'E0', label: 'No Ethernet', swatch: null }, { id: 'E1', label: 'With Ethernet', swatch: null }] },
    ],
    variants: rows.map((r, i) => ({ id: `v${i}`, childProductId: `v${i}`, optionValueIds: r.ids, enabled: true, inStock: r.inStock ?? true, price: r.price, compareAtPrice: null, imageUrls: [] })),
  } as unknown as VariantSelectorPayload
}

const FLAT: Row[] = [
  { ids: ['F1', 'E0'], price: 3308 }, { ids: ['F1', 'E1'], price: 3486 },
  { ids: ['F2', 'E0'], price: 3600 }, { ids: ['F2', 'E1'], price: 3778 },
]

describe('valueUplift', () => {
  it('is the extra on its own, even with nothing else chosen yet', () => {
    const p = mkPayload(FLAT)
    expect(valueUplift(p, {}, 'E', 'E0', 'E1')).toEqual({ min: 178, max: 178 })
    // The plain hint, for contrast: the price of a booth WITH ethernet.
    expect(valuePriceRange(p, {}, 'E', 'E1')).toEqual({ min: 3486, max: 3778 })
  })

  it('is a range where the extra costs different amounts on different choices, and narrows once they are made', () => {
    const p = mkPayload([
      { ids: ['F1', 'E0'], price: 3308 }, { ids: ['F1', 'E1'], price: 3486 },
      { ids: ['F2', 'E0'], price: 3600 }, { ids: ['F2', 'E1'], price: 3800 },
    ])
    expect(valueUplift(p, {}, 'E', 'E0', 'E1')).toEqual({ min: 178, max: 200 })
    expect(valueUplift(p, { F: 'F2' }, 'E', 'E0', 'E1')).toEqual({ min: 200, max: 200 })
  })

  it('only pairs variants that match on every other option', () => {
    // Red has no ethernet twin, so only black is compared.
    const p = mkPayload([
      { ids: ['F1', 'E0'], price: 3308 }, { ids: ['F1', 'E1'], price: 3486 },
      { ids: ['F2', 'E0'], price: 3600 },
    ])
    expect(valueUplift(p, {}, 'E', 'E0', 'E1')).toEqual({ min: 178, max: 178 })
    expect(valueUplift(p, { F: 'F2' }, 'E', 'E0', 'E1')).toBeNull()
  })

  it('ignores what cannot be bought', () => {
    const p = mkPayload([
      { ids: ['F1', 'E0'], price: 3308 }, { ids: ['F1', 'E1'], price: 3486, inStock: false },
      { ids: ['F2', 'E0'], price: 3600 }, { ids: ['F2', 'E1'], price: 3778 },
    ])
    expect(valueUplift(p, {}, 'E', 'E0', 'E1')).toEqual({ min: 178, max: 178 })
  })

  it('can be negative, for a choice that costs less than going without', () => {
    const p = mkPayload([
      { ids: ['F1', 'E0'], price: 3308 }, { ids: ['F1', 'E1'], price: 3300 },
    ])
    expect(valueUplift(p, {}, 'E', 'E0', 'E1')).toEqual({ min: -8, max: -8 })
  })
})
