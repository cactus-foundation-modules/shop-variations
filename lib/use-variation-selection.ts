'use client'

// Selection store + hook shared by the composite block and every granular part.
// Keyed by product slug so parts dropped independently into a layout still sync
// (there's no guaranteed common React ancestor to hold a context). A tiny pub/sub
// keeps islands in step - the same approach the cart uses for cross-island
// updates.
//
// The payload arrives one of two ways. Normally an RSC block half resolves it
// while the page renders and passes it in as `initial`, and the controls are in
// the HTML the shopper's browser receives. That prop travels packed (see
// variation-bootstrap-pack.ts) and is unpacked here, on its way into the store,
// so the store and everything reading it only ever see VariantSelectorPayload.
// Where the server couldn't work out which product it is, the hook falls back to
// fetching it after mount, which is what it used to do in every case - and what
// made the options turn up a beat after everything else.
import { useEffect, useState } from 'react'
import { computeAddonPricing, type AddonValue } from '@/modules/shop-variations/lib/addon-pricing'
import { resolveVariant, isValueAvailable, isValueOutOfStock, isOptionVisible, withAutoSelected, withStrandedFilled, withTickBoxDefaults, optionalOff, unavailableWith, availableWith, availableWithPhrase, valueToOptionMap, valuePriceRange, valueUplift, optionAffectsPrice, valueOnSale, optionHasSale, previewVariants, type OptionSelection } from '@/modules/shop-variations/lib/selection-logic'
import { optionParamEntries, ralCodesFromParams, ralParamEntries, selectionValueIdsFromParams } from '@/modules/shop-variations/lib/url-selection'
import { syncVariationTitle } from '@/modules/shop-variations/lib/variation-title-sync'
import { checkCustomRal, ralOptionParts } from '@/modules/shop-variations/lib/ral-option'
import { ralLabel } from '@/modules/shop-variations/lib/ral-classic'
import { addToCart } from '@/modules/shop/components/public/cart'
import { minOrderQuantity } from '@/modules/shop/lib/min-order'
import { publishVariantSelection } from '@/modules/shop-variations/lib/selection-broadcast'
import { collectPurchaseCompanions } from '@/modules/shop-variations/lib/purchase-companions'
import { mergeGalleryItems, promotedPhotosAsPositionedItems } from '@/modules/shop-variations/lib/gallery-order'
import { upFrontIndexesFromPayload } from '@/modules/shop-variations/lib/up-front-images'
import { unpackVariationBootstrap, type PackedVariationBootstrap } from '@/modules/shop-variations/lib/variation-bootstrap-pack'
import type { VariantSelectorPayload, VariationBootstrap } from '@/modules/shop-variations/lib/types'

type Entry = {
  slug: string
  payload: VariantSelectorPayload | null
  loaded: boolean
  fetching: boolean
  optionValues: OptionSelection
  addonValues: Record<string, AddonValue>
  // What the shopper has typed or picked behind a RAL option's custom choice,
  // keyed by option id. Raw - checked against the chart when read (see
  // checkCustomRal) - so a half-typed "50" stays in the box while they finish.
  ralCodes: Record<string, string>
  // The opt-in options whose box the shopper has ticked: an optional RAL
  // option's "Choose a RAL colour", or a tick box with several choices behind
  // it. Ticked with no colour picked yet is a real state - the box is on,
  // the buy button waits - and the picks map has no way to say it, so it lives
  // here. See withTickBoxDefaults, which leaves these options empty.
  optionalOpened: Record<string, boolean>
  // Set when the entry was seeded from a server-resolved payload, which carries
  // the shop's symbol with it. Null on the fetch path, where the symbol is a
  // page-wide lookup rather than a per-product one - hence the fallback below.
  currencySymbol: string | null
  // Bumped every time the shopper presses Reset options. An island that showed
  // something CHOSEN - the variation's own photograph, its 3D model - has to put
  // it away again on a reset, and "the picks are empty" is not the same question:
  // a page opens empty too, and a gallery must not tear its opening view down for
  // that. A counter rather than a flag, so an island watches it as an effect
  // dependency and there is nothing to clear afterwards.
  resetEpoch: number
  // True when this entry was seeded from a server-resolved payload - which
  // only happens while the product's own page renders (the detail-parts
  // provider records the slug on the way past). The URL sync below uses it to
  // tell "this IS the product's page" from a block rendered somewhere else.
  seeded: boolean
  // Set once the opening picks (a shared link's, or the shopper's own first
  // click or reset) are in. After that nothing may re-apply the link's picks,
  // or a reset would be undone on the very next render.
  openingSettled: boolean
  subs: Set<() => void>
}

const store = new Map<string, Entry>()
let currencySymbol = '£'
let currencyFetched = false

// This module's state is per-tab in the browser and per-process on the server,
// where it outlives the request and is shared by every shopper the instance
// serves. So nothing here may be written during a server render: an entry seeded
// into `store` on the server would still be sat there, marked loaded, for the
// next render of that product - handing out whatever price and stock this render
// happened to see until the instance recycled. Server renders therefore work off
// a throwaway entry (see `useVariationSelection`) and touch none of the above.
const isServer = typeof window === 'undefined'

