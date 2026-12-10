import { getSessionFromCookie } from '@/lib/auth/session'
import { hasShopPermission } from '@/modules/shop/lib/access'
import { VariationsSettingsScreen } from '@/modules/shop-variations/components/admin/VariationsSettingsScreen'

export const metadata = { title: 'Variation settings - Admin' }

export default async function VariationsSettingsPage() {
  const user = await getSessionFromCookie()
  if (!user) return null
  const canAccess = await hasShopPermission(user, 'shop.manage')
  if (!canAccess) return <div className="alert alert-danger">You do not have permission to change Shop settings.</div>

  return <VariationsSettingsScreen />
}
