'use strict'
const { Markup } = require('telegraf')
const db = require('../db')

const main = () =>
  Markup.inlineKeyboard([
    [Markup.button.callback('Meu plano', 'plan'), Markup.button.callback('Meu ID', 'myid')],
    [
      Markup.button.callback('Criador / Suporte', 'support'),
      Markup.button.callback('Painel X9', 'panel'),
    ],
  ])

const panel = () =>
  Markup.inlineKeyboard([
    [Markup.button.callback('Conectar WhatsApp', 'wa:connect')],
    [Markup.button.callback('Atualizar status', 'wa:status')],
    [Markup.button.callback('Reconectar sessão salva', 'wa:reconnect')],
    [
      Markup.button.callback('Palavra-chave', 'cfg:keyword'),
      Markup.button.callback('Destino Telegram', 'cfg:dest'),
    ],
    [Markup.button.callback('Modo automático', 'cfg:auto')],
    [Markup.button.callback('Últimas capturas', 'media:recent')],
    [Markup.button.callback('Limpar capturas', 'media:clear')],
    [Markup.button.callback('Desconectar / remover sessão', 'wa:disconnect')],
    [Markup.button.callback('Painel principal', 'home')],
  ])

const cancel = () => Markup.inlineKeyboard([[Markup.button.callback('Cancelar', 'panel')]])

const confirm = (action) =>
  Markup.inlineKeyboard([
    [Markup.button.callback('Confirmar', action), Markup.button.callback('Cancelar', 'panel')],
  ])

const back = () => Markup.inlineKeyboard([[Markup.button.callback('Voltar ao painel', 'panel')]])

function panelText(tgId) {
  const s = db.getSession(tgId) || {}
  const labels = {
    connected: 'Conectado',
    connecting: 'Conectando',
    awaiting_code: 'Aguardando código',
    reconnecting: 'Reconectando',
    offline: 'Não conectado',
  }
  return (
    'LOVESICK X9 / WHATSAPP\n' +
    '------------------------------\n' +
    `Status: ${labels[s.status] || 'Não conectado'}\n` +
    `Número: ${s.phone || 'não configurado'}\n` +
    `Palavra-chave: ${s.keyword || 'não configurada'}\n` +
    `Destino: ${s.destination || 'não configurado'}\n` +
    `Automático: ${s.auto ? 'LIGADO' : 'DESLIGADO'}`
  )
}

function mainText(user) {
  return (
    'LOVESICK\n' +
    '------------------------------\n' +
    `ID: ${user.tg_id}\n` +
    `Acesso: ${user.access ? 'LIBERADO' : 'BLOQUEADO'}\n` +
    `Plano: ${user.plan}\n` +
    `Administrador: ${user.is_admin ? 'SIM' : 'NÃO'}\n` +
    '------------------------------\n\n' +
    'Escolha uma opção no menu.'
  )
}

module.exports = { main, panel, cancel, confirm, back, panelText, mainText }