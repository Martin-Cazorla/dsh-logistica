# Despliegue de Log Fred en DigitalOcean App Platform

Arquitectura (definida en [`.do/app.yaml`](.do/app.yaml)):

| Componente | Tipo | Tamaño | Origen |
|---|---|---|---|
| `logfred-api` | Servicio (NestJS) | 1 vCPU / 2 GB, 1 instancia | `backend/` |
| `logfred-web` | Servicio (Next.js) | 1 vCPU / 1 GB | `frontend/` |
| `migrate` | Job `PRE_DEPLOY` (`prisma migrate deploy`) | 0,5 GB | `backend/` |
| `logfred-db` | Managed PostgreSQL | 2 GB, NYC, SSL obligatorio | cluster existente |

Todo se sirve bajo el mismo dominio (`https://logfred-xxxxx.ondigitalocean.app`):

- `/api/*` → backend (REST). Health check: `GET /api/health`.
- `/socket.io/*` → backend (ocupación en tiempo real por `wss://`).
- `/` → frontend.

App Platform construye con buildpacks de Node 24 (versión fijada en `engines` de cada `package.json`); no hace falta Dockerfile.

> App Platform despliega la rama **`main`**. Cada push a `main` dispara un despliegue.

---

## 1. Crear la base de datos (una sola vez)

1. **Databases → Create Database Cluster**:
   - Motor **PostgreSQL** (la versión por defecto está bien).
   - Región **New York (NYC)**, plan de **2 GB RAM**.
   - Nombre del cluster: **`logfred-db`** (tiene que coincidir con `cluster_name` del spec).
2. Cuando esté listo, en **Users & Databases**:
   - Crear la base **`logfred`**.
   - Crear el usuario **`logfred`**.
3. Los backups diarios y la recuperación a un momento exacto (PITR) ya vienen incluidos.

No hace falta cargar trusted sources a mano: al adjuntar la base a la app, App Platform la agrega.

## 2. Crear la app desde el spec

Opción A, panel de control:

1. **Apps → Create App → GitHub**: autorizar el repositorio `Martin-Cazorla/dsh-logistica`.
2. En la pantalla de recursos, **Edit App Spec** y pegar el contenido de `.do/app.yaml`.

Opción B, con `doctl` (autenticado con `doctl auth init`):

```powershell
doctl apps create --spec .do/app.yaml
```

Para cambiar el spec más adelante, **no** subas `.do/app.yaml` tal cual: `doctl apps update` reemplaza el spec completo, y los `SECRET` que en el repo están sin valor podrían quedar vacíos. Partí del spec vivo, que trae los secretos ya encriptados:

```powershell
doctl apps spec get <APP_ID> > app-live.yaml
```

Editá `app-live.yaml` con el cambio (y reflejalo también en `.do/app.yaml` del repo) y aplicalo:

```powershell
doctl apps update <APP_ID> --spec app-live.yaml
```

No subas `app-live.yaml` al repo. O hacé el cambio desde **Settings → App Spec** en el panel, que conserva los secretos.

## 3. Cargar las variables secretas

En **Apps → logfred → Settings → logfred-api → Environment Variables**, completar y marcar **Encrypt**:

| Variable | Valor |
|---|---|
| `JWT_SECRET` | Al menos 32 caracteres aleatorios (ver abajo). Distinto del de desarrollo. |
| `ADMIN_EMAIL` | Email del primer administrador. |
| `ADMIN_PASSWORD` | 12–72 caracteres, con letras y números. |

Generar el `JWT_SECRET` en la PC local:

```powershell
node -e "console.log(require('crypto').randomBytes(64).toString('base64url'))"
```

Las demás variables ya vienen en el spec:

- `DATABASE_URL`, desde el binding `${logfred-db.DATABASE_URL}`, que incluye `sslmode=require`. El backend le agrega `connection_limit=15&pool_timeout=20`.
- `CORS_ORIGINS=${APP_URL}`.
- `NEXT_PUBLIC_API_URL=/api`, disponible en el build.
- `NODE_ENV=production` (solo en runtime).

Si falta `JWT_SECRET` o `CORS_ORIGINS`, el backend **no arranca** (el error aparece en **Runtime Logs**).

