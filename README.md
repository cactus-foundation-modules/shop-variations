<p align="center">
  <img src="module-art.webp" alt="Shop Variations module" width="640" />
</p>

# Shop Variations module

Adds product options to the Cactus shop:

- **Variant matrices** (e.g. Size × Colour) where each combination is a real,
  hidden child product with its own price, SKU, barcode, stock, weight and
  image. The basket, checkout, orders, inventory and refunds all work unchanged
  because a variant is just an ordinary product row that never appears in the
  catalogue. Each option picks how it looks on the page: a dropdown, a row of
  pills, colour swatches, or **image swatches** - a thumbnail per value, chosen
  or uploaded from the shared media library, for the choices a colour can't
  describe (a wood grain, a fabric weave, a printed pattern), a **tick box** for
  a take-it-or-leave-it extra (give several the same group name and they show
  as one "Optional extras" section, a box for each), or a **RAL colour** picker - a few suggested
  colours plus a Custom RAL choice that opens the whole RAL Classic chart, and
  can itself sit behind a tick box when paint is optional. A combination can
  also be marked **Image up front** and, where the 3D module is installed,
  **3D up front** - independent switches that put its photographs (its first,
  unless the owner opens the row and picks others) and/or its model on the
  product's gallery before the shopper has chosen anything,
  and narrow to what is still on offer as they pick. The product's own
  photographs normally lead that gallery; a tick box at the foot of the
  product's **Images** tab turns it round, so the promoted variations lead and
  the product's own pictures sit behind them - which is what you want where the
  product's own shots are line drawings or a bare cut-out. On category pages, options
  ticked **Display in categories** summarise themselves on the product card via
  the `Card: Variation options` part; turn that part's **Preview the photo**
  setting on and hovering or tapping a value walks the tile's picture to that
  combination - and, since shop's carousel hands its active image to the card
  overlays, the 3D icon opens on the same variation.
- **Personalisation add-ons** (engraving text, gift messages, priced dropdowns,
  dates, file/artwork uploads) captured on the product page, priced
  server-side, and carried through to the order, emails and the member account
  area.

Both work on shop's stock Product Detail layout with no layout editing: shop
publishes a `shop.product-detail-parts` slot, and `lib/detail-parts-provider.ts`
claims any product that has options or add-ons, replacing shop's own gallery,
price and add-to-cart with variant-aware ones for that product only. Products
without options, and sites without this module, are untouched. The hand-placed
`ShopVariant*` Puck blocks remain for layouts you'd rather compose yourself.

Table prefix: `svr_`. Depends on the `shop` module (`>= 0.1.35`). Reuses shop's
`shop.products` permission and joins the existing **Shop** admin nav group.

Requires the shop capabilities added in shop `0.1.26`: the `catalogue_hidden`
product flag, the `shop.product-editor-sections` slot, and the
`shop.cart-line-resolver` line-metadata hook; plus `shop.product-detail-parts`,
added in shop `0.1.35`.
