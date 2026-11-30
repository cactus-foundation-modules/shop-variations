// Each combination's money and code in the shop's STORED terms, for the
// structured-data seams shop asks us about.
//
// Why not the selector payload's figures: those are converted to the side of
// tax the storefront PRINTS on (lib/variants-service.ts), because that is what
// the option controls show. Structured data has to be quoted tax-inclusive
// whatever the page prints, and shop does that conversion itself from stored
// terms (its makeGrossAdjuster). Handing it a figure that has already been
// converted once converts it twice on any shop whose stored side and printed
// side differ - a net catalogue printed gross would publish VAT on top of VAT.
// So the seams read the rows here, through shop's own effectivePrice, exactly as
// the card-price provider does.
//
// Also the only place a combination's own SKU is read for markup. The payload
// withholds it from shoppers (it is null there unless staff are looking), and
// the product feeds already publish it, so the page's markup reads it from the
// row rather than from whoever happens to be viewing.
import { getShopConfigCached } from '@/modules/shop/lib/config'
import { effectivePrice, isOnSale, isPriceTypeEnabled } from '@/modules/shop/lib/pricing'
import { getChildProductFields } from '@/modules/shop-variations/lib/db/variants'

export type StoredVariantMoney = {
  /** What it is charged, sale price included where sale prices are on. */
  price: number
  /** Its own normal price while it is reduced, else null. */
  compareAtPrice: number | null
  /** Its RRP where the shop shows retail prices at all, else null. */
  retailPrice: number | null
  sku: string | null
}

/** Keyed by child product id. A child whose row has gone is simply absent. */
export async function getStoredVariantMoney(childProductIds: string[]): Promise<Map<string, StoredVariantMoney>> {
  const out = new Map<string, StoredVariantMoney>()
  if (childProductIds.length === 0) return out
  const [{ enabledPriceTypes }, fields] = await Promise.all([
    getShopConfigCached(),
    getChildProductFields(childProductIds),
  ])
  const retailShown = isPriceTypeEnabled(enabledPriceTypes, 'retail')
  for (const [id, child] of fields) {
    out.set(id, {
      price: effectivePrice(child, enabledPriceTypes),
      compareAtPrice: isOnSale(child, enabledPriceTypes) ? child.price : null,
      retailPrice: retailShown ? child.retailPrice : null,
      sku: child.sku?.trim() || null,
    })
  }
  return out
}
