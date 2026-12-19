'use strict'
const fs = require('fs')
const db = require('../db')
const media = require('../media')
const { WaSession } = require('./session')

class Manager {
  constructor({ bot }) {
    this.bot = bot
    this.sessions = new Map()
    this.contacts = new Map()
  }

  session(tgId) {
    let s = this.sessions.get(tgId)
    if (s) return s

    s = new WaSession(tgId, {
      code: (code) => this.onCode(tgId, code),
      open: () => this.onOpen(tgId),
      close: (reason) => this.onClose(tgId, reason),
      error: (err) => console.error(`[wa:${tgId}]`, err.message),
      contact: (jid, name) => this.contacts.set(jid, name),
      tooBig: (jid, size) => this.onTooBig(tgId, jid, size),
      captured: (data) => this.onCaptured(data),
      keywordText: (data) => this.onKeywordText(data),
    })

    this.sessions.set(tgId, s)
    return s
  }

  chatName(jid) {
    if (!jid) return 'desconhecido'
    if (this.contacts.has(jid)) return this.contacts.get(jid)
    if (jid.endsWith('@g.us')) return 'grupo'
    return jid.split('@')[0]
  }

  async connect(tgId, phone) {
    db.setPhone(tgId, phone)
    db.setStatus(tgId, 'connecting')
    await this.session(tgId).start(phone)
  }

  async reconnect(tgId) {
    const s = this.session(tgId)
    if (!s.hasCreds()) throw new Error('nenhuma sessão salva para reconectar')
    db.setStatus(tgId, 'connecting')
    await s.start()
  }

  async disconnect(tgId) {
    const s = this.sessions.get(tgId)
    if (s) await s.logout()
    this.sessions.delete(tgId)
    db.setStatus(tgId, 'offline')
  }

  async purgeUser(tgId) {
    for (const row of db.mediaByUser(tgId)) media.remove(row.file_path)
    db.deleteMediaByUser(tgId)
  }

  status(tgId) {
    return db.getSession(tgId)?.status || 'offline'
  }

  async onCode(tgId, code) {
    await this.bot.telegram
      .sendMessage(
        tgId,
        '*LOVESICK X9 — CÓDIGO DE CONEXÃO*\n\n' +
          `Seu código: \`${code}\`\n\n` +
          'No WhatsApp:\n' +
          '1. Dispositivos conectados\n' +
          '2. Conectar dispositivo\n' +
          '3. Conectar com número de telefone\n' +
          '4. Digite o código acima\n\n' +
          'Não compartilhe o código.',
        { parse_mode: 'Markdown' }
      )
      .catch(() => {})
    db.setStatus(tgId, 'awaiting_code')
  }

  onOpen(tgId) {
    db.setStatus(tgId, 'connected')
    this.bot.telegram
      .sendMessage(tgId, 'WhatsApp conectado. A captura está ativa.')
      .catch(() => {})
  }

  onClose(tgId, reason) {
    db.setStatus(tgId, reason === 'reconnecting' ? 'reconnecting' : 'offline')
  }

  onTooBig(tgId, jid, size) {
    this.bot.telegram
      .sendMessage(
        tgId,
        `Mídia de ${this.chatName(jid)} ignorada: ${(size / 1048576).toFixed(1)} MB acima do limite.`
      )
      .catch(() => {})
  }

  async onCaptured({ tgId, chatJid, senderJid, kind, mime, buffer, caption }) {
    const filePath = media.save(tgId, buffer, mime, kind)
    const id = db.insertMedia({
      tg_id: tgId,
      chat_jid: chatJid,
      chat_name: this.chatName(chatJid),
      sender_jid: senderJid,
      kind,
      mime,
      file_path: filePath,
      caption,
      size: buffer.length,
    })

    const session = db.getSession(tgId)
    if (session?.auto && session?.destination) {
      await this.deliver(tgId, [db.getMedia(id)])
    }
  }

  async onKeywordText({ tgId, chatJid, text }) {
    const session = db.getSession(tgId)
    if (!session?.keyword) return
    if (text.toLowerCase() !== session.keyword.toLowerCase()) return

    const rows = db.unrevealed(tgId, chatJid)
    if (!rows.length) {
      await this.bot.telegram
        .sendMessage(tgId, `Nada pendente em ${this.chatName(chatJid)}.`)
        .catch(() => {})
      return
    }

    await this.deliver(tgId, rows, chatJid)
  }

  async deliver(tgId, rows, echoToChat = null) {
    const session = db.getSession(tgId)
    const dest = session?.destination

    if (!dest) {
      await this.bot.telegram
        .sendMessage(tgId, 'Configure o destino no Telegram antes de revelar.')
        .catch(() => {})
      return
    }

    for (const row of rows) {
      if (!row || !fs.existsSync(row.file_path)) continue

      const source = { source: row.file_path }
      const caption =
        `Chat: ${row.chat_name}\n` +
        `Data: ${new Date(row.created_at).toLocaleString('pt-BR')}` +
        (row.caption ? `\n\n${row.caption}` : '')

      try {
        if (row.kind === 'video') {
          await this.bot.telegram.sendVideo(dest, source, { caption })
        } else if (row.kind === 'audio') {
          await this.bot.telegram.sendAudio(dest, source, { caption })
        } else {
          await this.bot.telegram.sendPhoto(dest, source, { caption })
        }
      } catch {
        await this.bot.telegram.sendDocument(dest, source, { caption }).catch(() => {})
      }

      db.markRevealed([row.id])

      if (echoToChat) {
        const s = this.sessions.get(tgId)
        if (s?.sock) {
          await s
            .sendMedia(echoToChat, fs.readFileSync(row.file_path), row.kind, row.mime, 'revelado')
            .catch(() => {})
        }
      }
    }
  }
}

module.exports = { Manager }