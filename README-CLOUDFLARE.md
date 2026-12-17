# SEXOMANIA-BOT en Cloudflare Workers

Adaptación por tandas autorizada por Nikki el 2026-12-17. Render quedó
pausado; el código Node/Telegraf (`index.js`, `handlers/`, `config/`,
`utils/`) **no se borró**: queda como referencia y respaldo.

## Qué hay en esta tanda (hecho, sin desplegar todavía)

- `wrangler.toml` — Worker `sexomania-bot`, `nodejs_compat`, binding D1
  `SESSIONS_DB` (falta pegar el `database_id` real).
- `src/worker.js` — rutas `/health`, `/telegram` (webhook con
  `WEBHOOK_SECRET`) y `/setup` (setWebhook protegido por `SETUP_SECRET`).
- `src/firestore.js` — Firestore por REST con cuenta de servicio (JWT
  firmado con WebCrypto, mismo patrón que VerifiedModels-Cloudflare).
  Acepta `FIREBASE_PRIVATE_KEY` con `\n` literal o saltos reales.
- `src/telegram.js` — Bot API por `fetch`, subida de foto multipart y
  descarga de archivos por `file_id`.
- `src/sessions.js` — sesiones por usuario en D1, TTL 30 min. Sin D1,
  `/health` responde 503 con el error claro (sin fallback en memoria).
- `src/format.js` — formatos AUTO/HTML/Markdown/MarkdownV2/OFF/RICH_MESSAGE
  y variables de plantilla, portados del bot Node.

Funcionalidad de esta tanda:

- `/start` con la bienvenida guardada en Firestore (`config/bot`:
  `welcomeText`, `welcomeFormat`, `welcomePhoto`) y el menú principal.
- Deep link de la WebApp (`/start c_<id>`).
- Categorías → chats activos → plantilla de publicación **con foto**
  (foto guardada, o foto de perfil del chat descargada y re-subida como
  archivo; Telegram no acepta el `file_id` de ChatPhoto en `sendPhoto`).
  Si la foto falla, llega la plantilla en texto con botones.
- Botones de estrellas (1–5, colección `chat_ratings`) y ⚡ ÚNETE AQUÍ.
- Mis chats (chats donde eres `solicitante`).
- `/admin` y `/panel` solo responden a `ADMIN_IDS`, con aviso de migración.
- `/cancel` limpia la sesión.

## Variables y secrets que Nikki pone en Cloudflare

Nunca en el chat: van directo en Cloudflare (Worker → Settings →
Variables and Secrets), una por una.

Secrets (tipo Secret):

| Nombre | Qué es |
|---|---|
| `BOT_TOKEN` | Token del bot (el mismo que estaba en Render) |
| `FIREBASE_PRIVATE_KEY` | Llave privada de la cuenta de servicio de `sexomania-links` (acepta `\n` literal) |
| `WEBHOOK_SECRET` | Texto inventado por Nikki; valida que el webhook venga de Telegram |
| `SETUP_SECRET` | Texto inventado por Nikki; protege la ruta `/setup` |

Variables (tipo Text):

| Nombre | Valor |
|---|---|
| `FIREBASE_PROJECT_ID` | `sexomania-links` |
| `FIREBASE_CLIENT_EMAIL` | Correo de la cuenta de servicio de Firebase |
| `ADMIN_IDS` | IDs de Telegram de admins separados por coma (incluye el Owner) |
| `WEBAPP_URL` | `https://sexomania-links.vercel.app/` (opcional, ya es el default) |
| `OFFICIAL_CHANNEL_URL` | `https://t.me/SexomaniaLinks` (opcional, ya es el default) |
| `WEBHOOK_URL` | Solo si el webhook no es `<url-del-worker>/telegram` |

## Pasos de despliegue (cuando Nikki diga)

1. Crear la base D1: `npx wrangler d1 create sexomania-sessions` y pegar
   el `database_id` que devuelva en `wrangler.toml`.
2. Poner las variables/secrets de arriba en Cloudflare.
3. Desplegar: `npx wrangler deploy` (o conectar el repo en Cloudflare
   Workers Builds apuntando a `main`).
4. Abrir `https://<worker>/health` y confirmar `ok: true`.
5. Activar el webhook: abrir `https://<worker>/setup?secret=<SETUP_SECRET>`.
6. Prueba visual de Nikki: `/start`, Categorías, abrir un chat y confirmar
   foto + plantilla rápidas, votar con estrellas.

⚠️ Antes del paso 5 el bot no responde (Render está pausado y el webhook
viejo apunta a Render). El paso 5 es el corte: a partir de ahí responde
Cloudflare.

## Pendiente por migrar (honesto, por tandas)

- Panel admin/super-admin completo (botones y submenús).
- Editor de plantillas y de bienvenida con flujo de formato.
- Comandos personalizados.
- Difusión (en tandas dentro del límite del Worker).
- Listas, publicaciones programadas y botonera.
- Usuarios, baneos, seguridad y respaldo.
- Agregar grupo/canal desde el bot y aprobación de chats.
- Notificaciones y Telegram Store (grupo de temas).
- `/info`, `/infouser`, `/vincular`, `/ayuda`, `/setfoto`, `/setcanal`,
  `/canales`, `/setnotificaciones`.
- Registro de usuario con aviso a admins (hoy solo guarda en `usuarios`).
- `sexomania-v11` sigue pausado en Vercel; no se toca.
