'use strict'
const fs = require('fs')
const path = require('path')
const { DATA_DIR } = require('./config')

const EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'video/mp4': 'mp4',
  'video/3gpp': '3gp',
  'video/quicktime': 'mov',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'application/pdf': 'pdf',
}

function extFor(mime, kind) {
  if (mime && EXT[mime]) return EXT[mime]
  if (kind === 'video') return 'mp4'
  if (kind === 'audio') return 'ogg'
  return 'jpg'
}

function save(tgId, buffer, mime, kind) {
  const dir = path.join(DATA_DIR, 'media', String(tgId))
  fs.mkdirSync(dir, { recursive: true })
  const name = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${extFor(mime, kind)}`
  const full = path.join(dir, name)
  fs.writeFileSync(full, buffer)
  return full
}

function remove(filePath) {
  try {
    fs.unlinkSync(filePath)
  } catch {}
}

module.exports = { save, remove }