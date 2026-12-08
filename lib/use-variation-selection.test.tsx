// @vitest-environment jsdom
// The store is seeded during render, on every island, on every render. Anything
// that seed step does which notifies the islands re-renders them all, which seeds
// again - so it must notify only on a real change, or the first pick sends the
// page into an endless render loop and the whole product page falls over.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { VariantSelectorPayload, VariationBootstrap } from '@/modules/shop-variations/lib/types'

const current = vi.hoisted(() => ({ bootstrap: null as unknown }))

vi.mock('@/modules/shop-variations/lib/variation-bootstrap-pack', () => ({
  unpackVariationBootstrap: () => current.bootstrap,
}))
vi.mock('@/modules/shop/components/public/cart', () => ({ addToCart: vi.fn() }))

const { useVariationSelection, setOptionValue, resetOptionValues } = await import('@/modules/shop-variations/lib/use-variation-selection')

function mkPayload(): VariantSelectorPayload {
  const v = (id: string, ids: string[]) => ({
    id, childProductId: `child-${id}`, optionValueIds: ids, enabled: true, inStock: true,
    price: 100, compareAtPrice: null, retailPrice: null, imageUrls: [],
  })
  return {
    productId: 'p', productName: 'Chair', basePrice: 100, baseImages: [], addons: [],
    options: [
      { id: 'A', name: 'Arms', controlType: 'PILL', requiresPreviousOption: false, values: [
        { id: 'A1', label: 'None', slug: 'none', swatch: null },
        { id: 'A2', label: 'Loop', slug: 'loop', swatch: null },
      ] },
      { id: 'U', name: 'Colour', controlType: 'SWATCH', requiresPreviousOption: false, values: [
        { id: 'U1', label: 'Black', slug: 'black', swatch: null },
        { id: 'U2', label: 'Red', slug: 'red', swatch: null },
      ] },
    ],
    variants: [v('a', ['A1', 'U1']), v('b', ['A2', 'U1']), v('c', ['A2', 'U2']), v('d', ['A1', 'U2'])],
  } as unknown as VariantSelectorPayload
}

let slugN = 0
let renders = 0
let last: ReturnType<typeof useVariationSelection> | null = null
let root: Root
let host: HTMLDivElement

function record(sel: ReturnType<typeof useVariationSelection>): void {
  renders += 1
  last = sel
}

function Island({ slug, onRender }: { slug: string; onRender: typeof record }) {
  onRender(useVariationSelection(slug, {} as never))
  return null
}

