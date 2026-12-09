import { describe, expect, it } from 'vitest'
import { ralCodesFromParams, ralParamEntries } from '@/modules/shop-variations/lib/url-selection'
import type { VariantSelectorPayload } from '@/modules/shop-variations/lib/types'

const payload = {
  options: [
    {
      id: 'opt-ext',
      name: 'Exterior',
      controlType: 'RAL',
      values: [
        { id: 'v-7016', label: 'RAL 7016 Anthracite grey', slug: 'ral-7016' },
        { id: 'v-custom', label: 'Custom RAL', slug: 'custom-ral-colour' },
      ],
    },
    {
      id: 'opt-mon',
      name: 'Monitor',
      controlType: 'BUTTONS',
      values: [{ id: 'v-none', label: 'No monitor', slug: 'no-monitor' }],
    },
  ],
} as unknown as VariantSelectorPayload

describe('RAL codes in the URL', () => {
  it('writes the code while the custom choice is picked', () => {
    expect(ralParamEntries(payload, { 'opt-ext': 'v-custom' }, { 'opt-ext': '5015' })).toEqual([['exterior-ral', '5015']])
  })

  it('removes the parameter for a suggested colour, a half-typed code or no pick', () => {
    expect(ralParamEntries(payload, { 'opt-ext': 'v-7016' }, { 'opt-ext': '5015' })).toEqual([['exterior-ral', null]])
    expect(ralParamEntries(payload, { 'opt-ext': 'v-custom' }, { 'opt-ext': '50' })).toEqual([['exterior-ral', null]])
    expect(ralParamEntries(payload, {}, { 'opt-ext': '5015' })).toEqual([['exterior-ral', null]])
  })

  it('reads four-digit codes back, keyed by option id', () => {
    expect(ralCodesFromParams(payload, { exterior: 'custom-ral-colour', 'exterior-ral': '5015' })).toEqual({ 'opt-ext': '5015' })
    expect(ralCodesFromParams(payload, { 'exterior-ral': 'blue' })).toEqual({})
    expect(ralCodesFromParams(payload, { 'monitor-ral': '5015' })).toEqual({})
  })
})
