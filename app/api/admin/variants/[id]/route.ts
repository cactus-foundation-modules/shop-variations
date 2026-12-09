import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireShopUser } from '@/modules/shop/lib/access'
import { updateProduct, setProductMedia, deleteProduct, getProductMedia } from '@/modules/shop/lib/db/products'
import { reorganiseProductMedia } from '@/modules/shop/lib/media/product-media'
import { VARIATIONS_FOLDER } from '@/modules/shop-variations/lib/media-folder'
import { getVariantById, setVariantEnabled, setVariantShowImageInGallery, setVariantShowModelInGallery, setVariantGalleryImageUrls } from '@/modules/shop-variations/lib/db/variants'

const Body = z.object({
  price: z.number().nonnegative().optional(),
  // The optional price types, which the grid only offers for the ones the shop
  // has switched on. Nullable: clearing a variant's sale price has to be
  // possible, and is not the same as setting it to nothing-pence.
  salePrice: z.number().nonnegative().nullable().optional(),
  retailPrice: z.number().nonnegative().nullable().optional(),
  tradePrice: z.number().nonnegative().nullable().optional(),
  costPrice: z.number().nonnegative().nullable().optional(),
  sku: z.string().max(120).nullable().optional(),
  // The code to order this variation under while it is on offer. Not unique, and
  // never a match key - the SKU stays the identity.
  saleSku: z.string().max(120).nullable().optional(),
  barcode: z.string().max(120).nullable().optional(),
  supplier: z.string().max(200).nullable().optional(),
  trackInventory: z.boolean().optional(),
  stockCount: z.number().int().nullable().optional(),
  // The day this variation is due back while sold out, YYYY-MM-DD. Null clears it.
  restockExpectedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  // The fewest of this combination sold in one go. Null clears it, which means
  // "follow the product's own figure" rather than "one at a time".
  minOrderQuantity: z.number().int().min(1).nullable().optional(),
  // Whether the shop takes this combination back. Null clears it, which means
  // "follow the listing" rather than "yes" - the same tri-state the column is.
  returnable: z.boolean().nullable().optional(),
  returnsDiscretionary: z.boolean().nullable().optional(),
  weight: z.number().nonnegative().nullable().optional(),
  // Money already inside this combination's price that comes back off once the
  // basket holds enough of its supplier's goods. Null clears it - "this one
  // carries nothing" - and it is never inherited from the listing, because the
  // basket charges the variation's own row and reads the amount off that.
  orderSizeDeduction: z.number().nonnegative().nullable().optional(),
  enabled: z.boolean().optional(),
  // Whether this variation's first picture, and separately its 3D model, are
  // promoted onto the parent's gallery before the shopper has chosen anything.
  // Independent switches.
  showImageInGallery: z.boolean().optional(),
  showModelInGallery: z.boolean().optional(),
  // Every media URL for this variant, in the order they should appear, or an
  // empty array to clear them. The first is the variant's primary image.
  imageUrls: z.array(z.string().url()).optional(),
  // Which of those go up front while "Image up front" is on, by URL. Empty is
  // "the first photo". Anything not among the variant's images once this save
  // is done is dropped rather than stored.
  galleryImageUrls: z.array(z.string().url()).optional(),
})

