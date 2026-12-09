'use client'

// The client islands behind the `shop.product-detail-parts` slot, so a shop whose
// product has options is buyable straight out of the box - no layout editing, no
// blocks to drag in.
//
// These differ from VariantParts.tsx (the granular blocks a layout author drops
// in by hand, which bring their own styling). Here shop hands us its own class
// names and its server-loaded product data, and we render into them: the shopper
// sees the layout's gallery, price and buy row, quietly made variant-aware. All
// selection state comes from the same store the granular parts use, so the two
// stay in step if both end up on one page.
//
// `initial` is the payload our server half (DetailSlotParts.tsx) resolved while
// the page was rendering. It seeds the shared store on the first render, so the
// options and the chosen combination's price are in the page's HTML rather than
// a fetch behind it. Its absence is survivable, not fatal - the store falls back
// to fetching, which is what these islands used to do unconditionally. It
// arrives packed (lib/variation-bootstrap-pack.ts) and the store unpacks it, so
// nothing in this file ever sees the packed shape.
import { useEffect, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { useVariationSelection } from '@/modules/shop-variations/lib/use-variation-selection'
import { previewAwareThumbs } from '@/modules/shop-variations/lib/gallery-extra-thumbs'
import { OPTIONS_AREA_CLASS, STICKY_GALLERY_CLASS, useStickyMobileGallery } from '@/modules/shop-variations/lib/use-sticky-mobile-gallery'
import { GalleryThumbStrip } from '@/modules/shop/components/public/GalleryThumbStrip'
import { responsiveImg, HALF_WIDTH_LADDER, type ImageResizing } from '@/lib/media/resize-url'
import { publishPurchaseQuantity } from '@/modules/shop/components/public/purchase-quantity'
import { minOrderSentence } from '@/modules/shop/lib/min-order'
import { SoldOutPanel } from '@/modules/shop/components/public/SoldOutPanel'
import type {
  ShopDetailGallerySlotProps,
  ShopDetailPriceSlotProps,
  ShopDetailPurchaseSlotProps,
  ShopDetailSupplierValueSlotProps,
} from '@/modules/shop/lib/detail-slot'
import type { PackedVariationBootstrap } from '@/modules/shop-variations/lib/variation-bootstrap-pack'
import { TaxViewMoney, TaxViewNote } from '@/modules/shop/components/public/TaxViewText'
import { TaxViewToggle } from '@/modules/shop/components/public/TaxViewToggle'
import { AddonControl, AdminReturnsNote, AdminSkuNote, AdminStockNote, FitLabel, OptionControl, SelectionSummary, YourChoicePill, missingOptionsSentence } from '@/modules/shop-variations/components/public/VariantParts'

type Seeded<P> = P & { initial: PackedVariationBootstrap | null }

const money = (n: number, symbol: string) => `${symbol}${n.toFixed(2)}`

// How far the magnifier goes in. Kept level with shop's own gallery on purpose:
// a product with options must magnify by exactly as much as one without, or the
// shop-wide setting means two different things depending on the product.
const ZOOM_SCALE = 2.5

function pct(offset: number, size: number): string {
  return `${Math.min(100, Math.max(0, (offset / size) * 100))}%`
}

// The pinned-gallery strip a phone shows while the shopper scrolls the options
// (see lib/use-sticky-mobile-gallery.ts, which decides when the class goes on).
// It restyles shop's own classes, so the selectors ride on `.svr-mstick` to
// outrank shop's equally-specific rules by coming later in the document - the
// slot gallery always renders after shop's Gallery <style>.
//
// The stage takes two-thirds of the strip's width and the thumbnails the
// remaining third, as a single column of two so the picture the shopper is
// configuring stays large on a phone. The thumb column borrows the stage's
// height (aspect-ratio 1/2 against the 2:1 split leaves each of its two cells
// square and level with the stage) - exactly two thumbnails show, and any beyond
// that scroll vertically inside. The thumb-strip wrapper collapses to
// display:contents so the same rules land whether the strip arrives wrapped
// (thumbnails below) or bare (thumbnails beside); the sideways-scroll arrows
// and fades make no sense on a grid, so they go.
// `left` and `width` arrive inline from the hook, sized to the slot the gallery
// vacated; top tracks the measured live header height, so a shrink-on-scroll
// header keeps the strip tucked under itself. The product tab strip pins to the
// same top edge, so the media strip deliberately paints above it while pinned.
export const stickyGalleryCss = `
.spd-stage-col.${STICKY_GALLERY_CLASS}{position:fixed;z-index:30;top:var(--spd-header-h,96px);margin:0;display:grid;grid-template-columns:2fr 1fr;gap:8px;align-items:start;background:var(--color-page-bg,var(--color-bg));padding:8px 0;border-bottom:1px solid var(--color-border)}
.spd-stage-col.${STICKY_GALLERY_CLASS}.spd-stage-col--mobile-immersive{grid-template-columns:1fr}
.spd-stage-col.${STICKY_GALLERY_CLASS} .spd-stage{width:100%;min-width:0}
.spd-stage-col.${STICKY_GALLERY_CLASS}.spd-stage-col--mobile-immersive .spd-thumbs-wrap{display:none}
.spd-stage-col.${STICKY_GALLERY_CLASS}.spd-stage-col--mobile-immersive .spd-thumbs{display:none}
.spd-stage-col.${STICKY_GALLERY_CLASS}.spd-stage-col--mobile-immersive .mcf-stage-caption{display:none}
.spd-stage-col.${STICKY_GALLERY_CLASS} .spd-thumbs-wrap{display:contents}
.spd-stage-col.${STICKY_GALLERY_CLASS} .spd-thumbs{position:static;display:grid;grid-template-columns:1fr;grid-auto-rows:calc(50% - 4px);gap:8px;aspect-ratio:1/2;min-width:0;overflow-y:auto;overflow-x:hidden;contain:none}
.spd-stage-col.${STICKY_GALLERY_CLASS} .spd-thumb{width:100%;height:100%}
.spd-stage-col.${STICKY_GALLERY_CLASS} .spd-thumbs-arrow,.spd-stage-col.${STICKY_GALLERY_CLASS} .spd-thumbs-fade{display:none}
`

// ---- Gallery -------------------------------------------------------------
// Shop's images render immediately from its server data; once a chosen variant
// carries its own image we lead with that.
//
// The `zoom` prop is shop's shop-wide "magnify the image under the pointer"
// setting, and this gallery has to honour it itself: shop's Gallery part hands
// the whole job over for a claimed product, so a shopper on a product with
// options would otherwise find the setting quietly does nothing.
//
// The behaviour is shop's, reimplemented rather than imported. Shop's version
// lives inside its ProductGallery component, which we can't reuse (it has no
// notion of a variant image), and the two modifier classes behind it -
// `zoomable` and `zoomed` - are shop's own CSS, which the classNames contract
// deliberately doesn't hand over. Those classes carry two declarations between
// them (the cursor, and touch-action while magnified), so they go on inline
// here instead and the fix stays inside this module.
// `resizing` is spelled out alongside shop's contract deliberately: the build
// gate composes this module against the shop version core currently pins, which
// may predate the field. Same optional prop, not a second one.
export function VariantSlotGalleryClient({ slug, productName, images, zoom, classNames, initial, extras = [], thumbPosition, resizing }: Seeded<ShopDetailGallerySlotProps> & { resizing?: ImageResizing }) {
  const sel = useVariationSelection(slug, initial)
  // Only a product with options earns the pinned mobile strip: the options list
  // is what makes the buy column long enough to scroll the gallery away.
  const { colRef: stickyColRef, spacerRef: stickySpacerRef } = useStickyMobileGallery((sel.payload?.options.length ?? 0) > 0)
  const [override, setOverride] = useState<string | null>(null)
  const [hovering, setHovering] = useState(false)
  const [tapped, setTapped] = useState(false)
  const [origin, setOrigin] = useState('50% 50%')
  // Which contributed item (see shop's lib/gallery-media.ts) is on the stage, as
  // { provider id, item key }, or null while an image is showing. Replacing
  // shop's gallery means we inherit its job of rendering these: ignore them and
  // installing a module that contributes gallery media would quietly do nothing
  // on exactly the products we claimed.
  const [picked, setPicked] = useState<{ id: string; key: string } | null>(null)
  // Photos whose resized copies would not load, by address. Cloudflare refuses a
  // resize once a plan's quota is spent (HTTP 429), and core's page-wide rescue
  // (lib/media/resize-fallback.ts) swaps in the original - but only on the DOM.
  // Without this the next render (a zoom released, a variation picked and picked
  // back) handed the same refused srcset straight back and drew the broken
  // picture again until the rescue caught it. Remembered here, the stage asks for
  // the original from then on.
  const [resizeRefused, setResizeRefused] = useState<Record<string, true>>({})
  const variantImages = sel.variantImages
  const variantImage = variantImages[0] ?? null
  // A stable key for the reset effect: the array is rebuilt every render, so
  // depending on it directly would clear the override on every pass.
  const variantImageKey = variantImages.join('|')
  // The product actually being bought: the chosen combination's child, or null
  // while nothing is chosen. This is the bit shop cannot know and we can, so a
  // contributed item can narrow itself to the shopper's current choice.
  const activeProductId = sel.variant?.childProductId ?? null

  // A new variant image resets the shopper's manual thumbnail pick, and drops a
  // held tap-zoom with it: the magnified point was chosen on the old picture and
  // means nothing on the new one.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing the override in response to a variant change is the intended reset, not derived render state
  useEffect(() => { setOverride(null); setTapped(false) }, [variantImageKey])

  // Reset options hands the stage back to the product's own pictures. The image
  // would go on its own (the variant's gone, so variantImageKey changes), but a
  // contributed stage would not: a 3D model of the variation the shopper had built
  // is the most specific "this is yours" on the page, and leaving it up after the
  // picks have been cleared says the choice is still live. Keyed on the reset
  // counter and not "nothing is chosen", because a page opens with nothing chosen
  // and must keep the view it opened on.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- putting the chosen variation's view away in response to a reset is the intended reset, not derived render state
  useEffect(() => { setOverride(null); setPicked(null); setTapped(false) }, [sel.resetEpoch])

  // Every image the chosen variant owns leads the strip, in its own order, with
  // the parent's gallery behind it. A variant photographed from four angles shows
  // all four, not just the one the stage happens to be on.
  //
  // That gallery is the product's own photographs and the variations promoted
  // with "Image up front", in the single order the owner dragged them into on the
  // Images tab (see sel.galleryImages) - so the stage opens on whichever picture
  // they put at the front, which on a range whose own shots are line drawings is
  // a variation rather than the product's own. The promoted ones stay in the
  // strip until a whole combination resolves, and drop out from then on.
  //
  // Shop's own server-rendered set stands in until the payload lands, so the
  // strip is drawn on the first paint rather than appearing a moment later.
  const gallery = sel.payload ? sel.galleryImages : images
  // `url` is what the stage shows when the thumbnail is clicked and is what the
  // whole strip keys on, so it stays the full picture. `thumb` is only what the
  // 64px button draws.
  const thumbs = [
    ...variantImages.map((url, i) => ({ url, thumb: sel.variantImageThumbs?.[i] || undefined, alt: productName })),
    ...gallery.map((i) => ({ url: i.url, thumb: i.thumbUrl || undefined, alt: i.alt || productName })),
  ].filter((t, i, arr) => arr.findIndex((x) => x.url === t.url) === i)
  // A thumbnail the shopper clicked that the strip no longer offers is dropped
  // rather than left on the stage. A promoted variation's picture stops being on
  // offer the moment their combination resolves - and it may well be the one they
  // had clicked, which is exactly how the wrong finish ends up sat there under a
  // strip that no longer lists it.
  const held = override !== null && thumbs.some((t) => t.url === override) ? override : null
  const main = held ?? variantImage ?? thumbs[0]?.url ?? null
  const activeExtra = picked ? extras.find((e) => e.id === picked.id) ?? null : null
  // The same contributors, typed to take the part-made choice's candidates as
  // well (see lib/gallery-extra-thumbs.ts). Same components, so nothing remounts.
  const stripExtras = extras.map((e) => ({ ...e, Thumbs: previewAwareThumbs(e) }))

  // Magnifying is shop's behaviour for shop's image. A contributed stage owns its
  // whole box (a 3D viewer does its own zooming), so the pointer must reach it
  // untouched rather than through a transform of ours.
  const zoomable = Boolean(zoom) && main !== null && !activeExtra
  const magnified = zoomable && (hovering || tapped)
  // Whether what is on the stage is the shopper's own configuration rather than
  // the product's general pictures: a contributed stage (their variation's 3D
  // model), or one of the variant's own photographs. A base photo they have
  // clicked back to belongs to the catalogue, not to them, so it earns no pill.
  const showingChoice = sel.hasOptions && sel.allOptionsChosen
    && (activeExtra !== null || (main !== null && variantImages.includes(main)))
  const galleryClass = `${classNames.col}${activeExtra?.mobileStage === 'immersive' ? ' spd-stage-col--mobile-immersive' : ''}`

  function track(e: ReactPointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    setOrigin(`${pct(e.clientX - box.left, box.width)} ${pct(e.clientY - box.top, box.height)}`)
  }

  // Mouse: the magnifier follows the pointer while it's over the stage. Touch: a
  // tap magnifies at the tapped point and a drag then moves the magnified area
  // around, a second tap zooms back out. Touch deliberately isn't wired to
  // pointerenter/leave - a passing finger would magnify and drop the image on
  // every scroll past it.
  const zoomHandlers = zoomable
    ? {
        onPointerEnter: (e: ReactPointerEvent<HTMLDivElement>) => {
          if (e.pointerType === 'touch') return
          track(e)
          setHovering(true)
        },
        onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => {
          if (e.pointerType === 'touch' && !tapped) return
          track(e)
        },
        onPointerLeave: (e: ReactPointerEvent<HTMLDivElement>) => {
          if (e.pointerType === 'touch') return
          setHovering(false)
        },
        onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
          if (e.pointerType !== 'touch') return
          track(e)
          setTapped((t) => !t)
        },
      }
    : {}

  // No aspectRatio here: the stage is square for every product now, and that
  // comes from shop's own `.spd-stage` class, which arrives via classNames. One
  // ratio, defined once, rather than two modules agreeing to keep saying 1/1.
  const stageStyle: CSSProperties = {
    ...(zoomable ? { cursor: magnified ? 'zoom-out' : 'zoom-in' } : {}),
    // touch-action only while magnified, so a finger passing over a plain image
    // still scrolls the page.
    ...(magnified ? { touchAction: 'none' } : {}),
  }

  return (
    <>
      <style dangerouslySetInnerHTML={{ __html: stickyGalleryCss }} />
      <div ref={stickyColRef} className={galleryClass}>
      <div className={classNames.stage} style={stageStyle} {...zoomHandlers}>
        {/* Shop's stage is a positioned box, so the pill sits in its corner and is
            clipped to its rounded edge - over the photograph or over a contributed
            3D stage alike, since both fill the same box. */}
        {showingChoice && <YourChoicePill />}
        {activeExtra && picked ? (
          <activeExtra.Stage payload={activeExtra.payload} itemKey={picked.key} activeProductId={activeProductId} />
        ) : main ? (
          // eslint-disable-next-line @next/next/no-img-element -- mirrors shop's own gallery, which serves already-sized media URLs
          <img
            className={classNames.image}
            // The stage is about 630px on a desktop and these originals are
            // routinely 1,920px. THE MAGNIFIER IS THE CATCH, same as in shop's
            // own gallery: zooming scales this element by ZOOM_SCALE, and srcset
            // cannot know about a CSS transform that has not happened yet - so
            // the original is served WHILE magnified and the responsive set the
            // rest of the time. The shopper who zooms pays one fetch, which is
            // what everybody used to pay on arrival.
            {...(magnified || resizeRefused[main]
              ? { src: main }
              : responsiveImg(main, '(max-width: 900px) 100vw, 640px', HALF_WIDTH_LADDER, resizing))}
            // Marked from the resized render only. Core's rescue may already have
            // swapped the source by the time this runs, so currentSrc proves
            // nothing; marking is harmless anyway - the worst case is the stage
            // asking for the original it would have fallen back to.
            onError={() => {
              if (!magnified && !resizeRefused[main]) setResizeRefused((r) => (r[main] ? r : { ...r, [main]: true }))
            }}
            alt={productName}
            // The one urgent picture on the page, as it is in shop's own gallery,
            // which hands this stage over to us on a product with options. It is
            // the page's largest paint nearly every time, and without a priority a
            // browser starts it as low as every other picture until layout shows
            // it is on screen - React's preload hint for it copies what this tag
            // says, so it went out low too. Not loading="eager": that is already
            // what an <img> without the attribute does, and the stage never was
            // lazy. Everything else here (the thumbnails) stays lazy and unhurried.
            fetchPriority="high"
            draggable={false}
            // Origin stays put while zoomed out, so releasing settles back into
            // the spot the shopper was looking at rather than snapping to centre.
            style={zoomable ? { transformOrigin: origin, transform: magnified ? `scale(${ZOOM_SCALE})` : undefined } : undefined}
          />
        ) : null}
      </div>
      {/* One image plus one contributed item is still two things to pick between. */}
      {thumbs.length + extras.length > 1 ? (
        // Shop's strip wrapper, wearing the strip class shop handed us. Replacing
        // shop's gallery meant we were quietly opting out of it: shop scopes the
        // arrows and edge fades to the wrapper, and we rendered .spd-thumbs
        // straight into the column with no wrapper to hang them off. A shopper on
        // a product with options - which on a real shop is the interesting half of
        // the catalogue - got a bare sideways-scrolling row with nothing to say
        // there were nine more photos past its right edge, and no way to walk it
        // along without a wheel or a trackpad. `role="tab"` on the buttons below
        // is the wrapper's tablist earning its children.
        <GalleryThumbStrip beside={thumbPosition === 'beside'} className={classNames.thumbs}>
          {/* Contributed media (a 3D model, say) leads the strip, so the richer
              view sits first rather than trailing behind the photos - it is also
              what the stage opens on, and the two should agree. */}
          {stripExtras.map((extra) => (
            <extra.Thumbs
              // The reset counter is in the key deliberately: a contributor may be
              // holding state of its own about the variation the shopper had settled
              // on (the 3D module remembers the last resolved variation so its model
              // does not blink out mid-reconfigure), and a null activeProductId alone
              // cannot tell it a reset from that gap. Remounting on a reset puts the
              // strip back to the product's own media, which is where it opened.
              key={`${extra.id}:${sel.resetEpoch}`}
              payload={extra.payload}
              activeProductId={activeProductId}
              // The promoted variations, so a contributor shows their media too
              // before a whole combination is settled - a 3D model of the oak
              // finish sitting in the strip beside its photograph. Empty from the
              // moment one resolves, so nothing has to be undone here.
              featuredProductIds={sel.featuredModelChildIds}
              // Part-way through the options, the variations still matching the
              // picks so far, so the contributor can lead with the first one that
              // has a model - picking a finish shows that finish in 3D straight away.
              previewProductIds={sel.previewChildIds}
              activeKey={picked?.id === extra.id ? picked.key : null}
              onPick={(key) => {
                setPicked(key === null ? null : { id: extra.id, key })
                setTapped(false)
              }}
              thumbClass={classNames.thumb}
              thumbOnClass={classNames.thumbOn}
            />
          ))}
          {thumbs.map((t) => (
            <button
              key={t.url} type="button" role="tab" onClick={() => { setOverride(t.url); setTapped(false); setPicked(null) }}
              aria-selected={main === t.url && !picked}
              className={main === t.url && !picked ? classNames.thumbOn : classNames.thumb}
              aria-label={`Show ${t.alt}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- as above */}
              <img src={t.thumb ?? t.url} alt={t.alt} loading="lazy" decoding="async" />
            </button>
          ))}
        </GalleryThumbStrip>
      ) : (
        // A lone contributed item still has to mount: unlike a lone photo (already
        // showing via `main`, no click required), a lone extra's stage only ever
        // appears once its Thumbs component's own effect calls onPick - that is
        // where "lead with the model" lives (see Gallery3dThumbs). No picker is
        // needed with nothing to pick between, so it mounts invisibly rather than
        // inside the visible strip.
        stripExtras.map((extra) => (
          // Keyed on the reset counter for the same reason as the visible strip
          // above - the wrapper carries it here because the wrapper is the sibling
          // React is keying.
          <div key={`${extra.id}:${sel.resetEpoch}`} style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }} aria-hidden="true">
            <extra.Thumbs
              payload={extra.payload}
              activeProductId={activeProductId}
              featuredProductIds={sel.featuredModelChildIds}
              previewProductIds={sel.previewChildIds}
              activeKey={picked?.id === extra.id ? picked.key : null}
              onPick={(key) => {
                setPicked(key === null ? null : { id: extra.id, key })
                setTapped(false)
              }}
              thumbClass={classNames.thumb}
              thumbOnClass={classNames.thumbOn}
            />
          </div>
        ))
      )}
      </div>
      {/* Holds the gallery's place in the flow while the column is pinned, so
          pinning never jumps the page. Sized and shown by the hook. */}
      <div ref={stickySpacerRef} aria-hidden style={{ display: 'none' }} />
    </>
  )
}

// ---- Price ---------------------------------------------------------------
export function VariantSlotPriceClient({ slug, basePrice, compareAtPrice, savePct, currencySymbol, classNames, priceSuffix, taxView, initial }: Seeded<ShopDetailPriceSlotProps>) {
  const sel = useVariationSelection(slug, initial)
  const base = Number(basePrice)
  // Shop's own price until the selection resolves, so the figure never blanks.
  const live = sel.loaded && sel.payload ? sel.price : base
  // "Was"/"Save" are the parent's, measured against the parent's price. The
  // moment a choice moves the price off that, they'd be a saving against a
  // number nobody is being charged, so they go.
  const atBase = Math.abs(live - base) < 0.005
  const symbol = sel.loaded && sel.payload ? sel.currencySymbol : currencySymbol
  // A chosen variant brings its own "was" if it is the thing on offer, so the
  // strike-through follows the price off the parent instead of vanishing with
  // it. Its saving is worked out here against that same figure.
  const variantWas = sel.loaded && sel.payload ? sel.compareAtPrice : null
  const variantSavePct = variantWas != null && variantWas > live ? Math.round(((variantWas - live) / variantWas) * 100) : null
  // Shop's wording until the payload lands, the payload's after - they are the
  // same string, so the note never flickers or arrives late.
  const suffix = (sel.loaded && sel.payload ? sel.priceSuffix : priceSuffix) ?? ''
  // The shopper's VAT switch, on the same terms as the wording: shop's until the
  // payload lands, the payload's after, and they are the same switch.
  const view = (sel.loaded && sel.payload ? sel.taxView : taxView) ?? null
  const figure = (amount: number) => <TaxViewMoney amount={amount} view={view} format={(n) => money(n, symbol)} />

  return (
    <div className={classNames.block}>
      <span className={classNames.now}>{figure(live)}</span>
      {/* The tax wording belongs beside the figure charged, with the shopper's
          switch straight after it. */}
      <TaxViewNote view={view} suffix={suffix} className="spd-price-taxnote" />
      <TaxViewToggle view={view} />
      {atBase && compareAtPrice && <span className={classNames.was}>{figure(Number(compareAtPrice))}</span>}
      {atBase && savePct != null && savePct > 0 && <span className={classNames.save}>Save {savePct}%</span>}
      {!atBase && variantWas != null && <span className={classNames.was}>{figure(variantWas)}</span>}
      {!atBase && variantSavePct != null && variantSavePct > 0 && <span className={classNames.save}>Save {variantSavePct}%</span>}
      {/* The RRP the chosen combination carries (the parent's while nothing is
          settled), on the same terms an ordinary product's is shown: only while
          it sits above what is being charged. The class is shop's own, and shop
          emits its CSS before handing this part the job, so the line reads the
          same as it does on a product without options. */}
      {sel.retailPrice != null && <span className="spd-price-rrp">RRP {figure(sel.retailPrice)}</span>}
      {/* Reset options used to end this row, and pushed the figures onto a
          second line once the VAT switch joined them. It lives with the "Ready
          to add" read-back above the buy button now - see SelectionSummary. */}
    </div>
  )
}

// ---- Supplier (Specification tab) -----------------------------------------
// The row's label and table markup are shop's own; this only ever swaps the
// value cell. `fallback` is the parent's own supplier, already gated server-side
// on the same settings this reads client-side - a chosen variant without one of
// its own falls back to it, exactly as an unclaimed part of the page would.
export function VariantSlotSupplierValueClient({ slug, fallback, initial }: Seeded<ShopDetailSupplierValueSlotProps>) {
  const sel = useVariationSelection(slug, initial)
  if (sel.loaded && sel.payload && sel.variant?.supplier) return <>{sel.variant.supplier}</>
  return <>{fallback}</>
}

// ---- Purchase area -------------------------------------------------------
// Shop's buy row, plus the option controls and personalisation fields above it.
// This owns availability for a claimed product: stock lives on the chosen
// combination, not on the parent row shop can see.
export function VariantSlotPurchaseClient({ slug, showStepper, label, classNames, layoutBlockTypes, initial, soldOut }: Seeded<ShopDetailPurchaseSlotProps>) {
  const sel = useVariationSelection(slug, initial)
  // null = the shopper has not touched the stepper, so it shows whatever the
  // chosen combination's minimum is and keeps up as they change their mind.
  // Once they have set a figure it is theirs, minimum or not.
  const [qty, setQty] = useState<number | null>(null)
  const [added, setAdded] = useState(false)
  // Options and personalisation ride along in this slot because shop has no part
  // of its own for them. When the author has already placed our granular block
  // for either, that block owns it and we must not draw it a second time - the
  // shopper would get two option pickers wired to the same selection.
  const optionsPlaced = layoutBlockTypes.includes('ShopVariantOptions')
  const addonsPlaced = layoutBlockTypes.includes('ShopVariantPersonalisation')

  // The stepper opens on 1 and its floor is 1 wherever the minimum is pooled: a
  // listing's minimum is met across the basket, so one of this colour and three
  // of another is a perfectly good way to reach four - opening on four read as
  // "four of THIS one". A product claimed for its add-ons alone is one line that
  // must meet its minimum by itself, so that one still opens on the minimum.
  // Derived rather than pushed into state on a change - state set from a prop
  // needs an effect to keep up, and an effect here would leave the box showing a
  // stale figure for a frame after every option press.
  //
  // Worked out above the early return below, not beside the markup, because the
  // publish that follows is a hook and hooks cannot sit after a return.
  const min = sel.minQuantity
  const shownQty = Math.max(1, qty ?? (sel.hasOptions ? 1 : min))
  // What the box shows while being typed in: an emptied box stays empty until it
  // is blurred, rather than snapping straight back to 1 under the backspace.
  const [qtyDraft, setQtyDraft] = useState<string | null>(null)

  // How many are in hand, announced to the rest of the page for a block that has
  // to do arithmetic with it - an accessories box offering one screen per desk
  // needs to know four desks are being bought. Shop's own buy row publishes the
  // same thing for a product with no options; see shop's
  // components/public/purchase-quantity.ts for the seam.
  const listingProductId = sel.payload?.productId ?? ''
  useEffect(() => {
    if (!listingProductId) return
    publishPurchaseQuantity({ productId: listingProductId, quantity: shownQty })
  }, [listingProductId, shownQty])

  // With a seeded payload this branch is skipped outright - the real buy row is
  // in the first HTML. It still stands for the unseeded fallback: render the row
  // with the button held disabled rather than returning null, which would blink
  // the page's main call to action out of existence on first paint, something
  // shop's own server-rendered button never did.
  if (!sel.loaded || !sel.payload) {
    return (
      <div className={classNames.row}>
        <button type="button" className={classNames.add} disabled>{label}</button>
      </div>
    )
  }

  // Why the button is locked, naming the options still outstanding rather than
  // waving at "your options" - a shopper eight pickers down a long configuration
  // should not have to audit the page to find the one they missed. It rides the
  // button's tooltip AND stays written under it, because a tooltip is no use to a
  // shopper on a phone or a screen reader.
  const reason = !sel.allOptionsChosen ? (missingOptionsSentence(sel.missingOptionNames) ?? 'Choose your options')
    : sel.hasOptions && !sel.inStock ? 'Out of stock'
    : sel.missingRalNames.length > 0 ? missingOptionsSentence(sel.missingRalNames)
    : !sel.addonPricing.valid ? (sel.addonPricing.reason ?? 'Complete the required fields')
    : null

  // A product with options meets its minimum across whichever combinations end
  // up in the basket; one claimed for its add-ons alone is a single line and
  // meets it on its own. The wording has to say which.
  const minPooled = sel.hasOptions

  // The chosen combination exists, is on sale, and has none left. Not a
  // combination the shop does not make (no variant) or has switched off: those
  // are unavailable, not sold out, and there is nothing to wait for.
  const soldOutVariant = sel.hasOptions && sel.allOptionsChosen && sel.variant && sel.variant.enabled && !sel.variant.inStock
    ? sel.variant
    : null

  return (
    <div>
      {!optionsPlaced && sel.payload.options.length > 0 && (
        // The class marks the option pickers' extent for the pinned mobile
        // gallery (lib/use-sticky-mobile-gallery.ts); it carries no styling.
        // data-spd-configure is shop's documented hook: its tab strip's
        // Configure action scrolls here rather than to the buy button, and the
        // scroll margin keeps the landing clear of the header and a sticky bar.
        <div className={OPTIONS_AREA_CLASS} data-spd-configure style={{ display: 'grid', gap: '1rem', marginTop: '18px', scrollMarginTop: 'calc(var(--spd-header-h,96px) + var(--spd-tabnav-h,0px) + 16px)' }}>
          {/* The numbered marker counts the options the shopper can actually see,
              so one held back by the progressive reveal leaves no gap in the
              sequence - hence the running count rather than the payload index. */}
          {sel.payload.options
            .map((option, index) => ({ option, index }))
            .filter(({ index }) => sel.isOptionVisible(index))
            .map(({ option }, shown) => (
              <OptionControl key={option.id} option={option} sel={sel} index={shown + 1} />
            ))}
        </div>
      )}
      {!addonsPlaced && sel.payload.addons.length > 0 && (
        <div style={{ display: 'grid', gap: '0.875rem', marginTop: '18px' }}>
          {sel.payload.addons.map((addon) => (
            <AddonControl
              key={addon.id} addon={addon} value={sel.addonValues[addon.id]}
              onChange={(v) => sel.setAddon(addon.id, v)} currency={sel.currencySymbol} slug={slug}
              taxView={sel.taxView}
            />
          ))}
        </div>
      )}

      {/* What they have built, written out just above the button that buys it.
          Not over a sold-out combination: "Ready to add" would be untrue, and the
          sold-out panel below already says what is going on. */}
      {!(soldOutVariant && soldOut) && <SelectionSummary sel={sel} />}

      {/* A real, on-sale combination that has sold out: shop's sold-out panel
          stands where the stepper and the button would be, with this
          combination's own due date and an alert about this combination. A
          shop older than the panel passes no `soldOut`, and the locked
          "Out of stock" button below carries on as it always has. */}
      {soldOutVariant && soldOut ? (
        <SoldOutPanel
          key={soldOutVariant.childProductId}
          view={soldOut}
          productId={listingProductId}
          variantProductId={soldOutVariant.childProductId}
          restockDate={soldOutVariant.restockDate ?? null}
        />
      ) : (<>
      <div className={classNames.row}>
        {showStepper && (
          <div className={classNames.stepper}>
            <button type="button" onClick={() => setQty(Math.max(1, shownQty - 1))} disabled={shownQty <= 1} aria-label="Decrease quantity">−</button>
            <input
              type="text" inputMode="numeric" value={qtyDraft ?? String(shownQty)} aria-label="Quantity"
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '')
                setQtyDraft(digits)
                if (digits !== '') setQty(Math.max(1, Number(digits)))
              }}
              onBlur={() => setQtyDraft(null)}
            />
            <button type="button" onClick={() => setQty(shownQty + 1)} aria-label="Increase quantity">+</button>
          </div>
        )}
        {/* The tooltip goes on a wrapper, not on the button: a disabled control
            takes no pointer events, so its own `title` never shows - which is
            precisely the state that needs explaining. The wrapper takes the flex
            growth shop's `.spd-add` asks for and the button fills it, so the row
            lays out exactly as it did. No min-width of its own, deliberately: left
            at `auto` a flex item cannot shrink below its content's own minimum, so
            the button's 200px floor still makes the row wrap on a narrow screen
            rather than squeezing the call to action into a sliver. */}
        <span title={reason ?? undefined} style={{ flex: 1, display: 'flex' }}>
          <button
            type="button" className={classNames.add} disabled={!sel.canAdd}
            onClick={() => { if (sel.add(shownQty)) { setAdded(true); window.setTimeout(() => setAdded(false), 2000) } }}
          >
            {/* The reason the button is locked IS its label while it is locked, so
                the shopper is answered by the control they are pressing rather
                than by a line underneath it. `.spd-add` is a fixed-height pill, so
                the wording sizes itself down to whatever fits on one line. */}
            <FitLabel text={added ? 'Added ✓' : (reason ?? label)} />
          </button>
        </span>
      </div>
      {min > 1 && <p className={classNames.minQuantityNote}>{minOrderSentence(min, minPooled)}</p>}
      </>)}
      <AdminStockNote sel={sel} />
      <AdminSkuNote sel={sel} />
      <AdminReturnsNote sel={sel} />
    </div>
  )
}