Guardar dispara un nuevo despliegue. El job `migrate` aplica las migraciones antes de que la nueva versión reciba tráfico; si una migración falla, el despliegue se cancela y queda la versión anterior.

## 4. Seed de producción (la primera vez)

Crea **solo** el usuario ADMIN (con `ADMIN_EMAIL` / `ADMIN_PASSWORD`), los 5 depósitos (Chile 1, Chile 2, Murguindo, Armenia, Molinedo) y las zonas comerciales. No carga datos de prueba.

1. **Apps → logfred → Console → logfred-api**.
2. Ejecutar:

   ```sh
   npm run seed:prod
   ```

3. Entrar a la app con ese email y contraseña. Los otros 17 usuarios se crean desde la pantalla de usuarios.
4. **Borrar** `ADMIN_EMAIL` y `ADMIN_PASSWORD` de las variables de entorno: ya no hacen falta.

Se puede correr más de una vez: si el admin ya existe no lo duplica ni le cambia la contraseña, y los depósitos y zonas se crean solo si faltan.

> Nunca correr `npm run seed:dev` en producción: crea usuarios con contraseña `123456`. Con `NODE_ENV=production` se niega a correr.

## 5. Verificar

- `https://<app>.ondigitalocean.app/api/health` → `{"status":"ok",...}`.
- Login con el admin.
- En **Inventario**, abrir las herramientas del navegador → **Network → WS**: la conexión a `/socket.io/?EIO=4&transport=websocket` tiene que quedar abierta (estado 101), sin `WebSocket: no se pudo conectar` en la consola.

## 6. Recuperar un backup

Los backups de PostgreSQL se restauran **en un cluster nuevo**: el original no se toca.

1. **Databases → logfred-db → Actions → Restore from backup**.
2. Elegir **la última transacción disponible** o **un momento exacto** (PITR), por ejemplo justo antes de un borrado accidental.
3. Nombre sugerido: `logfred-db-restore-AAAAMMDD`. Clic en **Restore to New Cluster** y esperar.
4. Verificar los datos conectándose al cluster nuevo (pestaña **Connection details**, con `psql` o pgAdmin).
5. Apuntar la app al cluster restaurado:
   - Cambiar `cluster_name` en `.do/app.yaml` al nombre nuevo.
   - Crear en el cluster nuevo el usuario `logfred`, si no vino con el backup.
   - Aplicar desde **Settings → App Spec** (o con el spec vivo, como en el paso 2).
6. Cuando todo funcione, eliminar el cluster viejo. **Atención:** al eliminar un cluster se pierden también sus backups.

## 7. Rollback de un despliegue

**Rollback rápido (código):** **Apps → logfred → Activity**, elegir el último despliegue que funcionaba → **⋯ → Rollback**.

- La app queda *fijada* (pinned) en esa versión y los push a `main` no despliegan hasta que confirmes (**Commit rollback**) o deshagas (**Revert rollback**) el rollback.
- Después, corregir el problema en el código y, con el rollback confirmado, hacer push a `main` como siempre.

Alternativa por Git: `git revert <commit>` y push a `main`. Se despliega como cualquier cambio.

**Las migraciones no se revierten solas.** El rollback vuelve a la imagen anterior, pero la base sigue con el esquema nuevo. Por eso las migraciones tienen que ser compatibles hacia atrás: agregar columnas, tablas o índices, y no borrar ni renombrar en el mismo despliegue en que el código deja de usarlos. Si una migración rompió datos, recuperar con el paso 6.

## 8. Más adelante

- **Subdominio propio:** **Settings → Domains → Add domain**, crear el CNAME que indica DigitalOcean y agregar el nuevo origen a `CORS_ORIGINS`, separado por coma. No hace falta recompilar el frontend: usa `/api` relativo.
- **Servidor de reserva para la base:** **Databases → logfred-db → Add standby node**. Las 47 conexiones del plan de 2 GB alcanzan: la API usa 15.
- **Más de una instancia del backend:** antes hay que mover los bloqueos del WebSocket a Redis (`@socket.io/redis-adapter`); hoy viven en memoria y por eso el spec fija `instance_count: 1`.