function newEntry(slug: string): Entry {
  return { slug, payload: null, loaded: false, fetching: false, optionValues: {}, addonValues: {}, ralCodes: {}, optionalOpened: {}, currencySymbol: null, resetEpoch: 0, seeded: false, openingSettled: false, subs: new Set() }
}

// Turn a flat list of option-value ids (a deep-linked variant's combination)
// into the store's optionId -> valueId shape, dropping any value the payload's
// options don't carry. This seeds the opening selection when a page is reached
// through a variant's own deep link.
function optionValuesFromValueIds(payload: VariantSelectorPayload, valueIds: string[]): OptionSelection {
  const valueToOption = valueToOptionMap(payload)
  const selection: OptionSelection = {}
  for (const valueId of valueIds) {
    const optionId = valueToOption.get(valueId)
    if (optionId) selection[optionId] = valueId
  }
  return selection
}

function searchParamsFromLocation(): Record<string, string | string[] | undefined> {
  if (isServer) return {}
  try {
    const out: Record<string, string> = {}
    new URL(window.location.href).searchParams.forEach((value, key) => {
      out[key] = value
    })
    return out
  } catch {
    return {}
  }
}

// The server resolves a shared link's picks into bootstrap.preselectOptionValueIds
// while the page renders. A client island that fetched the payload first can win
// the race and leave the store unchosen, which strands the delivery picker (and
// anything else listening for a settled variation) on the listing rather than the
// combination in the address bar. Apply bootstrap preselect or read the URL here
// whenever the store is still empty and the payload is in hand.
// Returns whether it changed anything, so a caller only notifies on a real change.
function applyOpeningSelection(entry: Entry, bootstrap?: VariationBootstrap): boolean {
  if (entry.openingSettled || !entry.payload) return false
  if (Object.keys(entry.optionValues).length > 0) {
    entry.openingSettled = true
    return false
  }
  const known = new Set(entry.payload.options.flatMap((o) => o.values.map((v) => v.id)))
  const fromBootstrap = bootstrap?.preselectOptionValueIds?.filter((id) => known.has(id))
  const params = fromBootstrap && fromBootstrap.length > 0 ? null : searchParamsFromLocation()
  const ids = params ? selectionValueIdsFromParams(entry.payload, params) : fromBootstrap!
  if (ids.length === 0) return false
  entry.optionValues = optionValuesFromValueIds(entry.payload, ids)
  const codes = bootstrap?.preselectRalCodes ?? (params ? ralCodesFromParams(entry.payload, params) : {})
  if (Object.keys(codes).length > 0) entry.ralCodes = { ...codes, ...entry.ralCodes }
  entry.openingSettled = true
  return true
}

// An entry that already holds everything the server resolved: no fetch to do and
// no empty first render. The options normally open unchosen (see selection-logic),
// so the controls arrive in the HTML with nothing picked in them - unless the
// bootstrap carries a deep link's preselection, in which case they open on that
// combination, the same picks the shopper would have made by hand.
function seededEntry(slug: string, bootstrap: VariationBootstrap): Entry {
  const entry = newEntry(slug)
  entry.payload = bootstrap.payload
  entry.currencySymbol = bootstrap.currencySymbol
  entry.loaded = true
  entry.seeded = true
  if (bootstrap.preselectOptionValueIds && bootstrap.preselectOptionValueIds.length > 0) {
    entry.optionValues = optionValuesFromValueIds(bootstrap.payload, bootstrap.preselectOptionValueIds)
    if (bootstrap.preselectRalCodes) entry.ralCodes = { ...bootstrap.preselectRalCodes }
    entry.openingSettled = true
  }
  return entry
}

function getEntry(slug: string): Entry {
  let entry = store.get(slug)
  if (!entry) {
    entry = newEntry(slug)
    store.set(slug, entry)
  }
  return entry
}

function notify(entry: Entry): void {
  for (const cb of entry.subs) cb()
}

async function ensureLoaded(entry: Entry): Promise<void> {
  if (entry.loaded || entry.fetching) return
  entry.fetching = true
  if (!currencyFetched) {
    currencyFetched = true
    fetch('/api/m/shop/public/config').then(async (r) => { if (r.ok) { currencySymbol = (await r.json()).currencySymbol ?? '£'; notify(entry) } }).catch(() => {})
  }
  try {
    const res = await fetch(`/api/m/shop-variations/public/by-slug/${encodeURIComponent(entry.slug)}/variations`)
    entry.payload = res.ok ? await res.json() : null
  } catch {
    entry.payload = null
  } finally {
    entry.fetching = false
    entry.loaded = true
    applyOpeningSelection(entry)
    notify(entry)
  }
}

