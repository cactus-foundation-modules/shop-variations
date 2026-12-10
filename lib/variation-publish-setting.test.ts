// Settings > "Publish every option combination to search engines", switched
// off: the sitemap lists no combination addresses and the canonical tag folds
// every one back onto the listing. On (the default), both behave as before.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { VariantSelectorPayload } from '@/modules/shop-variations/lib/types'
import type { ShpProduct } from '@/modules/shop/lib/types'

const settings = vi.hoisted(() => ({ publish: true }))
const searchParams = vi.hoisted(() => ({ current: null as Record<string, string> | null }))
const queries = vi.hoisted(() => ({ count: 0 }))

vi.mock('@/modules/shop-variations/lib/db/settings', () => ({ publishesVariationUrls: async () => settings.publish }))
vi.mock('@/modules/shop/lib/product-page-params', () => ({ currentProductPageSearchParams: () => searchParams.current }))
vi.mock('@/modules/shop/lib/config', () => ({
  getShopConfigCached: async () => ({ shopStatus: 'OPEN', productUrlStyle: 'SHOP', outOfStockVisibility: 'SHOW' }),
}))
vi.mock('@/lib/db/prisma', () => ({
  prisma: { $queryRaw: async () => { queries.count++; return [] } },
}))
vi.mock('@/modules/shop-variations/lib/variation-bootstrap', () => ({
  getVariationBootstrap: async () => ({
    payload: {
      productId: 'p', basePrice: 100, baseImages: [], addons: [],
      options: [
        { id: 'A', name: 'Arms', controlType: 'PILL', requiresPreviousOption: false, values: [
          { id: 'A1', label: 'No Arms', slug: 'no-arms', swatch: null },
          { id: 'A2', label: 'Loop Arms', slug: 'loop-arms', swatch: null },
        ] },
      ],
      variants: [
        { id: 'a', childProductId: 'c-a', optionValueIds: ['A1'], enabled: true, inStock: true, price: 100, compareAtPrice: null, imageUrls: [] },
        { id: 'b', childProductId: 'c-b', optionValueIds: ['A2'], enabled: true, inStock: true, price: 120, compareAtPrice: null, imageUrls: [] },
      ],
    } as unknown as VariantSelectorPayload,
  }),
}))

const { shopVariationsCanonicalQuery } = await import('@/modules/shop-variations/lib/canonical-query-provider')
const { getPublicSitemapEntries } = await import('@/modules/shop-variations/lib/sitemap')

const PRODUCT = { id: 'p', slug: 'chair' } as unknown as ShpProduct

beforeEach(() => {
  settings.publish = true
  searchParams.current = { arms: 'loop-arms' }
  queries.count = 0
})

describe('publish every option combination', () => {
  it('on: the canonical names the combination', async () => {
    expect(await shopVariationsCanonicalQuery.resolve(PRODUCT)).toBe('arms=loop-arms')
  })

  it('off: the canonical provider declines, so the page folds onto the listing', async () => {
    settings.publish = false
    expect(await shopVariationsCanonicalQuery.resolve(PRODUCT)).toBeNull()
  })

  it('off: the sitemap adds no combination addresses and reads nothing', async () => {
    settings.publish = false
    expect(await getPublicSitemapEntries('https://shop.example')).toEqual([])
    expect(queries.count).toBe(0)
  })

  it('on: the sitemap goes on to read the variation matrix', async () => {
    await getPublicSitemapEntries('https://shop.example')
    expect(queries.count).toBeGreaterThan(0)
  })
})
