import {
  VariantOptionsPart, VariantPersonalisationPart, VariantPricePart, VariantAddToCartPart, VariantGalleryPart,
} from '@/modules/shop-variations/components/public/VariantParts'
import { currentProductSlug, packedBootstrapForCurrentProduct } from '@/modules/shop-variations/lib/variation-bootstrap'
import { resolveShopGalleryExtras } from '@/modules/shop/lib/gallery-media'
import { getResponsiveBreakpoints } from '@/lib/puck/responsiveValue'
import { getShopConfigCached } from '@/modules/shop/lib/config'
import { soldOutViewFromConfig } from '@/modules/shop/lib/sold-out'
import { calendarDateIn } from '@/lib/config/timezone'
import { getSiteTimezone } from '@/lib/config/timezone.server'
import {
  shopVariantOptionsPuckComponent,
  shopVariantPersonalisationPuckComponent,
  shopVariantPricePuckComponent,
  shopVariantAddToCartPuckComponent,
  shopVariantGalleryPuckComponent,
  type ShopVariantAddToCartProps,
  type ShopVariantOptionsProps,
  type ShopVariantPersonalisationProps,
  type ShopVariantPriceProps,
  type ShopVariantGalleryProps,
} from '@/modules/shop-variations/components/puck/variant-parts'

// Live (RSC) halves of the granular Product Detail blocks. Kept in their own file
// so the server-only payload lookup below - and the prisma reachable through it -
// is never statically reachable from the client Puck editor bundle; the editor
// halves and the Puck field config live in variant-parts.tsx, and the manifest's
// `rscImport` points here. Same split, and same reason, as shop's
// ShopProductDetail.rsc.tsx.
//
// Each block asks for the product being rendered rather than being told: Puck's
// <Render> passes a block only its own saved props, and shop - which knows
// nothing of options, quite deliberately - injects context into its own parts
// alone. The slug is recorded per request by our detail-parts provider as shop
// resolves it, so by the time any of these render it is already there. When it
// isn't, `initial` is null and the island fetches after mount exactly as before.

// `initial` travels packed (lib/variation-bootstrap-pack.ts) and the island
// unpacks it on the way into its store.
async function bootstrapProps(): Promise<{ slug: string | null; initial: Awaited<ReturnType<typeof packedBootstrapForCurrentProduct>> }> {
  return { slug: currentProductSlug(), initial: await packedBootstrapForCurrentProduct() }
}

// --- Options ---
export async function ShopVariantOptionsRsc(props: ShopVariantOptionsProps) {
  return (
    <VariantOptionsPart
      {...await bootstrapProps()}
      labelPlacement={props.labelPlacement}
      displayMode={props.displayMode}
      accordionInitial={props.accordionInitial}
      accordionOnSelect={props.accordionOnSelect}
      swatchDisplay={props.swatchDisplay}
      swatchPreview={props.swatchPreview}
      unavailable={props.unavailable}
      unavailableOrder={props.unavailableOrder}
      // Resolved here rather than in the island: the client bundle gets its own
      // copy of core's responsive module state and nothing ever sets it there.
      breakpoints={getResponsiveBreakpoints()}
    />
  )
}
export const shopVariantOptionsPuckRscComponent = { ...shopVariantOptionsPuckComponent, render: ShopVariantOptionsRsc }

// --- Personalisation ---
export async function ShopVariantPersonalisationRsc(props: ShopVariantPersonalisationProps) { return <VariantPersonalisationPart {...await bootstrapProps()} heading={props.heading} /> }
export const shopVariantPersonalisationPuckRscComponent = { ...shopVariantPersonalisationPuckComponent, render: ShopVariantPersonalisationRsc }

// --- Price ---
export async function ShopVariantPriceRsc(props: ShopVariantPriceProps) {
  return (
    <VariantPricePart
      {...await bootstrapProps()}
      showCompare={props.showCompare}
      showSave={props.showSave}
      showRrp={props.showRrp}
      align={props.align}
    />
  )
}
export const shopVariantPricePuckRscComponent = { ...shopVariantPricePuckComponent, render: ShopVariantPriceRsc }

// --- Add to cart ---
export async function ShopVariantAddToCartRsc(props: ShopVariantAddToCartProps) {
  // Shop's sold-out wording and the site's calendar day, so a sold-out
  // combination gets the same panel here as in shop's own buy area.
  const [boot, config, timezone] = await Promise.all([bootstrapProps(), getShopConfigCached(), getSiteTimezone()])
  return <VariantAddToCartPart {...boot} label={props.label} soldOut={soldOutViewFromConfig(config, calendarDateIn(new Date(), timezone))} />
}
export const shopVariantAddToCartPuckRscComponent = { ...shopVariantAddToCartPuckComponent, render: ShopVariantAddToCartRsc }

// --- Variant-aware gallery ---
// This block declares Gallery in `coveredSlots`, so where a layout carries it,
// shop's own Gallery part renders nothing at all. That makes this the only strip
// on the page, and therefore the only place a module's contributed gallery media
// (shop's `shop.gallery-media` point) can appear - resolve it here or installing
// such a module would do nothing on exactly the layouts that use this block.
export async function ShopVariantGalleryRsc(blockProps: ShopVariantGalleryProps) {
  const props = await bootstrapProps()
  const productId = props.initial?.payload.productId ?? null
  const extras = productId ? await resolveShopGalleryExtras(productId) : []
  return <VariantGalleryPart {...props} extras={extras} thumbSize={blockProps.thumbSize} />
}
export const shopVariantGalleryPuckRscComponent = { ...shopVariantGalleryPuckComponent, render: ShopVariantGalleryRsc }
