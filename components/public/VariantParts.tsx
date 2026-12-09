'use client'

import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { previewAwareThumbs } from '@/modules/shop-variations/lib/gallery-extra-thumbs'
import { OPTIONS_AREA_CLASS } from '@/modules/shop-variations/lib/use-sticky-mobile-gallery'
import { useVariationSelection } from '@/modules/shop-variations/lib/use-variation-selection'
import { useProductSlug } from '@/modules/shop-variations/lib/use-product-slug'
import { tickBoxChoices, tickBoxValues } from '@/modules/shop-variations/lib/selection-logic'
import { extraAdded, optionSections, type OptionSection } from '@/modules/shop-variations/lib/option-groups'
import { checkCustomRal, ralOptionParts, type RalOptionParts } from '@/modules/shop-variations/lib/ral-option'
import { RAL_CLASSIC, RAL_FAMILIES, findRal, ralLabel } from '@/modules/shop-variations/lib/ral-classic'
import type { AddonValue, AddonFileValue } from '@/modules/shop-variations/lib/addon-pricing'
import type { ShopGalleryExtra } from '@/modules/shop/lib/gallery-media'
import { publishPurchaseQuantity } from '@/modules/shop/components/public/purchase-quantity'
import { minOrderSentence } from '@/modules/shop/lib/min-order'
import { RETURNS_POLICY_LABEL, type ReturnsPolicy } from '@/modules/shop/lib/returnable'
import { TaxViewMoney, TaxViewNote } from '@/modules/shop/components/public/TaxViewText'
import { TaxViewToggle } from '@/modules/shop/components/public/TaxViewToggle'
import { useTaxViewSide } from '@/modules/shop/lib/tax-view-client'
import { taxViewAmount, type ProductTaxView, type TaxViewSide } from '@/modules/shop/lib/tax-view-shared'
import type { SvrAddon, SvrOptionWithValues } from '@/modules/shop-variations/lib/types'
import type { PackedVariationBootstrap } from '@/modules/shop-variations/lib/variation-bootstrap-pack'
import { normalizeResponsiveValue, pickResponsive, type Device, type ResponsiveValue } from '@/lib/puck/responsiveValue'
import { SoldOutPanel } from '@/modules/shop/components/public/SoldOutPanel'
import type { SoldOutView } from '@/modules/shop/lib/sold-out'

// On the live page each part is handed the slug and the payload its RSC half
// already resolved (packed for the trip - the store unpacks it), so the controls
// are in the server's HTML from the off.
// Failing that (a layout we can't identify the product from server-side) a part
// still resolves the slug from the URL after mount and fetches, so one dropped
// somewhere unexpected keeps working - all parts on a page land on the same slug
// and therefore share one selection store entry either way.
type PartProps = { preview?: boolean; slug?: string | null; initial?: PackedVariationBootstrap | null }

// Where an option's name sits relative to its choices. 'above' is the long-standing
// look and stays the default everywhere; 'beside' is opt-in per block, for narrow
// columns where a stack of name-then-choices runs the page long.
export type OptionLabelPlacement = 'above' | 'beside'

// How the whole set of option pickers lays out. 'inline' is the long-standing look
// (every option's choices on show at once); 'accordion' collapses each option into
// its own expandable section, one heading per option.
export type VariantDisplayMode = 'inline' | 'accordion'

// Accordion only. Which sections are open when the page first loads.
export type AccordionInitial = 'closed' | 'first' | 'all'

// Accordion only, and only when the load state leaves a next section to open
// (closed or first - moot under "all", which already has everything open). What
// happens to the sections once a choice is made in one of them.
export type AccordionOnSelect = 'none' | 'openNext' | 'openNextCloseCurrent'

// How a colour/image choice draws itself. 'pill' is the long-standing look (a
// pill carrying the swatch AND its name); 'swatchOnly' drops the name to a hover
// tooltip and shows just the swatch or thumbnail.
export type SwatchDisplay = 'pill' | 'swatchOnly'

// Whether hovering a colour/image choice pops a bigger look at it - the full
// picture for an image value, a proper block of colour for a swatch value. Off
// leaves the small swatch or thumbnail as the only thing on show. Independent of
// SwatchDisplay: the swatch-only look still names the value on hover either way,
// it just gains the picture above the name when previews are on.
export type SwatchPreview = 'show' | 'hide'

// The same answer given once per breakpoint, because a 200px picture that reads
// as a helpful second look on a desktop hover is a panel over half the screen
// when a thumb presses the same swatch on a phone - a phone has no hover, so a
// tap IS the hover and the shopper gets the preview whether they wanted it or
// not. Stored as core's ResponsiveValue (desktop wins, tablet falls back to
// desktop, mobile to tablet then desktop); a plain string is the shape every
// layout saved before this existed and still means "this, everywhere".
export type SwatchPreviewSetting = ResponsiveValue<SwatchPreview> | SwatchPreview

// Which breakpoints the enlarged preview is on at. Resolved once, high up, and
// passed down rather than re-derived per value.
export type SwatchPreviewShown = Record<Device, boolean>
const PREVIEW_EVERYWHERE: SwatchPreviewShown = { desktop: true, tablet: true, mobile: true }

export function resolveSwatchPreview(value: SwatchPreviewSetting | undefined): SwatchPreviewShown {
  const rv = normalizeResponsiveValue<SwatchPreview>(value)
  const at = (d: Device) => (pickResponsive(rv, d) ?? 'show') === 'show'
  return { desktop: at('desktop'), tablet: at('tablet'), mobile: at('mobile') }
}

// The chip is drawn one way with a picture in it and another without, and which
// of the two it is now depends on the width of the screen - so the four
// measurements that differ travel as custom properties and a media rule per
// switched-off breakpoint swaps them. Only the breakpoints that actually differ
// from "previews on" emit anything: a block left alone renders byte-identically
// to before this setting existed, and one switched off everywhere never builds
// the preview in the first place (see `previewNode`), so it emits nothing either.
//
// The breakpoint widths arrive as an argument. This file is a client island and
// its copy of core's responsive module state is never set, so the numbers have to
// travel from the server - the same reason the search module's box takes them in
// its config.
const PEEK_PREVIEW_OFF_VARS = '--svr-peek-gap:0;--svr-peek-radius:var(--radius-sm,4px);--svr-peek-shadow:var(--shadow-md);--svr-peek-pad:2px 8px;--svr-peek-namepad:0'
const PREVIEW_OFF_CLASS: Record<Device, string> = { desktop: 'svr-pv-off-d', tablet: 'svr-pv-off-t', mobile: 'svr-pv-off-m' }

// Same ranges core's own media helpers use, including the 0.02px offset that
// keeps a screen sitting exactly on a breakpoint in ONE band rather than two.
function previewMediaQuery(device: Device, bp: { mobile: number; tablet: number }): string {
  if (device === 'mobile') return `@media(max-width:${bp.mobile}px)`
  if (device === 'tablet') return `@media(min-width:${bp.mobile + 0.02}px) and (max-width:${bp.tablet}px)`
  return `@media(min-width:${bp.tablet + 0.02}px)`
}

export function swatchPreviewCss(shown: SwatchPreviewShown, bp: { mobile: number; tablet: number }): string {
  const devices: Device[] = ['desktop', 'tablet', 'mobile']
  return devices.filter((d) => !shown[d]).map((d) => {
    const c = `.${PREVIEW_OFF_CLASS[d]}`
    // !important on both, for the reason core's own responsiveMediaCssFor carries
    // it: the preview and the chip are drawn with an inline `display`, and an
    // inline style beats any stylesheet selector, so a plain rule here would be
    // ignored and the preview would sit there at every width. The custom
    // properties above need no such thing - nothing sets those inline.
    return `${previewMediaQuery(d, bp)}{${c}{${PEEK_PREVIEW_OFF_VARS}}`
      + `${c} .svr-peek-pv{display:none !important}`
      // A pill already shows the value's name, so its chip carries the preview and
      // nothing else - with the preview gone there is nothing left to pop, and an
      // empty bordered box under the swatch is worse than no chip at all.
      + `${c} .svr-peek--nolabel{display:none !important}}`
  }).join('\n')
}

export function swatchPreviewOffClasses(shown: SwatchPreviewShown): string {
  const devices: Device[] = ['desktop', 'tablet', 'mobile']
  return devices.filter((d) => !shown[d]).map((d) => PREVIEW_OFF_CLASS[d]).join(' ')
}

// What becomes of a choice the picks above it have put out of reach. 'show'
// keeps it in the row, struck through and unpickable, with a line underneath
// saying where it IS to be had ("available in 160 to 180cm") - a shopper who
// wanted that choice is told which other pick would get them it, rather than
// being left wondering why it went. 'hide' drops it from the row entirely, the
// older behaviour, for an option whose values are too many for that to read as
// anything but clutter.
export type UnavailableDisplay = 'show' | 'hide'
// Where the choices this combination cannot have sit in the row. 'keep' is the
// order the shop typed them in, which is what this always did. 'last' moves them
// to the end so the shopper meets the choices they can actually make first - on
// a chair whose first headrest option is out of stock, the row otherwise opens
// with a struck-through dead end.
export type UnavailableOrder = 'keep' | 'last'

// Reusable storefront parts. Each takes the product slug and reads the shared
// selection store, so they stay in sync whether composed together (the composite
// block) or dropped independently (the granular Product Detail parts).

