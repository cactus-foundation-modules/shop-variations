import { NextResponse } from 'next/server'
import { z } from 'zod'
import { requireShopUser } from '@/modules/shop/lib/access'
import { getSettings, updateSettings } from '@/modules/shop-variations/lib/db/settings'

const patchSchema = z.object({ publishVariationUrls: z.boolean() }).strict()

export async function GET() {
  const gate = await requireShopUser('shop.manage')
  if (gate.error) return gate.error
  const settings = await getSettings()
  return NextResponse.json({ publishVariationUrls: settings.publishVariationUrls })
}

export async function PATCH(request: Request) {
  const gate = await requireShopUser('shop.manage')
  if (gate.error) return gate.error
  const parsed = patchSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Invalid settings' }, { status: 400 })
  await updateSettings(parsed.data)
  return NextResponse.json({ publishVariationUrls: parsed.data.publishVariationUrls })
}
