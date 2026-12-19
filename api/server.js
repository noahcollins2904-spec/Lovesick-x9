'use strict'
const fs = require('fs')
const express = require('express')
const { API_KEY, API_PREFIX, ALLOWED_IPS, PORT } = require('../config')
const db = require('../db')

function createServer(manager) {
  const app = express()
  app.set('trust proxy', true)
  app.disable('x-powered-by')
  app.use(express.json({ limit: '8mb' }))

  // fora da autenticação, para monitoramento
  app.get('/health', (_, res) => res.json({ ok: true, uptime: process.uptime() }))

  const api = express.Router()

  api.use((req, res, next) => {
    if (!ALLOWED_IPS.length) return next()
    const ip = (req.ip || '').replace('::ffff:', '')
    if (ALLOWED_IPS.includes(ip)) return next()
    return res.status(403).json({ error: 'ip not allowed' })
  })

  api.use((req, res, next) => {
    if (req.get('x-api-key') !== API_KEY) return res.status(401).json({ error: 'unauthorized' })
    return next()
  })

  const wrap = (fn) => (req, res) => fn(req, res).catch((e) => res.status(500).json({ error: e.message }))

  api.get('/sessions', (_, res) => {
    res.json(db.raw.prepare('SELECT * FROM sessions').all())
  })

  api.get('/sessions/:tgId', (req, res) => {
    const row = db.getSession(Number(req.params.tgId))
    if (!row) return res.status(404).json({ error: 'not found' })
    return res.json(row)
  })

  api.post(
    '/sessions/:tgId/connect',
    wrap(async (req, res) => {
      const phone = String(req.body?.phone || '').replace(/\D/g, '')
      if (phone.length < 10) return res.status(400).json({ error: 'phone inválido' })
      await manager.connect(Number(req.params.tgId), phone)
      return res.json({ ok: true, status: 'connecting' })
    })
  )

  api.post(
    '/sessions/:tgId/reconnect',
    wrap(async (req, res) => {
      await manager.reconnect(Number(req.params.tgId))
      return res.json({ ok: true })
    })
  )

  api.post(
    '/sessions/:tgId/disconnect',
    wrap(async (req, res) => {
      await manager.disconnect(Number(req.params.tgId))
      return res.json({ ok: true })
    })
  )

  api.patch('/sessions/:tgId', (req, res) => {
    const tgId = Number(req.params.tgId)
    const { keyword, destination, auto } = req.body || {}
    if (keyword !== undefined) db.setKeyword(tgId, String(keyword))
    if (destination !== undefined) db.setDestination(tgId, String(destination))
    if (auto !== undefined) db.setAuto(tgId, Boolean(auto))
    return res.json(db.getSession(tgId))
  })

  api.get('/media', (req, res) => {
    const tgId = Number(req.query.tgId)
    if (!tgId) return res.status(400).json({ error: 'tgId obrigatório' })
    const limit = Math.min(Number(req.query.limit || 20), 100)
    const rows = req.query.chat
      ? db.lastMedia(tgId, String(req.query.chat), limit)
      : db.recentMedia(tgId, limit)
    return res.json(rows.map(({ file_path, ...rest }) => rest))
  })

  api.get('/media/:id/file', (req, res) => {
    const row = db.getMedia(Number(req.params.id))
    if (!row || !fs.existsSync(row.file_path)) return res.status(404).json({ error: 'not found' })
    res.type(row.mime || 'application/octet-stream')
    return fs.createReadStream(row.file_path).pipe(res)
  })

  api.post(
    '/media/:id/reveal',
    wrap(async (req, res) => {
      const row = db.getMedia(Number(req.params.id))
      if (!row) return res.status(404).json({ error: 'not found' })

      const target = req.body?.target || 'telegram'
      if (target === 'telegram' || target === 'both') await manager.deliver(row.tg_id, [row])

      if (target === 'whatsapp' || target === 'both') {
        const s = manager.sessions.get(row.tg_id)
        if (!s?.sock) return res.status(409).json({ error: 'sessão inativa' })
        await s.sendMedia(row.chat_jid, fs.readFileSync(row.file_path), row.kind, row.mime, 'revelado')
      }
      return res.json({ ok: true })
    })
  )

  api.delete('/media/:id', (req, res) => {
    const row = db.getMedia(Number(req.params.id))
    if (!row) return res.status(404).json({ error: 'not found' })
    try {
      fs.unlinkSync(row.file_path)
    } catch {}
    db.deleteMedia(row.id)
    return res.json({ ok: true })
  })

  api.post(
    '/media/inject',
    wrap(async (req, res) => {
      const { tgId, chatJid, kind, mime, base64, caption } = req.body || {}
      if (!tgId || !chatJid || !base64) return res.status(400).json({ error: 'campos faltando' })
      await manager.onCaptured({
        tgId: Number(tgId),
        chatJid: String(chatJid),
        senderJid: null,
        kind: kind || 'image',
        mime: mime || 'image/jpeg',
        buffer: Buffer.from(base64, 'base64'),
        caption: caption || null,
      })
      return res.json({ ok: true })
    })
  )

  app.use(API_PREFIX, api)

  return new Promise((resolve) => {
    const server = app.listen(PORT, '0.0.0.0', () => resolve(server))
  })
}

module.exports = { createServer }