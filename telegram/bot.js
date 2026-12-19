'use strict'
const { Telegraf } = require('telegraf')
const { BOT_TOKEN, OWNER_ID, FREE_ACCESS } = require('../config')
const db = require('../db')
const ui = require('./ui')

function createBot(manager) {
  const bot = new Telegraf(BOT_TOKEN)
  const isStaff = (u) => u.is_admin || u.tg_id === OWNER_ID

  bot.use(async (ctx, next) => {
    const text = ctx.message?.text || ''
    if (text.startsWith('/start') || text.startsWith('/liberar')) return next()

    const user = db.ensureUser(ctx.from.id)
    if (!user.access && !isStaff(user) && !FREE_ACCESS) {
      const msg = `Acesso bloqueado.\n\nEnvie seu ID ao administrador:\n${ctx.from.id}`
      if (ctx.updateType === 'callback_query') {
        await ctx.answerCbQuery('acesso bloqueado')
        await ctx.reply(msg, ui.main())
      } else {
        await ctx.reply(msg, ui.main())
      }
      return
    }
    ctx.state.user = user
    return next()
  })

  bot.start(async (ctx) => {
    db.clearPending(ctx.from.id)
    const user = db.ensureUser(ctx.from.id)
    await ctx.reply(ui.mainText(user), ui.main())
  })

  bot.action('home', async (ctx) => {
    await ctx.answerCbQuery()
    const user = db.ensureUser(ctx.from.id)
    await ctx.editMessageText(ui.mainText(user), ui.main()).catch(async () => {
      await ctx.reply(ui.mainText(user), ui.main())
    })
  })

  bot.action('plan', async (ctx) => {
    await ctx.answerCbQuery()
    const user = db.ensureUser(ctx.from.id)
    await ctx.reply(
      `MEU PLANO\n\nPlano: ${user.plan}\nAcesso: ${user.access ? 'LIBERADO' : 'BLOQUEADO'}\n\nPara upgrade, fale com o suporte.`,
      ui.main()
    )
  })

  bot.action('myid', async (ctx) => {
    await ctx.answerCbQuery()
    await ctx.reply(`Seu ID: ${ctx.from.id}`, ui.main())
  })

  bot.action('support', async (ctx) => {
    await ctx.answerCbQuery()
    await ctx.reply('Suporte: @seu_usuario', ui.main())
  })

  bot.action('panel', async (ctx) => {
    await ctx.answerCbQuery()
    db.clearPending(ctx.from.id)
    await ctx
      .editMessageText(ui.panelText(ctx.from.id), ui.panel())
      .catch(async () => ctx.reply(ui.panelText(ctx.from.id), ui.panel()))
  })

  bot.action('wa:status', async (ctx) => {
    await ctx.answerCbQuery()
    const s = db.getSession(ctx.from.id) || {}
    await ctx.reply(
      'STATUS\n\n' +
        `Conexão: ${s.status || 'offline'}\n` +
        `Número: ${s.phone || 'sem número'}\n\n` +
        (s.status === 'connected' ? 'Captura ativa.' : 'Use "Conectar WhatsApp" para iniciar.'),
      ui.panel()
    )
  })

  bot.action('wa:connect', async (ctx) => {
    await ctx.answerCbQuery()
    db.setPending(ctx.from.id, 'await_phone')
    await ctx.reply(
      'CONECTAR WHATSAPP\n\nEnvie o número com código do país e DDD, apenas dígitos.\n\nExemplo: 5511999999999',
      ui.cancel()
    )
  })

  bot.action('wa:reconnect', async (ctx) => {
    await ctx.answerCbQuery()
    try {
      await manager.reconnect(ctx.from.id)
      await ctx.reply('Reconectando sessão salva.', ui.panel())
    } catch (err) {
      await ctx.reply(`Falha: ${err.message}`, ui.panel())
    }
  })

  bot.action('wa:disconnect', async (ctx) => {
    await ctx.answerCbQuery()
    await manager.disconnect(ctx.from.id)
    await ctx.reply('Sessão removida.', ui.panel())
  })

  bot.action('cfg:keyword', async (ctx) => {
    await ctx.answerCbQuery()
    db.setPending(ctx.from.id, 'await_keyword')
    await ctx.reply('Envie a palavra-chave que vai disparar a revelação.', ui.cancel())
  })

  bot.action('cfg:dest', async (ctx) => {
    await ctx.answerCbQuery()
    db.setPending(ctx.from.id, 'await_dest')
    await ctx.reply('Envie o destino: seu ID numérico ou @canal do Telegram.', ui.cancel())
  })

  bot.action('cfg:auto', async (ctx) => {
    await ctx.answerCbQuery()
    const s = db.getSession(ctx.from.id)
    db.setAuto(ctx.from.id, !s?.auto)
    await ctx
      .editMessageText(ui.panelText(ctx.from.id), ui.panel())
      .catch(async () => ctx.reply(ui.panelText(ctx.from.id), ui.panel()))
  })

  bot.action('media:recent', async (ctx) => {
    await ctx.answerCbQuery()
    const rows = db.recentMedia(ctx.from.id, 10)
    if (!rows.length) return ctx.reply('Nenhuma captura registrada.', ui.panel())

    const kb = rows.map((r) => [
      { text: `#${r.id} — ${r.chat_name}`, callback_data: `m:${r.id}` },
    ])
    await ctx.reply('Últimas capturas. Toque para reenviar ao destino.', {
      reply_markup: { inline_keyboard: [...kb, [{ text: 'Voltar ao painel', callback_data: 'panel' }]] },
    })
  })

  bot.action(/^m:(\d+)$/, async (ctx) => {
    const id = Number(ctx.match[1])
    const row = db.getMedia(id)
    if (!row || row.tg_id !== ctx.from.id) return ctx.answerCbQuery('não encontrada')
    await ctx.answerCbQuery('enviando')
    await manager.deliver(ctx.from.id, [row])
  })

  bot.action('media:clear', async (ctx) => {
    await ctx.answerCbQuery()
    await ctx.reply('Apagar todas as capturas salvas?', ui.confirm('media:clear:yes'))
  })

  bot.action('media:clear:yes', async (ctx) => {
    await ctx.answerCbQuery()
    await manager.purgeUser(ctx.from.id)
    await ctx.reply('Capturas apagadas.', ui.panel())
  })

  bot.on('text', async (ctx) => {
    const pending = db.getPending(ctx.from.id)
    if (!pending) return

    const text = ctx.message.text.trim()
    db.clearPending(ctx.from.id)

    if (pending.state === 'await_phone') {
      const phone = text.replace(/\D/g, '')
      if (phone.length < 10) {
        await ctx.reply('Número inválido. Tente novamente pelo painel.', ui.panel())
        return
      }
      await ctx.reply('Preparando a conexão com o WhatsApp...')
      try {
        await manager.connect(ctx.from.id, phone)
      } catch (err) {
        await ctx.reply(`Falha: ${err.message}`, ui.panel())
      }
      return
    }

    if (pending.state === 'await_keyword') {
      if (text.length < 2) {
        await ctx.reply('Palavra muito curta. Tente novamente pelo painel.', ui.panel())
        return
      }
      db.setKeyword(ctx.from.id, text)
      await ctx.reply(`Palavra-chave definida: ${text}`, ui.panel())
      return
    }

    if (pending.state === 'await_dest') {
      db.setDestination(ctx.from.id, text)
      await ctx.reply(`Destino definido: ${text}`, ui.panel())
    }
  })

  bot.command('painel', (ctx) => ctx.reply(ui.panelText(ctx.from.id), ui.panel()))

  bot.command('liberar', async (ctx) => {
    if (ctx.from.id !== OWNER_ID) return ctx.reply('Só o dono.')
    const id = Number(ctx.message.text.split(' ')[1])
    if (!id) return ctx.reply('Uso: /liberar 123456789')
    db.setAccess(id, true)
    await ctx.reply(`Acesso liberado para ${id}`)
    await bot.telegram.sendMessage(id, 'Seu acesso foi liberado.').catch(() => {})
  })

  bot.command('bloquear', async (ctx) => {
    if (ctx.from.id !== OWNER_ID) return ctx.reply('Só o dono.')
    const id = Number(ctx.message.text.split(' ')[1])
    if (!id) return ctx.reply('Uso: /bloquear 123456789')
    db.setAccess(id, false)
    await ctx.reply(`Acesso removido de ${id}`)
  })

  bot.command('plano', async (ctx) => {
    if (ctx.from.id !== OWNER_ID) return ctx.reply('Só o dono.')
    const [, id, plan] = ctx.message.text.split(' ')
    if (!id || !plan) return ctx.reply('Uso: /plano 123456789 PREMIUM')
    db.setPlan(Number(id), plan.toUpperCase())
    await ctx.reply('Plano atualizado.')
  })

  bot.catch((err, ctx) => console.error('[tg]', ctx.updateType, err.message))

  return bot
}

module.exports = { createBot }