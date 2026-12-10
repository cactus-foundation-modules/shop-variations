// Domain types for the shop-variations $queryRaw data layer. Column names in
// migrations/001_initial.sql are the source of truth; these describe the
// camelCase shape callers see.

import type { ReturnsPolicy } from '@/modules/shop/lib/returnable'
import type { ProductTaxView } from '@/modules/shop/lib/tax-view-shared'

// CHECKBOX is the tick box for a yes-or-nothing extra (a power module, a
// headrest): an option with exactly two values, one of which means "without".
// Unticked is that value, chosen for the shopper; ticked is the other one. See
// tickBoxValues in selection-logic.ts for how the two are told apart.
//
// RAL is a paint colour from the RAL Classic chart: the owner's suggested colours
// are ordinary values, and a value labelled "Custom RAL" opens the rest of the
// chart to the shopper. See lib/ral-option.ts.
export type SvrControlType = 'DROPDOWN' | 'SWATCH' | 'PILL' | 'IMAGE' | 'CHECKBOX' | 'RAL'

// Every control type, in the order the admin lists them. Kept here so the APIs'
// validators and the pickers can never disagree about what exists.
export const SVR_CONTROL_TYPES = ['DROPDOWN', 'PILL', 'SWATCH', 'IMAGE', 'CHECKBOX', 'RAL'] as const satisfies readonly SvrControlType[]

// Cap on the swatch column at the API edge. Roomy because an IMAGE swatch stores
// a media-library url, and the hosted ones carry a folder path and a cache-busting
// suffix - a limit sized for "#ff0000" would reject perfectly ordinary pictures.
export const SWATCH_MAX_LENGTH = 1000

export type SvrOption = {
  id: string
  productId: string
  name: string
  controlType: SvrControlType
  position: number
  // When true the storefront holds this option back until the option before it
  // (in display order) has a value chosen. Dormant on the first option, which
  // has nothing before it - see isOptionVisible in selection-logic.ts.
  requiresPreviousOption: boolean
  // Where the option came from when it was not typed by hand: the extension-point
  // provider that supplied it and that provider's own ref for the source. Both
  // null on a hand-made option. Set together or not at all.
  sourceProvider: string | null
  sourceRef: string | null
  // True when the name above was chosen by the owner rather than inherited from
  // the source. One source can be added to a product more than once (a frame
  // colour and a seat colour off one Colour attribute), and since names must be
  // unique per product all but one of those copies is renamed - so a refresh
  // must stop offering the source's name back once this is set.
  nameOverridden: boolean
  // Whether this option also summarises itself on the product card in a grid -
  // the swatches, or a comma-separated list of value labels, under the product's
  // name. Off until the owner asks for it, per option. See card-options-provider.ts.
  cardDisplay: boolean
  // What to call the option on a card, when the product page's name is too long
  // for a tile. Null (and empty) fall back to `name`.
  cardLabel: string | null
  // How many values a card shows before the "+4" marker. Null shows every value
  // and never marks an overflow.
  cardLimit: number | null
  // The other way to cap them: fill exactly this many lines of the tile (1-6),
  // however many values that is at whatever width the card is drawn. The browser
  // does the counting, since only it knows the width. Wins over cardLimit when
  // both are set; null falls back to the cardLimit rule.
  cardFitLines: number | null
  // A line of the owner's own words shown with the custom choice ("adds five
  // working days"). Only the RAL type reads it; null shows nothing. Optional so
  // other modules that build option objects of their own (test fixtures, the
  // modular configurator) keep compiling against this type unchanged.
  customNote?: string | null
  // Tick-box options sharing a group label are drawn as one section of the
  // picker under that label ("Optional extras"), a tick box per option. Only
  // plain two-value tick boxes read it (see lib/option-groups.ts); null, or any
  // other kind of option, draws on its own. Optional for the same reason as
  // customNote.
  groupLabel?: string | null
}

