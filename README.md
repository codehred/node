# HYBRIDGE — Plataforma Editorial & API RESTful

Publicación digital de ensayo y comentario técnico construida con **Node.js**, **Express 5**, **Sequelize**, **PostgreSQL** y **Passport.js** (`LocalStrategy` + `JwtStrategy` HS256), acompañada de una interfaz editorial inspirada en el sistema tipográfico **VoiceBox**.

---

## Arquitectura y Seguridad (Hardening de Producción)

El sistema implementa defensa en profundidad frente a amenazas OWASP Top 10:

- **Autenticación sin estado con Passport.js (`passport-local` + `passport-jwt`):**
  - Contraseñas protegidas con `bcryptjs` (factor de costo `12`) y validación estricta de longitud en bytes UTF-8 (`8–72 bytes`) para evitar truncamiento silencioso o denegación de servicio por CPU.
  - **Escudo contra Timing Attacks:** `LocalStrategy` ejecuta siempre `bcrypt.compare` contra un hash dummy de costo `12` cuando el correo no existe, impidiendo la enumeración de cuentas registradas por latencia.
  - **JWT reforzado (`HS256`):** validación explícita de algoritmo (`algorithms: ['HS256']`), `issuer`, `audience`, identificador único `jti` y lista de revocación en memoria con expiración automática al cerrar sesión (`POST /api/auth/logout`).
- **Protección contra Fuerza Bruta y DoS:**
  - Limitador de tasa de ventana deslizante acotado en memoria (`middleware/rateLimiter.js`) con cabeceras estándar `RateLimit-*` y `Retry-After`.
  - Límite dedicado en `/api/auth/login` (por combinación `IP + email`) y `/api/auth/signup`, además de límite global en `/api`.
  - Límite de tamaño de payload JSON (`32 KB`) y profundidad máxima de objetos (`<= 8`) contra JSON bombs.
- **Cabeceras HTTP y Prevención de XSS / CSRF / Clickjacking:**
  - `Content-Security-Policy` estricta (`script-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, sin scripts inline).
  - `Strict-Transport-Security` (HSTS en HTTPS/producción), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, `COOP` y `CORP`.
  - Verificación obligatoria de `Content-Type: application/json` (`415 Unsupported Media Type`) en mutaciones `POST`, `PATCH` y `PUT` con cuerpo, bloqueando formularios cross-site.
  - Renderizado DOM en el cliente 100 % libre de `innerHTML` con datos externos (inmune a DOM-XSS).
- **Sanitización y Prevención de Inyección / Prototype Pollution:**
  - Rechazo recursivo de claves prohibidas (`__proto__`, `constructor`, `prototype`), símbolos, bytes nulos (`\0`) y caracteres de control ASCII peligrosos.
  - Consultas parametrizadas con Sequelize, escape de comodines `LIKE` (`%`, `_`, `\`) en búsquedas y validación estricta de enteros seguros sin coerción de tipos (`parseId`).

---

## Sistema de Diseño Editorial

La interfaz sigue la estructura geométrica y tipográfica de **VoiceBox** (`Archivo Black` para titulares, `Work Sans` para lectura de largo aliento, `Space Mono` con `tabular-nums` para metadatos, bordes estructurales de `2px`/`4px`, `0px` de radio salvo avatares circulares y cero sombras difusas), aplicando exclusivamente la paleta institucional:

| Rol | Color | Hex |
|---|---|---|
| Primario / Tinta dominante | Azul marino profundo | `#02157A` |
| Secundario / Rúbricas e interacción | Azul medio vibrante | `#1D6DC8` |
| Acento / Señalización editorial | Lima brillante | `#C8F135` |

---

## Referencia de Endpoints

| Método | Ruta | Acceso | Descripción |
|---|---|---|---|
| `GET` | `/api/health` | Público | Estado del servicio y conectividad con la base de datos |
| `POST` | `/api/auth/signup` | Público | Registro de editor (`name`, `email`, `password`) |
| `POST` | `/api/auth/login` | Público | Autenticación con Passport `local` y emisión de JWT Bearer |
| `GET` | `/api/auth/me` | **JWT** | Perfil del usuario autenticado |
| `POST` | `/api/auth/logout` | **JWT** | Revocación inmediata del token actual (`jti`) |
| `GET` | `/api/authors` | Público | Listado de firmas ordenadas por ID |
| `GET` | `/api/authors/:id` | Público | Detalle de una firma |
| `POST` | `/api/authors` | **JWT** | Crear autor (`name`) |
| `PATCH` / `PUT` | `/api/authors/:id` | **JWT** | Editar autor (`name`) |
| `DELETE` | `/api/authors/:id` | **JWT** | Eliminar autor (soft-delete `paranoid`) |
| `GET` | `/api/posts` | Público | Listado de publicaciones (soporta `?authorId=` y `?q=`) |
| `GET` | `/api/posts/:id` | Público | Detalle de una publicación con su autor |
| `POST` | `/api/posts` | **JWT** | Crear post (`title`, `content`, `authorId`) |
| `PATCH` / `PUT` | `/api/posts/:id` | **JWT** | Editar post (`title`, `content`, `authorId`) |
| `DELETE` | `/api/posts/:id` | **JWT** | Eliminar post (soft-delete `paranoid`) |

---

## Ejecución Local y Pruebas

1. **Instalar dependencias:**
   ```bash
   npm install
   ```
2. **Configurar variables de entorno:**
   Copia `.env.example` a `.env` y define `DATABASE_URL` y `JWT_SECRET` (mínimo 32 bytes).
3. **Ejecutar migraciones:**
   ```bash
   npm run migrate
   ```
4. **Ejecutar la suite completa de pruebas automatizadas (usa SQLite en memoria de forma aislada):**
   ```bash
   npm test
   ```
5. **Iniciar servidor:**
   ```bash
   npm run dev
   ```
   Abre `http://localhost:3001` en tu navegador.

---

## Despliegue en Render

El repositorio incluye un Blueprint [`render.yaml`](./render.yaml) listo para producción:

1. Sube el proyecto a tu repositorio de GitHub.
2. En **Render**, selecciona **New + → Blueprint** (o **Web Service**) y conecta el repositorio.
3. Si usas **Web Service** manual, configura:
   - **Build Command:** `npm ci && npm run migrate`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
4. Define las variables de entorno en Render:
   - `NODE_ENV` = `production`
   - `DATABASE_URL` = tu URI de PostgreSQL (Supabase Pooler o Render PostgreSQL)
   - `DB_SSL` = `true`
   - `JWT_SECRET` = clave aleatoria de al menos 32 bytes (Render la genera automáticamente con `render.yaml`)
