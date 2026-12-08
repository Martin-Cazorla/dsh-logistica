# Log Fred — WMS / ERP

Monorepo con el backend (NestJS + Prisma + PostgreSQL) y el frontend (Next.js).

```
dsh-logistica/
├── backend/            # API NestJS + Prisma (puerto 3001, prefijo /api)
├── frontend/           # App Next.js (puerto 3000)
├── docker-compose.yml  # PostgreSQL 15 + pgAdmin
└── README.md
```

Requisitos: Node 24 y Docker.

## 1. Base de datos

Desde la raíz:

```bash
docker compose up -d
```

- PostgreSQL: `localhost:5432` (base `wms_db`)
- pgAdmin: http://localhost:5050

## 2. Backend

Todos los comandos se corren **desde `backend/`**. El `.env` se lee del directorio
actual, así que arrancarlo desde otra carpeta lo deja sin variables.

```bash
cd backend
npm install
```

Copiar `backend/.env.example` a `backend/.env` y completar:

| Variable       | Uso                                                   |
| -------------- | ----------------------------------------------------- |
| `DATABASE_URL` | `postgresql://postgres:postgres@localhost:5432/wms_db` |
| `JWT_SECRET`   | Secreto para firmar los tokens                         |
| `CORS_ORIGINS` | Orígenes permitidos, p. ej. `http://localhost:3000`    |
| `PORT`         | Opcional, por defecto `3001`                           |

La lista completa y documentada está en `backend/.env.example` y `frontend/.env.example`. Para producción, ver [DEPLOY.md](DEPLOY.md).

Base de datos:

```bash
npx prisma migrate dev      # aplica las migraciones en desarrollo
npx prisma generate         # regenera el cliente tras cambiar el schema
npx prisma db seed          # datos de DESARROLLO (prisma/seed-dev.ts, contraseña 123456)
npm run seed:prod           # producción: solo ADMIN + depósitos + zonas (ver DEPLOY.md)
npm run seed:zones          # zonas de venta
npx prisma migrate status   # estado de migraciones (solo lectura)
```

Ejecución:

```bash
npm run start:dev           # desarrollo con watch
npm run build               # compila a dist/
npm run start:prod          # corre dist/main
```

- API: http://localhost:3001/api
- Swagger (fuera de producción): http://localhost:3001/api/docs

Tests y calidad:

```bash
npm run test                # unitarios
npm run test:e2e            # e2e
DATABASE_URL=postgresql://.../wms_db_test npm run test:int   # integración, solo contra una base *_test
npm run lint                # oxlint
npx tsc --noEmit            # typecheck
```

## 3. Frontend

```bash
cd frontend
npm install
npm run dev                 # http://localhost:3000
npm run build
```

Copiar `frontend/.env.example` a `frontend/.env.local`:

| Variable              | Uso                                                |
| --------------------- | -------------------------------------------------- |
| `NEXT_PUBLIC_API_URL` | URL de la API, p. ej. `http://localhost:3001/api` |

## Configuración compartida

`.prettierrc` está en la raíz y lo usan tanto el backend como el frontend.
`.oxlintrc.json` vive en `backend/`.