function Skeleton({ label }: { label: string }) {
  return (
    <div style={{ border: '1px dashed var(--color-border)', borderRadius: 8, padding: '0.75rem 1rem', color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>
      {label} (shown on the live product page)
    </div>
  )
}

const money = (n: number, symbol: string) => `${symbol}${n.toFixed(2)}`

// The same figure with a bare `.00` trimmed off, for the price hints that sit
// under an option's choices. Those are a glance, not an invoice - "from £246"
// reads at 12px where "from £246.00" is mostly decimal point - and a price with
// real pence still shows them.
const moneyShort = (n: number, symbol: string) => {
  const full = money(n, symbol)
  return full.endsWith('.00') ? full.slice(0, -3) : full
}

// The price hint under one of an option's choices: what the shopper would pay if
// they picked it. "from" only where that choice still leaves a range - a value
// that pins the price exactly says the one figure plainly. Null where the value is
// unreachable.
//
// Deliberately does NOT ask whether the option moves the money: that answer is the
// same for every value in the option, and asking it here would walk the whole
// option's variants once PER VALUE. Callers hoist it (`showPrices`) and gate on it.
//
// Two spellings of the same hint. The pill controls print it as markup, both
// sides of tax at once where the shopper's VAT switch is on, so it is right from
// the first paint; a native <option> takes text alone, so the dropdown asks for
// the side the shopper is on and follows the switch once the page is running.
function valuePriceHint(sel: ReturnType<typeof useVariationSelection>, optionId: string, valueId: string): ReactNode | null {
  const range = sel.valuePrice(optionId, valueId)
  if (!range) return null
  const varies = range.max - range.min > 0.005
  return <>{varies ? 'from ' : ''}<TaxViewMoney amount={range.min} view={sel.taxView} format={(n) => moneyShort(n, sel.currencySymbol)} /></>
}

// The extra's own cost against going without it ("+£178"), for a tick box and
// for each choice of a tick box with several. A single figure once the rest of
// the combination pins it; "from +£X" where it still depends on choices to come.
// Null where there is no like-for-like pair to compare, and the caller falls
// back to the plain price hint.
function upliftHint(sel: ReturnType<typeof useVariationSelection>, optionId: string, offId: string, onId: string): ReactNode | null {
  const range = sel.valueUplift(optionId, offId, onId)
  if (!range) return null
  const varies = range.max - range.min > 0.005
  if (!varies && Math.abs(range.min) <= 0.005) return null
  const sign = range.min < 0 ? '-' : '+'
  return <>{varies ? 'from ' : ''}{sign}<TaxViewMoney amount={Math.abs(range.min)} view={sel.taxView} format={(n) => moneyShort(n, sel.currencySymbol)} /></>
}

function valuePriceHintText(sel: ReturnType<typeof useVariationSelection>, optionId: string, valueId: string, side: TaxViewSide): string | null {
  const range = sel.valuePrice(optionId, valueId)
  if (!range) return null
  const varies = range.max - range.min > 0.005
  return `${varies ? 'from ' : ''}${moneyShort(onTaxSide(range.min, sel.taxView, side), sel.currencySymbol)}`
}

// A figure on the side of tax the shopper is looking at, for text that cannot
// carry both. Unchanged where the shop has the switch off.
function onTaxSide(amount: number, view: ProductTaxView | null, side: TaxViewSide): number {
  return view ? taxViewAmount(amount, view, side) : amount
}

// "Choose Width and Storage first" - the options the shopper still owes us, named,
// for the locked buy button's tooltip and its written note. An Oxford-free list
// because this is a sentence a shopper reads, not a data structure.
export function missingOptionsSentence(names: string[]): string | null {
  if (names.length === 0) return null
  const list = names.length === 1
    ? names[0]
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `Choose ${list} first`
}

// The buy button's own words, sized to the room it has. The button says why it
// is locked ("Choose Width and Modesty Panel first") rather than leaving that to
// a line underneath, so the control a shopper is reaching for is the one that
// answers them - but a reason naming three options is three times the length of
// "Add to basket", and the button is a fixed-height pill. So the label measures
// itself and takes its type size down until it fits on one line.
//
// One line is tried first. Text width scales with font size only approximately -
// subpixel rounding and hinting mean a size computed by straight arithmetic (the
// natural width read at whatever size it happens to be drawn at, rescaled to the
// button's own size) can come out a fraction too big, and the label always
// carries `overflow: hidden; text-overflow: ellipsis` - so an estimate trusted
// blind does not overflow visibly, it just loses its last word or two under the
// ellipsis, which reads as a clipped sentence rather than a shrunk one. So the
// arithmetic is a starting point, not the answer: applied, then measured for
// real, and crept down half a pixel at a time until the actual box holds the
// actual text. Every step re-measures against a nowrap line, so the answer can
// never depend on the size already applied and the fit cannot oscillate.
//
// Where one line would mean type too small to read - a phone, five outstanding
// options - the label takes a SECOND line instead of shrinking further. "Choose
// Seats, Width Per Desk, Depth, Finish and Frame Colour first" is 65 characters,
// and at 390px there is no honest single-line size for it: the first cut of this
// shrank to the floor and still clipped a word off the end, which is worse than
// the note it replaced. Two lines are searched by measurement rather than
// arithmetic, because where a wrap falls is not something a ratio can predict:
// step down from the size two lines could hold in theory until the text really
// does fit in two, no wider than the button. `SINGLE_LINE_FLOOR` is where one
// line stops being worth it; `min` is the hard floor for both.
//
// `width: 0` + `min-width: 100%` on the host is what makes any of that possible,
// and is not a flourish: a nowrap line's min-content width is the WHOLE line, so
// a plain `width: 100%` host hands the button an intrinsic minimum the length of
// the sentence. The button then grows to fit the words rather than the words
// shrinking to fit the button - it takes the buy row's whole width, wraps off the
// end of the quantity stepper, and the measurement below finds all the room it
// could ever want and never shrinks a thing. Percentages are ignored when a box's
// intrinsic contribution is computed, so `width: 0` is what the button sizes
// itself against (nothing, as it should be, since the label bends to the button)
// while `min-width: 100%` is what the host is actually drawn at.
const SINGLE_LINE_FLOOR = 13
const FIT_LINE_HEIGHT = 1.15

type FitState = { size: number | null; wrap: boolean }
const FIT_UNMEASURED: FitState = { size: null, wrap: false }

export function FitLabel({ text, min = 11 }: { text: string; min?: number }) {
  const hostRef = useRef<HTMLSpanElement>(null)
  const textRef = useRef<HTMLSpanElement>(null)
  // Unmeasured = the button's own size on one line, which is also the
  // server-rendered and no-JavaScript state, so hydration matches and a label
  // that fits never measures its way to something different from the HTML it
  // shipped as.
  const [fitted, setFitted] = useState<FitState>(FIT_UNMEASURED)

  // New wording starts the measurement over, adjusted during render so the fit
  // worked out for the OLD sentence never reaches the screen with the new one in
  // it.
  const [measuredFor, setMeasuredFor] = useState(text)
  if (measuredFor !== text) {
    setMeasuredFor(text)
    setFitted(FIT_UNMEASURED)
  }

  useLayoutEffect(() => {
    const host = hostRef.current
    const label = textRef.current
    if (!host || !label) return

    // Every measurement starts from the same place - base size, one line - so
    // two runs of this on the same button can never disagree.
    const apply = (state: FitState) => {
      label.style.whiteSpace = state.wrap ? 'normal' : 'nowrap'
      label.style.fontSize = state.size == null ? '' : `${state.size}px`
    }

    const fit = () => {
      const room = host.clientWidth
      if (room <= 0) return
      const base = Number.parseFloat(getComputedStyle(host).fontSize) || 16
      apply(FIT_UNMEASURED)
      const natural = label.scrollWidth
      if (natural <= room) { setFitted(FIT_UNMEASURED); return }

      const singleFloor = Math.min(base, SINGLE_LINE_FLOOR)
      // The arithmetic ratio is a fast starting point, not the answer - apply
      // it, measure for real, and creep down half a pixel at a time until the
      // actual box holds the actual text. Anything that clears singleFloor
      // wins outright; falling through it means one line was never honestly
      // readable for this sentence, not that the last attempt is good enough.
      const estimate = Math.floor((room / natural) * base * 10) / 10
      let size = estimate
      let fitsOneLine = false
      while (size >= singleFloor) {
        apply({ size, wrap: false })
        if (label.scrollWidth <= room) { fitsOneLine = true; break }
        size = Math.floor((size - 0.5) * 10) / 10
      }

      let next: FitState
      if (fitsOneLine) {
        next = { size, wrap: false }
      } else {
        // Two lines hold twice the width, less whatever the wrap wastes at the
        // end of the first - so the one-line estimate gives the ceiling to
        // start from and the measuring settles where it actually lands. Also
        // clamped up to `min` before the first attempt: an extreme case (four
        // options outstanding on a phone) can seed below the floor, and if
        // that happened to fit outright the loop would return it without ever
        // reaching the check that enforces the floor on the way down.
        size = Math.max(min, Math.min(base, Math.floor(estimate * 1.8 * 10) / 10))
        for (;;) {
          apply({ size, wrap: true })
          const fits = label.scrollWidth <= room + 1
            && label.scrollHeight <= size * FIT_LINE_HEIGHT * 2 + 1
          if (fits || size <= min) break
          size = Math.max(min, Math.floor((size - 0.5) * 10) / 10)
        }
        next = { size, wrap: true }
      }
      // Straight onto the element as well as into state: the observer below can
      // fire between paints, and leaving the base-size measurement on screen
      // until React comes round again would show the label at full size for a
      // frame.
      apply(next)
      setFitted(next)
    }

    fit()
    if (typeof ResizeObserver === 'undefined') return
    // The button changes width with the page (a phone turned on its side, the
    // buy row wrapping), and a web font arriving late changes every measurement
    // taken before it.
    const observer = new ResizeObserver(fit)
    observer.observe(host)
    let stale = false
    document.fonts?.ready.then(() => { if (!stale) fit() }).catch(() => {})
    return () => { stale = true; observer.disconnect() }
  }, [text, min])

  return (
    <span ref={hostRef} style={{ display: 'block', width: 0, minWidth: '100%', overflow: 'hidden' }}>
      <span
        ref={textRef}
        style={{
          display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', lineHeight: FIT_LINE_HEIGHT,
          whiteSpace: fitted.wrap ? 'normal' : 'nowrap',
          ...(fitted.size == null ? {} : { fontSize: `${fitted.size}px` }),
        }}
      >
        {text}
      </span>
    </span>
  )
}

// The numbered marker beside an option's name: an outlined circle while the option
// is still open, filled once the shopper has answered it. It is a progress count
// through the configuration, which is why it numbers the options as SHOWN - an
// option held back by the progressive reveal has no number yet, and the one after
// it does not skip ahead to fill the gap.
//
// aria-hidden: the number is a visual aid, and a screen reader reading "2 Storage"
// would be reading out a decoration. The option's name is already its label.
function OptionNumber({ n, done }: { n: number; done: boolean }) {
  return (
    <span
      aria-hidden
      // Un-answered, the marker is a muted digit in a muted ring - both drawn to
      // read on the header's own surface, and both lost the moment a themed
      // button hover repaints that surface. The two opt-ins hand the ring and
      // the digit the hover foreground for as long as the header is hovered.
      // Answered it needs neither: it is a solid fill in the primary colour with
      // its own matched text, and stays legible on whatever lands behind it.
      {...(done ? null : { 'data-cactus-hover-fg': '', 'data-cactus-hover-border': '' })}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 22, height: 22, flex: 'none', marginRight: '0.5rem',
        borderRadius: 999, fontSize: '0.75rem', fontWeight: 700, lineHeight: 1,
        border: `1.5px solid ${done ? 'var(--color-primary)' : 'var(--color-border)'}`,
        background: done ? 'var(--color-primary)' : 'transparent',
        color: done ? 'var(--color-on-primary)' : 'var(--color-text-muted)',
        verticalAlign: 'middle',
      }}
    >
      {n}
    </span>
  )
}

// The "Sale" badge that lands on an individual choice which leads to a reduced
// price, on a product where only some of the variations are on offer. It marks
// the choices themselves rather than the option above them, so a shopper reads
// "180cm - Sale" and knows exactly which one carries the offer. The figure under
// the choice, and the struck-through price by the buy button, say by how much.
//
// Subtle background with the deeper destructive text rather than a solid fill:
// the label is small and bold, and white on the theme's terracotta is short of
// AA at this size. This pairing clears it in both light and dark. No border -
// the border token is not redefined for dark and would come out light on dark.
// `spaced` is off where the badge's neighbour already spaces it - the swatch-only
// button lays its contents out with a gap, and a margin on top of that leaves the
// badge adrift from the colour it belongs to.
function SaleBadge({ spaced = true }: { spaced?: boolean }) {
  return (
    <span
      style={{
        display: 'inline-flex', alignItems: 'center', marginLeft: spaced ? '0.375rem' : 0,
        padding: '0.0625rem 0.3125rem', borderRadius: 999,
        fontSize: '0.6875rem', fontWeight: 700, lineHeight: 1.4,
        letterSpacing: '0.02em', textTransform: 'uppercase',
        background: 'var(--color-destructive-subtle)',
        color: 'var(--color-destructive-hover)',
      }}
    >
      Sale
    </span>
  )
}

// The tick that lands on a chosen value, overlapping its top-right corner. Filled
// with the theme's primary and ringed in the surface colour so it reads as a badge
// stuck on the choice rather than a mark inside it, on any background the theme
// puts behind the row.
function ChosenTick() {
  return (
    <span
      aria-hidden
      style={{
        position: 'absolute', top: -5, right: -5, width: 18, height: 18,
        borderRadius: 999, background: 'var(--color-primary)',
        boxShadow: '0 0 0 2px var(--color-surface)',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="var(--color-on-primary)" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 6L9 17l-5-5" />
      </svg>
    </span>
  )
}

// What the shopper has settled on, read back to them just above the buy button so
// the thing they are about to pay for is written down in words rather than only
// implied by which pills happen to be lit. Only shows once the configuration is
// complete: a half-answered list would be a running commentary, and the pills
// already say that better than a sentence can.
//
// It is also where Reset options lives. Undoing the choices belongs beside the
// sentence that lists them, and at the far end of a box that is already there it
// costs no row of its own - beside the price it pushed the figures onto a second
// line. A long list of choices wraps it under the words, still right-aligned.
// Before every option is answered there is no box yet, but a shopper who has
// picked something is already owed the way back: the link then stands alone at
// the right, straight above the (locked) button, where the box will appear.
export function SelectionSummary({ sel }: { sel: ReturnType<typeof useVariationSelection> }) {
  if (!sel.hasOptions || !sel.anyOptionChosen) return null
  if (!sel.allOptionsChosen || sel.chosenSummary.length === 0) {
    return (
      <div style={{ display: 'flex', marginTop: '10px' }}>
        <ResetOptionsLink sel={sel} />
      </div>
    )
  }
  return (
    <div
      style={{
        display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.25rem 0.75rem',
        marginTop: '18px', padding: '0.625rem 0.875rem',
        borderRadius: 10, border: '1px solid var(--color-success-border)',
        background: 'var(--color-success-bg)', color: 'var(--color-success)',
        fontSize: '0.875rem', fontWeight: 600, lineHeight: 1.35,
      }}
    >
      {/* role="status" so a screen reader hears the configuration settle as the
          last option is picked, which is the moment the button unlocks. On the
          words alone, so the link is not read out as part of the announcement. */}
      <span role="status" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: '1 1 auto', minWidth: 0 }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ flex: 'none' }}>
          <path d="M20 6L9 17l-5-5" />
        </svg>
        <span>
          Ready to add: {sel.chosenSummary.map((c) => c.valueLabel).join(' · ')}
        </span>
      </span>
      <ResetOptionsLink sel={sel} tone="inherit" />
    </div>
  )
}