export type SvrOptionValue = {
  id: string
  optionId: string
  label: string
  // The value's identity within its option. Labels may repeat (two "Black"s told
  // apart by their swatches); slugs may not. The spreadsheet round-trip writes
  // each value cell as "(slug)Label" so a sheet can name either one.
  slug: string
  // What the control shows beside the label: a hex colour for SWATCH, an image
  // url for IMAGE. Null for DROPDOWN/PILL, and for a SWATCH/IMAGE value nobody
  // has given one to yet - both of those render as the bare label.
  swatch: string | null
  // The url of a small rendition of an IMAGE swatch, for the product page's
  // option swatches and the big preview on hovering one - the full-size original
  // stays in `swatch` for the 3D module to paint at true scale. Null (or absent,
  // on rows read before migration 013) means no small copy exists and renderers
  // fall back to `swatch`.
  swatchSmall?: string | null
  // The url of a tiny rendition, for the dots on category cards. Null (or absent,
  // on rows read before migration 017) means renderers fall back through
  // `swatchSmall` to `swatch`.
  swatchTiny?: string | null
  position: number
  // Ids of OTHER values on this listing, any one of which must be in the basket for
  // this value to be checked out (a reception desk's extension needs a desk). Empty
  // for no rule. See migration 019 and lib/cart-requirements.ts.
  requiresValueIds?: string[]
  // The source value this one was copied from, opaque here. Null on a value added
  // by hand, which a refresh then leaves alone.
  sourceRef: string | null
}

export type SvrOptionWithValues = SvrOption & { values: SvrOptionValue[] }

export type SvrVariant = {
  id: string
  productId: string
  childProductId: string
  enabled: boolean
  // Whether this variation's own photo, and separately its own 3D model, are
  // promoted onto the parent product's gallery while the shopper has chosen
  // nothing. Independent flags - a variation worth showing off for its photo is
  // not always the one worth leading with in 3D. Off for all but the handful an
  // owner picks out - see migration 011.
  showImageInGallery: boolean
  showModelInGallery: boolean
  // Where this variation's promoted photo sits in the parent's gallery: its index
  // in the finished strip, the parent's own pictures counted in. Null for "after
  // the parent's own", which is where a newly promoted one starts and what every
  // product looked like before the Images tab could arrange them. Meaningless
  // while showImageInGallery is off. See migration 016 and lib/gallery-order.ts.
  galleryPosition: number | null
  // Which of its photographs go up front, by URL. Null for "the first photo",
  // which is every variation nobody has picked for. Read through
  // lib/up-front-images.ts, never directly. See migration 018.
  galleryImageUrls: string[] | null
  // Each of those photos' own slot in the finished gallery, counted in pictures,
  // parallel to galleryImageUrls (null element: "after the rest"). Null for the
  // whole list is a variation arranged as one block at galleryPosition. Read
  // through photoPositionsFor in lib/up-front-images.ts. See migration 020.
  galleryImagePositions: Array<number | null> | null
  position: number
}

export type SvrAddonType = 'TEXT' | 'TEXTAREA' | 'NUMBER' | 'SELECT' | 'CHECKBOX' | 'DATE' | 'FILE'

// Per-type settings for a personalisation add-on. All optional; each type reads
// only the keys it cares about.
export type SvrAddonConfig = {
  placeholder?: string
  helpText?: string
  maxLength?: number
  min?: number
  max?: number
  // Flat surcharge applied when the field is filled in (or the box ticked).
  flatPrice?: number
  // TEXT/TEXTAREA: surcharge per non-space character entered.
  pricePerChar?: number
  // SELECT: the offered choices, each optionally priced.
  choices?: Array<{ label: string; value: string; price?: number }>
  // FILE: per-field overrides of the module-wide upload limits.
  maxFileMb?: number
  allowedTypes?: string
}

export type SvrAddon = {
  id: string
  productId: string
  type: SvrAddonType
  label: string
  required: boolean
  position: number
  config: SvrAddonConfig
}

export type SvrSettings = {
  maxUploadMb: number
  allowedUploadTypes: string
  uploadRetentionDays: number
  /** Publish every buyable combination at its own address: sitemap entry,
   *  self-canonical and its own title. Off folds them onto the listing. */
  publishVariationUrls: boolean
}