// Puts a server-resolved payload into the browser's store, so the first render
// after hydration has the options, the price and the preselected combination
// already in hand and ensureLoaded finds nothing left to fetch.
//
// Runs during render rather than in an effect, and deliberately: an effect fires
// after paint, which is the pause this whole exercise is about. Safe to call on
// every render - the first seed for a slug wins, so a re-render can never
// discard a selection the shopper has since made.
//
// Takes the packed prop and unpacks it only once it is actually going in: every
// island on the page hands its copy over, and all but the first find the slug
// already seeded and never pay for the unpacking at all.
function seedVariationSelection(slug: string, packed: PackedVariationBootstrap): void {
  const bootstrap = unpackVariationBootstrap(packed)
  const existing = store.get(slug)
  if (existing && (existing.loaded || existing.fetching)) {
    let changed = false
    if (!existing.payload) {
      existing.payload = bootstrap.payload
      existing.currencySymbol = bootstrap.currencySymbol
      existing.loaded = true
      existing.seeded = true
      existing.fetching = false
      changed = true
    }
    if (applyOpeningSelection(existing, bootstrap)) changed = true
    // This runs during render on every island, every render: notifying here
    // unconditionally re-renders every island, which seeds again, which notifies
    // again - an endless loop. Notify only on a real change, and after render.
    if (changed) queueMicrotask(() => notify(existing))
    return
  }
  const entry = seededEntry(slug, bootstrap)
  // Carry over anything an unseeded island already collected for this slug.
  if (existing) {
    entry.addonValues = existing.addonValues
    entry.ralCodes = { ...entry.ralCodes, ...existing.ralCodes }
    entry.optionalOpened = existing.optionalOpened
    entry.resetEpoch = existing.resetEpoch
    for (const cb of existing.subs) entry.subs.add(cb)
  }
  store.set(slug, entry)
  // The shop's symbol came down with the payload, so the config fetch is moot.
  // Setting the flag too stops an unseeded island firing it off regardless.
  currencySymbol = bootstrap.currencySymbol
  currencyFetched = true
}

// Write the picks into the address bar (one parameter per option - see
// url-selection.ts), so the URL in hand IS the shareable link to this exact
// configuration: whoever opens it gets the same options chosen, and the social
// preview shows the same picture (the server reads these parameters back in
// variation-bootstrap.ts and the social-image provider).
//
// replaceState, not pushState - a colour click must not bury the back button.
// Only on the product's own page: `seeded` says the server identified this
// product while rendering this page (true on its deep-link URLs too), and the
// path check catches the fetch-path fallback on the product's own URL. A block
// showing this product on some OTHER page must leave that page's address bar
// alone. On a variant deep link (the child's slug in the path), the first pick
// rewrites the path to the parent's slug so the parameters compose against the
// page they name rather than fighting the child slug's own preselection.
function syncSelectionToUrl(entry: Entry): void {
  if (isServer || !entry.payload) return
  try {
    const url = new URL(window.location.href)
    const segments = url.pathname.split('/').filter(Boolean)
    const lastSegment = segments[segments.length - 1]
    const last = lastSegment ? decodeURIComponent(lastSegment) : ''
    const onOwnPath = last === entry.slug
    if (!entry.seeded && !onOwnPath) return
    if (!onOwnPath && segments.length > 0) {
      segments[segments.length - 1] = encodeURIComponent(entry.slug)
      url.pathname = `/${segments.join('/')}`
    }
    for (const [key, valueSlug] of optionParamEntries(entry.payload, entry.optionValues)) {
      if (valueSlug) url.searchParams.set(key, valueSlug)
      else url.searchParams.delete(key)
    }
    for (const [key, code] of ralParamEntries(entry.payload, entry.optionValues, entry.ralCodes)) {
      if (code) url.searchParams.set(key, code)
      else url.searchParams.delete(key)
    }
    const next = url.toString()
    if (next !== window.location.href) window.history.replaceState(window.history.state, '', next)
    syncVariationTitle(entry.slug, entry.payload, entry.optionValues)
  } catch {
    // A URL we cannot rewrite is a cosmetic loss, never a broken selector.
  }
}

export function setOptionValue(slug: string, optionId: string, valueId: string): void {
  const entry = getEntry(slug)
  // Set the changed option and keep every other pick exactly as it stands -
  // above AND below. Nothing is wiped or settled here: this store holds only the
  // shopper's own raw picks. A downstream pick the change has stranded stays put
  // so the control can still show it struck through, and the single-choice
  // auto-settle is derived when the hook reads this back (see
  // useVariationSelection) rather than baked in here. Keeping it out of the store
  // is deliberate: an auto-picked stand-in must never overwrite - and so erase -
  // the stranded pick it is standing in for, or the shopper would lose sight of
  // the choice that no longer fits.
  entry.optionValues = { ...entry.optionValues, [optionId]: valueId }
  entry.openingSettled = true
  notify(entry)
  syncSelectionToUrl(entry)
}

// Back to the opening state: every option unchosen, so the price falls back to
// the parent's and the buy button waits to be told what to sell. Personalisation
// is left alone - it's the shopper's own typing, not a pick they can redo in a
// click, and binning it because they changed their mind about a colour would be
// its own small outrage.
export function resetOptionValues(slug: string): void {
  const entry = getEntry(slug)
  entry.optionValues = {}
  entry.ralCodes = {}
  entry.optionalOpened = {}
  entry.openingSettled = true
  entry.resetEpoch += 1
  notify(entry)
  syncSelectionToUrl(entry)
}

// The custom RAL code behind one option's custom choice. Not part of the
// variant - it is a detail of the line, carried to the basket as meta - but it
// does go in the URL beside the pick (`exterior-ral=5015`, see url-selection.ts),
// so a refresh or a shared link keeps the colour.
export function setRalCode(slug: string, optionId: string, code: string): void {
  const entry = getEntry(slug)
  entry.ralCodes = { ...entry.ralCodes, [optionId]: code }
  notify(entry)
  syncSelectionToUrl(entry)
}

