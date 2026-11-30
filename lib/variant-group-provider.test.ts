// What a listing comes in, as the product page's ProductGroup markup reads it.
//
// The contract worth pinning: every enabled combination with an address of its
// own, its picks in the listing's display order, its money from the row rather
// than the printed payload - and nothing at all for a product with no options.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { VariantSelectorPayload } from '@/modules/shop-variations/lib/types'
import type { ShpProduct } from '@/modules/shop/lib/types'

const bootstrap = vi.hoisted(() => ({ payload: null as VariantSelectorPayload | null }))
const stored = vi.hoisted(() => ({ rows: new Map<string, { price: number; compareAtPrice: number | null; retailPrice: number | null; sku: string | null }>() }))

vi.mock('@/modules/shop-variations/lib/variation-bootstrap', () => ({
  getVariationBootstrap: async () => (bootstrap.payload ? { payload: bootstrap.payload } : null),
}))
vi.mock('@/modules/shop-variations/lib/stored-variant-money', () => ({
  getStoredVariantMoney: async (ids: string[]) => new Map(ids.flatMap((id) => (stored.rows.has(id) ? [[id, stored.rows.get(id)!]] : []))),
}))

const { shopVariationsVariantGroup } = await import('@/modules/shop-variations/lib/variant-group-provider')

function mkPayload(): VariantSelectorPayload {
  const v = (id: string, ids: string[], extra: Partial<{ enabled: boolean; inStock: boolean; imageUrls: string[] }> = {}) => ({
    id,
    childProductId: `child-${id}`,
    optionValueIds: ids,
    enabled: extra.enabled ?? true,
    inStock: extra.inStock ?? true,
    // The printed figures, deliberately different from the rows below so a test
    // can tell which one came through.
    price: 999,
    compareAtPrice: null,
    retailPrice: null,
    imageUrls: extra.imageUrls ?? [],
  })
  return {
    productId: 'p',
    basePrice: 100,
    baseImages: [],
    addons: [],
    options: [
      { id: 'A', name: 'Arm Option', controlType: 'PILL', requiresPreviousOption: false, values: [
        { id: 'A1', label: 'No Arms', slug: 'no-arms', swatch: null },
        { id: 'A2', label: 'Loop Arms', slug: 'loop-arms', swatch: null },
      ] },
      { id: 'U', name: 'Upholstery Colour', controlType: 'SWATCH', requiresPreviousOption: false, values: [
        { id: 'U1', label: 'Black', slug: 'black', swatch: null },
        { id: 'U2', label: 'Ginseng Chilli', slug: 'ginseng-chilli', swatch: null },
      ] },
    ],
    variants: [
      // Value ids stored colour-first: the picks must still come out arms-first.
      v('a', ['U1', 'A1']),
      v('b', ['A2', 'U1'], { imageUrls: ['/media/loop-black.webp'] }),
      v('c', ['A2', 'U2'], { inStock: false }),
      v('d', ['A1', 'U2'], { enabled: false }),
      // Answers only one of the two options: no address of its own, so left out
      // exactly as the sitemap leaves it out.
      v('e', ['A1']),
    ],
  } as unknown as VariantSelectorPayload
}

const PRODUCT = { id: 'p', slug: 'task-chair' } as unknown as ShpProduct
type Row = { price: number; compareAtPrice: number | null; retailPrice: number | null; sku: string | null }
const row = (price: number, sku: string | null = null): Row => ({ price, compareAtPrice: null, retailPrice: null, sku })

beforeEach(() => {
  bootstrap.payload = mkPayload()
  stored.rows = new Map<string, Row>([
    ['child-a', row(90.83, 'TC-NA-BLK')],
    ['child-b', { price: 105, compareAtPrice: 116.67, retailPrice: 173.33, sku: 'TC-LA-BLK' }],
    ['child-c', row(105)],
    ['child-d', row(90.83)],
    ['child-e', row(90.83)],
  ])
})

describe('shopVariationsVariantGroup', () => {
  it('lists every enabled combination with an address, picks in display order', async () => {
    const out = await shopVariationsVariantGroup.resolve(PRODUCT)
    expect(out?.options).toEqual(['Arm Option', 'Upholstery Colour'])
    expect(out?.members.map((m) => m.productId)).toEqual(['child-a', 'child-b', 'child-c'])
    expect(out?.members[0]).toEqual({
      productId: 'child-a',
      choices: [{ option: 'Arm Option', value: 'No Arms' }, { option: 'Upholstery Colour', value: 'Black' }],
      sku: 'TC-NA-BLK',
      canonicalQuery: 'arm-option=no-arms&upholstery-colour=black',
      price: 90.83,
      compareAtPrice: null,
      retailPrice: null,
      inStock: true,
      imageUrls: [],
    })
  })

  it('takes money and codes from the row, stock and pictures from the payload', async () => {
    const out = await shopVariationsVariantGroup.resolve(PRODUCT)
    const b = out?.members.find((m) => m.productId === 'child-b')
    expect(b).toMatchObject({ price: 105, compareAtPrice: 116.67, retailPrice: 173.33, sku: 'TC-LA-BLK', imageUrls: ['/media/loop-black.webp'] })
    expect(out?.members.find((m) => m.productId === 'child-c')?.inStock).toBe(false)
  })

  it('leaves out a combination whose row has gone', async () => {
    stored.rows.delete('child-b')
    const out = await shopVariationsVariantGroup.resolve(PRODUCT)
    expect(out?.members.map((m) => m.productId)).toEqual(['child-a', 'child-c'])
  })

  it('declines a product with no variations', async () => {
    bootstrap.payload = null
    expect(await shopVariationsVariantGroup.resolve(PRODUCT)).toBeNull()
  })

  it('declines a product with add-ons but no options', async () => {
    bootstrap.payload = { ...mkPayload(), options: [], variants: [] } as unknown as VariantSelectorPayload
    expect(await shopVariationsVariantGroup.resolve(PRODUCT)).toBeNull()
  })

  it('declines when every combination is switched off', async () => {
    const payload = mkPayload()
    for (const variant of payload.variants) (variant as { enabled: boolean }).enabled = false
    bootstrap.payload = payload
    expect(await shopVariationsVariantGroup.resolve(PRODUCT)).toBeNull()
  })
})