// The figure behind "In stock", for staff only, sat with the buy row it belongs
// to. A shopper is told whether a combination can be bought and never how many
// there are - and the numbers are not merely hidden here, they are withheld from
// the payload entirely unless the person reading it is signed in with shop access
// (see shop's lib/admin-stock.ts), so there is nothing to read out of the network
// tab either. Which is also why this needs no permission check of its own: a
// shopper's payload simply has no figures in it.
//
// Labelled "staff only" on its face, because it sits in the middle of a public
// page and an owner showing a customer their screen must not have to wonder
// whether the customer can see it too.
export function AdminStockNote({ sel }: { sel: ReturnType<typeof useVariationSelection> }) {
  if (!sel.payload?.showStockCounts) return null
  // With options in play the figure belongs to the combination in hand, and
  // there is no single number until the shopper has settled on one. With none -
  // a product we claimed for its personalisation fields alone - the parent row
  // IS the thing being bought, so its own figure stands.
  const stock = sel.hasOptions
    ? (sel.variant ? { tracked: sel.variant.tracksStock ?? sel.variant.stockCount != null, count: sel.variant.stockCount } : null)
    : sel.payload.baseStock ?? null
  if (!stock) return null
  return (
    <p
      style={{
        margin: '10px 0 0', display: 'inline-flex', alignItems: 'baseline', gap: '0.5rem',
        padding: '5px 10px', borderRadius: 8,
        border: '1px dashed var(--color-border)', background: 'var(--color-surface)',
        color: 'var(--color-text-muted)', fontSize: '0.8125rem', lineHeight: 1.35,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {/* "Not tracked" rather than a blank, so nothing here is ever read as a
          figure that failed to load: this combination simply has stock tracking
          switched off and is always buyable. */}
      <strong style={{ fontWeight: 700 }}>{stock.tracked ? `Stock: ${stock.count ?? 0}` : 'Stock: not tracked'}</strong>
      <span>staff only</span>
    </p>
  )
}

// The chosen combination's own codes, for staff, sat with the buy row alongside
// the stock figure. Same withholding as that one: the codes are absent from a
// shopper's payload entirely (shop's lib/admin-codes.ts), so this needs no
// permission check of its own and there is nothing in the network tab either.
//
// Held back until every option is settled, deliberately. A half-built
// configuration matches no single row, so there is no code to print - and a
// stale one left on screen from the last complete combination is worse than
// none, because it is the thing the owner would go and order.
export function AdminSkuNote({ sel }: { sel: ReturnType<typeof useVariationSelection> }) {
  if (!sel.payload?.showCodes) return null
  // With no options in play the parent row IS what is being bought, and shop's
  // own SKU part already writes its codes further up the page - printing them
  // again here would just say the same thing twice.
  if (!sel.hasOptions || !sel.variant) return null
  const sku = sel.variant.sku ?? null
  const saleSku = sel.variant.saleSku ?? null
  if (!sku && !saleSku) return null
  return (
    <p
      style={{
        margin: '10px 0 0', display: 'inline-flex', alignItems: 'baseline', gap: '0.5rem', flexWrap: 'wrap',
        padding: '5px 10px', borderRadius: 8,
        border: '1px dashed var(--color-border)', background: 'var(--color-surface)',
        color: 'var(--color-text-muted)', fontSize: '0.8125rem', lineHeight: 1.35,
        fontVariantNumeric: 'tabular-nums',
      }}
    >
      {sku && <strong style={{ fontWeight: 700 }}>SKU: {sku}</strong>}
      {saleSku && <strong style={{ fontWeight: 700 }}>Sale SKU: {saleSku}</strong>}
      <span>staff only</span>
    </p>
  )
}


// What the returns policy says about the combination in hand, for staff, sat
// under the stock figure and the codes. Same withholding as those two: the
// answer is absent from a shopper's payload entirely (shop's
// lib/admin-returns.ts), so this needs no permission check of its own and there
// is nothing in the network tab either.
//
// Shown BEFORE a combination is settled, unlike the codes, and that is
// deliberate. The listing's own answer is the answer for very nearly every row -
// an owner marks a made-to-order range once on the product - so holding it back
// would mean building a chair to find out something that was true of the whole
// range all along. Once a combination IS settled its own answer takes over, and
// where the two differ the pill says so rather than quietly changing its mind.
export function AdminReturnsNote({ sel }: { sel: ReturnType<typeof useVariationSelection> }) {
  const payload = sel.payload
  if (!payload?.showReturns) return null
  const base = payload.baseReturns
  if (!base) return null
  // The chosen combination's own answer where there is one; the listing's until
  // then. `undefined` on a variant is "not known" (an older cached payload), not
  // "returnable", so it falls through to the listing rather than inventing a yes.
  const settled = sel.hasOptions && sel.variant?.returnable != null
  const chosen: ReturnsPolicy | null = settled
    ? (sel.variant?.returnable === false
        ? 'NONE'
        : sel.variant?.returnsDiscretionary === true ? 'DISCRETIONARY' : 'ALLOWED')
    : null
  const policy = chosen ?? base.policy
  // Worth saying only when this row genuinely parts company with its listing -
  // the single stock finish on a bespoke range, or the other way about. Silent
  // on the hundreds of rows that simply follow.
  const overrides = chosen != null && chosen !== base.policy
  return (
    <p
      style={{
        margin: '10px 0 0', display: 'inline-flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '0.5rem',
        maxWidth: '100%',
        padding: '5px 10px', borderRadius: 8,
        border: '1px dashed var(--color-border)', background: 'var(--color-surface)',
        color: 'var(--color-text-muted)', fontSize: '0.8125rem', lineHeight: 1.35,
      }}
    >
      {/* Said either way round, never only when the answer is no: a pill that
          appears and disappears reads as something that failed to load, and
          "yes" is the answer somebody on the telephone actually wants. */}
      <strong style={{ fontWeight: 700 }}>{RETURNS_POLICY_LABEL[policy]}</strong>
      {/* The customer's own wording, not a summary of it - knowing what they
          will be told is the point of putting it on the page. */}
      {policy !== 'ALLOWED' && <span>{base.note}</span>}
      {overrides && <span>this option only</span>}
      <span>staff only</span>
    </p>
  )
}

// The pill that sits over the gallery stage once the shopper has settled on a
// combination and the stage is showing THAT combination - its own photograph or
// its own 3D model - rather than the product's general pictures. It answers the
// question a configurator quietly raises: is this picture the thing I just built,
// or is it the one off the catalogue page?
export function YourChoicePill() {
  return (
    <span
      style={{
        position: 'absolute', top: 10, left: 10, zIndex: 3, pointerEvents: 'none',
        display: 'inline-flex', alignItems: 'center', gap: '0.375rem',
        padding: '5px 10px', borderRadius: 999,
        background: 'var(--color-primary)', color: 'var(--color-on-primary)',
        fontSize: '0.6875rem', fontWeight: 700, letterSpacing: '.02em', lineHeight: 1,
      }}
    >
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M20 6L9 17l-5-5" />
      </svg>
      Your choice
    </span>
  )
}

// A layout effect on the client, a plain effect on the server. The accordion's
// auto-advance (below) must open the next section BEFORE the browser paints the
// shopper's choice - a plain post-paint effect leaves one painted frame with the
// next section still shut, which reads as a lag. useLayoutEffect commits it in
// the same frame; the server swap keeps React from warning it does nothing there
// (this subtree is server-rendered whenever the product was resolved server-side).
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

// ---- Options -------------------------------------------------------------
export type VariantOptionsPartProps = PartProps & {
  labelPlacement?: OptionLabelPlacement
  displayMode?: VariantDisplayMode
  accordionInitial?: AccordionInitial
  accordionOnSelect?: AccordionOnSelect
  swatchDisplay?: SwatchDisplay
  swatchPreview?: SwatchPreviewSetting
  unavailable?: UnavailableDisplay
  unavailableOrder?: UnavailableOrder
  // The site's own tablet/mobile widths, resolved on the server and handed over
  // - see swatchPreviewCss for why they cannot be read here.
  breakpoints?: { mobile: number; tablet: number }
}
export function VariantOptionsPart({
  preview, slug: explicitSlug, initial, labelPlacement,
  displayMode = 'inline', accordionInitial = 'closed', accordionOnSelect = 'openNext', swatchDisplay = 'pill',
  swatchPreview = 'show', unavailable = 'show', unavailableOrder = 'keep',
  breakpoints = { mobile: 640, tablet: 1024 },
}: VariantOptionsPartProps) {
  const slug = useProductSlug(explicitSlug ?? null)
  const sel = useVariationSelection(slug, initial)
  // The skeleton is the editor's placeholder and belongs nowhere near a shopper:
  // on the live page an unresolved slug renders nothing at all until it resolves.
  if (preview) return <Skeleton label="Variant options" />
  if (!slug || !sel.loaded) return null
  if (!sel.payload || sel.payload.options.length === 0) return null

  // An option held back by the progressive reveal (isOptionVisible) is out of both
  // layouts alike - the accordion never draws a heading for one the shopper isn't
  // meant to have reached yet.
  const visibleOptions = sel.payload.options.filter((_, index) => sel.isOptionVisible(index))
  if (visibleOptions.length === 0) return null

  // Off at every width is the old 'hide': the preview is never built, so there is
  // no picture in the markup and no CSS to hide it with.
  const previewShown = resolveSwatchPreview(swatchPreview)
  const previewOffClasses = swatchPreviewOffClasses(previewShown)
  const previewCss = swatchPreviewCss(previewShown, breakpoints)

  return (
    // The class marks the option pickers' extent for the pinned mobile gallery
    // (lib/use-sticky-mobile-gallery.ts); it carries no styling.
    // data-spd-configure is shop's documented hook: its tab strip's Configure
    // action scrolls here rather than to the buy button, and the scroll margin
    // keeps the landing clear of the header and a sticky bar.
    <div className={`${OPTIONS_AREA_CLASS}${previewOffClasses ? ` ${previewOffClasses}` : ''}`} data-spd-configure style={{ display: 'grid', gap: '1rem', scrollMarginTop: 'calc(var(--spd-header-h,96px) + var(--spd-tabnav-h,0px) + 16px)' }}>
      {previewCss && <style dangerouslySetInnerHTML={{ __html: previewCss }} />}
      {displayMode === 'accordion' ? (
        <VariantOptionsAccordion options={visibleOptions} sel={sel} initial={accordionInitial} onSelect={accordionOnSelect} swatchDisplay={swatchDisplay} swatchPreview={previewShown} unavailable={unavailable} unavailableOrder={unavailableOrder} />
      ) : (
        optionSections(visibleOptions).map((section, index) => section.kind === 'group' ? (
          // Tick boxes sharing a group label: one numbered section under that
          // label, a tick box per extra (lib/option-groups.ts). Each box is drawn
          // with its own label hidden - the extra's "With ..." value names it.
          <div key={section.key}>
            <span style={{ display: 'block', marginBottom: '0.375rem' }}>
              <span style={{ fontWeight: 600, fontSize: '0.875rem', display: 'inline-flex', alignItems: 'center' }}>
                <OptionNumber n={index + 1} done={section.options.every((o) => !!sel.optionValues[o.id])} />
                {section.label}
              </span>
            </span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {section.options.map((option) => (
                <OptionControl key={option.id} option={option} sel={sel} hideLabel swatchDisplay={swatchDisplay} swatchPreview={previewShown} unavailable={unavailable} unavailableOrder={unavailableOrder} />
              ))}
            </div>
          </div>
        ) : (
          <OptionControl key={section.key} option={section.option} sel={sel} index={index + 1} labelPlacement={labelPlacement} swatchDisplay={swatchDisplay} swatchPreview={previewShown} unavailable={unavailable} unavailableOrder={unavailableOrder} />
        ))
      )}
    </div>
  )
}

// The accordion layout: one collapsible section per option, its heading the option
// name (and, once chosen, the picked value), its panel the same OptionControl the
// inline layout uses - drawn with its own label hidden, because the heading is the
// label here.
//
// Open/close state is the shopper's, seeded once from `initial` on mount. When a
// choice opens the next section (`onSelect`), the move is routed through
// `pending`: the option that comes next may only be revealed by the very choice
// that triggers this (the progressive reveal above), so we wait for the render
// that choice causes and read the freshly-widened `options` list, rather than the
// stale one we held when the click landed. That drain runs in a LAYOUT effect,
// not a plain one, so the next section opens in the same paint as the choice -
// a post-paint effect left a frame with it still shut, which read as a lag.
function VariantOptionsAccordion({
  options, sel, initial, onSelect, swatchDisplay, swatchPreview, unavailable, unavailableOrder = 'keep',
}: {
  options: SvrOptionWithValues[]
  sel: ReturnType<typeof useVariationSelection>
  initial: AccordionInitial
  onSelect: AccordionOnSelect
  swatchDisplay: SwatchDisplay
  swatchPreview: SwatchPreviewShown
  unavailable: UnavailableDisplay
  unavailableOrder?: UnavailableOrder
}) {
  const [openIds, setOpenIds] = useState<Set<string>>(() => {
    // Arriving on a variation link seeds every pick before first paint (the URL
    // named a specific variant). With the whole configuration already chosen, a
    // stack of collapsed headers hides the answer the shopper came in on - so
    // open every section and show it. This wins over the block's initial
    // setting, which only governs a fresh page the shopper hasn't chosen on yet.
    const preselected = options.some((o) => !!sel.optionValues[o.id])
    if (preselected || initial === 'all') return new Set(options.map((o) => o.id))
    if (initial === 'first') return options[0] ? new Set([options[0].id]) : new Set<string>()
    return new Set<string>()
  })
  const [pending, setPending] = useState<string | null>(null)
  // The auto-advance is offered whenever there's a next section left to open -
  // closed or first, not all (see the block's resolveFields) - so it's wired up
  // for either.
  const autoNext = initial !== 'all' && onSelect !== 'none'

  useIsomorphicLayoutEffect(() => {
    if (!pending) return
    const idx = options.findIndex((o) => o.id === pending)
    // Not simply the section after this one: the very pick being drained may have
    // auto-settled the option(s) that follow it (withAutoSelected - one reachable
    // value, chosen for the shopper, drawn without a toggle). A settled section
    // cannot open and needs nothing from the shopper, so advancing onto it left
    // the reveal stalled there. The section to open is the first one after the
    // pick still without an answer.
    const nextId = idx >= 0 ? options.slice(idx + 1).find((o) => !sel.optionValues[o.id])?.id : undefined
    // Draining a one-shot "a choice was made" signal after the reveal render, not
    // deriving render state; the guard above makes it fire once per choice.
    setPending(null)
    if (idx < 0) return
    setOpenIds((prev) => {
      const s = new Set(prev)
      if (onSelect === 'openNextCloseCurrent') s.delete(pending)
      if (nextId) s.add(nextId)
      return s
    })
  }, [pending, options, onSelect, sel.optionValues])

  const toggle = (id: string) => setOpenIds((prev) => {
    const s = new Set(prev)
    if (s.has(id)) s.delete(id); else s.add(id)
    return s
  })

  // Tick boxes sharing a group label: one section with a tick box per extra
  // (lib/option-groups.ts), keyed by its first member so the open/closed state
  // above keeps working by option id. Always openable - there is always a choice
  // to make in it - and no auto-advance: a shopper ticking extras may want
  // several, and closing the section on the first tick would fight them.
  const renderGroup = (section: Extract<OptionSection<SvrOptionWithValues>, { kind: 'group' }>, n: number) => {
    const open = openIds.has(section.key)
    const panelId = `svr-acc-${section.key}`
    const added = section.options.filter((o) => extraAdded(o, sel.optionValues[o.id])).length
    const done = section.options.every((o) => !!sel.optionValues[o.id])
    return (
      <div key={section.key} style={{ border: '1px solid var(--color-border)', borderRadius: 8 }}>
        <button
          type="button" onClick={() => toggle(section.key)} aria-expanded={open} aria-controls={panelId}
          data-cactus-hover-fg
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem',
            width: '100%', padding: '0.625rem 0.875rem', textAlign: 'left', background: 'var(--color-surface)', border: 'none',
            color: 'var(--color-text)', fontFamily: 'inherit', borderRadius: open ? '7px 7px 0 0' : 7, cursor: 'pointer',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', fontWeight: 600, fontSize: '0.875rem' }}>
            <OptionNumber n={n} done={done} />
            {section.label}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
            <span data-cactus-hover-fg style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>
              {added === 0 ? 'None added' : `${added} added`}
            </span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden data-cactus-hover-fg style={{ color: 'var(--color-text-muted)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform var(--dur-base, 0.15s)' }}>
              <path d="M6 9l6 6 6-6" />
            </svg>
          </span>
        </button>
        {open && (
          <div id={panelId} style={{ padding: '0.75rem 0.875rem', borderTop: '1px solid var(--color-border)', borderRadius: '0 0 7px 7px', display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {section.options.map((option) => (
              <OptionControl
                key={option.id} option={option} sel={sel} hideLabel swatchDisplay={swatchDisplay} swatchPreview={swatchPreview} unavailable={unavailable} unavailableOrder={unavailableOrder}
              />
            ))}
          </div>
        )}
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gap: '0.5rem' }}>
      {optionSections(options).map((section, index) => {
        if (section.kind === 'group') return renderGroup(section, index + 1)
        const option = section.option
        // How many of this option's values the shopper can still reach given the
        // picks above it. A section with one or none has nothing left to decide -
        // its single value is already auto-chosen upstream (withAutoSelected) - so
        // it must not open, and offers no toggle: a header with a disclosure the
        // shopper cannot usefully use is just noise. It goes back to a normal,
        // openable section the moment an upstream change widens it past one again.
        const availableCount = option.values.filter((v) => sel.isAvailable(option.id, v.id)).length
        // Where out-of-reach choices are on show, they are part of what the panel
        // has to say - "available in 160 to 180cm" is the whole point of them - so
        // the section stays openable even when only one choice can actually be
        // picked. Hidden, there would be nothing behind the disclosure but the
        // one value already chosen for the shopper.
        const collapsible = (unavailable === 'show' ? option.values.length : availableCount) > 1
        const open = collapsible && openIds.has(option.id)
        const chosenId = sel.optionValues[option.id]
        const chosenLabel = chosenId ? option.values.find((v) => v.id === chosenId)?.label ?? null : null
        const panelId = `svr-acc-${option.id}`
        const headerStyle = {
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem',
          width: '100%', padding: '0.625rem 0.875rem', textAlign: 'left' as const,
          background: 'var(--color-surface)', border: 'none',
          color: 'var(--color-text)', fontFamily: 'inherit',
          // The section no longer clips (see below), so the header rounds its own
          // corners to sit inside the section's 1px border rather than leaning on
          // an `overflow: hidden` to be trimmed.
          borderRadius: open ? '7px 7px 0 0' : 7,
        }
        const headerInner = (
          <>
            {/* The heading IS the option's label in this layout, so the numbered
                marker belongs here rather than on the control inside (which is
                drawn with its own label hidden). */}
            <span style={{ display: 'inline-flex', alignItems: 'center', fontWeight: 600, fontSize: '0.875rem' }}>
              <OptionNumber n={index + 1} done={!!chosenId} />
              {option.name}
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
              {/* Both are muted against the header's resting surface and would
                  stay muted under a themed hover fill - the chevron doubly so,
                  drawn in currentColor off its own inline colour rather than
                  inheriting the button's. */}
              {chosenLabel && <span data-cactus-hover-fg style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>{chosenLabel}</span>}
              {collapsible && (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden data-cactus-hover-fg style={{ color: 'var(--color-text-muted)', transform: open ? 'rotate(180deg)' : 'none', transition: 'transform var(--dur-base, 0.15s)' }}>
                  <path d="M6 9l6 6 6-6" />
                </svg>
              )}
            </span>
          </>
        )
        return (
          // Deliberately NOT `overflow: hidden`: a swatch's hover preview is
          // absolutely positioned and pops above its button, so clipping the
          // section sliced every preview off at the section's own border. The
          // header and panel round their own corners instead (above/below), and
          // the preview - being positioned, with its own z-index - paints over
          // the sections around it.
          <div key={option.id} style={{ border: '1px solid var(--color-border)', borderRadius: 8 }}>
            {collapsible ? (
              <button
                type="button" onClick={() => toggle(option.id)} aria-expanded={open} aria-controls={panelId}
                // The header's own colour is set inline, so a themed hover fill
                // repaints behind the option's name without moving the name
                // itself. The opt-in works on the hovered button as well as on
                // the parts inside it, so the whole header changes together.
                data-cactus-hover-fg
                style={{ ...headerStyle, cursor: 'pointer' }}
              >
                {headerInner}
              </button>
            ) : (
              <div style={headerStyle}>{headerInner}</div>
            )}
            {open && (
              <div id={panelId} style={{ padding: '0.75rem 0.875rem', borderTop: '1px solid var(--color-border)', borderRadius: '0 0 7px 7px' }}>
                <OptionControl
                  option={option} sel={sel} hideLabel swatchDisplay={swatchDisplay} swatchPreview={swatchPreview} unavailable={unavailable} unavailableOrder={unavailableOrder}
                  onChoose={autoNext ? () => setPending(option.id) : undefined}
                />
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

// The one hover affordance a colour/image choice has: a bordered surface chip
// above the swatch carrying a bigger look at the value (the full picture, or a
// proper block of colour), its name, or both. The pill look already shows the
// name, so it asks for the preview alone; the swatch-only look always asks for
// the name and adds the preview above it when previews are on.
//
// `sub` is the same line the pill choices print under their name - where an
// out-of-reach choice IS to be had ("available in 160 to 180cm"). The swatch-only
// look gave up its text to show the colour bigger, so the chip is the only place
// that line can go, and `struck` puts the same strike through the name that the
// pill's own label carries.
//
// With nothing to show it gets out of the way entirely and renders the swatch on
// its own - no listeners, no wrapper state. The name also rides the button's
// `title` and `aria-label`, so it is never hover-only for a keyboard or screen
// reader shopper.
function ValuePeek({ label, sub, struck = false, preview, wrapStyle, children }: { label?: string; sub?: string | null; struck?: boolean; preview?: React.ReactNode; wrapStyle?: React.CSSProperties; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  if (!label && !preview) return <>{children}</>
  // The four measurements that differ between "with a picture in it" and
  // "without" read from custom properties whenever there IS a picture, so a
  // breakpoint the preview is switched off at can swap them for the plain-chip
  // set without an !important war with these inline styles. A chip that never
  // had a picture keeps the literal plain values it always had.
  const hasPreview = Boolean(preview)
  return (
    <span
      style={{ position: 'relative', display: 'inline-flex', ...wrapStyle }}
      onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}
    >
      {children}
      {open && (
        <span
          role="tooltip"
          className={`svr-peek${hasPreview ? ' svr-peek--pv' : ''}${hasPreview && !label ? ' svr-peek--nolabel' : ''}`}
          style={{
            position: 'absolute', bottom: 'calc(100% + 6px)', left: '50%', transform: 'translateX(-50%)',
            zIndex: 20, whiteSpace: 'nowrap', pointerEvents: 'none',
            display: 'grid', justifyItems: 'center',
            gap: hasPreview && label ? 'var(--svr-peek-gap,4px)' : 0,
            background: 'var(--color-surface)', color: 'var(--color-text)',
            border: '1px solid var(--color-border)',
            borderRadius: hasPreview ? 'var(--svr-peek-radius,8px)' : 'var(--radius-sm, 4px)',
            boxShadow: hasPreview ? 'var(--svr-peek-shadow,var(--shadow-lg))' : 'var(--shadow-md)',
            padding: hasPreview ? 'var(--svr-peek-pad,4px)' : '2px 8px',
            fontSize: 'var(--text-xs, 0.75rem)',
          }}
        >
          {preview}
          {label && (
            // Name over sub-line, mirroring the pill: a grid so the pair stays
            // centred as a block whatever the sub-line's width, and so a value
            // with no sub-line renders exactly the single centred name it always
            // did. The strike belongs to the name alone - it struck the line
            // underneath too when it sat on the wrapper, and that line is the one
            // part of an out-of-reach choice the shopper is meant to read.
            <span style={{ display: 'grid', justifyItems: 'center', lineHeight: 1.3, padding: hasPreview ? 'var(--svr-peek-namepad,0 4px 2px)' : 0 }}>
              <span style={{ textDecoration: struck ? 'line-through' : 'none' }}>{label}</span>
              {sub && (
                // Wraps, unlike the rest of the chip: a list of upstream values
                // ("available in 160, 180 or 200cm") can run long, and a chip
                // wider than the page is worse than two tidy lines.
                <span style={{
                  whiteSpace: 'normal', maxWidth: 180, textAlign: 'center',
                  fontWeight: 600, color: 'var(--color-text-muted)',
                }}>
                  {sub}
                </span>
              )}
            </span>
          )}
        </span>
      )}
    </span>
  )
}

// A swatch picture, fetched in CORS mode.
//
// `crossOrigin` looks like it has no business on a product page, and it is here for
// one specific reason: on a product with a 3D view, the viewer paints this very same
// picture onto the model, and WebGL will only upload a cross-origin image that was
// fetched WITH CORS - so three's texture loader always asks for it that way. A browser
// files a CORS response and a plain one as two SEPARATE cache entries, which meant the
// swatch the shopper was already looking at could not satisfy the viewer's request and
// the whole file came down a second time on the first pick of every colour. Asking for
// it in the same mode here makes the two one download, and the colour lands from cache.
//
// Media served by the site's own worker answers with `Access-Control-Allow-Origin`, so
// this costs nothing there. A swatch pointed at some other host that does not is what
// the fallback is for: the attribute is dropped and the picture fetched plainly, exactly
// as before, rather than a shopper being shown a broken image for the sake of a
// speed-up. `crossOrigin` is written BEFORE `src` because that is the order React sets
// them in, and the attribute only counts if it is there when the load starts - which is
// also why the retry remounts the element rather than editing it in place.
function SwatchImg({ src, style, className }: { src: string; style: React.CSSProperties; className?: string }) {
  // The url that would not load in CORS mode, rather than a plain "off" flag: the
  // fallback belongs to the picture that failed, so a value showing a different
  // picture gets its own fresh attempt with no effect to reset anything.
  const [refused, setRefused] = useState<string | null>(null)
  const cors = refused !== src
  return (
    /* eslint-disable-next-line @next/next/no-img-element -- media library URLs are arbitrary remote hosts, not a configured next/image loader */
    <img
      key={cors ? 'cors' : 'plain'}
      crossOrigin={cors ? 'anonymous' : undefined}
      src={src}
      onError={() => setRefused(src)}
      alt=""
      aria-hidden
      className={className}
      style={style}
    />
  )
}

// The enlarged look a preview pops: the picture itself for an image value, and
// for a colour value the same colour drawn big enough to actually judge, since a
// 16px dot tells a shopper very little about a paint or a fabric.
// The class is what a breakpoint with previews switched off hides - see
// swatchPreviewCss. It rides the picture itself rather than a wrapper, so the
// chip's grid still sees the preview and the name as its own two rows.
function ValuePreview({ src, colour }: { src?: string; colour?: string }) {
  if (src) {
    return <SwatchImg className="svr-peek-pv" src={src} style={{ width: 200, height: 200, objectFit: 'contain', display: 'block', borderRadius: 4 }} />
  }
  return <span className="svr-peek-pv" aria-hidden style={{ width: 160, height: 90, display: 'block', borderRadius: 4, background: colour, border: '1px solid var(--color-border)' }} />
}

// One tick box standing for one extra: the whole of a plain take-it-or-leave-it
// option, or one of the boxes of a tick box with several extras (where ticking
// one clears the others - the caller's onChange decides that, not this). The
// same edge and tint the pills use, so a ticked extra reads as chosen in the same
// language as every other pick on the page, and a dashed edge says "not on offer
// here" before the line underneath does. `picture` is the extra's own photo where
// it has one (a white module, a black one), drawn small beside the name.
function TickChoice({ label, ticked, locked, title, note, priceLine, onSale, beside, spaced = false, picture, onChange }: {
  label: string; ticked: boolean; locked: boolean; title?: string; note: string | null; priceLine: React.ReactNode; onSale: boolean
  beside: boolean; spaced?: boolean; picture?: string | null; onChange: (checked: boolean) => void
}) {
  return (
    <label
      title={title}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
        padding: '0.375rem 0.75rem', boxSizing: 'border-box', borderRadius: 8,
        border: `2px ${locked && !ticked ? 'dashed' : 'solid'} ${ticked ? 'var(--color-primary)' : 'var(--color-border)'}`,
        background: ticked
          ? 'color-mix(in srgb, var(--color-primary) 16%, var(--color-surface))'
          : 'var(--color-surface)',
        color: locked && !ticked ? 'var(--color-text-muted)' : 'var(--color-text)',
        cursor: locked ? 'not-allowed' : 'pointer',
        fontSize: '0.875rem',
        ...(beside ? { verticalAlign: 'top' as const } : null),
        // Inline layout (the beside path) ignores the row's gap, so a box that
        // shares a line with others spaces itself.
        ...(spaced ? { marginRight: '0.5rem', marginBottom: '0.5rem' } : null),
      }}
    >
      <input
        type="checkbox" checked={ticked} disabled={locked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ width: 18, height: 18, margin: 0, accentColor: 'var(--color-primary)', cursor: 'inherit', flexShrink: 0 }}
      />
      {picture && <SwatchImg src={picture} style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover', display: 'block', border: '1px solid var(--color-border)', flexShrink: 0 }} />}
      <span style={{ display: 'grid', lineHeight: 1.2 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center' }}>
          <span style={{ textDecoration: note ? 'line-through' : 'none' }}>{label}</span>
          {onSale && <SaleBadge />}
        </span>
        {(note || priceLine) && (
          <span data-cactus-hover-fg="inherit" style={{ fontSize: '0.75rem', fontWeight: note ? 600 : 400, color: 'var(--color-text-muted)' }}>
            {note ?? priceLine}
          </span>
        )}
      </span>
    </label>
  )
}

// The box an optional RAL option opens on ("Choose a RAL colour"). Unticked, the
// option's "without" value stands; ticked, the colours are drawn underneath for
// the shopper to pick one. Locked ticked where no "without" variation can be had
// with the picks above it.
function OptInBox({ label, checked, locked, beside, onChange }: { label: string; checked: boolean; locked: boolean; beside: boolean; onChange: (on: boolean) => void }) {
  return (
    <label
      style={{
        display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.375rem 0.75rem', boxSizing: 'border-box', borderRadius: 8,
        border: `2px solid ${checked ? 'var(--color-primary)' : 'var(--color-border)'}`,
        background: checked ? 'color-mix(in srgb, var(--color-primary) 16%, var(--color-surface))' : 'var(--color-surface)',
        color: 'var(--color-text)', cursor: locked ? 'not-allowed' : 'pointer', fontSize: '0.875rem',
        ...(beside ? { verticalAlign: 'top' as const } : null),
      }}
    >
      <input
        type="checkbox" checked={checked} disabled={locked}
        onChange={(e) => onChange(e.target.checked)}
        style={{ width: 18, height: 18, margin: 0, accentColor: 'var(--color-primary)', cursor: 'inherit', flexShrink: 0 }}
      />
      {label}
    </label>
  )
}

// The custom chip's dot before a colour is chosen: a little wheel of the chart's
// own colours, so it reads as "any colour" at a glance. Built from the chart
// rather than typed in, so it only ever shows real RAL colours.
const RAL_WHEEL = `conic-gradient(${['3020', '2004', '1023', '6018', '5015', '4008', '3020'].map((c) => findRal(c)?.hex ?? 'transparent').join(', ')})`

// A chip's dot: a chart colour, the RAL wheel gradient, or - for a plain suggestion
// such as an oak finish - a picture, which a bare url in `background` would not draw.
function ralDotBackground(dot: string | null): string {
  if (!dot) return 'transparent'
  return /^https?:\/\//i.test(dot) ? `center / cover no-repeat url("${dot.replace(/"/g, '%22')}")` : dot
}

// One choice in a RAL option's row: a suggested colour or the custom chip. The
// same pill shape, edge and tint as every other option on the page, with the code
// over the name so a shopper holding a chart can match it by number.
function RalChip({ dot, top, bottom, active, available, title, onClick, onSale }: {
  dot: string | null; top: string; bottom: string | null; active: boolean; available: boolean; title: string; onClick: () => void; onSale: boolean
}) {
  return (
    <button
      type="button" disabled={!available} onClick={onClick} aria-pressed={active} title={title}
      style={{
        position: 'relative', display: 'inline-flex', alignItems: 'center', gap: '0.5rem',
        padding: '0.375rem 0.75rem 0.375rem 0.375rem', boxSizing: 'border-box', borderRadius: 999,
        border: `2px ${available ? 'solid' : 'dashed'} ${active ? 'var(--color-primary)' : 'var(--color-border)'}`,
        background: active ? 'color-mix(in srgb, var(--color-primary) 16%, var(--color-surface))' : 'var(--color-surface)',
        color: available ? 'var(--color-text)' : 'var(--color-text-muted)',
        cursor: available ? 'pointer' : 'not-allowed', fontSize: '0.875rem', textAlign: 'left', fontFamily: 'inherit',
      }}
    >
      {active && <ChosenTick />}
      <span aria-hidden style={{ width: 24, height: 24, borderRadius: 999, flexShrink: 0, border: dot ? '1px solid var(--color-border)' : '1px dashed var(--color-border)', background: ralDotBackground(dot) }} />
      <span style={{ display: 'grid', lineHeight: 1.2 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', textDecoration: available ? 'none' : 'line-through' }}>
          {top}
          {onSale && <SaleBadge />}
        </span>
        {bottom && <span data-cactus-hover-fg="inherit" style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{bottom}</span>}
      </span>
    </button>
  )
}

// The whole RAL option: suggestions, the Custom chip last, and - once Custom is
// picked - the panel for the rest of the chart: a code box for the shopper who
// has a code in hand, and the chart itself, family by family, for the one who
// does not. Both write the same code into the selection store (setRalCode), so
// typing 5015 lights its swatch and clicking a swatch fills the box.
//
// The code is the line's detail, not a variant: the custom choice's variations
// carry the price and stock, and the code rides to the basket as meta (see
// lib/ral-option.ts). Until a chart code is in, the buy button stays locked and
// says so (missingRalNames).
function RalChoices({ option, parts, sel, chosen, beside, showPrices, markSale, unavailableTitle, onChoose }: {
  option: SvrOptionWithValues
  parts: RalOptionParts<SvrOptionWithValues['values'][number]>
  sel: ReturnType<typeof useVariationSelection>
  chosen: string | undefined
  beside: boolean
  showPrices: boolean
  markSale: boolean
  unavailableTitle: (v: SvrOptionWithValues['values'][number]) => string
  onChoose?: () => void
}) {
  const code = sel.ralCodes[option.id] ?? ''
  const check = checkCustomRal(parts, code)
  // Which family of the chart is open. None to begin with: the shopper picks a
  // family first and only then sees its colours, rather than landing on a wall
  // of greys they may have no interest in. Follows a typed code to its own
  // family, so the swatch the shopper just named is on screen.
  const [familyPick, setFamilyPick] = useState<string | null>(null)
  const [hovered, setHovered] = useState<string | null>(null)
  const typedFamily = check.ok ? check.colour.code[0] : null
  const [followed, setFollowed] = useState<string | null>(null)
  if (typedFamily && typedFamily !== followed) {
    // Adjusting state to a change in the typed code, the pattern React documents
    // for deriving state from props during render - no effect, no extra paint.
    setFollowed(typedFamily)
    setFamilyPick(typedFamily)
  }
  const family = familyPick
  const custom = parts.custom
  const customChosen = !!custom && chosen === custom.id
  const suggestedCodes = new Set(parts.suggestions.flatMap((s) => (s.colour ? [s.colour.code] : [])))
  const chart = family ? RAL_CLASSIC.filter((c) => c.code[0] === family && !suggestedCodes.has(c.code)) : []
  const hoveredColour = hovered ? findRal(hovered) : null
  const panelId = `svr-ral-${option.id}`
  const inputId = `svr-ral-code-${option.id}`
  const errorText = code.length < 4 || check.ok ? null
    : check.reason === 'suggested' && check.colour ? `${ralLabel(check.colour)} is one of the colours above - pick it there.`
    : `RAL ${code} isn't a RAL Classic colour. Check the code on your chart.`

  // An optional RAL option opens on a tick box; the colours are only drawn once
  // it is ticked. Ticked is the shopper's tick, or a colour already standing
  // (a shared link, a pick from before), or no colourless variation to be had
  // in the first place - then the box is on and locked, since unticking would
  // ask for something this combination does not come in.
  const off = parts.off
  const offAvailable = off ? sel.isAvailable(option.id, off.id) : false
  const opened = !off || !!sel.optionalOpened[option.id] || (!!chosen && chosen !== off.id) || !offAvailable
  const tickBox = off ? (
    <OptInBox
      label="Choose a RAL colour" checked={opened} locked={!offAvailable} beside={beside}
      onChange={(on) => { sel.setOptionalOpened(option.id, on); if (!on) onChoose?.() }}
    />
  ) : null
  if (!opened) return tickBox

  const pickCustomCode = (next: string) => {
    sel.setRalCode(option.id, next)
    if (findRal(next) && !suggestedCodes.has(next)) onChoose?.()
  }

  return (
    <>
      {tickBox && <div style={{ marginBottom: '0.625rem' }}>{tickBox}</div>}
      <div style={beside ? { marginBottom: '-0.5rem' } : { display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {parts.suggestions.map(({ value: v, colour }) => {
          const available = sel.isAvailable(option.id, v.id)
          const active = chosen === v.id
          const wrap = beside ? { marginRight: '0.5rem', marginBottom: '0.5rem', display: 'inline-block', verticalAlign: 'top' as const } : undefined
          return (
            <span key={v.id} style={wrap}>
              <RalChip
                dot={colour?.hex ?? v.swatchTiny ?? v.swatchSmall ?? v.swatch ?? null}
                top={colour ? `RAL ${colour.code}` : v.label}
                bottom={colour?.name ?? null}
                active={active} available={available}
                title={available ? v.label : unavailableTitle(v)}
                onSale={available && markSale && sel.valueOnSale(option.id, v.id)}
                onClick={() => { sel.setOption(option.id, v.id); onChoose?.() }}
              />
            </span>
          )
        })}
        {custom && (() => {
          const available = sel.isAvailable(option.id, custom.id)
          const shown = customChosen && check.ok ? check.colour : null
          return (
            <span style={beside ? { marginRight: '0.5rem', marginBottom: '0.5rem', display: 'inline-block', verticalAlign: 'top' } : undefined}>
              <RalChip
                dot={shown ? shown.hex : RAL_WHEEL}
                top={shown ? `RAL ${shown.code}` : custom.label}
                bottom={shown ? shown.name : null}
                active={customChosen} available={available}
                title={available ? `${custom.label} - any other RAL Classic colour` : unavailableTitle(custom)}
                onSale={available && markSale && sel.valueOnSale(option.id, custom.id)}
                onClick={() => sel.setOption(option.id, custom.id)}
              />
            </span>
          )
        })()}
      </div>
      {customChosen && custom && (
        <div id={panelId} role="group" aria-label={`${custom.label} colour`} style={{ marginTop: '0.75rem', border: '2px solid var(--color-primary)', borderRadius: 12, padding: '0.75rem', display: 'grid', gap: '0.625rem', clear: 'both' }}>
          <span style={{ fontWeight: 600, fontSize: '0.875rem' }}>{custom.label} colour</span>
          {option.customNote && <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>{option.customNote}</span>}
          {/* The chart first: most shoppers browse for a colour rather than
              arrive holding a code. Each family's tab is edged in one of its own
              colours (RAL_FAMILIES' samples) and tinted with it once open. */}
          <div role="group" aria-label="Colour family" style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            {RAL_FAMILIES.map((f) => {
              const hexes = f.samples.map((c) => findRal(c)?.hex ?? 'var(--color-border)')
              const open = family === f.digit
              return (
                <button
                  key={f.digit} type="button" aria-pressed={open} onClick={() => setFamilyPick(f.digit)} data-cactus-unstyled=""
                  style={{
                    padding: '0.4375rem 0.875rem', borderRadius: 999, fontSize: '0.875rem', cursor: 'pointer', fontFamily: 'inherit',
                    borderWidth: 2, borderStyle: 'solid',
                    // Two samples split the edge diagonally (top and left, then
                    // bottom and right), so one half shows on either theme.
                    borderColor: hexes.length > 1 ? `${hexes[0]} ${hexes[1]} ${hexes[1]} ${hexes[0]}` : hexes[0],
                    background: open ? `color-mix(in srgb, ${hexes[hexes.length - 1]} 18%, var(--color-surface))` : 'var(--color-surface)',
                    color: 'var(--color-text)', fontWeight: open ? 600 : 400,
                  }}
                >
                  {f.label}
                </button>
              )
            })}
          </div>
          {family ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(34px, 1fr))', gap: '0.5rem' }} onMouseLeave={() => setHovered(null)}>
                {chart.map((c) => {
                  const on = check.ok && check.colour.code === c.code
                  return (
                    <button
                      key={c.code} type="button" aria-pressed={on} aria-label={ralLabel(c)} title={ralLabel(c)} data-cactus-unstyled=""
                      onMouseEnter={() => setHovered(c.code)} onFocus={() => setHovered(c.code)}
                      onClick={() => pickCustomCode(c.code)}
                      style={{
                        width: '100%', aspectRatio: '1', padding: 0, borderRadius: 6, cursor: 'pointer',
                        background: c.hex, border: '1px solid var(--color-border)',
                        outline: on ? '2px solid var(--color-primary)' : 'none', outlineOffset: 2,
                      }}
                    />
                  )
                })}
              </div>
              <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)', minHeight: '1.2em' }}>
                {hoveredColour ? ralLabel(hoveredColour) : 'Hover or tap a colour to see its name.'}
              </span>
            </>
          ) : (
            <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Pick a colour family to see its colours.</span>
          )}
          <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: '0.625rem', display: 'grid', gap: '0.5rem' }}>
            <label htmlFor={inputId} style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>Or type the code from your chart</label>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.625rem', flexWrap: 'wrap' }}>
              <span style={{ display: 'inline-flex', alignItems: 'stretch', border: '1px solid var(--color-border)', borderRadius: 6, overflow: 'hidden', height: 38 }}>
                <span aria-hidden style={{ display: 'inline-flex', alignItems: 'center', padding: '0 0.625rem', fontSize: '0.875rem', color: 'var(--color-text-muted)', background: 'var(--color-bg-subtle)', borderRight: '1px solid var(--color-border)' }}>RAL</span>
                <input
                  id={inputId} value={code} inputMode="numeric" maxLength={4} placeholder="5015" autoComplete="off"
                  aria-describedby={errorText ? `${inputId}-err` : undefined} aria-invalid={!!errorText}
                  onChange={(e) => sel.setRalCode(option.id, e.target.value.replace(/\D/g, '').slice(0, 4))}
                  style={{ border: 'none', outline: 'none', width: 72, padding: '0 0.625rem', fontSize: '0.9375rem', fontFamily: 'var(--font-mono, monospace)', background: 'var(--color-surface)', color: 'var(--color-text)' }}
                />
              </span>
              <span aria-hidden style={{ width: 38, height: 38, borderRadius: 6, border: check.ok ? '1px solid var(--color-border)' : '1px dashed var(--color-border)', background: check.ok ? check.colour.hex : 'transparent' }} />
              <span aria-live="polite" style={{ fontSize: '0.875rem', color: check.ok ? 'var(--color-text)' : 'var(--color-text-muted)' }}>
                {check.ok ? check.colour.name : ''}
              </span>
            </div>
            {errorText && <p id={`${inputId}-err`} role="alert" style={{ margin: 0, fontSize: '0.8125rem', color: 'var(--color-destructive-hover)' }}>{errorText}</p>}
          </div>
        </div>
      )}
    </>
  )
}

// Puts the shopper back to an unchosen page. Rendered by SelectionSummary just
// above the buy button, in both hosts (see DetailSlotPartsClient) - one control,
// one look, wherever the buy row happens to be.
// A button rather than an anchor: it goes nowhere, and a keyboard or screen
// reader shopper should be told as much. It reads as a link though, and the
// site's Styles > Buttons hover fill would otherwise paint a tan pill around a
// piece of quiet text sitting beside the price - so it carries
// `data-cactus-unstyled` and draws itself, which is what that opt-out is for.
//
// `tone` is the colour it borrows: 'inherit' inside the green "Ready to add" box,
// where the box's own text colour is the one already checked against that fill in
// both themes; 'muted' anywhere it sits on the page's own background.
// `margin-left: auto` pushes it to the far end of whichever flex row holds it.
export function ResetOptionsLink({ sel, tone = 'muted' }: { sel: ReturnType<typeof useVariationSelection>; tone?: 'muted' | 'inherit' }) {
  if (!sel.anyOptionChosen) return null
  return (
    <button
      type="button" onClick={() => sel.resetOptions()} data-cactus-unstyled=""
      style={{
        marginLeft: 'auto', padding: 0, background: 'none', border: 'none',
        color: tone === 'inherit' ? 'inherit' : 'var(--color-text-muted)',
        fontFamily: 'inherit', fontSize: '0.8125rem',
        fontWeight: 400, whiteSpace: 'nowrap',
        textDecoration: 'underline', cursor: 'pointer',
      }}
    >
      Reset options
    </button>
  )
}

// Exported so the slot parts (DetailSlotParts.tsx) render the identical control
// inside shop's own detail chrome - one control, two hosts.
export function OptionControl({ option, sel, index, labelPlacement = 'above', hideLabel = false, swatchDisplay = 'pill', swatchPreview = PREVIEW_EVERYWHERE, unavailable = 'show', unavailableOrder = 'keep', onChoose }: { option: SvrOptionWithValues; sel: ReturnType<typeof useVariationSelection>; index?: number; labelPlacement?: OptionLabelPlacement; hideLabel?: boolean; swatchDisplay?: SwatchDisplay; swatchPreview?: SwatchPreviewShown; unavailable?: UnavailableDisplay; unavailableOrder?: UnavailableOrder; onChoose?: () => void }) {
  const chosen = sel.optionValues[option.id]
  // Only the dropdown needs it (see valuePriceHintText), but a hook cannot wait
  // for the branch that uses it.
  const taxSide = useTaxViewSide(sel.taxView?.defaultSide ?? 'ex')
  // A pick an upstream change has just made unreachable: shown struck through
  // and disabled rather than dropped, so the shopper sees it was there and why
  // it no longer fits. Null when the current pick still fits (or there isn't one).
  const ghost = sel.ghostValue(option.id)
  // Where an out-of-reach choice IS to be had, as the line printed under it:
  // "available in 160 to 180cm", or "available With Headrest" for a value whose
  // own label already carries the preposition. The whole phrase comes from the
  // hook rather than being glued together here, because only the hook knows which
  // of the two it is. Empty when no single upstream pick is the culprit, in which
  // case there is nothing honest to point the shopper at and the choice simply
  // reads as unavailable.
  const availabilityNote = (v: SvrOptionWithValues['values'][number]) => sel.availabilityNote(option.id, v.id)
  // The last-resort wording when neither a note nor a single clashing pick
  // explains a value away. "Out of Stock" wherever that is the actual reason -
  // a shopper can act on it (come back, ask when it lands) where "unavailable"
  // only shrugs. The generic word is kept for the rest: a combination ruled out
  // by several picks at once is not a stock problem and must not claim to be.
  const unavailableWord = (v: SvrOptionWithValues['values'][number]) =>
    sel.isOutOfStock(option.id, v.id) ? 'Out of Stock' : 'unavailable'
  const unavailableTitle = (v: SvrOptionWithValues['values'][number]) => {
    const note = availabilityNote(v)
    if (note) return `${v.label} - ${note}`
    const clash = sel.unavailableWith(option.id, v.id)
    return clash ? `Not available with ${clash}` : `${v.label} - ${unavailableWord(v)}`
  }
  // Which values the row draws. Under 'show' every one of them, so a choice the
  // picks above have ruled out still says its piece; under 'hide' only what the
  // shopper can actually pick - plus the current pick and any ghost, which stay
  // either way rather than letting the control blank out beneath them.
  const multi = tickBoxChoices(option)
  const multiOffAvailable = multi ? sel.isAvailable(option.id, multi.off.id) : false
  const filteredValues = option.values.filter((v) =>
    v.id !== multi?.off.id
    && (unavailable === 'show' || sel.isAvailable(option.id, v.id) || chosen === v.id || ghost === v.id))
  // Under 'last', the choices that cannot be had drop to the end of the row.
  // A stable partition rather than a sort: within each half the shop's own order
  // is untouched, so a size run stays 120/140/160 and only the dead ones move.
  // Display only - the value ids, the selection and every availability answer
  // are exactly as they were, so nothing downstream can tell the difference.
  const shownValues = unavailableOrder === 'last'
    ? [
        ...filteredValues.filter((v) => sel.isAvailable(option.id, v.id)),
        ...filteredValues.filter((v) => !sel.isAvailable(option.id, v.id)),
      ]
    : filteredValues
  // Beside: the name sits on the first row of choices rather than above them.
  //
  // The name is FLOATED, not a flex item, and this is the whole trick. Flex would
  // keep the choices in a column to the right of the name, so every wrapped row
  // started under the first choice and the space beneath the name went to waste.
  // A float is taken out of flow and only the line boxes beside it are shortened,
  // so the first row clears the name and every row after it runs the full width -
  // choices wrap around the name the way text wraps around an image.
  //
  // That also means the choices CANNOT be a flex container: a flex container is a
  // block formatting context, and a BFC box is pushed aside by a float whole
  // rather than flowing around it. So they stay inline-level (the buttons are
  // already inline-flex) and space themselves with margins instead of `gap`.
  //
  // Containment is `flow-root`, deliberately not `overflow: hidden`: the image
  // swatch's hover peek is absolutely positioned and escapes its button, and
  // hidden would clip it.
  // In the accordion layout the heading already carries the name, so the control
  // drops its own label - and with it the beside float, which has nothing to sit
  // against.
  const beside = !hideLabel && labelPlacement === 'beside'
  const label = hideLabel ? null : (
    // inline-flex, not block, now that the name may carry a numbered marker: the
    // two have to sit on one baseline. The float path still works - a floated box
    // is block-level whatever `display` asked for - and the width is left to the
    // content so the float only shortens the line boxes it actually occupies.
    <span style={{
      fontWeight: 600, fontSize: '0.875rem', display: 'inline-flex', alignItems: 'center',
      ...(beside ? null : { marginBottom: '0.375rem' }),
      // Top padding is the pill's own top padding plus its border, so the name's
      // text sits on the same line as the text of the choices beside it.
      ...(beside ? { float: 'left' as const, marginRight: '0.75rem', paddingTop: '0.5rem' } : null),
    }}>
      {index != null && <OptionNumber n={index} done={!!chosen} />}
      {option.name}
    </span>
  )
  // The name is inline-flex now, so on the stacked path it needs a block wrapper
  // to sit on its own line above the choices - `display:block` on the span itself
  // would undo the flex the numbered marker needs.
  const labelRow = label && !beside ? <span style={{ display: 'block' }}>{label}</span> : label
  const rowStyle = beside ? { display: 'flow-root' } : undefined
  // Whether this option is one whose choices move the money. Worked out once here
  // rather than per value: it walks every value's variants, and the answer is the
  // same for all of them.
  const showPrices = sel.optionAffectsPrice(option.id)
  // Whether this option's choices are worth marking for the offer: some of them
  // lead to a reduced price and some do not. Worked out once, like the prices
  // above, and for the same reason. Where EVERY reachable choice is reduced there
  // is nothing to tell apart - a badge on all four of them would only repeat the
  // struck-through price beside the buy button - so the badges stay off and the
  // choices read as they always did. See optionHasSale in selection-logic.
  const markSale = sel.optionHasSale(option.id)

  // A RAL paint colour: the owner's suggestions as chips, then a Custom chip that
  // opens the rest of the chart. Its own component - see RalChoices below.
  const ralParts = ralOptionParts(option)
  if (ralParts) {
    return (
      <div style={rowStyle}>
        {labelRow}
        <RalChoices
          option={option} parts={ralParts} sel={sel} chosen={chosen} beside={beside}
          showPrices={showPrices} markSale={markSale} unavailableTitle={unavailableTitle} onChoose={onChoose}
        />
      </div>
    )
  }

  // A tick box: one extra the shopper either takes or leaves. Unticked is the
  // option's "without" value, already chosen for them (withTickBoxDefaults), so
  // there is nothing to answer unless they want it; ticking picks the extra and
  // unticking puts the "without" back. A tick-box option that is not exactly a
  // yes-and-without pair has no honest box to draw and falls through to pills.
  const tickPair = tickBoxValues(option)
  if (tickPair) {
    const { off, on } = tickPair
    const ticked = chosen === on.id
    const onAvailable = sel.isAvailable(option.id, on.id)
    const offAvailable = sel.isAvailable(option.id, off.id)
    // Locked whichever way the shopper cannot go: an extra this combination does
    // not come with cannot be ticked, and one every remaining variation carries
    // cannot be unticked.
    const locked = ticked ? !offAvailable : !onAvailable
    const lockedTitle = ticked ? `Comes with ${on.label} in this combination` : unavailableTitle(on)
    // What ticking adds, where the option moves the money. Once both halves are
    // pinned to one figure the honest hint is the difference ("+£45"); while
    // other choices still leave a range it is the extra's own "from" figure, the
    // same line a pill would print.
    const onRange = showPrices && onAvailable ? sel.valuePrice(option.id, on.id) : null
    const offRange = showPrices && offAvailable ? sel.valuePrice(option.id, off.id) : null
    const pinned = (r: { min: number; max: number } | null) => !!r && r.max - r.min <= 0.005
    const delta = onRange && offRange && pinned(onRange) && pinned(offRange) ? onRange.min - offRange.min : null
    // Preferred: the like-for-like difference against the rest of the current
    // combination (upliftHint), which is a single "+£178" as soon as the other
    // extras sit at their defaults, whatever is still open elsewhere. The two
    // older readings stay as fallbacks for a product whose variants do not pair
    // up option-for-option.
    const uplift = showPrices && onAvailable && offAvailable ? upliftHint(sel, option.id, off.id, on.id) : null
    const priceLine = !showPrices || !onAvailable ? null
      : uplift != null ? uplift
      : delta != null
        ? (Math.abs(delta) <= 0.005 ? null : <>{delta > 0 ? '+' : '-'}<TaxViewMoney amount={Math.abs(delta)} view={sel.taxView} format={(n) => moneyShort(n, sel.currencySymbol)} /></>)
        : valuePriceHint(sel, option.id, on.id)
    const onSale = onAvailable && markSale && sel.valueOnSale(option.id, on.id)
    const note = !ticked && !onAvailable ? (availabilityNote(on) || unavailableWord(on)) : null
    return (
      <div style={rowStyle}>
        {labelRow}
        <TickChoice
          label={on.label} ticked={ticked} locked={locked} title={locked ? lockedTitle : undefined}
          note={note} priceLine={priceLine} onSale={onSale} beside={beside}
          onChange={(checked) => { sel.setOption(option.id, checked ? on.id : off.id); onChoose?.() }}
        />
      </div>
    )
  }

  // A tick box with several extras behind it (No monitor / Monitor / Monitor with
  // webcam): every extra gets its own box, and they behave as one choice - ticking
  // one unticks whichever was ticked before, and unticking the ticked one puts the
  // "without" back, which already stands for a shopper who touches nothing
  // (withTickBoxDefaults). The "without" never gets a box of its own: an empty
  // row of boxes already says it.
  if (multi) {
    const boxes = shownValues.map((v) => {
      const available = sel.isAvailable(option.id, v.id)
      const ticked = chosen === v.id
      // Locked whichever way the shopper cannot go, as with the single box: an
      // extra this combination does not come with cannot be ticked, and the ticked
      // one cannot be cleared where no "without" variation can be had. Moving to
      // ANOTHER extra is never blocked by that - it is its own box's availability.
      const locked = ticked ? !multiOffAvailable : !available
      const lockedTitle = ticked ? `Comes with ${option.name.toLowerCase()} in this combination` : unavailableTitle(v)
      // What this extra adds over going without, where the option moves the money.
      const priceLine = !showPrices || !available ? null
        : (multiOffAvailable ? upliftHint(sel, option.id, multi.off.id, v.id) : null) ?? valuePriceHint(sel, option.id, v.id)
      const onSale = available && markSale && sel.valueOnSale(option.id, v.id)
      const note = !ticked && !available ? (availabilityNote(v) || unavailableWord(v)) : null
      return (
        <TickChoice
          key={v.id} label={v.label} ticked={ticked} locked={locked} title={locked ? lockedTitle : undefined}
          note={note} priceLine={priceLine} onSale={onSale} beside={beside} spaced={beside}
          picture={v.swatch && !v.swatch.startsWith('#') ? (v.swatchTiny ?? v.swatchSmall ?? v.swatch) : null}
          onChange={(checked) => { sel.setOption(option.id, checked ? v.id : multi.off.id); onChoose?.() }}
        />
      )
    })
    // Inside a shared "Optional extras" section the label is hidden and the boxes
    // join the section's own row beside the other extras' boxes, rather than
    // starting a row of their own.
    if (hideLabel) return <div style={{ display: 'contents' }}>{boxes}</div>
    return (
      <div style={rowStyle}>
        {labelRow}
        <div style={beside ? { marginBottom: '-0.5rem' } : { display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>{boxes}</div>
      </div>
    )
  }

  if (option.controlType === 'DROPDOWN') {
    return (
      <label style={rowStyle}>
        {labelRow}
        <select
          value={chosen ?? ''} onChange={(e) => { sel.setOption(option.id, e.target.value); onChoose?.() }}
          style={{ padding: '0.5rem 0.75rem', borderRadius: 6, border: '1px solid var(--color-border)', minWidth: 180, background: 'var(--color-surface)', color: 'var(--color-text)' }}
        >
          <option value="" disabled>Choose {option.name.toLowerCase()}</option>
          {/* An unbuyable combination is listed disabled, saying where it IS to
              be had, so a shopper who came for it is pointed at the pick that
              carries it. Set to 'hide' it drops out of the list entirely - bar
              the current pick and a pick an upstream change has just stranded
              (the ghost), which stay listed so the control never blanks out. */}
          {shownValues.map((v) => {
            const available = sel.isAvailable(option.id, v.id)
            // A native <option> takes text and nothing else, so the price hint the
            // pill controls put on a second line rides the label here instead.
            const hint = available && showPrices ? valuePriceHintText(sel, option.id, v.id, taxSide) : null
            const note = available ? '' : availabilityNote(v)
            // A native <option> takes no badge either, so the sale mark rides the
            // label as a word - the same place the price hint had to go.
            const sale = available && markSale && sel.valueOnSale(option.id, v.id)
            return <option key={v.id} value={v.id} disabled={!available} title={available ? undefined : unavailableTitle(v)}>{v.label}{sale ? ' - Sale' : ''}{hint ? ` - ${hint}` : ''}{available ? '' : ` - ${note || unavailableWord(v)}`}</option>
          })}
        </select>
      </label>
    )
  }

  // SWATCH, IMAGE and PILL all render as a row of buttons. SWATCH adds a colour
  // dot, IMAGE a thumbnail; both keep the label alongside, because a picture of a
  // fabric answers "which one is that?" and the label answers "what is it called?"
  // - and a shopper who cannot see the picture is left with only the second.
  const isSwatch = option.controlType === 'SWATCH'
  const isImage = option.controlType === 'IMAGE'
  // A swatch or image option can still hold values with no colour or picture set,
  // and a label on its own makes a shorter button than one carrying a 28px
  // thumbnail. The row reserves the height of its tallest possible content so a
  // half-filled option still reads as one tidy row rather than a broken fence.
  const mediaPx = isImage ? 28 : isSwatch ? 16 : 0
  return (
    <div style={rowStyle}>
      {labelRow}
      {/* Beside drops out of flex entirely (see the note above the float): the
          buttons lay out as inline boxes so their line boxes wrap around the
          floated name. `gap` does nothing to inline layout, so the spacing moves
          onto the buttons themselves, and the negative bottom margin swallows the
          one the last row would otherwise add under the option. */}
      <div style={beside
        ? { marginBottom: '-0.5rem' }
        : { display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        {/* An unbuyable value stays in the row, struck through and unpickable,
            with a line underneath naming where it IS to be had - see
            UnavailableDisplay. Set to 'hide' it drops out and only the current
            pick and a stranded one (the ghost) remain, so the row never empties. */}
        {shownValues.map((v) => {
          const available = sel.isAvailable(option.id, v.id)
          const active = chosen === v.id
          // Swatch-only drops the value's name to a hover tooltip and shows just
          // the swatch or thumbnail - but only for a value that actually carries
          // one. A colour/image value left blank keeps its text label rather than
          // rendering an empty button nobody could tell apart.
          const swatchOnly = swatchDisplay === 'swatchOnly' && (isSwatch || isImage) && !!v.swatch
          // TWO sizes, because there are two things drawn and they are wildly
          // different: a 28px chip in the row of choices, and a 200px hover preview.
          //
          // One picture used to serve both, sized for the preview - and since the
          // preview only appears on hover, every shopper downloaded the big one to
          // fill a chip the size of a fingernail. Measured on a live product page:
          // twenty-five 400px swatches, 19 to 84 KB each, about 1.2 MB of it wasted.
          //
          // The full-size original is in neither: the 3D viewer paints models with it
          // at true scale, where anything smaller blurs into mush, and it has no
          // business filling a chip. Each falls back to the next size up, so a swatch
          // with no small copies yet still draws.
          const chipPicture = v.swatchTiny ?? v.swatchSmall ?? v.swatch
          const picture = v.swatchSmall ?? v.swatch
          // The enlarged look, when previews are on and the value has something
          // to enlarge. Both looks pop the same chip; they differ only in whether
          // the name rides along in it (the pill already shows the name).
          const previewNode = (swatchPreview.desktop || swatchPreview.tablet || swatchPreview.mobile) && v.swatch && (isSwatch || isImage)
            ? <ValuePreview src={isImage ? picture ?? undefined : undefined} colour={isSwatch ? v.swatch : undefined} />
            : undefined
          // The second line under the value's name: where an out-of-reach choice
          // IS to be had, what it is when chosen, and what it would cost before
          // that - the last only where the option moves the money. The swatch-only
          // look has no room for it on the button, having given up its text to show
          // the colour bigger, so there it moves onto the hover chip instead
          // (peekSub, below) rather than being dropped.
          const note = available ? '' : availabilityNote(v)
          // Whether THIS choice is one of the reduced ones - the badge beside its
          // name. Only asked where the option has something to tell apart (see
          // markSale), and never of a choice the shopper cannot have: an
          // out-of-reach value's line is busy saying where it IS to be had, and a
          // sale badge on something unbuyable is an advert for a dead end.
          const onSale = available && markSale && sel.valueOnSale(option.id, v.id)
          const subLabel = swatchOnly ? null
            : !available ? (note || unavailableWord(v))
            : active ? 'Selected'
            : showPrices ? valuePriceHint(sel, option.id, v.id)
            : null
          // The out-of-reach line for the swatch-only chip: the same wording the
          // pill prints, under the name it already shows there. Only the
          // availability note travels, not "Selected", the price hint or the sale
          // mark - the tick badge says the first, the badge beside the swatch says
          // the last, and the chip is a hover affordance, no place to put money a
          // shopper has to hover to find.
          const peekSub = available ? null : (note || unavailableWord(v))
          // And for an out-of-reach swatch the chip has to hang on a WRAPPER round
          // the button rather than sit inside it: a disabled control takes no
          // pointer events, so a chip listening from within never hears the hover -
          // on precisely the value whose line the shopper needs (same reason the
          // locked buy button wears its title on a wrapper, further down).
          const peekOutside = swatchOnly && !available
          // The swatch-only look has no text of its own, so the name is the button's
          // aria-label - and for an out-of-reach value the whole sentence, since a
          // screen reader shopper gets neither the strike-through nor the hover chip
          // that carry it.
          const peekAria = available ? (onSale ? `${v.label} - on sale` : v.label) : unavailableTitle(v)
          // The swatch itself, hoisted out of the JSX below because it is rendered
          // either inside a hover chip or bare, depending on where the chip lives.
          const swatchNode = swatchOnly
            ? (isSwatch
                ? <span aria-hidden style={{ width: 16, height: 16, borderRadius: 999, background: v.swatch!, border: '1px solid var(--color-border)' }} />
                : <SwatchImg src={chipPicture!} style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover', display: 'block', border: '1px solid var(--color-border)' }} />)
            : null
          const button = (
            <button
              type="button" disabled={!available}
              onClick={() => { sel.setOption(option.id, v.id); onChoose?.() }}
              title={available ? peekAria : unavailableTitle(v)}
              aria-label={swatchOnly ? peekAria : undefined}
              aria-pressed={active}
              style={{
                position: 'relative',
                display: 'inline-flex', alignItems: 'center', gap: '0.375rem',
                padding: isSwatch || isImage ? '0.375rem 0.5rem' : '0.375rem 0.75rem',
                boxSizing: 'border-box',
                // Padding (0.375rem each side) and the 2px border sit outside the
                // reserved media height, so a value with nothing to show matches
                // one that has.
                ...(mediaPx ? { minHeight: `calc(${mediaPx}px + 0.75rem + 4px)` } : null),
                borderRadius: 999,
                // Dashed for a choice that isn't on offer here: the shape says
                // "not one of these" at a glance, before the strike-through or
                // the line underneath are read at all.
                border: `2px ${available ? 'solid' : 'dashed'} ${active ? 'var(--color-primary)' : 'var(--color-border)'}`,
                // A chosen value is tinted rather than filled solid: the label and
                // its "Selected" line still have to read, and a wash of the theme's
                // primary over the surface colour keeps the text contrast the
                // surface already had - in both light and dark - while saying
                // plainly that this one is picked. The tick badge does the rest.
                background: active
                  ? 'color-mix(in srgb, var(--color-primary) 16%, var(--color-surface))'
                  : 'var(--color-surface)',
                color: available ? 'var(--color-text)' : 'var(--color-text-muted)',
                cursor: available ? 'pointer' : 'not-allowed',
                // Muted text and a dashed edge carry "not here" on their own. The
                // old 0.4 wash is gone deliberately: the line underneath now says
                // which size DOES carry the choice, and a note faded past reading
                // is worse than no note at all.
                textDecoration: 'none',
                fontSize: '0.875rem',
                // Beside lays these out inline, so they carry their own spacing
                // (the wrapper's `gap` only works on the flex path). `top` keeps a
                // row level whatever height its tallest button is, rather than
                // letting an image swatch's baseline drag the row about.
                ...(beside ? { marginRight: '0.5rem', marginBottom: '0.5rem', verticalAlign: 'top' as const } : null),
              }}
            >
              {/* Overlaps the button's own corner, so it needs the button to be a
                  positioned ancestor (above) and must not be clipped - which is why
                  nothing in this row uses overflow:hidden. */}
              {active && <ChosenTick />}
              {swatchOnly ? (
                // Swatch or thumbnail alone: the name has nowhere else to go, so it
                // always rides the hover chip, with the enlarged preview above it
                // when previews are on. An out-of-reach one gets the same chip from
                // the wrapper outside the button instead (peekOutside), so the swatch
                // goes in bare here and is not double-wrapped.
                // The badge sits OUTSIDE the hover chip's wrapper, beside the
                // swatch rather than inside the thing that pops up over it: a
                // colour shown without its name still has to say it is reduced
                // while the shopper is only looking, not pointing. It turns the
                // button from a bare dot into a short pill, which is the point -
                // an offer nobody can see is not an offer.
                <>
                  {peekOutside ? swatchNode : <ValuePeek label={v.label} sub={peekSub} preview={previewNode}>{swatchNode}</ValuePeek>}
                  {onSale && <SaleBadge spaced={false} />}
                </>
              ) : (
                <>
                  {/* The pill shows the name already, so its hover chip carries the
                      preview alone - and nothing at all when previews are off. */}
                  {isSwatch && v.swatch && (
                    <ValuePeek preview={previewNode}>
                      <span aria-hidden style={{ width: 16, height: 16, borderRadius: 999, background: v.swatch, border: '1px solid var(--color-border)' }} />
                    </ValuePeek>
                  )}
                  {isImage && chipPicture && (
                    <ValuePeek preview={previewNode}>
                      <SwatchImg src={chipPicture} style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover', display: 'block', border: '1px solid var(--color-border)' }} />
                    </ValuePeek>
                  )}
                  {/* Name over sub-line. A grid rather than two spans so the pair
                      stays centred as a block whatever the sub-line's width, and so
                      a value with no sub-line renders exactly as it always did -
                      one centred label, same height. */}
                  <span style={{ display: 'grid', justifyItems: 'center', lineHeight: 1.2 }}>
                    {/* The strike belongs to the name alone. On the button it
                        struck the line underneath too, which is the one part of an
                        out-of-reach choice the shopper is meant to read. */}
                    {/* The badge sits on the name's own line, so a reduced choice
                        reads as "180cm Sale" and the sub-line underneath is left
                        to the money. The strike stays on the name alone. */}
                    <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                      <span style={{ textDecoration: available ? 'none' : 'line-through' }}>{v.label}</span>
                      {onSale && <SaleBadge />}
                    </span>
                    {/* The price, or "Selected" on the chosen one, in a colour
                        picked to sit quietly under the name on the resting pill.
                        A themed hover fill arrives over the whole button and
                        leaves this line exactly where it was, so a muted grey or
                        the primary teal ends up marooned on the hover colour
                        while the name above it moves. `inherit` hands it the
                        button's own colour for the duration, so the pair read as
                        the one label whichever way the site paints its hover. */}
                    {subLabel && (
                      <span data-cactus-hover-fg="inherit" style={{
                        fontSize: '0.75rem', fontWeight: active || !available ? 600 : 400,
                        color: active ? 'var(--color-primary)' : 'var(--color-text-muted)',
                      }}>
                        {subLabel}
                      </span>
                    )}
                  </span>
                </>
              )}
            </button>
          )
          // `verticalAlign` moves to the wrapper on the beside path: the wrapper is
          // now the inline box the row aligns, and left at its baseline default an
          // image swatch would drag the row about. The button keeps its own margins -
          // they still space the wrapper, being its only content.
          return peekOutside ? (
            <ValuePeek
              key={v.id} label={v.label} sub={peekSub} struck preview={previewNode}
              wrapStyle={beside ? { verticalAlign: 'top' } : undefined}
            >
              {button}
            </ValuePeek>
          ) : <Fragment key={v.id}>{button}</Fragment>
        })}
      </div>
    </div>
  )
}

// ---- Personalisation -----------------------------------------------------
export type VariantPersonalisationPartProps = PartProps & { heading?: string }

export function VariantPersonalisationPart({ preview, slug: explicitSlug, initial, heading }: VariantPersonalisationPartProps) {
  const slug = useProductSlug(explicitSlug ?? null)
  const sel = useVariationSelection(slug, initial)
  if (preview) return <Skeleton label="Personalisation fields" />
  if (!slug || !sel.loaded) return null
  if (!sel.payload || sel.payload.addons.length === 0) return null

  return (
    <div style={{ display: 'grid', gap: '0.875rem' }}>
      {/* Nothing at all unless the shop asks for one, which is what this block
          has always drawn - the fields carry their own labels. */}
      {heading?.trim() && <h3 style={{ margin: 0, fontSize: '1.0625rem' }}>{heading.trim()}</h3>}
      {sel.payload.addons.map((addon) => (
        <AddonControl key={addon.id} addon={addon} value={sel.addonValues[addon.id]} onChange={(v) => sel.setAddon(addon.id, v)} currency={sel.currencySymbol} slug={slug} taxView={sel.taxView} />
      ))}
    </div>
  )
}

// Exported alongside OptionControl for the same reason.
//
// `taxView` is the listing's VAT switch, where the shop has one on: the surcharge
// beside the label follows it as markup, the dropdown's choices as text.
// Optional, so a host written before the switch still compiles.
export function AddonControl({ addon, value, onChange, currency, slug, taxView = null }: { addon: SvrAddon; value: AddonValue; onChange: (v: AddonValue) => void; currency: string; slug: string; taxView?: ProductTaxView | null }) {
  const taxSide = useTaxViewSide(taxView?.defaultSide ?? 'ex')
  const surcharge = (amount: number) => <TaxViewMoney amount={amount} view={taxView} format={(n) => money(n, currency)} />
  const priceHint: ReactNode = addon.config.flatPrice ? <> (+{surcharge(addon.config.flatPrice)})</>
    : addon.config.pricePerChar ? <> (+{surcharge(addon.config.pricePerChar)}/character)</> : null
  const labelEl = (
    <span style={{ fontWeight: 600, fontSize: '0.875rem', display: 'block', marginBottom: '0.375rem' }}>
      {addon.label}{addon.required && <span style={{ color: 'var(--color-danger)' }}> *</span>}
      {priceHint && <span style={{ fontWeight: 400, color: 'var(--color-text-muted)' }}>{priceHint}</span>}
    </span>
  )
  const field = { padding: '0.5rem 0.75rem', borderRadius: 6, border: '1px solid var(--color-border)', width: '100%', background: 'var(--color-surface)', color: 'var(--color-text)' } as const
  const str = typeof value === 'string' ? value : ''

  return (
    <label style={{ display: 'block' }}>
      {labelEl}
      {addon.config.helpText && <span style={{ display: 'block', fontSize: '0.8125rem', color: 'var(--color-text-muted)', marginBottom: '0.375rem' }}>{addon.config.helpText}</span>}
      {addon.type === 'TEXT' && <input value={str} maxLength={addon.config.maxLength} placeholder={addon.config.placeholder} onChange={(e) => onChange(e.target.value)} style={field} />}
      {addon.type === 'TEXTAREA' && <textarea value={str} maxLength={addon.config.maxLength} placeholder={addon.config.placeholder} rows={3} onChange={(e) => onChange(e.target.value)} style={{ ...field, resize: 'vertical', fontFamily: 'inherit' }} />}
      {addon.type === 'NUMBER' && <input type="number" value={str} min={addon.config.min} max={addon.config.max} onChange={(e) => onChange(e.target.value)} style={field} />}
      {addon.type === 'DATE' && <input type="date" value={str} onChange={(e) => onChange(e.target.value)} style={field} />}
      {addon.type === 'CHECKBOX' && (
        <label style={{ display: 'inline-flex', gap: '0.5rem', alignItems: 'center', fontWeight: 400 }}>
          <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} /> {addon.config.placeholder || 'Yes'}
        </label>
      )}
      {addon.type === 'SELECT' && (
        <select value={str} onChange={(e) => onChange(e.target.value)} style={field}>
          <option value="">Choose…</option>
          {addon.config.choices?.map((c) => (
            <option key={c.value} value={c.value}>{c.label}{c.price ? ` (+${money(onTaxSide(c.price, taxView, taxSide), currency)})` : ''}</option>
          ))}
        </select>
      )}
      {addon.type === 'FILE' && <FileUpload addon={addon} value={value as AddonFileValue | undefined} onChange={onChange} slug={slug} />}
    </label>
  )
}

function FileUpload({ addon, value, onChange, slug }: { addon: SvrAddon; value: AddonFileValue | undefined; onChange: (v: AddonValue) => void; slug: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function upload(file: File) {
    setBusy(true); setError(null)
    const form = new FormData()
    form.append('file', file)
    form.append('slug', slug)
    form.append('addonId', addon.id)
    try {
      const res = await fetch('/api/m/shop-variations/public/upload', { method: 'POST', body: form })
      const data = await res.json()
      if (res.ok) onChange({ token: data.token, filename: data.filename, url: data.url })
      else setError(data.error ?? 'Upload failed')
    } catch {
      setError('Upload failed')
    }
    setBusy(false)
  }

  return (
    <div>
      {value?.filename ? (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontSize: '0.875rem' }}>
          <span>📎 {value.filename}</span>
          <button type="button" onClick={() => onChange(null)} style={{ background: 'none', border: 'none', color: 'var(--color-text-muted)', cursor: 'pointer' }}>Remove</button>
        </div>
      ) : (
        <input type="file" accept={addon.config.allowedTypes} disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f) }} />
      )}
      {busy && <span style={{ fontSize: '0.8125rem', color: 'var(--color-text-muted)' }}>Uploading…</span>}
      {error && <span style={{ fontSize: '0.8125rem', color: 'var(--color-danger)' }}>{error}</span>}
    </div>
  )
}

// ---- Live price ----------------------------------------------------------
// The price line a product with options shows, dressed exactly as shop dresses
// one without: the figure in the site's display face, the struck-through price,
// the saving pill and the RRP all reading the same as they do on an ordinary
// product page. Same wording, same order, same sizes.
//
// The rules are copied rather than imported. Shop's own price part styles itself
// with a <style> of its own, and a layout carrying this block instead of that
// part never emits it - so relying on those class names would leave the figure
// in body text on precisely the pages this block is used. The declarations are
// the module's own, on its own class names, and every colour is a token.
const variantPriceCss = `
.svr-price-block{display:flex;align-items:baseline;gap:12px;flex-wrap:wrap}
/* Whole items wrap, never the words inside one - see the same rule on shop's
   own price block. */
.svr-price-block>*{white-space:nowrap}
.svr-price-now{font-family:var(--display-family,Georgia,serif);font-weight:600;font-size:var(--spd-price-size,34px);color:var(--color-primary)}
.svr-price-from{font-family:inherit;font-size:1rem;font-weight:400;color:var(--color-text-muted)}
.svr-price-was{font-size:15px;color:var(--color-text-muted);text-decoration:line-through}
.svr-price-save{background:var(--color-success-subtle);color:var(--color-success);font-size:12px;font-weight:600;border-radius:9999px;padding:4px 11px}
.svr-price-rrp{font-size:13px;color:var(--color-text-muted)}
.svr-price-note{font-size:13px;color:var(--color-text-muted);margin-left:-6px}
.svr-price-oos{font-size:0.875rem;font-weight:400;color:var(--color-danger)}
`

export type VariantPricePartProps = PartProps & {
  showCompare?: string
  showSave?: string
  showRrp?: string
  align?: string
}

export function VariantPricePart({ preview, slug: explicitSlug, initial, showCompare, showSave, showRrp, align }: VariantPricePartProps) {
  const slug = useProductSlug(explicitSlug ?? null)
  const sel = useVariationSelection(slug, initial)
  if (preview) return <Skeleton label="Variant price" />
  if (!slug || !sel.loaded || !sel.payload) return null
  // Until a full combination is settled, the exact price is unknown, so show the
  // cheapest as "From £…" rather than the parent's own (which is not on sale and
  // may be the dearest). Once every option is chosen the resolved price stands.
  // Where the choices all cost the same there is no range to count up from, so
  // the one price shows plain - the hook already puts that figure in `price`.
  const showFrom = sel.hasOptions && !sel.allOptionsChosen && sel.priceVaries
  const onOffer = !showFrom && sel.compareAtPrice != null && sel.compareAtPrice > sel.price
  // Whole percent off, worked out against the struck-through figure - the same
  // sum shop does, so the two blocks can never quote different savings on the
  // same money.
  const savePct = onOffer && sel.compareAtPrice ? Math.round(((sel.compareAtPrice - sel.price) / sel.compareAtPrice) * 100) : null
  // A range has no single RRP worth quoting either: the cheapest combination's
  // list price says nothing about the one the shopper ends up on.
  const rrp = !showFrom && showRrp !== 'no' ? sel.retailPrice : null
  const figure = (amount: number) => <TaxViewMoney amount={amount} view={sel.taxView} format={(n) => money(n, sel.currencySymbol)} />
  return (
    <div className="svr-price-block" style={align === 'center' || align === 'right' ? { justifyContent: align === 'right' ? 'flex-end' : 'center', textAlign: align } : undefined}>
      <style dangerouslySetInnerHTML={{ __html: variantPriceCss }} />
      {showFrom
        ? <span className="svr-price-now"><span className="svr-price-from">From </span>{figure(sel.fromPrice)}</span>
        : <span className="svr-price-now">{figure(sel.price)}</span>}
      {/* Which side of tax the figure sits on, straight after it, with the
          shopper's switch beside that where the shop has it on. The payload
          arrives already converted to the side the page opens on. */}
      <TaxViewNote view={sel.taxView} suffix={sel.priceSuffix} className="svr-price-note" />
      <TaxViewToggle view={sel.taxView} />
      {/* The chosen combination's own normal price, struck through, when that
          combination is the one on offer. Not while showing a "From" range -
          there is no single figure to strike against. */}
      {showCompare !== 'no' && onOffer && sel.compareAtPrice != null && (
        <span className="svr-price-was">{figure(sel.compareAtPrice)}</span>
      )}
      {showSave !== 'no' && savePct != null && savePct > 0 && <span className="svr-price-save">Save {savePct}%</span>}
      {/* The maker's list price, when the shop shows one and it sits above what
          is being charged. */}
      {rrp != null && <span className="svr-price-rrp">RRP {figure(rrp)}</span>}
      {/* Only once there's a combination to be out of stock. Nothing chosen is
          not the same as nothing available, and saying so over the parent's
          price would turn every options product into a sold-out one. */}
      {sel.hasOptions && sel.allOptionsChosen && !sel.inStock && <span className="svr-price-oos">Out of stock</span>}
      {/* Reset options used to end this row. It lives with the "Ready to add"
          read-back above the buy button now - see SelectionSummary. */}
    </div>
  )
}

// ---- Add to cart ---------------------------------------------------------
export function VariantAddToCartPart({ preview, slug: explicitSlug, initial, label, soldOut }: PartProps & { label?: string; soldOut?: SoldOutView }) {
  const slug = useProductSlug(explicitSlug ?? null)
  const sel = useVariationSelection(slug, initial)
  // null = untouched, so the box shows the opening figure and keeps up as the
  // shopper changes their mind - see the detail slot's buy row.
  const [qty, setQty] = useState<number | null>(null)
  // An emptied box stays empty while being typed in, rather than snapping back.
  const [qtyDraft, setQtyDraft] = useState<string | null>(null)
  const [added, setAdded] = useState(false)

  // Opens on 1 where the minimum is pooled across options - it is met across the
  // basket, not by this line alone - and on the minimum for an add-ons-only
  // product, which is one line meeting it by itself. See the same note on the detail
  // slot's buy row for why it is derived rather than kept in step by an effect.
  // Worked out up here rather than beside the markup because the publish below
  // is a hook, and hooks cannot sit after the early returns.
  const min = sel.minQuantity
  const shownQty = Math.max(1, qty ?? (sel.hasOptions ? 1 : min))

  // How many are in hand, announced for a block that has to do arithmetic with
  // it - an accessories box offering one screen per desk needs to know four
  // desks are being bought. The editor's preview publishes nothing: there is no
  // shopper there, and an author dragging blocks about must not move a figure
  // some other block is doing sums with.
  const listingProductId = sel.payload?.productId ?? ''
  useEffect(() => {
    if (preview || !listingProductId) return
    publishPurchaseQuantity({ productId: listingProductId, quantity: shownQty })
  }, [preview, listingProductId, shownQty])

  if (preview) return <Skeleton label="Add to basket" />
  if (!slug || !sel.loaded || !sel.payload) return null

  // Why the button is locked, naming the options still outstanding rather than
  // waving at "your options" - a shopper eight pickers down a long configuration
  // should not have to audit the page to find the one they missed.
  const reason = !sel.allOptionsChosen ? (missingOptionsSentence(sel.missingOptionNames) ?? 'Choose your options')
    : sel.hasOptions && !sel.inStock ? 'Out of stock'
    : sel.missingRalNames.length > 0 ? missingOptionsSentence(sel.missingRalNames)
    : !sel.addonPricing.valid ? (sel.addonPricing.reason ?? 'Complete the required fields')
    : null

  // A real, on-sale combination with none left: shop's sold-out panel in place
  // of the quantity box and the button. See the detail slot's buy row.
  const soldOutVariant = sel.hasOptions && sel.allOptionsChosen && sel.variant && sel.variant.enabled && !sel.variant.inStock
    ? sel.variant
    : null
  if (soldOutVariant && soldOut) {
    return (
      // No "Ready to add" line over a combination that cannot be added.
      <div style={{ display: 'grid', gap: '0.5rem' }}>
        <SoldOutPanel key={soldOutVariant.childProductId} view={soldOut} productId={listingProductId} variantProductId={soldOutVariant.childProductId} restockDate={soldOutVariant.restockDate ?? null} />
        <AdminStockNote sel={sel} />
        <AdminSkuNote sel={sel} />
      </div>
    )
  }

  return (
    <div style={{ display: 'grid', gap: '0.5rem' }}>
      <SelectionSummary sel={sel} />
      <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
        <input
          type="number" inputMode="numeric" min={1} step={1} value={qtyDraft ?? String(shownQty)} aria-label="Quantity"
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '')
            setQtyDraft(digits)
            if (digits !== '') setQty(Math.max(1, Number(digits)))
          }}
          onBlur={() => setQtyDraft(null)}
          style={{ width: 64, padding: '0.5rem', borderRadius: 6, border: '1px solid var(--color-border)' }}
        />
        {/* The tooltip goes on a wrapper, not on the button: a disabled control
            takes no pointer events, so its own `title` never appears - which is
            exactly the state we need to explain. The wrapper takes the flex growth
            the button used to, and the button fills it. `minWidth: 0` lets it
            shrink on a narrow screen now the label inside no longer sets a floor
            of its own - FitLabel sizes the wording to whatever room is left. */}
        <span title={reason ?? undefined} style={{ flex: 1, display: 'flex', minWidth: 0 }}>
          <button
            type="button" disabled={!sel.canAdd}
            onClick={() => { if (sel.add(shownQty)) { setAdded(true); window.setTimeout(() => setAdded(false), 2000) } }}
            style={{
              flex: 1, minWidth: 0, background: sel.canAdd ? 'var(--color-primary)' : 'var(--color-bg-subtle)',
              color: sel.canAdd ? 'var(--color-on-primary)' : 'var(--color-text-muted)',
              border: 'none', borderRadius: 8, padding: '0.75rem 1.25rem', fontWeight: 600,
              cursor: sel.canAdd ? 'pointer' : 'not-allowed',
            }}
          >
            {/* The reason the button is locked IS the button's label while it is
                locked - a shopper reading the thing they are trying to press is
                told what it wants, with no second line to find. */}
            <FitLabel text={added ? 'Added ✓' : (reason ?? (label || 'Add to basket'))} />
          </button>
        </span>
      </div>
      {min > 1 && (
        <p style={{ margin: 0, color: 'var(--color-text-muted)', fontSize: '0.875rem' }}>{minOrderSentence(min, sel.hasOptions)}</p>
      )}
      <AdminStockNote sel={sel} />
      <AdminSkuNote sel={sel} />
      <AdminReturnsNote sel={sel} />
    </div>
  )
}

// ---- Variant-aware gallery ----------------------------------------------
// `extras` are items another module contributed through shop's `shop.gallery-media`
// point, resolved by this block's RSC half. This block covers shop's Gallery slot,
// so it is the only strip on the page and owns showing them - see the note in
// variant-parts.rsc.tsx.
export type VariantGalleryPartProps = PartProps & {
  extras?: ShopGalleryExtra[]
  // How big the thumbnail strip's tiles are. Blank keeps the 56px this block
  // has always drawn - which is also the size the contributed 3D thumbnails
  // are styled to, hence the custom property rather than a literal.
  thumbSize?: number
}

export function VariantGalleryPart({ preview, slug: explicitSlug, initial, extras = [], thumbSize }: VariantGalleryPartProps) {
  const slug = useProductSlug(explicitSlug ?? null)
  const sel = useVariationSelection(slug, initial)
  const [override, setOverride] = useState<string | null>(null)
  const [picked, setPicked] = useState<{ id: string; key: string } | null>(null)
  const variantImages = sel.variantImages
  // A stable key for the effect below: the array is rebuilt on every render, so
  // depending on it directly would reset the override on every pass.
  const variantImageKey = variantImages.join('|')

  // When the chosen variant brings its own images, snap the main view to the
  // first of them.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing the manual thumbnail override in response to a variant change is the intended reset, not derived render state
  useEffect(() => { setOverride(null) }, [variantImageKey])

  // Reset options puts the gallery back to the product's own pictures. Not just
  // the image: a contributed stage (a 3D model of the variation the shopper had
  // built) is handed back too, because it is the most specific "this is yours" on
  // the page and leaving it up after the picks have gone says the choice is still
  // live. Watching the reset counter rather than "nothing is chosen" is the point
  // - a page opens with nothing chosen and must keep its opening view.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- putting the chosen variation's view away in response to a reset is the intended reset, not derived render state
  useEffect(() => { setOverride(null); setPicked(null) }, [sel.resetEpoch])

  if (preview) return <Skeleton label="Variant gallery" />
  if (!slug || !sel.loaded || !sel.payload) return null

  // Every image the chosen variant owns leads the strip, in its own order, with
  // the parent's gallery behind it. A variant photographed from four angles shows
  // all four, not just the one the stage happens to be on.
  //
  // That gallery is the product's own photographs and the variations promoted
  // with "Image up front", in the single order the owner dragged them into on the
  // Images tab (see sel.galleryImages). The promoted ones stay in it until a whole
  // combination resolves, and drop out from then on.
  // `url` is what the stage shows when the thumbnail is clicked and is what the
  // strip keys on, so it stays the full picture. `thumb` is only what the 56px
  // button draws.
  const thumbs = [
    ...variantImages.map((url, i) => ({ url, thumb: sel.variantImageThumbs?.[i] || undefined, alt: 'Selected variant' })),
    ...sel.galleryImages.map((i) => ({ url: i.url, thumb: i.thumbUrl || undefined, alt: i.alt || 'Another finish' })),
  ].filter((t, i, arr) => arr.findIndex((x) => x.url === t.url) === i)
  // An override the strip no longer offers is dropped rather than left on the
  // stage: a promoted variation's picture stops being on offer the moment their
  // combination resolves, and it may be the very one they had clicked.
  const held = override !== null && thumbs.some((t) => t.url === override) ? override : null
  const main = held ?? sel.image ?? thumbs[0]?.url ?? null
  const activeExtra = picked ? extras.find((e) => e.id === picked.id) ?? null : null
  // The same contributors, typed to take the part-made choice's candidates as
  // well (see lib/gallery-extra-thumbs.ts). Same components, so nothing remounts.
  const stripExtras = extras.map((e) => ({ ...e, Thumbs: previewAwareThumbs(e) }))
  const activeProductId = sel.variant?.childProductId ?? null
  // Whether what is on the stage is the shopper's own configuration rather than
  // the product's general pictures: a contributed stage (their variation's 3D
  // model), or one of the variant's own photographs. A base photo they have
  // clicked back to is the catalogue's, not theirs, so it earns no pill.
  const showingChoice = sel.hasOptions && sel.allOptionsChosen
    && (activeExtra !== null || (main !== null && variantImages.includes(main)))

  // A product whose only picture is a contributed item still has a gallery worth
  // drawing, so this bails only when there is nothing at all to show.
  if (!main && extras.length === 0) return null
  const size = Number(thumbSize)
  const sizeVar = Number.isFinite(size) && size > 0 ? ({ ['--svr-thumb' as string]: `${size}px` } as React.CSSProperties) : undefined
  return (
    <div style={{ display: 'grid', gap: '0.5rem', ...sizeVar }}>
      {/* This block styles itself inline, but a contributed thumbnail is rendered
          by the module that supplied it and can only be handed class names. These
          two mirror the image thumbnails' inline style above, so a 3D thumbnail
          sits in the strip looking like the pictures either side of it rather
          than like an unstyled button. */}
      {extras.length > 0 && (
        <style dangerouslySetInnerHTML={{ __html: `
.svr-gallery-thumb{padding:0;border:2px solid var(--color-border);border-radius:8px;cursor:pointer;background:none;width:var(--svr-thumb,56px);height:var(--svr-thumb,56px);overflow:hidden;display:block;position:relative}
.svr-gallery-thumb.on{border-color:var(--color-primary)}
` }} />
      )}
      {/* The stage, wrapped so the "Your choice" pill has a positioned box to sit
          in the corner of - whichever of the two things is on it. */}
      <div style={{ position: 'relative' }}>
        {showingChoice && <YourChoicePill />}
        {activeExtra && picked ? (
          <div style={{ width: '100%', aspectRatio: '1 / 1', borderRadius: 10, overflow: 'hidden', border: '1px solid var(--color-border)' }}>
            <activeExtra.Stage payload={activeExtra.payload} itemKey={picked.key} activeProductId={activeProductId} />
          </div>
        ) : main ? (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img src={main} alt={sel.payload.productName} style={{ width: '100%', borderRadius: 10, objectFit: 'cover', aspectRatio: '1 / 1', border: '1px solid var(--color-border)' }} />
        ) : null}
      </div>
      {thumbs.length + extras.length > 1 ? (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          {/* Contributed media (a 3D model, say) leads the strip, so the richer
              view sits first rather than trailing behind the photos - it is also
              what the stage opens on, and the two should agree. */}
          {stripExtras.map((extra) => (
            <extra.Thumbs
              // Reset counter in the key: a contributor may hold state of its own
              // about the variation the shopper had settled on, and a null
              // activeProductId cannot tell it a reset from a mid-reconfigure gap.
              // See the same note in DetailSlotPartsClient.
              key={`${extra.id}:${sel.resetEpoch}`}
              payload={extra.payload}
              activeProductId={activeProductId}
              // The promoted variations, so a contributor shows their media too
              // before a whole combination is settled. Empty from the moment one
              // resolves (see the same note in DetailSlotPartsClient).
              featuredProductIds={sel.featuredModelChildIds}
              previewProductIds={sel.previewChildIds}
              activeKey={picked?.id === extra.id ? picked.key : null}
              onPick={(key) => setPicked(key === null ? null : { id: extra.id, key })}
              thumbClass="svr-gallery-thumb"
              thumbOnClass="svr-gallery-thumb on"
            />
          ))}
          {thumbs.map((t) => (
            <button key={t.url} type="button" onClick={() => { setOverride(t.url); setPicked(null) }} style={{ padding: 0, border: `2px solid ${main === t.url && !picked ? 'var(--color-primary)' : 'var(--color-border)'}`, borderRadius: 8, cursor: 'pointer', background: 'none' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={t.thumb ?? t.url} alt={t.alt} loading="lazy" decoding="async" style={{ width: 'var(--svr-thumb, 56px)', height: 'var(--svr-thumb, 56px)', objectFit: 'cover', borderRadius: 6, display: 'block' }} />
            </button>
          ))}
        </div>
      ) : (
        // A lone contributed item still has to mount: unlike a lone photo (already
        // showing via `main`, no click required), a lone extra's stage only ever
        // appears once its Thumbs component's own effect calls onPick - that is
        // where "lead with the model" lives (see Gallery3dThumbs). No picker is
        // needed with nothing to pick between, so it mounts invisibly rather than
        // inside the visible strip.
        stripExtras.map((extra) => (
          // Keyed on the reset counter for the same reason as the visible strip.
          <div key={`${extra.id}:${sel.resetEpoch}`} style={{ position: 'absolute', width: 0, height: 0, overflow: 'hidden' }} aria-hidden="true">
            <extra.Thumbs
              payload={extra.payload}
              activeProductId={activeProductId}
              featuredProductIds={sel.featuredModelChildIds}
              previewProductIds={sel.previewChildIds}
              activeKey={picked?.id === extra.id ? picked.key : null}
              onPick={(key) => setPicked(key === null ? null : { id: extra.id, key })}
              thumbClass="svr-gallery-thumb"
              thumbOnClass="svr-gallery-thumb on"
            />
          </div>
        ))
      )}
    </div>
  )
}
