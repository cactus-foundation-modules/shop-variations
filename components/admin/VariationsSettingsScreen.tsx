'use client'

import { useEffect, useState } from 'react'
import { VariationsTabs } from '@/modules/shop-variations/components/admin/VariationsTabs'

const ENDPOINT = '/api/m/shop-variations/admin/settings'

export function VariationsSettingsScreen() {
  const [publish, setPublish] = useState<boolean | null>(null)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    fetch(ENDPOINT)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('load'))))
      .then((data: { publishVariationUrls: boolean }) => { if (!cancelled) setPublish(data.publishVariationUrls) })
      .catch(() => { if (!cancelled) setError('Could not load these settings.') })
    return () => { cancelled = true }
  }, [])

  async function save() {
    if (publish === null) return
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      const res = await fetch(ENDPOINT, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ publishVariationUrls: publish }),
      })
      if (!res.ok) setError('Could not save these settings.')
      else setSaved(true)
    } catch {
      setError('Could not save these settings.')
    }
    setSaving(false)
  }

  return (
    <div>
      <div className="page-header"><h1 className="page-title">Variation settings</h1></div>
      <VariationsTabs active="settings" />
      {publish === null ? (
        error ? <p style={{ color: 'var(--color-error)' }}>{error}</p> : <p style={{ color: 'var(--color-text-muted)' }}>Loading…</p>
      ) : (
        <div className="card settings-fields">
          <h3 className="card-title">Search engines</h3>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={publish}
              onChange={(e) => { setSaved(false); setPublish(e.target.checked) }}
            />
            Publish every option combination to search engines
          </label>
          <p className="field-hint" style={{ margin: '0.25rem 0 0 1.75rem' }}>
            On, each combination a shopper can buy gets its own address in the sitemap, with its own page title,
            description and heading. Off, search engines only see the product itself, and a link to a particular
            combination counts as the product&apos;s own page.
          </p>
          {error && <p style={{ color: 'var(--color-error)', marginTop: '1rem' }}>{error}</p>}
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginTop: '1rem' }}>
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save()}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            {saved && <span style={{ color: 'var(--color-text-muted)' }}>Saved</span>}
          </div>
        </div>
      )}
    </div>
  )
}
