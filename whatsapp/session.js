'use strict'
const path = require('path')
const fs = require('fs')
const pino = require('pino')
const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  Browsers,
  downloadContentFromMessage,
} = require('@whiskeysockets/baileys')
const { DATA_DIR, MAX_MEDIA_MB } = require('../config')

const silent = pino({ level: 'silent' })
const KIND = { imageMessage: 'image', videoMessage: 'video', audioMessage: 'audio' }

function peel(message) {
  let msg = message
  let guard = 0
  while (msg && guard < 5) {
    if (msg.ephemeralMessage) {
      msg = msg.ephemeralMessage.message
    } else if (msg.deviceSentMessage) {
      msg = msg.deviceSentMessage.message
    } else {
      break
    }
    guard += 1
  }
  return msg
}

function unwrapViewOnce(message) {
  const msg = peel(message)
  if (!msg) return null
  const inner =
    msg.viewOnceMessage?.message ||
    msg.viewOnceMessageV2?.message ||
    msg.viewOnceMessageV2Extension?.message
  if (!inner) return null
  const key = Object.keys(KIND).find((k) => inner[k])
  if (!key) return null
  return { kind: KIND[key], node: inner[key] }
}

async function toBuffer(stream) {
  const chunks = []
  for await (const chunk of stream) chunks.push(chunk)
  return Buffer.concat(chunks)
}

class WaSession {
  constructor(tgId, hooks) {
    this.tgId = tgId
    this.hooks = hooks
    this.sock = null
    this.starting = false
    this.byUser = false
    this.retries = 0
  }

  get authDir() {
    return path.join(DATA_DIR, 'auth', String(this.tgId))
  }

  hasCreds() {
    return fs.existsSync(path.join(this.authDir, 'creds.json'))
  }

  async start(phone = null) {
    if (this.starting) return
    this.starting = true

    try {
      await this.teardown()
      this.byUser = false

      const { state, saveCreds } = await useMultiFileAuthState(this.authDir)

      this.sock = makeWASocket({
        auth: state,
        browser: Browsers.ubuntu('Chrome'),
        logger: silent,
        syncFullHistory: false,
        markOnlineOnConnect: false,
        getMessage: async () => undefined,
      })

      this.sock.ev.on('creds.update', saveCreds)
      this.sock.ev.on('connection.update', (u) => this.onConnection(u))
      this.sock.ev.on('messages.upsert', (p) => this.onMessages(p))
      this.sock.ev.on('contacts.upsert', (list) => {
        for (const c of list) if (c.id && c.notify) this.hooks.contact(c.id, c.notify)
      })

      if (!state.creds.registered) {
        if (!phone) throw new Error('sessão não registrada e sem número')
        await this.waitForQr()
        const code = await this.sock.requestPairingCode(phone)
        this.hooks.code(code)
      }
    } catch (err) {
      this.hooks.error(err)
      this.hooks.close('offline')
      throw err
    } finally {
      this.starting = false
    }
  }

  waitForQr(timeout = 30000) {
    return new Promise((resolve, reject) => {
      const done = () => {
        clearTimeout(timer)
        this.sock.ev.off('connection.update', onUpdate)
      }
      const timer = setTimeout(() => {
        done()
        reject(new Error('tempo esgotado no handshake com o WhatsApp'))
      }, timeout)
      const onUpdate = (u) => {
        if (u.qr) {
          done()
          resolve()
        }
      }
      this.sock.ev.on('connection.update', onUpdate)
    })
  }

  async onConnection({ connection, lastDisconnect }) {
    if (connection === 'open') {
      this.retries = 0
      this.hooks.open()
      return
    }
    if (connection !== 'close') return

    const status = lastDisconnect?.error?.output?.statusCode
    const loggedOut = status === DisconnectReason.loggedOut

    if (loggedOut) {
      fs.rmSync(this.authDir, { recursive: true, force: true })
      this.sock = null
      this.hooks.close('loggedOut')
      return
    }

    if (this.byUser) {
      this.hooks.close('offline')
      return
    }

    this.retries += 1
    this.hooks.close('reconnecting')
    const backoff = Math.min(3000 * this.retries, 20000)
    setTimeout(() => {
      this.start().catch(() => {})
    }, backoff)
  }

  async onMessages({ messages, type }) {
    if (type !== 'notify') return
    for (const m of messages) {
      try {
        await this.handle(m)
      } catch (err) {
        this.hooks.error(err)
      }
    }
  }

  async handle(m) {
    const chatJid = m.key?.remoteJid
    if (!chatJid || chatJid === 'status@broadcast') return

    const vo = unwrapViewOnce(m.message)
    if (vo) {
      const size = Number(vo.node.fileLength || 0)
      if (size && size > MAX_MEDIA_MB * 1024 * 1024) {
        this.hooks.tooBig(chatJid, size)
        return
      }

      // sem readMessages: o conteúdo continua fechado no aparelho principal
      const stream = await downloadContentFromMessage(vo.node, vo.kind)
      const buffer = await toBuffer(stream)
      if (!buffer.length) return

      await this.hooks.captured({
        tgId: this.tgId,
        chatJid,
        senderJid: m.key.participant || chatJid,
        kind: vo.kind,
        mime: vo.node.mimetype || null,
        buffer,
        caption: vo.node.caption || null,
      })
      return
    }

    const text =
      m.message?.conversation ||
      m.message?.extendedTextMessage?.text ||
      m.message?.imageMessage?.caption ||
      ''

    if (m.key.fromMe && text.trim()) {
      await this.hooks.keywordText({ tgId: this.tgId, chatJid, text: text.trim() })
    }
  }

  async sendMedia(jid, buffer, kind, mime, caption) {
    if (!this.sock) throw new Error('sessão inativa')
    const base = { mimetype: mime || undefined }
    if (kind === 'video') return this.sock.sendMessage(jid, { ...base, video: buffer, caption })
    if (kind === 'audio') return this.sock.sendMessage(jid, { ...base, audio: buffer })
    return this.sock.sendMessage(jid, { ...base, image: buffer, caption })
  }

  async sendText(jid, text) {
    if (!this.sock) throw new Error('sessão inativa')
    return this.sock.sendMessage(jid, { text })
  }

  async teardown() {
    if (!this.sock) return
    const sock = this.sock
    this.sock = null
    try {
      sock.ev.removeAllListeners('connection.update')
      sock.ev.removeAllListeners('messages.upsert')
      sock.end(undefined)
    } catch {}
  }

  async stop() {
    this.byUser = true
    await this.teardown()
  }

  async logout() {
    this.byUser = true
    try {
      await this.sock?.logout()
    } catch {}
    await this.teardown()
    fs.rmSync(this.authDir, { recursive: true, force: true })
  }
}

module.exports = { WaSession, unwrapViewOnce }