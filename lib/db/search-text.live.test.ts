import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Client } from 'pg'
import {
  connectionUri,
  createTestDatabase,
  createTestRole,
  dropStaleTestObjects,
  dropTestDatabase,
  dropTestRole,
  testServerFromEnv,
  type TestRole,
  type TestServer,
} from '@/lib/backup/test-database'

// The codes this module hands the site search (lib/search-text-provider.ts),
// against a real Postgres with shop's and this module's real tables. Both
// reads are raw SQL, and the sale SKU one goes through the row's JSON - which
// typechecks whatever it says.
//
// Gated the same way the ledger and backup suites are: it needs the OVH server.
// The databases it makes are named cactus_rt_* and dropped afterwards; nothing
// else on that server is ever named, opened or altered.
const ENABLED = process.env.RUN_LEDGER_GUARDS === '1' || process.env.RUN_BACKUP_ROUNDTRIP === '1'
if (ENABLED) {
  try {
    ;(process as unknown as { loadEnvFile: (path: string) => void }).loadEnvFile('.env')
  } catch {
    // No .env - testServerFromEnv below fails the suite loudly rather than here.
  }
}
const suite = ENABLED ? describe : describe.skip

suite('variation codes for the site search, against a real database', () => {
  let server: TestServer
  let role: TestRole
  let client: Client
  const databaseName = `cactus_rt_svrsrch_${process.pid}`
  const roleName = `cactus_rt_role_svrsrch_${process.pid}`

  // Imported after DATABASE_URL is set, because lib/db/prisma reads it when the
  // client is built.
  let provider: typeof import('../search-text-provider')['shopVariationsSearchText']

  beforeAll(async () => {
    server = testServerFromEnv()
    await dropStaleTestObjects(server)
    role = await createTestRole(server, roleName)
    await createTestDatabase(server, databaseName, role)

    const uri = connectionUri(server, databaseName, role)
    client = new Client({ connectionString: `${uri}&uselibpqcompat=true` })
    await client.connect()
    await client.query('CREATE EXTENSION IF NOT EXISTS pgcrypto')

    const coreInit = join(process.cwd(), 'prisma', 'migrations', '20260626000000_init', 'migration.sql')
    await client.query(readFileSync(coreInit, 'utf8'))
    for (const dir of [join(process.cwd(), 'modules', 'shop', 'migrations'), join(__dirname, '..', '..', 'migrations')]) {
      for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()) {
        await client.query(readFileSync(join(dir, file), 'utf8'))
      }
    }

    process.env.DATABASE_URL = uri
    provider = (await import('../search-text-provider')).shopVariationsSearchText

    await client.query(`
      INSERT INTO "shp_products" ("id","name","slug","type","price","status","sku","sale_sku") VALUES
        ('parent','Volta','volta','PHYSICAL','100.00','ACTIVE',NULL,NULL),
        ('child-a','Volta A','volta-a','PHYSICAL','100.00','ACTIVE','VOL-A','VOL-A-SALE'),
        ('child-b','Volta B','volta-b','PHYSICAL','100.00','ACTIVE','VOL-B',''),
        ('lonely','Lonely','lonely','PHYSICAL','100.00','ACTIVE','LON-1','LON-SALE')
    `)
    await client.query(`
      INSERT INTO "svr_variants" ("id","product_id","child_product_id","position") VALUES
        ('var-a','parent','child-a',0),
        ('var-b','parent','child-b',1)
    `)
  }, 300_000)

  afterAll(async () => {
    await import('@/lib/db/prisma')
      .then((module) => module.prisma.$disconnect())
      .catch(() => undefined)
    await client?.end().catch(() => undefined)
    if (server) {
      await dropTestDatabase(server, databaseName).catch(() => undefined)
      await dropTestRole(server, roleName).catch(() => undefined)
    }
  }, 120_000)

  it('answers every variation SKU against the parent', async () => {
    const out = await provider.textFor(['parent', 'lonely'])
    expect(Object.keys(out)).toEqual(['parent'])
    expect(out.parent!.split(' ').sort()).toEqual(['VOL-A', 'VOL-B'])
  })

  it('answers variation sale SKUs apart, skipping blank ones', async () => {
    expect(await provider.saleTextFor(['parent', 'lonely'])).toEqual({ parent: 'VOL-A-SALE' })
  })

  it('answers nothing for nothing asked', async () => {
    expect(await provider.saleTextFor([])).toEqual({})
  })
})