// Per-variant edit. Scalar fields live on the hidden child product and go
// through shop's updateProduct/setProductMedia so inventory stays consistent;
// `enabled`, `showImageInGallery` and `showModelInGallery` live on the variant
// mapping.
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireShopUser('shop.products')
  if (gate.error) return gate.error
  const { id } = await params

  const variant = await getVariantById(id)
  if (!variant) return NextResponse.json({ error: 'Variant not found' }, { status: 404 })

  const parsed = Body.safeParse(await request.json())
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request' }, { status: 400 })
  const data = parsed.data

  const productFields: Parameters<typeof updateProduct>[1] = {}
  if (data.price !== undefined) productFields.price = data.price
  if (data.salePrice !== undefined) productFields.salePrice = data.salePrice
  if (data.retailPrice !== undefined) productFields.retailPrice = data.retailPrice
  if (data.tradePrice !== undefined) productFields.tradePrice = data.tradePrice
  if (data.costPrice !== undefined) productFields.costPrice = data.costPrice
  if (data.sku !== undefined) productFields.sku = data.sku
  if (data.saleSku !== undefined) productFields.saleSku = data.saleSku
  if (data.barcode !== undefined) productFields.barcode = data.barcode
  if (data.supplier !== undefined) productFields.supplier = data.supplier
  if (data.trackInventory !== undefined) productFields.trackInventory = data.trackInventory
  if (data.stockCount !== undefined) productFields.stockCount = data.stockCount
  if (data.restockExpectedDate !== undefined) productFields.restockExpectedDate = data.restockExpectedDate
  // A minimum of one is no minimum, so it is stored as nothing - the same
  // normalisation the product editor does, so the two cannot disagree.
  if (data.minOrderQuantity !== undefined) productFields.minOrderQuantity = data.minOrderQuantity != null && data.minOrderQuantity > 1 ? data.minOrderQuantity : null
  if (data.weight !== undefined) productFields.weight = data.weight
  // Zero is not a deduction, and a stored 0 reads as "decided on nothing" where
  // a blank reads as "not stamped". Normalised to null so the two cannot drift,
  // matching how the rule module reads them (both mean no amount).
  if (data.orderSizeDeduction !== undefined) productFields.orderSizeDeduction = data.orderSizeDeduction != null && data.orderSizeDeduction > 0 ? data.orderSizeDeduction : null
  // Passed through as given, blank included: a null here is the owner clearing
  // the cell back to "as the listing says", which is a different thing from
  // ticking it returnable and has to survive the round trip.
  if (data.returnable !== undefined) productFields.returnable = data.returnable
  if (data.returnsDiscretionary !== undefined) productFields.returnsDiscretionary = data.returnsDiscretionary
  if (Object.keys(productFields).length > 0) await updateProduct(variant.childProductId, productFields)

  if (data.imageUrls !== undefined) {
    // Duplicates would show up twice in the storefront strip, and the picker can
    // hand us one if the admin adds the same library item in two goes.
    const urls = data.imageUrls.filter((u, i, arr) => arr.indexOf(u) === i)
    await setProductMedia(variant.childProductId, urls.map((url, i) => ({ type: 'IMAGE' as const, url, isPrimary: i === 0 })))
    // File the variant's images under the parent product, in its `variations`
    // subfolder, so every image for a product - its own and its variants' - sits
    // in one place without the variants' hundred burying the listing's three.
    // The child is a hidden product with no categories of its own, so left to
    // itself it would land under "Uncategorised"; passing the parent as the
    // folder owner keeps the name (from the child's unique slug) but borrows the
    // parent's folder.
    if (urls.length > 0) {
      await reorganiseProductMedia(variant.childProductId, {
        folderProductId: variant.productId,
        subfolder: VARIATIONS_FOLDER,
      })
    }
  }

  if (data.enabled !== undefined) await setVariantEnabled(id, data.enabled)
  if (data.showImageInGallery !== undefined) await setVariantShowImageInGallery(id, data.showImageInGallery)
  if (data.showModelInGallery !== undefined) await setVariantShowModelInGallery(id, data.showModelInGallery)
  // Checked against the images the variant carries AFTER any imageUrls change
  // above, so a photo removed in the same save cannot linger as a pick. Also
  // re-checked when only the images changed, for the same reason.
  if (data.galleryImageUrls !== undefined || data.imageUrls !== undefined) {
    const current = (await getProductMedia(variant.childProductId)).filter((m) => m.type === 'IMAGE').map((m) => m.url)
    const wanted = data.galleryImageUrls ?? variant.galleryImageUrls ?? []
    await setVariantGalleryImageUrls(id, wanted.filter((url, i, arr) => current.includes(url) && arr.indexOf(url) === i))
  }

  return NextResponse.json({ ok: true })
}

// Delete a single variant. The row a shopper never picks (one of hundreds a big
// matrix throws up) can go on its own, without rebuilding the lot. Deleting the
// hidden child product cascades the svr_variants + svr_variant_values rows away,
// the same path clear-variants takes per row. Gated on shop.products.
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const gate = await requireShopUser('shop.products')
  if (gate.error) return gate.error
  const { id } = await params

  const variant = await getVariantById(id)
  if (!variant) return NextResponse.json({ error: 'Variant not found' }, { status: 404 })

  await deleteProduct(variant.childProductId)

  return NextResponse.json({ ok: true })
}
