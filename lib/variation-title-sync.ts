// Keeps the tab title and the heading's chosen-values line in step as a shopper
// changes options on a product page, without a reload.
//
// The server writes both for the configuration the page opened on (shop's
// app/public/shop/products/[slug]/page.tsx and its title block, through
// lib/variation-seo.ts). The heading carries what this needs in data
// attributes: the listing's own title, and the title the server put in the tab,
// from which the site-name suffix is read off rather than guessed.
import { resolveVariant, type OptionSelection } from '@/modules/shop-variations/lib/selection-logic'
import { variationTitle } from '@/modules/shop/lib/variation-seo'
import type { VariantSelectorPayload } from '@/modules/shop-variations/lib/types'

/** The chosen values' labels, in display order, for a complete selection that
 *  resolves to a buyable variation; empty for anything less. */
export function chosenValueLabels(payload: VariantSelectorPayload, optionValues: OptionSelection): string[] {
  const variant = resolveVariant(payload, optionValues)
  if (!variant || !variant.enabled) return []
  const held = new Set(variant.optionValueIds)
  return payload.options.flatMap((option) => {
    const label = option.values.find((v) => held.has(v.id))?.label.trim()
    return label ? [label] : []
  })
}

/** The tab title for `labels`, given the listing's title, the title the server
 *  rendered and the document title it rendered into. Null when the document
 *  title does not start with the rendered one, so the suffix cannot be known
 *  and the tab is better left alone. */
export function nextDocumentTitle(input: {
  base: string
  renderedTitle: string
  renderedDocumentTitle: string
  labels: string[]
}): string | null {
  if (!input.base || !input.renderedTitle || !input.renderedDocumentTitle.startsWith(input.renderedTitle)) return null
  const suffix = input.renderedDocumentTitle.slice(input.renderedTitle.length)
  return `${input.labels.length ? variationTitle(input.base, input.labels) : input.base}${suffix}`
}

// The document title as the server rendered it, read once per page load: after
// the first change it is ours, and the suffix has to come from the original.
let rendered: { href: string; title: string } | null = null

/** Browser only. Updates the heading line and the tab title for this product. */
export function syncVariationTitle(slug: string, payload: VariantSelectorPayload, optionValues: OptionSelection): void {
  const line = Array.from(document.querySelectorAll<HTMLElement>('[data-spd-title-choice]')).find(
    (el) => el.dataset.spdTitleChoice === slug,
  )
  if (!line) return
  const path = window.location.pathname
  if (!rendered || rendered.href !== path) rendered = { href: path, title: document.title }
  const labels = chosenValueLabels(payload, optionValues)
  line.textContent = labels.join(', ')
  line.hidden = labels.length === 0
  const title = nextDocumentTitle({
    base: line.dataset.spdTitleBase ?? '',
    renderedTitle: line.dataset.spdTitlePage ?? '',
    renderedDocumentTitle: rendered.title,
    labels,
  })
  if (title && title !== document.title) document.title = title
}