export type SvrUpload = {
  id: string
  token: string
  mediaRef: string
  mediaProvider: string | null
  mediaKey: string | null
  filename: string | null
  size: number
  mimeType: string
  orderItemId: string | null
  ipHash: string | null
  createdAt: Date
}

// The storefront selector payload: everything the product page needs to render
// the option controls, resolve a chosen combination to its child product, and
// show live price/stock/image plus the personalisation fields.
export type VariantSelectorVariant = {
  id: string
  childProductId: string
  optionValueIds: string[]
  // Extra option values this variation also answers to, on top of the ones it
  // carries - a second value of an option that describes the same product, where
  // the choice makes no difference to what turns up (a chair whose back is black
  // AND matches its black seat). Only ever consulted where nothing carries the
  // chosen combination outright, so an alias fills a hole and never shadows a real
  // variation. Empty for all but a handful of variations. See migration 010.
  //
  // Optional because this payload crosses to the browser as JSON and is held in
  // caches that predate the field: one serialised before this shipped carries no
  // such key, and the selection maths has to read that as "no aliases" rather than
  // throwing on the product page. Everything server-side always sets it.
  aliasValueIds?: string[]
  enabled: boolean
  // What this combination is actually charged, sale price included when the shop
  // has sale prices switched on. Worked out by shop's effectivePrice, never here,
  // so a variant and an ordinary product can never disagree about the money.
  price: number
  // The struck-through figure when this variant is on offer: its own normal
  // price. Null when it is not, so the storefront has nothing to strike.
  compareAtPrice: number | null
  // This combination's recommended retail price, where the shop shows one.
  // Null when the shop has the retail price type switched off, or the
  // combination carries none. Carried raw rather than pre-judged: whether it is
  // worth printing depends on the figure actually being charged, which a
  // personalisation surcharge can still move after this payload is built.
  //
  // Optional because this payload crosses to the browser as JSON and is held in
  // caches that predate the field - one serialised before this shipped carries
  // no such key, which must read as "no RRP" rather than throwing on the
  // product page. Everything server-side always sets it.
  retailPrice?: number | null
  inStock: boolean
  // How many of this combination are on the shelf - staff only. Null for every
  // shopper, and null for staff too where the combination tracks no stock of its
  // own, which is why `tracksStock` is carried separately: the two nulls mean
  // different things and only one of them is worth writing on the page.
  stockCount: number | null
  // Whether THIS combination can be sent back, already resolved against its
  // listing (a child's own flag is very nearly always blank) - staff only.
  // Undefined for every shopper, and on a payload serialised before this
  // shipped, both of which read as "not known" and print nothing.
  returnable?: boolean
  // And whether the return, where there is one, is the shop's to refuse -
  // resolved against the listing the same way, staff only, and only meaningful
  // where `returnable` above is true.
  returnsDiscretionary?: boolean
  // The day this combination is due back, 'YYYY-MM-DD', on a combination that
  // is sold out and has one set (shop's restock_expected_date on the child
  // row). Absent otherwise, and on a payload cached before this shipped. Shop's
  // SoldOutPanel decides whether it is still worth saying.
  restockDate?: string
  // Whether this combination counts its stock at all. Not gated: it says nothing
  // about quantity, and the shopper-facing `inStock` already implies it.
  // Optional because this payload crosses to the browser as JSON - one
  // serialised before this shipped carries no such key. Always set server-side.
  tracksStock?: boolean
  // Every image this variant owns, in gallery order (primary first). A variant
  // may carry a whole set of pictures, not one: the first is what the main stage
  // snaps to when the combination is chosen, the rest join the thumbnail strip.
  imageUrls: string[]
  // The 300px copy of each of those, same order and the same length, for the
  // thumbnail strip - a 64px square has no use for a full-size studio photograph.
  // Optional, and an entry may be an empty string where a picture has no copy on
  // file; both cases fall back to the url above, which is heavier but never wrong.
  imageThumbUrls?: string[]
  // Each of those pictures' own descriptions, same order as `imageUrls` and the
  // same length. Written on the Images tab where the variation is promoted, so
  // its photo carries a description in the gallery rather than borrowing the
  // parent's name. Optional for the same reason as the flags below: a payload
  // serialised into a cache before this shipped carries no such key.
  imageAlts?: string[]
  // Whether the owner has promoted this variation's first picture, and
  // separately its 3D model, onto the parent's gallery: they join the
  // product's own while nothing has been chosen, and drop out again on the
  // shopper's first pick. Independent of one another. Off for the overwhelming
  // majority.
  //
  // Optional because this payload crosses to the browser as JSON and is held in
  // caches that predate the fields - one serialised before this shipped carries
  // no such keys, which must read as "not promoted" rather than throwing on the
  // product page. Everything server-side always sets both.
  showImageInGallery?: boolean
  showModelInGallery?: boolean
  // Where the promoted picture sits in the parent's gallery - its index in the
  // finished strip, the parent's own photographs counted in. Absent or null means
  // "after the parent's own", which is both the starting state and what an older
  // cached payload reads as, so a gallery built from one that predates this comes
  // out exactly as it used to.
  galleryPosition?: number | null
  // Which of `imageUrls` go up front while it is promoted, as indexes into that
  // list. Absent means "the first photo" - the usual answer, and what any
  // payload from before the owner could pick reads as. Read it through
  // upFrontIndexesFromPayload in lib/up-front-images.ts.
  galleryImageIndexes?: number[]
  // Each up-front photo's own slot in the finished gallery, counted in pictures,
  // lined up with the photos upFrontIndexesFromPayload resolves. Absent means the
  // variation's photos travel as one block at galleryPosition - every variation
  // nobody has arranged photo by photo, and any payload from before there was a
  // choice. Read through promotedPhotosAsPositionedItems in lib/gallery-order.ts.
  galleryImagePositions?: Array<number | null>
  // This combination's own product code, and the code the supplier's clearance
  // stock is currently ordered under. Both are staff references, so both are
  // null in a shopper's payload rather than merely unrendered - see
  // `showCodes` below. `saleSku` is optional for the same reason as the
  // gallery flags: a payload serialised before it shipped carries no such key.
  sku: string | null
  saleSku?: string | null
  // Null means this variation has none of its own, in which case the parent's
  // supplier (already the fallback shown before any choice is made) stands.
  supplier: string | null
  // The fewest of this combination the shop sells in one go, ALREADY resolved
  // against the parent's own figure - so this is the number the buy row uses,
  // not something to fall back from. 1 on all but a handful of combinations.
  //
  // Optional because this payload crosses to the browser as JSON and is held in
  // caches that predate the field: one serialised before this shipped carries no
  // such key, which must read as "one at a time" rather than throwing on the
  // product page. Everything server-side always sets it.
  minOrderQuantity?: number
}

