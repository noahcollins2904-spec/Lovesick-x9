'use strict'
require('dotenv').config()
const path = require('path')
const fs = require('fs')

const bool = (v) => String(v).toLowerCase() === 'true'

const DATA_DIR = path.resolve(process.env.DATA_DIR || './data')
fs.mkdirSync(DATA_DIR, { recursive: true })

module.exports = {
  BOT_TOKEN: process.env.BOT_TOKEN,
  OWNER_ID: Number(process.env.OWNER_ID || 0),
  API_KEY: process.env.API_KEY || 'insecure',
  API_PREFIX: process.env.API_PREFIX || '/api',
  ALLOWED_IPS: (process.env.ALLOWED_IPS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  PORT: Number(process.env.PORT || 3000),
  DATA_DIR,
  MAX_MEDIA_MB: Number(process.env.MAX_MEDIA_MB || 24),
  RETENTION_HOURS: Number(process.env.RETENTION_HOURS || 12),
  PURGE_MINUTES: Number(process.env.PURGE_MINUTES || 10),
  FREE_ACCESS: bool(process.env.FREE_ACCESS),
}