// Tick or untick an opt-in option's box (optional RAL, multi-choice tick box).
// Ticking drops a standing "without" pick so the choice is the shopper's to
// make; unticking puts it back as their own pick, so it reads as an answer and
// not a gap.
export function setOptionalOpened(slug: string, optionId: string, opened: boolean): void {
  const entry = getEntry(slug)
  entry.optionalOpened = { ...entry.optionalOpened, [optionId]: opened }
  const option = entry.payload?.options.find((o) => o.id === optionId)
  const off = option ? optionalOff(option) : null
  if (opened) {
    if (off && entry.optionValues[optionId] === off.id) {
      const rest = { ...entry.optionValues }
      delete rest[optionId]
      entry.optionValues = rest
    }
  } else if (off) {
    entry.optionValues = { ...entry.optionValues, [optionId]: off.id }
  }
  entry.openingSettled = true
  notify(entry)
  syncSelectionToUrl(entry)
}

export function setAddonValue(slug: string, addonId: string, value: AddonValue): void {
  const entry = getEntry(slug)
  entry.addonValues = { ...entry.addonValues, [addonId]: value }
  notify(entry)
}

// Stable line id so re-adding an identical personalised selection merges, while
// different inputs (or unique upload tokens) stay separate lines.
// Accepts the whole main-line meta bag (personalisation values and any
// companion-stamped state alike): every entry is JSON-serialisable by the cart's
// own rules, so the same recipe - sorted keys, stringified pairs - keys them all.
function stableKey(childId: string, values: Record<string, unknown>): string {
  const keys = Object.keys(values).sort()
  return `${childId}:${JSON.stringify(keys.map((k) => [k, values[k]]))}`
}

export type VariationSelection = ReturnType<typeof useVariationSelection>

