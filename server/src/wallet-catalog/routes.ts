import type { FastifyPluginAsync } from 'fastify'
import type { Pool } from 'pg'
import type { AuthGuard } from '../auth.js'
import type { ColorKey, WalletType } from '../catalog.js'

type WalletCatalogRow = {
  id: string
  name: string
  color_key: ColorKey
  wallet_type: WalletType
  opening_balance_date: string
  is_hidden: boolean
}

// Filters and forms only need metadata. Never calculate or return financial balances here.
export function createWalletCatalogRoutes(pool: Pool, requireAuth: AuthGuard): FastifyPluginAsync {
  return async function walletCatalogRoutes(app) {
    app.get('/api/wallets/catalog', { preHandler: requireAuth }, async (request) => {
      const result = await pool.query<WalletCatalogRow>(`
        select id, name, color_key, wallet_type,
          to_char(opening_balance_date, 'YYYY-MM-DD') as opening_balance_date, is_hidden
        from wallets
        where user_id = $1 and not is_hidden
        order by sort_order asc, id asc
      `, [request.authUser.id])
      return { items: result.rows.map((row) => ({
        id: row.id, name: row.name, colorKey: row.color_key, walletType: row.wallet_type,
        openingBalanceDate: row.opening_balance_date, isHidden: row.is_hidden,
      })) }
    })
  }
}
