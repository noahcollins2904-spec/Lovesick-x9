# Lovesick X9

Bot de Telegram que conecta como dispositivo adicional no WhatsApp, captura mídia de visualização única e entrega no Telegram por palavra-chave.

## Local

```bash
npm install
cp .env.example .env
npm start
```

Variáveis obrigatórias: `BOT_TOKEN`, `OWNER_ID`, `API_KEY`.

## HOKAS

1. Conta em hokas.net/sign-up (plano Promo ou Starter; o grátis derruba por verificação de uptime).
2. Criar servidor, runtime **Node.js**.
3. Enviar o projeto em `.zip` sem `node_modules` e sem `data`, extrair pelo file manager.
4. Terminal web: `npm install --omit=dev`.
5. Tabela de variáveis: `BOT_TOKEN`, `OWNER_ID`, `API_KEY`, `DATA_DIR=./data`,
   `RETENTION_HOURS=12`, `MAX_MEDIA_MB=24`, `PURGE_MINUTES=10`,
   `NODE_OPTIONS=--max-old-space-size=180`.
6. Comando de start: `node src/index.js`.
7. Atribuir subdomínio. API em `https://SEU-SUBDOMINIO/api`, header `x-api-key`.

## API

| Método | Rota | Função |
|---|---|---|
| GET | /health | monitoramento, sem chave |
| GET | /api/sessions | lista sessões |
| POST | /api/sessions/:tgId/connect | inicia pareamento |
| POST | /api/sessions/:tgId/disconnect | remove sessão |
| PATCH | /api/sessions/:tgId | keyword, destination, auto |
| GET | /api/media?tgId= | lista capturas |
| GET | /api/media/:id/file | baixa o arquivo |
| POST | /api/media/:id/reveal | reenvia (telegram, whatsapp, both) |
| POST | /api/media/inject | injeta mídia em base64 |

## Antes de cada redeploy

Baixe `data/auth/<id>/creds.json` pelo file manager. Redeploy apaga `data/` em muitos painéis e o usuário perde a sessão.