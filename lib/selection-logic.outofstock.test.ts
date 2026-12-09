import { describe, it, expect } from 'vitest'
import { isValueAvailable, isValueOutOfStock, withStrandedFilled } from '@/modules/shop-variations/lib/selection-logic'
import type { VariantSelectorPayload } from '@/modules/shop-variations/lib/types'

// Finish then Frame Colour, which is the shape this exists for: the Deskwell Air
// Lite desk, where the supplier had run dry on every black-legged version at once
// while both wood finishes stayed on the shelf. The picker greyed the black frame
// out and said only "unavailable", which reads as a fault rather than an answer.
function mkPayload(opts: { deadFrames?: string[]; disabledFrames?: string[]; staff?: boolean; pickSoldOut?: boolean } = {}): VariantSelectorPayload {
  const dead = new Set(opts.deadFrames ?? [])
  const off = new Set(opts.disabledFrames ?? [])
  const finishes = ['Foak', 'Fwhite']
  const frames = ['Cblack', 'Csilver']
  const variants = finishes.flatMap((f) => frames.map((c) => ({
    id: `${f}-${c}`, childProductId: `${f}-${c}`, optionValueIds: [f, c],
    enabled: !off.has(c), inStock: !dead.has(c),
    price: 10, compareAtPrice: null, imageUrls: [],
  })))
  return {
    productId: 'p', basePrice: 5, baseImages: [], addons: [],
    ...(opts.staff ? { showStockCounts: true } : {}),
    ...(opts.pickSoldOut ? { pickSoldOut: true } : {}),
    options: [
      { id: 'F', name: 'Finish', controlType: 'IMAGE', requiresPreviousOption: false, values: [{ id: 'Foak', label: 'Oak', swatch: null }, { id: 'Fwhite', label: 'White', swatch: null }] },
      { id: 'C', name: 'Frame Colour', controlType: 'SWATCH', requiresPreviousOption: false, values: [{ id: 'Cblack', label: 'Black', swatch: '#323232' }, { id: 'Csilver', label: 'Silver', swatch: '#7E7E7E' }] },
    ],
    variants,
  } as unknown as VariantSelectorPayload
}

describe('isValueOutOfStock', () => {
  it('calls a value out of stock when every variation carrying it is', () => {
    expect(isValueOutOfStock(mkPayload({ deadFrames: ['Cblack'] }), 'C', 'Cblack')).toBe(true)
  })

  it('leaves a value alone while one variation still has stock', () => {
    const payload = mkPayload()
    const one = payload.variants.find((v) => v.id === 'Foak-Cblack')
    if (one) one.inStock = false
    expect(isValueOutOfStock(payload, 'C', 'Cblack')).toBe(false)
  })

  it('ignores what the shopper has picked, so the answer does not change under them', () => {
    // Picking the finish narrows the black frame to one variation, and that one
    // has stock - but the value itself is not sold out, and must not start
    // claiming to be just because a pick above it moved.
    const payload = mkPayload()
    const one = payload.variants.find((v) => v.id === 'Fwhite-Cblack')
    if (one) one.inStock = false
    expect(isValueOutOfStock(payload, 'C', 'Cblack')).toBe(false)
  })

  it('is not a stock problem when a variation is merely switched off', () => {
    // The owner's own decision, not the warehouse's, so the generic wording stands.
    expect(isValueOutOfStock(mkPayload({ disabledFrames: ['Cblack'] }), 'C', 'Cblack')).toBe(false)
  })

  it('is not a stock problem for a value nothing carries at all', () => {
    expect(isValueOutOfStock(mkPayload(), 'C', 'Cgold')).toBe(false)
  })
})

describe('staff may still pick a sold-out value', () => {
  it('keeps a sold-out value unpickable for a shopper', () => {
    expect(isValueAvailable(mkPayload({ deadFrames: ['Cblack'] }), {}, 'C', 'Cblack')).toBe(false)
  })

  it('opens it back up for staff', () => {
    expect(isValueAvailable(mkPayload({ deadFrames: ['Cblack'], staff: true }), {}, 'C', 'Cblack')).toBe(true)
  })

  it('still holds staff to a switched-off variation', () => {
    expect(isValueAvailable(mkPayload({ disabledFrames: ['Cblack'], staff: true }), {}, 'C', 'Cblack')).toBe(false)
  })
})

describe('shoppers may pick a sold-out value while the shop shows its sold-out panel', () => {
  it('opens a sold-out value up, so the panel with its date and email box can show', () => {
    expect(isValueAvailable(mkPayload({ deadFrames: ['Cblack'], pickSoldOut: true }), {}, 'C', 'Cblack')).toBe(true)
  })

  it('still refuses a switched-off variation, which is not sold out but does not exist', () => {
    expect(isValueAvailable(mkPayload({ disabledFrames: ['Cblack'], pickSoldOut: true }), {}, 'C', 'Cblack')).toBe(false)
  })

  it('stands in a value they can buy for a stranded pick, not a sold-out one', () => {
    // White + Black is switched off, so moving the finish to White strands the
    // black frame. Of the two frames left, only silver is in stock on White.
    const payload = mkPayload({ pickSoldOut: true })
    const whiteBlack = payload.variants.find((v) => v.id === 'Fwhite-Cblack')
    if (whiteBlack) whiteBlack.enabled = false
    const pickFirst = payload.options[1]
    if (pickFirst) pickFirst.values.unshift({ id: 'Cgrey', label: 'Grey', swatch: null } as never)
    payload.variants.push({ id: 'Fwhite-Cgrey', childProductId: 'Fwhite-Cgrey', optionValueIds: ['Fwhite', 'Cgrey'], enabled: true, inStock: false, price: 10, compareAtPrice: null, imageUrls: [] } as never)
    expect(withStrandedFilled(payload, { F: 'Fwhite', C: 'Cblack' })).toEqual({ F: 'Fwhite', C: 'Csilver' })
  })

  it('falls back to a sold-out stand-in only when nothing in stock fits', () => {
    const payload = mkPayload({ pickSoldOut: true, deadFrames: ['Csilver'] })
    const whiteBlack = payload.variants.find((v) => v.id === 'Fwhite-Cblack')
    if (whiteBlack) whiteBlack.enabled = false
    expect(withStrandedFilled(payload, { F: 'Fwhite', C: 'Cblack' })).toEqual({ F: 'Fwhite', C: 'Csilver' })
  })
})