// `initial` is the server-resolved payload, passed down by an RSC block half in
// its packed wire shape. Given one, this hook never fetches and never renders an
// empty state: the options are in the entry before the first read below. Without
// one (a layout that renders our blocks somewhere the server couldn't identify
// the product) it behaves exactly as it always has, fetching after mount.
export function useVariationSelection(slug: string | null, initial?: PackedVariationBootstrap | null) {
  const [, force] = useState(0)

  // Server: a throwaway entry, so the HTML is rendered from this request's own
  // payload and the shared store is left untouched (see `isServer` above). The
  // unpacked copy is remembered against the packed object, so the several islands
  // of one page render unpack it once between them.
  // Browser: seed the shared store, so every island on the page reads the same
  // selection and stays in step as the shopper changes it.
  let entry: Entry | undefined
  if (slug && isServer) {
    entry = initial ? seededEntry(slug, unpackVariationBootstrap(initial)) : undefined
  } else if (slug) {
    if (initial) seedVariationSelection(slug, initial)
    entry = store.get(slug)
  }

  useEffect(() => {
    if (!slug) return
    const live = getEntry(slug)
    const cb = () => force((n) => n + 1)
    live.subs.add(cb)
    ensureLoaded(live)
    return () => { live.subs.delete(cb) }
  }, [slug])

  const payload = entry?.payload ?? null
  // Raw holds every pick the shopper has made, including any left stranded (and
  // unreachable) by a later change to an option above it. `selection` is the raw
  // map pruned to just the picks still reachable - the one the maths reasons
  // about. The gap between the two is a "ghost": a pick shown struck through so
  // the shopper sees what was there and why it no longer fits, rather than a
  // control silently emptying itself.
  const rawOptionValues = entry?.optionValues ?? {}
  // Prune the raw picks to the ones still reachable; where a change above has
  // stranded an option the shopper had chosen, stand in its first available value
  // so a valid combination is always in hand (the stranded pick stays as a ghost,
  // struck through - see below). Then settle any option a pick has narrowed to a
  // single choice (cascading downward). Both steps are gated on the shopper having
  // actually picked something: an untouched page opens unchosen, showing the
  // parent's price, and must not quietly pick a first option for them.
  //
  // The one exception is a tick box: unticked is a real answer ("without"), not a
  // question left open, so it is filled from the start (withTickBoxDefaults). It
  // goes in before the single-value settling so a box counts as chosen for the
  // options beneath it, but it does not itself open that gate - an untouched page
  // still settles nothing else on the shopper's behalf.
  const stranded = payload ? withStrandedFilled(payload, rawOptionValues) : rawOptionValues
  const optionalOpened = entry?.optionalOpened ?? {}
  const opened = new Set(Object.keys(optionalOpened).filter((id) => optionalOpened[id]))
  const effective = payload ? withTickBoxDefaults(payload, stranded, opened) : stranded
  const optionValues = payload && Object.keys(rawOptionValues).length > 0 ? withAutoSelected(payload, effective) : effective
  const addonValues = entry?.addonValues ?? {}
  const ralCodes = entry?.ralCodes ?? {}

  const variant = payload ? resolveVariant(payload, optionValues) : null
  const addonPricing = payload ? computeAddonPricing(payload.addons, addonValues) : { priceAdjust: 0, valid: true, fields: [] }
  const hasOptions = (payload?.options.length ?? 0) > 0
  // Whether there's anything to reset - the link has no business appearing over
  // a set of controls the shopper hasn't touched.
  // Judged on the shopper's own picks: an untouched page that only carries the
  // tick boxes' "without" answers has nothing to put back.
  // A ticked RAL box counts too: it is something the shopper did, with nothing
  // picked under it yet.
  const anyOptionChosen = payload ? opened.size > 0 || (Object.keys(rawOptionValues).length > 0 && payload.options.some((o) => !!optionValues[o.id])) : false
  // The cheapest a shopper could pay across the variations on offer, for the
  // "From £…" shown before a combination is settled. Enabled variants only - a
  // switched-off one is not on sale - and falls back to the parent's own price
  // if somehow none carry one, so this is never blank.
  const enabledVariantPrices = payload ? payload.variants.filter((v) => v.enabled).map((v) => v.price) : []
  const fromPrice = enabledVariantPrices.length > 0 ? Math.min(...enabledVariantPrices) : (payload?.basePrice ?? 0)
  // Whether the choices actually differ in price. Where they don't, there is no
  // range to count up from: the product has one price, whichever combination the
  // shopper settles on. Half a penny of tolerance so floating-point crumbs
  // cannot invent a range out of identical figures.
  const priceVaries = enabledVariantPrices.length > 0 && Math.max(...enabledVariantPrices) - fromPrice > 0.005
  // Before a combination is settled the price is the parent's own - except where
  // every variation costs the same, in which case that one figure IS the price
  // and stands in for the parent's (which is not shown anywhere and, with
  // variations in play, is not maintained either).
  const basePrice = variant ? variant.price
    : hasOptions && !priceVaries && enabledVariantPrices.length > 0 ? fromPrice
    : payload?.basePrice ?? 0
  const price = basePrice + addonPricing.priceAdjust
  // The chosen variant's own "was" figure. Personalisation surcharges are added
  // to both sides so the saving stays honest: strike the price this same
  // configuration would have cost off offer, not the bare variant price.
  // With nothing to choose, the parent IS what is being bought (a plain product
  // on a layout that prints its price with our block, or one we claimed for its
  // add-ons alone), so its own offer is the one to strike. Never while options
  // are in play: the figure showing then is a variation's, and the parent's
  // normal price says nothing about it.
  const compareAtSource = variant ? variant.compareAtPrice ?? null : (!hasOptions ? payload?.baseCompareAtPrice ?? null : null)
  const compareAtPrice = compareAtSource != null ? compareAtSource + addonPricing.priceAdjust : null
  // The RRP that goes with the figure above: the chosen combination's own, or
  // the parent's while nothing is settled. Unlike the "was" price, no surcharge
  // is added to it - an RRP is the maker's list price for the thing itself, and
  // padding it by whatever the shopper had engraved would invent a saving the
  // maker never quoted. Null unless it sits above what is actually being
  // charged, which is the same rule shop's own price block follows.
  const retailCandidate = variant ? variant.retailPrice ?? null : (!hasOptions ? payload?.baseRetailPrice ?? null : null)
  const retailPrice = retailCandidate != null && retailCandidate > price + 0.005 ? retailCandidate : null
  // Part-way through the options, the variations still in the running for what
  // has been picked so far, in matrix order (see previewVariants). Empty with
  // nothing picked and once a whole combination resolves, so the opening view and
  // the chosen variant's own view are both exactly what they were.
  //
  // Gated on the shopper's OWN picks, the same gate the auto-settling above uses.
  // `optionValues` also carries the tick boxes' "without" answers, filled in on an
  // untouched page, and on its own that one answer is enough to make every
  // variation without the extra a "candidate" - so a page nobody had touched
  // opened on the first row of the matrix (a finish the owner never put up
  // front) instead of the gallery the owner arranged.
  const previewCandidates = payload && !variant && Object.keys(rawOptionValues).length > 0 ? previewVariants(payload, optionValues) : []
  // The first of them with photographs of its own stands in for the variant
  // until the rest of the options are answered: pick "Walnut" and the stage shows
  // walnut, rather than holding the opening picture until the size is chosen too.
  // None with a photograph leaves the opening gallery as it is.
  const imageSource = variant ?? previewCandidates.find((v) => v.imageUrls.length > 0) ?? null
  // Every picture the chosen variant (or that stand-in) owns, and the one the
  // main stage shows. An empty list means it brought none of its own, so the
  // parent's gallery stands as it is.
  const variantImages = imageSource?.imageUrls ?? []
  // The 300px copies of those, index-aligned, for the thumbnail strip. An empty
  // string means "no copy on file for that one" and the strip falls back to the
  // full picture; an older cached payload carries no list at all and every
  // thumbnail falls back, which is exactly what it did before this existed.
  const variantImageThumbs = imageSource?.imageThumbUrls ?? []
  // The same candidates by child product id, for whatever else hangs media off a
  // product (the 3D module's models). This module cannot tell which of them has a
  // model, so the whole ordered list goes over and the provider leads with the
  // first that does - see shop's ShopGalleryExtraThumbsProps.previewProductIds.
  const previewChildIds = previewCandidates.map((v) => v.childProductId)
  // The variations the owner has promoted onto the parent's gallery, while they
  // are still worth showing: in matrix order, switched-on ones only. Images and
  // models are promoted independently of one another - a variation worth
  // showing off for its photo is not always the one worth leading with in 3D -
  // so this is two separate filters over the same list, not one.
  //
  // They stay up until a whole combination RESOLVES, and not a moment sooner.
  // (A part-made choice does now put the first matching variation's own photos
  // at the FRONT of the strip and on the stage - see `imageSource` above - but
  // these stay behind them, so the strip still never empties itself.)
  // Neither "the shopper has touched something" (the original rule) nor "their
  // picks have ruled that variation out" (its replacement) is the right moment:
  // both take the promoted media away mid-configure, and on a product whose
  // pictures and models all live on its variations that is a gallery emptying
  // itself, or swapping the model the shopper was studying for a different one,
  // while they still have options left to answer. A part-made choice is not an
  // answer, so nothing about the opening view has to change for it. The instant
  // the last option lands, `variant` is non-null, this goes empty and the chosen
  // combination's own photographs and model take the stage - which is the one
  // moment the shopper HAS said what they want.
  //
  // Reset options clears the picks, so `variant` goes null and the promoted media
  // comes back - which is what a reset should look like.
  //
  // The photos the owner picked for each - their first unless they chose
  // otherwise on the Variations tab - not their whole set. A promoted variation
  // is a taster of what the range offers, and every angle of the oak desk would
  // bury the product's own photographs on its own page unless someone meant it.
  // Each variation's picks travel together as one block at its slot, unless the
  // owner arranged them photo by photo on the Images tab.
  const promoted = payload && !variant ? payload.variants.filter((v) => v.enabled) : []
  const featuredImages = promoted.flatMap((v) => {
    if (!v.showImageInGallery) return []
    const indexes = upFrontIndexesFromPayload(v.imageUrls.length, v.galleryImageIndexes)
    if (indexes.length === 0) return []
    return [{
      galleryPosition: v.galleryPosition ?? null,
      item: indexes.map((i) => ({ url: v.imageUrls[i]!, alt: v.imageAlts?.[i] || '', thumbUrl: v.imageThumbUrls?.[i] || undefined })),
      photoPositions: v.galleryImagePositions,
    }]
  })
  // The gallery the shopper opens on: the product's own photographs with the
  // promoted variations folded in at the slots the owner dragged them to on the
  // Images tab. One list rather than two piles, because that is what it is - see
  // lib/gallery-order.ts, which the server-rendered views share so a strip drawn
  // without this hook comes out in the same order.
  const galleryImages = mergeGalleryItems(
    payload?.baseImages.map((i) => ({ url: i.url, alt: i.alt, thumbUrl: i.thumbUrl })) ?? [],
    promotedPhotosAsPositionedItems(featuredImages),
  )
  // What the main stage shows: the chosen variant's own first picture, else
  // whatever the owner put at the front of that gallery. An empty list means the
  // variant brought none of its own, so the parent's gallery stands as it is.
  const image = variantImages[0] ?? galleryImages[0]?.url ?? null
  // By child product id, for whatever else hangs media off a product (the 3D
  // module's models, today) - a variation with no photograph of its own can
  // still be promoted for its model alone.
  const featuredModelChildIds = promoted.filter((v) => v.showModelInGallery).map((v) => v.childProductId)
  const allOptionsChosen = payload ? payload.options.every((o) => !!optionValues[o.id]) : true
  // The options still waiting on the shopper, by name and in display order, so the
  // buy button can say which ones rather than "choose your options" - and so a
  // shopper looking at eight pickers is told which two they missed.
  const missingOptionNames = payload
    ? payload.options.filter((o) => !optionValues[o.id]).map((o) => o.name)
    : []
  // What the shopper has settled on, in display order, ready to be read back to
  // them above the buy button. Only the options that are actually showing count:
  // one held back by the progressive reveal has nothing to report yet.
  const chosenSummary = payload
    ? payload.options.flatMap((o, index) => {
        if (!isOptionVisible(payload, optionValues, index)) return []
        const valueId = optionValues[o.id]
        if (!valueId) return []
        // The custom RAL choice reads back as the colour actually settled on
        // rather than as "Custom RAL", once there is one.
        const parts = ralOptionParts(o)
        const custom = parts?.custom?.id === valueId ? checkCustomRal(parts, ralCodes[o.id]) : null
        const label = custom?.ok ? `${ralLabel(custom.colour)} (custom)` : o.values.find((v) => v.id === valueId)?.label
        return label ? [{ optionId: o.id, optionName: o.name, valueLabel: label }] : []
      })
    : []

  // In-stock: with options, the resolved variant must be buyable; with none, the
  // parent product's own availability governs (shop already gates that on the page).
  const inStock = hasOptions ? !!(variant && variant.enabled && variant.inStock) : true
  // allOptionsChosen is spelled out rather than left to fall out of `inStock`
  // (which needs a resolved variant, and so a full combination, to be true). The
  // two happened to agree, and relying on that made "the button is locked until
  // every option is picked" an accident of the stock check rather than a rule.
  // A RAL option whose custom choice is picked still owes us the colour itself:
  // the variation says "any other RAL colour", and the basket cannot be told
  // which until a chart code is in the box. Named like the missing options, so
  // the locked button can say what it is waiting for.
  const customRal: Record<string, string> = {}
  // The same settled custom colours as paint, by option id: what a 3D view on the
  // page needs to show the booth in the colour typed in (see selection-broadcast).
  const customColours: Record<string, string> = {}
  const missingRalNames: string[] = []
  for (const o of payload?.options ?? []) {
    const parts = ralOptionParts(o)
    if (!parts?.custom || optionValues[o.id] !== parts.custom.id) continue
    const check = checkCustomRal(parts, ralCodes[o.id])
    if (check.ok) { customRal[o.id] = check.colour.code; customColours[o.id] = check.colour.hex }
    else missingRalNames.push(`a ${o.name.toLowerCase()} code`)
  }
  const canAdd = !!payload && (!hasOptions || (allOptionsChosen && inStock)) && addonPricing.valid && missingRalNames.length === 0

  // The minimum this listing answers to for what is in hand: the chosen
  // combination's own figure (already resolved against the parent server-side),
  // falling back to the parent's while nothing is chosen. It is what the stepper
  // OPENS on and what the note under the button quotes - not a floor, because a
  // product with options meets its minimum across whichever mix of combinations
  // ends up in the basket.
  const minQuantity = minOrderQuantity(variant?.minOrderQuantity ?? payload?.baseMinOrderQuantity)

  // Tell the rest of the page which variation is in hand. Other modules' blocks
  // (the delivery module's service picker, say) have no way into this store and
  // must not import from it, so the answer goes out as a browser event - see
  // lib/selection-broadcast.ts. Published from the hook rather than the store so
  // it reflects the same resolved variant every part on the page is showing;
  // repeat publishes from the other islands are dropped there.
  // The picks so far, in option order, as one string - a stable dependency for
  // the publish below, which would otherwise re-run on every render (the
  // selection is a fresh object each time) and lean on the broadcast's own
  // de-duplication to stay quiet.
  const chosenValueIdsKey = (payload?.options ?? []).map((o) => optionValues[o.id] ?? '').join('|')
  // Same trick for the custom colours: one stable string rather than a fresh
  // object every render.
  const customColoursKey = JSON.stringify(customColours)
  useEffect(() => {
    publishVariantSelection({
      slug: slug ?? '',
      parentProductId: payload?.productId ?? null,
      productId: variant?.childProductId ?? null,
      allOptionsChosen,
      chosenValueIds: chosenValueIdsKey.split('|').filter(Boolean),
      customColours: JSON.parse(customColoursKey) as Record<string, string>,
    })
  }, [slug, payload?.productId, variant?.childProductId, allOptionsChosen, chosenValueIdsKey, customColoursKey])

  function add(quantity: number): boolean {
    if (!payload || !canAdd) return false
    // Deliberately NOT clamped to the minimum: a listing's minimum is met across
    // the whole basket, so one of this colour and three of another is a perfectly
    // good way to reach four. Shop pools the lines and holds the basket back if
    // they do not add up - see its lib/min-order.ts.
    quantity = Math.max(1, quantity)
    const targetProductId = variant ? variant.childProductId : payload.productId
    const filled: Record<string, AddonValue> = {}
    for (const a of payload.addons) {
      const v = addonValues[a.id]
      if (v != null && v !== '' && v !== false) filled[a.id] = v
    }

    // Purchase companions: a registered page component (an accessories box, say)
    // may ride along on this add - stamping meta onto the main line and adding
    // lines of its own alongside. See lib/purchase-companions.ts for the
    // contract; with nothing registered this is two empty collections and the
    // add proceeds exactly as it always has.
    const companions = collectPurchaseCompanions({
      slug: slug ?? '',
      parentProductId: payload.productId,
      productId: targetProductId,
      quantity,
    })
    const mainMeta: Record<string, unknown> = { ...companions.mainMeta }
    if (Object.keys(filled).length > 0) mainMeta.addons = filled
    if (Object.keys(customRal).length > 0) mainMeta.ral = customRal

    if (Object.keys(mainMeta).length > 0) {
      // The stable key folds the companion meta in, so the same variation added
      // with a different accessory set (or none) stays its own line, while an
      // identical re-add merges into the existing one rather than stacking.
      addToCart(targetProductId, quantity, { lineId: stableKey(targetProductId, mainMeta), meta: mainMeta })
    } else {
      addToCart(targetProductId, quantity)
    }
    for (const line of companions.lines) {
      addToCart(line.productId, line.quantity, { lineId: line.lineId, meta: line.meta })
    }
    return true
  }

  return {
    slug,
    payload,
    loaded: entry?.loaded ?? false,
    optionValues,
    addonValues,
    variant,
    price,
    fromPrice,
    priceVaries,
    compareAtPrice,
    retailPrice,
    basePrice,
    image,
    variantImages,
    variantImageThumbs,
    // The product's own photographs and the promoted variations' in one list, in
    // the order the owner arranged them on the Images tab. The promoted ones drop
    // out the moment a whole combination resolves, so this is the parent's own
    // set from then on.
    galleryImages,
    // The variations promoted for their MODEL, by child product id - a separate
    // list from the pictures above because the two are promoted independently,
    // and up until a whole combination resolves in exactly the same way. A
    // gallery hands the ids to whatever else contributes media (see shop's
    // ShopGalleryExtraThumbsProps).
    featuredModelChildIds,
    // The variations a part-made choice could still become, by child product id
    // and in matrix order, for a contributed gallery to lead with the first that
    // has media of its own. Empty with nothing picked and once a combination
    // resolves.
    previewChildIds,
    inStock,
    minQuantity,
    hasOptions,
    allOptionsChosen,
    anyOptionChosen,
    missingOptionNames,
    // Custom RAL codes still owed once every option is picked ("a frame colour
    // code"), for the locked button to name in the same sentence form.
    missingRalNames,
    chosenSummary,
    ralCodes,
    optionalOpened,
    addonPricing,
    canAdd,
    // Counts the shopper's presses of Reset options. Islands showing something
    // they chose watch this and put it away - see the Entry field above.
    resetEpoch: entry?.resetEpoch ?? 0,
    // A seeded entry carries the shop's symbol; the module-level one is the
    // fetch path's. Preferring the entry's is what keeps a server render from
    // printing the default symbol and then hydrating into the real one.
    currencySymbol: entry?.currencySymbol ?? currencySymbol,
    // Wording the shop appends to a price ("inc. VAT"), or '' where it has set
    // none. Every figure above is already on the side of tax it describes - the
    // payload arrives converted (see getVariantSelectorPayload), so nothing here
    // does tax arithmetic.
    priceSuffix: payload?.priceSuffix ?? '',
    // The shopper's with/without VAT switch, or null where the shop has it off.
    // A price printed through shop's TaxViewMoney with this follows the switch.
    taxView: payload?.taxView ?? null,
    setOption: (optionId: string, valueId: string) => slug && setOptionValue(slug, optionId, valueId),
    resetOptions: () => slug && resetOptionValues(slug),
    setAddon: (addonId: string, value: AddonValue) => slug && setAddonValue(slug, addonId, value),
    setRalCode: (optionId: string, code: string) => slug && setRalCode(slug, optionId, code),
    setOptionalOpened: (optionId: string, on: boolean) => slug && setOptionalOpened(slug, optionId, on),
    isAvailable: (optionId: string, valueId: string) => (payload ? isValueAvailable(payload, optionValues, optionId, valueId) : false),
    // A pick left stranded by a change above it: present in the raw map but
    // pruned from the reachable `optionValues`. Returned so the control can show
    // it struck through and disabled. Null when the option's pick still fits (or
    // there was never one).
    ghostValue: (optionId: string) => {
      const raw = rawOptionValues[optionId]
      return raw && optionValues[optionId] !== raw ? raw : null
    },
    // Tooltip text for an unreachable value: which chosen upstream value(s)
    // rule it out. Falls back to a generic line when no single pick is the culprit.
    unavailableWith: (optionId: string, valueId: string) => (payload ? unavailableWith(payload, optionValues, optionId, valueId) : ''),
    // The other half of that: where the value IS to be had ("available in 160 to
    // 180cm"), so an out-of-reach choice can be shown struck through with a line
    // underneath pointing the shopper at the sizes that carry it, rather than
    // vanishing and taking the answer with it. The preposition comes with the
    // phrase, since a value named "With Headrest" says its own and must not be
    // handed a second one. Empty string when no single pick is the culprit.
    availabilityNote: (optionId: string, valueId: string) => (payload ? availableWithPhrase(availableWith(payload, optionValues, optionId, valueId)) : ''),
    // Whether an unreachable value is unreachable because the shelf is empty
    // rather than because of something picked above it - so the control can say
    // "out of stock", which a shopper can act on, instead of the generic line.
    // Ignores the current selection by design: see isValueOutOfStock.
    isOutOfStock: (optionId: string, valueId: string) => (payload ? isValueOutOfStock(payload, optionId, valueId) : false),
    // Whether the option at this display index is shown yet, or still held back
    // waiting on the option before it (see isOptionVisible in selection-logic).
    isOptionVisible: (index: number) => (payload ? isOptionVisible(payload, optionValues, index) : true),
    // What picking this value would cost, cheapest to dearest, given the picks
    // above it - so a control can print "from £246" under a choice that moves the
    // money. Null where nothing buyable carries it.
    valuePrice: (optionId: string, valueId: string) => (payload ? valuePriceRange(payload, optionValues, optionId, valueId) : null),
    // What taking one value instead of another adds, given everything else picked
    // so far - the "+£178" on an extra's tick box. See valueUplift.
    valueUplift: (optionId: string, fromValueId: string, toValueId: string) => (payload ? valueUplift(payload, optionValues, optionId, fromValueId, toValueId) : null),
    // Whether this option's values differ in price at all. False means every
    // choice starts from the same figure, and a price under each one would be
    // four copies of the same number.
    optionAffectsPrice: (optionId: string) => (payload ? optionAffectsPrice(payload, optionValues, optionId) : false),
    // Whether picking this value could land on a reduced price, and whether the
    // option has any such value behind it at all. On a product where only some
    // variations are discounted, the second is what puts a "Sale" badge over the
    // option's name so the shopper is told where the offer lives rather than
    // clicking through every combination to find it.
    valueOnSale: (optionId: string, valueId: string) => (payload ? valueOnSale(payload, optionValues, optionId, valueId) : false),
    optionHasSale: (optionId: string) => (payload ? optionHasSale(payload, optionValues, optionId) : false),
    add,
  }
}