beforeAll(() => {
  ;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  renders = 0
  last = null
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function mount(bootstrap: VariationBootstrap): Promise<string> {
  current.bootstrap = bootstrap
  const slug = `chair-${++slugN}`
  await act(async () => {
    root.render(<><Island slug={slug} onRender={record} /><Island slug={slug} onRender={record} /><Island slug={slug} onRender={record} /></>)
  })
  return slug
}

describe('useVariationSelection seeding', () => {
  it('a pick re-renders each island a bounded number of times, not forever', async () => {
    const slug = await mount({ payload: mkPayload(), currencySymbol: '£' })
    renders = 0
    await act(async () => { setOptionValue(slug, 'A', 'A2') })
    expect(last?.optionValues.A).toBe('A2')
    expect(renders).toBeLessThanOrEqual(6)
    renders = 0
    await act(async () => { setOptionValue(slug, 'U', 'U2') })
    expect(last?.optionValues.U).toBe('U2')
    expect(renders).toBeLessThanOrEqual(6)
  })

  it('opens on a shared link’s picks', async () => {
    await mount({ payload: mkPayload(), currencySymbol: '£', preselectOptionValueIds: ['A2', 'U2'] })
    expect(last?.optionValues).toMatchObject({ A: 'A2', U: 'U2' })
  })

  it('a reset stays reset rather than snapping back to the link’s picks', async () => {
    const slug = await mount({ payload: mkPayload(), currencySymbol: '£', preselectOptionValueIds: ['A2', 'U2'] })
    await act(async () => { resetOptionValues(slug) })
    expect(last?.optionValues).toEqual({})
  })
})

describe('useVariationSelection part-made preview', () => {
  // Arms then Colour. Variant b (Loop, Black) has no photos; c (Loop, Red) has.
  function withPhotos(): VariantSelectorPayload {
    const p = mkPayload()
    p.variants = p.variants.map((v) => (v.id === 'c' ? { ...v, imageUrls: ['/red-loop.jpg'] } : v))
    return p
  }

  it('shows nothing of a variation before anything is picked', async () => {
    await mount({ payload: withPhotos(), currencySymbol: '£' })
    expect(last?.variantImages).toEqual([])
    expect(last?.previewChildIds).toEqual([])
  })

  it('one pick leads with the first matching variation that has photos', async () => {
    const slug = await mount({ payload: withPhotos(), currencySymbol: '£' })
    await act(async () => { setOptionValue(slug, 'A', 'A2') })
    expect(last?.variant).toBeNull()
    expect(last?.variantImages).toEqual(['/red-loop.jpg'])
    expect(last?.image).toBe('/red-loop.jpg')
    expect(last?.previewChildIds).toEqual(['child-b', 'child-c'])
  })

  it('a resolved variation with no photos of its own shows none, as before', async () => {
    const slug = await mount({ payload: withPhotos(), currencySymbol: '£' })
    await act(async () => { setOptionValue(slug, 'A', 'A2') })
    await act(async () => { setOptionValue(slug, 'U', 'U1') })
    expect(last?.variant?.id).toBe('b')
    expect(last?.variantImages).toEqual([])
    expect(last?.previewChildIds).toEqual([])
  })

  // Size, then a power-module tick box. The box fills itself with "without" on an
  // untouched page, and that answer alone must not count as the shopper choosing:
  // the page opens on the owner's gallery, not the matrix's first photographed row.
  function withTickBox(): VariantSelectorPayload {
    const v = (id: string, ids: string[], imageUrls: string[]) => ({
      id, childProductId: `child-${id}`, optionValueIds: ids, enabled: true, inStock: true,
      price: 100, compareAtPrice: null, retailPrice: null, imageUrls,
    })
    return {
      productId: 'p', productName: 'Table', basePrice: 100, baseImages: [{ url: '/room.jpg', alt: '' }], addons: [],
      options: [
        { id: 'S', name: 'Size', controlType: 'PILL', requiresPreviousOption: false, values: [
          { id: 'S1', label: '180cm', slug: '180', swatch: null },
          { id: 'S2', label: '240cm', slug: '240', swatch: null },
        ] },
        { id: 'P', name: 'Power', controlType: 'CHECKBOX', requiresPreviousOption: false, values: [
          { id: 'P0', label: 'No Module', slug: 'none', swatch: null },
          { id: 'P1', label: 'Power Module', slug: 'power', swatch: null },
        ] },
      ],
      variants: [
        v('a', ['S1', 'P0'], ['/180-none.jpg']), v('b', ['S1', 'P1'], []),
        v('c', ['S2', 'P0'], ['/240-none.jpg']), v('d', ['S2', 'P1'], []),
      ],
    } as unknown as VariantSelectorPayload
  }

  it('an untouched tick box does not stand in for a pick', async () => {
    await mount({ payload: withTickBox(), currencySymbol: '£' })
    expect(last?.optionValues.P).toBe('P0')
    expect(last?.variantImages).toEqual([])
    expect(last?.previewChildIds).toEqual([])
    expect(last?.image).toBe('/room.jpg')
  })

  it('a real pick still previews, with the box’s "without" counted alongside it', async () => {
    const slug = await mount({ payload: withTickBox(), currencySymbol: '£' })
    await act(async () => { setOptionValue(slug, 'S', 'S2') })
    // Size plus the defaulted box answers every option, so this resolves outright.
    expect(last?.variant?.id).toBe('c')
    expect(last?.image).toBe('/240-none.jpg')
  })
})
