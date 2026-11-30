// The `shop.product-variant-group` provider. Shop asks what combinations a
// listing comes in, so its structured data can publish a schema.org
// ProductGroup with one variant per combination instead of a lone Product with
// a price range - which said nothing at all about which options exist, so an
// assistant reading the page could not tell whether the chair came with arms.
//
// Every combination listed here is one the sitemap also lists, at the same
// address: enabled, with a child row of its own, and with an unambiguous
// address from variationCanonicalQuery (lib/url-selection.ts) - the one
// function the sitemap, the canonical tag and the feeds all spell addresses
// with. A combination the sitemap would leave out is left out here too, so the
// markup never points a crawler at a page that would not resolve.
//
// Options, labels, stock and pictures come from the same per-request payload
// the option controls are drawn from (getVariationBootstrap is cache()d, so
// this costs that payload nothing extra). Money and codes come from the rows in
// stored terms - see lib/stored-variant-money.ts for why not the payload's.
//
// Which combinations make the page, how many, and which option becomes a
// schema.org `color` is shop's decision (its lib/product-jsonld.ts), not ours:
// this hands over everything and lets shop's rules apply.
//
// The contract types are declared here rather than imported from shop's
// lib/product-variant-group.ts. Structurally identical, so shop's resolver
// accepts this provider; and with no import of that file, this module still
// builds against a shop that predates it (where nothing asks, and this simply
// never runs) - no build-order dependency between the two releases.
//
// Server-safe: prisma via the payload and the row read, nothing client-side.
import type { ShpProduct } from '@/modules/shop/lib/types'
import { getVariationBootstrap } from '@/modules/shop-variations/lib/variation-bootstrap'
import { variationCanonicalQuery } from '@/modules/shop-variations/lib/url-selection'
import { getStoredVariantMoney } from '@/modules/shop-variations/lib/stored-variant-money'

type VariantGroupMember = {
  productId: string
  choices: Array<{ option: string; value: string }>
  sku: string | null
  canonicalQuery: string
  price: number
  compareAtPrice: number | null
  retailPrice: number | null
  inStock: boolean
  imageUrls: string[]
}

type VariantGroup = { options: string[]; members: VariantGroupMember[] }

export const shopVariationsVariantGroup = {
  async resolve(product: ShpProduct): Promise<VariantGroup | null> {
    const bootstrap = await getVariationBootstrap(product.slug)
    if (!bootstrap) return null
    const { payload } = bootstrap
    // Add-ons alone is not a group: there is one thing to buy, and the plain
    // Product already describes it.
    if (payload.options.length === 0 || payload.variants.length === 0) return null

    const enabled = payload.variants.filter((v) => v.enabled)
    if (enabled.length === 0) return null
    const money = await getStoredVariantMoney(enabled.map((v) => v.childProductId))

    const members: VariantGroupMember[] = []
    for (const variant of enabled) {
      const stored = money.get(variant.childProductId)
      if (!stored) continue
      const canonicalQuery = variationCanonicalQuery(payload.options, variant.optionValueIds)
      if (!canonicalQuery) continue
      // Walked option by option, so a combination's picks come out in the
      // listing's display order whatever order its value ids are stored in.
      const held = new Set(variant.optionValueIds)
      const choices: VariantGroupMember['choices'] = []
      for (const option of payload.options) {
        const value = option.values.find((v) => held.has(v.id))
        const label = value?.label.trim()
        if (label) choices.push({ option: option.name, value: label })
      }
      if (choices.length === 0) continue
      members.push({
        productId: variant.childProductId,
        choices,
        sku: stored.sku,
        canonicalQuery,
        price: stored.price,
        compareAtPrice: stored.compareAtPrice,
        retailPrice: stored.retailPrice,
        inStock: variant.inStock,
        imageUrls: variant.imageUrls,
      })
    }
    if (members.length === 0) return null
    return { options: payload.options.map((o) => o.name), members }
  },
}
