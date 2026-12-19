'use strict'
const { BOT_TOKEN, OWNER_ID, RETENTION_HOURS, PURGE_MINUTES } = require('./config')
const db = require('./db')
const media = require('./media')
const { Manager } = require('./whatsapp/manager')
const { createBot } = require('./telegram/bot')
const { createServer } = require('./api/server')

async function main() {
  if (!BOT_TOKEN) throw new Error('BOT_TOKEN ausente no ambiente')

  const manager = new Manager({ bot: null })
  const bot = createBot(manager)
  manager.bot = bot

  if (OWNER_ID) db.setAdmin(OWNER_ID, true)

  await bot.launch({ dropPendingUpdates: true })
  await createServer(manager)
  console.log('bot + api no ar')

  const purge = () => {
    const rows = db.purgeOlderThan(RETENTION_HOURS * 3600 * 1000)
    for (const row of rows) media.remove(row.file_path)
    if (rows.length) console.log(`retenção: ${rows.length} arquivo(s) removido(s)`)
  }
  purge()
  setInterval(purge, Math.max(PURGE_MINUTES, 1) * 60 * 1000)

  for (const row of db.raw
    .prepare("SELECT tg_id FROM sessions WHERE status IN ('connected','reconnecting')")
    .all()) {
    manager.reconnect(row.tg_id).catch(() => {})
  }

  const shutdown = async () => {
    await bot.stop('SIGINT').catch(() => {})
    process.exit(0)
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

main().catch((err) => {
  console.error('falha no boot:', err.message)
  process.exit(1)
})