export type VariantSelectorPayload = {
  productId: string
  productName: string
  // What the parent itself is charged at, sale price included - shop's
  // effectivePrice, the same sum each variant's `price` goes through.
  basePrice: number
  // The parent's struck-through figure while it is the one being bought: its
  // normal price when it is on offer, null otherwise. Optional for the same
  // reason as `priceSuffix` below.
  baseCompareAtPrice?: number | null
  // The parent's own RRP, converted alongside the rest. Stands in while no
  // combination has resolved, and on an add-ons-only product where the parent is
  // what is being bought. Null on most products with variations, and optional
  // for the same reason as `priceSuffix` below.
  baseRetailPrice?: number | null
  // The parent product's own gallery images, shown until a variant with its own
  // image is chosen (the variant-aware gallery).
  // `thumbUrl` is the 300px copy, for the thumbnail strip; the stage keeps the
  // original. Absent where the library has no copy to hand.
  baseImages: Array<{ url: string; alt: string; thumbUrl?: string }>
  options: SvrOptionWithValues[]
  variants: VariantSelectorVariant[]
  addons: SvrAddon[]
  // Wording the shop appends to every price it prints ("inc. VAT"), or '' where
  // it has set none - Shop settings > Tax & shipping. Every money figure in this
  // payload (base price, each variant's price, each add-on's surcharges) has
  // ALREADY been converted server-side to match it, so the picker formats what
  // it is handed and does no tax arithmetic of its own. Optional so an island
  // rendering a payload from an older cached bundle still compiles.
  priceSuffix?: string
  // The shopper's with/without VAT switch for the parent product, or null where
  // the shop has it off (shop's lib/tax-view-shared.ts). The figures above stay
  // on the side the page opens on; a price that follows the switch prints both
  // sides through shop's TaxViewMoney at this rate. Optional for the same reason
  // as `priceSuffix`.
  taxView?: ProductTaxView | null
  // Whether the person this payload was built for may be shown stock figures -
  // shop's canSeeStockLevels. False for every shopper, in which case each
  // variant's `stockCount` above is withheld (null) rather than merely unused,
  // so the numbers are not sat in a public page's payload waiting to be read out
  // of the network tab. Optional for the same reason as `priceSuffix`.
  showStockCounts?: boolean
  // Whether a SHOPPER may pick a combination that has sold out. True while the
  // shop shows its sold-out panel (the expected date or the back-in-stock email
  // box) where the basket button was: that panel only appears once a sold-out
  // combination is chosen, so a picker refusing to choose one would hide it for
  // good. Picking one never makes it buyable - the panel takes the basket
  // button's place. Site-wide shop settings, so safe in a shared cache. Absent
  // on a payload built before this shipped, which keeps the old refusal.
  pickSoldOut?: boolean
  // The PARENT row's own stock, for staff, on a product we claimed without
  // having any options to choose - personalisation add-ons alone. There is no
  // combination to count there, so the parent is the thing being bought and its
  // figure is the one worth writing down. Null for shoppers, and absent on a
  // payload serialised before this shipped.
  baseStock?: { tracked: boolean; count: number | null } | null
  // Whether the person this payload was built for may be shown the buying codes
  // - shop's canSeeProductCodes. False for every shopper, in which case each
  // variant's `sku` and `saleSku` above are withheld (null) rather than merely
  // unused, so a supplier's clearance code is never sat in a public page's
  // payload. Optional for the same reason as `priceSuffix`.
  showCodes?: boolean
  // Whether the person this payload was built for may be told what the returns
  // policy says - shop's canSeeReturnsPolicy. False for every shopper, in which
  // case each variant's `returnable` above and `baseReturns` below are withheld
  // rather than merely unused, so nothing about it sits in a public page's
  // payload. Optional for the same reason as `priceSuffix`.
  showReturns?: boolean
  // The PARENT listing's own answer, and the owner's wording for it. Two jobs:
  // it is what stands before the shopper has settled on a combination, and the
  // NOTE is the only copy there is - a reason is written on the listing, never
  // per combination, so a variation that refuses returns borrows this sentence.
  // Null for shoppers, and absent on a payload serialised before this shipped.
  baseReturns?: { policy: ReturnsPolicy; note: string } | null
  // The PARENT's own smallest order: what the buy row uses before a combination
  // has resolved, and on a product claimed for its add-ons alone where the
  // parent is the thing being bought. Optional for the same reason as
  // `priceSuffix`; absent reads as one at a time.
  baseMinOrderQuantity?: number
}

// The same payload, plus the currency symbol, resolved on the server and handed
// to a storefront island as a plain prop. Seeding the selection store with this
// is what lets the option controls arrive in the page's first HTML instead of
// appearing a round-trip later - see lib/variation-bootstrap.ts.
export type VariationBootstrap = {
  payload: VariantSelectorPayload
  currencySymbol: string
  // Option-value ids the selector should open on, set only when the page was
  // reached through a variant's own deep link (its hidden child product's URL,
  // the same link the cart builds). The store seeds these as the shopper's
  // opening picks so the linked combination is chosen on arrival, its price and
  // gallery already showing. Absent on a normal product page, which opens with
  // nothing chosen (see selection-logic).
  preselectOptionValueIds?: string[]
  // Custom RAL codes a shared link names (`?exterior-ral=5015`), keyed by option
  // id, read on the server so the code box and swatch render filled in the first
  // HTML. Absent when the link names none.
  preselectRalCodes?: Record<string, string>
}
