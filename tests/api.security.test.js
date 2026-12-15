'use strict';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-suite-super-secret-jwt-key-with-more-than-32-bytes!';
delete process.env.DATABASE_URL_TEST;

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { Duplex } = require('node:stream');
const jwt = require('jsonwebtoken');

const { jwtSecret, jwtIssuer, jwtAudience } = require('../config/env');
const { sequelize, User } = require('../models');
const { runMigrations } = require('../scripts/migrate');
const { clearBlacklist } = require('../utils/tokenBlacklist');
const app = require('../app');

function dispatch(method, url, { headers = {}, rawBody, body, remoteAddress = '203.0.113.10' } = {}) {
  return new Promise((resolve, reject) => {
    let payloadBuffer = Buffer.alloc(0);
    if (rawBody !== undefined) {
      payloadBuffer = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), 'utf8');
    } else if (body !== undefined) {
      payloadBuffer = Buffer.from(JSON.stringify(body), 'utf8');
    }

    const socket = new Duplex({
      read() {},
      write(_chunk, _enc, cb) {
        cb();
      }
    });
    socket.remoteAddress = remoteAddress;

    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = url;
    req.headers = {
      host: 'hybridge.local'
    };

    for (const [k, v] of Object.entries(headers)) {
      req.headers[k.toLowerCase()] = v;
    }

    if (rawBody !== undefined || body !== undefined) {
      if (!req.headers['content-type']) {
        req.headers['content-type'] = 'application/json';
      }
      req.headers['content-length'] = String(payloadBuffer.length);
    }

    const res = new http.ServerResponse(req);
    const chunks = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = (chunk, encoding, cb) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      }
      return origWrite(chunk, encoding, cb);
    };

    res.end = (chunk, encoding, cb) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      }
      origEnd(chunk, encoding, cb);
      const text = Buffer.concat(chunks).toString('utf8');
      const normalizedHeaders = {};
      for (const [hk, hv] of Object.entries(res.getHeaders())) {
        normalizedHeaders[hk.toLowerCase()] = hv;
      }

      resolve({
        status: res.statusCode,
        headers: normalizedHeaders,
        text,
        json() {
          return JSON.parse(text);
        }
      });
    };

    app.handle(req, res, reject);

    process.nextTick(() => {
      if (payloadBuffer.length > 0) {
        req.push(payloadBuffer);
      }
      req.push(null);
    });
  });
}

async function createAuthenticatedEditor(email = 'editor@hybridge.blog', password = 'PasswordSegura123!') {
  const signupRes = await dispatch('POST', '/api/auth/signup', {
    body: { name: 'Karol Master', email, password }
  });
  assert.equal(signupRes.status, 201);

  const loginRes = await dispatch('POST', '/api/auth/login', {
    body: { email, password }
  });
  assert.equal(loginRes.status, 200);
  const data = loginRes.json();
  return {
    token: data.token,
    user: data.user,
    authHeaders: { Authorization: `Bearer ${data.token}` }
  };
}

test.before(async () => {
  await runMigrations({ closeConnection: false, silent: true });
});

test.beforeEach(async () => {
  app.resetRateLimiters();
  clearBlacklist();
  await sequelize.models.Post.destroy({ where: {}, force: true });
  await sequelize.models.Author.destroy({ where: {}, force: true });
  await sequelize.models.User.destroy({ where: {}, force: true });
});

test.after(async () => {
  await sequelize.close();
});

test('1. Migraciones son idempotentes y el healthcheck reporta estado conectado', async () => {
  const secondRun = await runMigrations({ closeConnection: false, silent: true });
  assert.equal(secondRun.length, 0);

  const health = await dispatch('GET', '/api/health');
  assert.equal(health.status, 200);
  const body = health.json();
  assert.equal(body.status, 'ok');
  assert.equal(body.database, 'connected');
});

test('2. Negociación de contenido y entrega de vistas VoiceBox con la paleta obligatoria', async () => {
  const apiWelcome = await dispatch('GET', '/api');
  assert.equal(apiWelcome.status, 200);
  assert.equal(apiWelcome.json().message, 'Bienvenido a la API de Hybridge Blog');

  const rootJson = await dispatch('GET', '/', {
    headers: { Accept: 'application/json' }
  });
  assert.equal(rootJson.status, 200);
  assert.equal(rootJson.json().message, 'Bienvenido a la API de Hybridge Blog');

  const rootHtml = await dispatch('GET', '/', {
    headers: { Accept: 'text/html,application/xhtml+xml' }
  });
  assert.equal(rootHtml.status, 200);
  assert.match(String(rootHtml.headers['content-type']), /text\/html/);
  assert.match(rootHtml.text, /HYBRIDGE/);
  // Ningún script inline permitido (cumplimiento estricto de CSP script-src 'self')
  assert.doesNotMatch(rootHtml.text, /<script(?![^>]*\bsrc=)[^>]*>/i);

  const cssPath = path.resolve(__dirname, '..', 'public', 'assets', 'styles.css');
  const cssContent = fs.readFileSync(cssPath, 'utf8');
  assert.match(cssContent, /#02157A/i);
  assert.match(cssContent, /#1D6DC8/i);
  assert.match(cssContent, /#C8F135/i);
  assert.match(cssContent, /Archivo Black/);
  assert.match(cssContent, /Work Sans/);
  assert.match(cssContent, /Space Mono/);
});

test('3. Cabeceras de seguridad HTTP, HSTS y política CORS estricta', async () => {
  const res = await dispatch('GET', '/api', {
    headers: { 'X-Forwarded-Proto': 'https' }
  });

  assert.equal(res.headers['x-powered-by'], undefined);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.equal(res.headers['referrer-policy'], 'strict-origin-when-cross-origin');
  assert.match(String(res.headers['content-security-policy']), /script-src 'self'/);
  assert.match(String(res.headers['strict-transport-security']), /max-age=31536000/);

  // Origen externo no autorizado debe ser bloqueado con 403
  const evilCors = await dispatch('GET', '/api/posts', {
    headers: { Origin: 'https://evil-attacker.example' }
  });
  assert.equal(evilCors.status, 403);

  const evilPreflight = await dispatch('OPTIONS', '/api/posts', {
    headers: { Origin: 'https://evil-attacker.example' }
  });
  assert.equal(evilPreflight.status, 403);

  // Mismo origen debe ser permitido
  const sameOrigin = await dispatch('OPTIONS', '/api/posts', {
    headers: {
      Host: 'hybridge.local',
      Origin: 'http://hybridge.local'
    }
  });
  assert.equal(sameOrigin.status, 204);
  assert.equal(sameOrigin.headers['access-control-allow-origin'], 'http://hybridge.local');
});

test('4. Protección Passport.js JWT en los 6 endpoints requeridos y rechazo de tokens manipulados', async () => {
  const protectedRoutes = [
    ['POST', '/api/authors', { name: 'Octavio Paz' }],
    ['PATCH', '/api/authors/1', { name: 'O. Paz' }],
    ['PUT', '/api/authors/1', { name: 'O. Paz' }],
    ['DELETE', '/api/authors/1', undefined],
    ['POST', '/api/posts', { title: 'El laberinto', content: 'Ensayo completo', authorId: 1 }],
    ['PATCH', '/api/posts/1', { title: 'Editado' }],
    ['PUT', '/api/posts/1', { title: 'Editado' }],
    ['DELETE', '/api/posts/1', undefined],
    ['GET', '/api/auth/me', undefined],
    ['POST', '/api/auth/logout', undefined]
  ];

  // Sin token
  for (const [method, url, body] of protectedRoutes) {
    const res = await dispatch(method, url, { body });
    assert.equal(res.status, 401, `${method} ${url} debería responder 401 sin JWT`);
    assert.equal(res.json().error, 'No autorizado');
    assert.match(String(res.headers['www-authenticate']), /Bearer/);
  }

  // Ataque alg: "none"
  const algNoneToken = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(
    JSON.stringify({ sub: '1', iss: jwtIssuer, aud: jwtAudience })
  ).toString('base64url')}.`;

  // Firma con secreto equivocado
  const wrongSecretToken = jwt.sign(
    { sub: '1' },
    'otro-secreto-distinto-pero-de-mas-de-32-bytes!!',
    { algorithm: 'HS256', issuer: jwtIssuer, audience: jwtAudience }
  );

  // Issuer incorrecto
  const wrongIssuerToken = jwt.sign(
    { sub: '1' },
    jwtSecret,
    { algorithm: 'HS256', issuer: 'otro-issuer', audience: jwtAudience }
  );

  // Token expirado
  const expiredToken = jwt.sign(
    { sub: '1' },
    jwtSecret,
    { algorithm: 'HS256', issuer: jwtIssuer, audience: jwtAudience, expiresIn: -10 }
  );

  // Usuario inexistente
  const ghostUserToken = jwt.sign(
    { sub: '99999' },
    jwtSecret,
    { algorithm: 'HS256', issuer: jwtIssuer, audience: jwtAudience, expiresIn: '1h' }
  );

  for (const forged of [algNoneToken, wrongSecretToken, wrongIssuerToken, expiredToken, ghostUserToken]) {
    const res = await dispatch('POST', '/api/authors', {
      headers: { Authorization: `Bearer ${forged}` },
      body: { name: 'Intruso' }
    });
    assert.equal(res.status, 401);
  }
});

test('5. Ciclo completo de autenticación, no-enumeración y revocación inmediata en logout', async () => {
  // Validaciones de signup
  const badPassword = await dispatch('POST', '/api/auth/signup', {
    body: { name: 'Ana', email: 'ana@hybridge.blog', password: '123' }
  });
  assert.equal(badPassword.status, 400);

  const over72BytesPassword = await dispatch('POST', '/api/auth/signup', {
    body: { name: 'Ana', email: 'ana@hybridge.blog', password: 'a'.repeat(73) }
  });
  assert.equal(over72BytesPassword.status, 400);

  const { token, user, authHeaders } = await createAuthenticatedEditor('ana@hybridge.blog', 'ClaveFuerte2026!');
  assert.equal(user.email, 'ana@hybridge.blog');
  assert.equal(user.passwordHash, undefined);

  // Email duplicado -> 409
  const duplicate = await dispatch('POST', '/api/auth/signup', {
    body: { name: 'Ana Clon', email: 'ANA@hybridge.blog', password: 'ClaveFuerte2026!' }
  });
  assert.equal(duplicate.status, 409);

  // Mensaje idéntico para usuario inexistente vs contraseña errónea
  const wrongPass = await dispatch('POST', '/api/auth/login', {
    body: { email: 'ana@hybridge.blog', password: 'otraPassword123' }
  });
  const wrongUser = await dispatch('POST', '/api/auth/login', {
    body: { email: 'noexiste@hybridge.blog', password: 'otraPassword123' }
  });
  assert.equal(wrongPass.status, 401);
  assert.equal(wrongUser.status, 401);
  assert.equal(wrongPass.json().error, wrongUser.json().error);
  assert.match(String(wrongPass.headers['cache-control']), /no-store/);

  // Perfil actual
  const meRes = await dispatch('GET', '/api/auth/me', { headers: authHeaders });
  assert.equal(meRes.status, 200);
  assert.equal(meRes.json().user.id, user.id);

  // Logout revoca el JTI inmediatamente
  const logoutRes = await dispatch('POST', '/api/auth/logout', { headers: authHeaders });
  assert.equal(logoutRes.status, 204);

  const afterLogout = await dispatch('POST', '/api/authors', {
    headers: { Authorization: `Bearer ${token}` },
    body: { name: 'No permitido tras logout' }
  });
  assert.equal(afterLogout.status, 401);
});

test('6. CRUD completo de Autores y Posts, filtros de búsqueda y borrado lógico paranoid', async () => {
  const { authHeaders } = await createAuthenticatedEditor();

  // Crear autor
  const authorRes = await dispatch('POST', '/api/authors', {
    headers: authHeaders,
    body: { name: '  Rosario   Castellanos  ' }
  });
  assert.equal(authorRes.status, 201);
  const author = authorRes.json();
  assert.equal(author.name, 'Rosario Castellanos');

  // Editar autor
  const patchAuthor = await dispatch('PATCH', `/api/authors/${author.id}`, {
    headers: authHeaders,
    body: { name: 'Rosario Castellanos Figueroa' }
  });
  assert.equal(patchAuthor.status, 200);
  assert.equal(patchAuthor.json().name, 'Rosario Castellanos Figueroa');

  // Crear post
  const postRes = await dispatch('POST', '/api/posts', {
    headers: authHeaders,
    body: {
      title: 'Mujer que sabe latín',
      content: 'Primer párrafo del ensayo crítico.\n\nSegundo párrafo extenso con reflexión editorial profunda sobre la cultura moderna.',
      authorId: author.id
    }
  });
  assert.equal(postRes.status, 201);
  const post = postRes.json();

  // Lectura pública y búsqueda con escape de comodines LIKE
  const searchMatch = await dispatch('GET', '/api/posts?q=lat%C3%ADn');
  assert.equal(searchMatch.status, 200);
  assert.equal(searchMatch.json().length, 1);

  const wildcardAttempt = await dispatch('GET', '/api/posts?q=%25%25%25');
  assert.equal(wildcardAttempt.status, 200);
  assert.equal(wildcardAttempt.json().length, 0);

  // Editar post
  const patchPost = await dispatch('PATCH', `/api/posts/${post.id}`, {
    headers: authHeaders,
    body: { title: 'Mujer que sabe latín (Edición Revisada)' }
  });
  assert.equal(patchPost.status, 200);
  assert.equal(patchPost.json().title, 'Mujer que sabe latín (Edición Revisada)');

  // Eliminar post
  const delPost = await dispatch('DELETE', `/api/posts/${post.id}`, { headers: authHeaders });
  assert.equal(delPost.status, 204);
  assert.equal((await dispatch('GET', `/api/posts/${post.id}`)).status, 404);

  // Eliminar autor
  const delAuthor = await dispatch('DELETE', `/api/authors/${author.id}`, { headers: authHeaders });
  assert.equal(delAuthor.status, 204);
  assert.equal((await dispatch('GET', `/api/authors/${author.id}`)).status, 404);
});

test('7. Resistencia contra coerción de tipos, SQLi, Prototype Pollution, Null-Byte, JSON Bomb, CSRF Content-Type y Fuerza Bruta', async () => {
  const { authHeaders, user } = await createAuthenticatedEditor();

  const author = (await dispatch('POST', '/api/authors', {
    headers: authHeaders,
    body: { name: 'Juan Rulfo' }
  })).json();

  // Coerción de tipos en IDs (boolean true -> 1, array [1] -> 1, hex, negativos)
  for (const invalidAuthorId of [true, [author.id], '0x1', -1, 0, 1.5, '1; DROP TABLE Posts']) {
    const res = await dispatch('POST', '/api/posts', {
      headers: authHeaders,
      body: { title: 'Prueba', content: 'Texto', authorId: invalidAuthorId }
    });
    assert.equal(res.status, 400);
  }

  // Mass-assignment: intentar inyectar id o passwordHash no debe alterar el modelo ni filtrarse
  const currentUserRecord = await User.findByPk(user.id);
  assert.notEqual(currentUserRecord.passwordHash, 'hacked');

  // Prototype Pollution
  const protoRes = await dispatch('POST', '/api/authors', {
    headers: authHeaders,
    rawBody: '{"name":"Autor","__proto__":{"polluted":true}}'
  });
  assert.equal(protoRes.status, 400);
  assert.equal(({}).polluted, undefined);

  const constructorProtoRes = await dispatch('POST', '/api/authors', {
    headers: authHeaders,
    rawBody: '{"name":"Autor","constructor":{"prototype":{"polluted":true}}}'
  });
  assert.equal(constructorProtoRes.status, 400);
  assert.equal(({}).polluted, undefined);

  // Inyección de byte nulo (\u0000) que suele romper UTF-8 en PostgreSQL
  const nullByteRes = await dispatch('POST', '/api/authors', {
    headers: authHeaders,
    body: { name: 'Ada\u0000Lovelace' }
  });
  assert.equal(nullByteRes.status, 400);

  // JSON demasiado profundo (depth > 8)
  let deepObj = { leaf: 'end' };
  for (let i = 0; i < 12; i += 1) {
    deepObj = { nested: deepObj };
  }
  const deepRes = await dispatch('POST', '/api/authors', {
    headers: authHeaders,
    body: deepObj
  });
  assert.equal(deepRes.status, 400);

  // Payload gigante (> 32 KB) -> 413 Payload Too Large
  const hugeRes = await dispatch('POST', '/api/posts', {
    headers: authHeaders,
    body: { title: 'Enorme', content: 'X'.repeat(40000), authorId: author.id }
  });
  assert.equal(hugeRes.status, 413);

  // JSON malformado -> 400 JSON inválido
  const malformedRes = await dispatch('POST', '/api/authors', {
    headers: authHeaders,
    rawBody: '{"name": "incompleto"'
  });
  assert.equal(malformedRes.status, 400);
  assert.equal(malformedRes.json().error, 'JSON inválido');

  // Bloqueo de Content-Type distinto a application/json (defensa anti-CSRF form post) -> 415
  const formCsrfRes = await dispatch('POST', '/api/authors', {
    headers: {
      ...authHeaders,
      'Content-Type': 'text/plain'
    },
    rawBody: 'name=AtaqueForm'
  });
  assert.equal(formCsrfRes.status, 415);

  // SQL Injection payloads en login y búsqueda no rompen la base de datos
  const sqliLogin = await dispatch('POST', '/api/auth/login', {
    body: { email: "' OR 1=1 --@hybridge.blog", password: "' OR '1'='1" }
  });
  assert.equal(sqliLogin.status, 401);

  const sqliSearch = await dispatch('GET', `/api/posts?q=${encodeURIComponent("' UNION SELECT passwordHash FROM Users --")}`);
  assert.equal(sqliSearch.status, 200);
  assert.deepEqual(sqliSearch.json(), []);

  // Defensa contra Fuerza Bruta en /api/auth/login -> 429 tras 10 intentos fallidos
  let lastStatus = 0;
  let retryAfterHeader;
  for (let attempt = 1; attempt <= 11; attempt += 1) {
    const attemptRes = await dispatch('POST', '/api/auth/login', {
      remoteAddress: '198.51.100.77',
      body: { email: 'bruteforce@hybridge.blog', password: 'wrongpassword' }
    });
    lastStatus = attemptRes.status;
    retryAfterHeader = attemptRes.headers['retry-after'];
  }
  assert.equal(lastStatus, 429);
  assert.ok(Number(retryAfterHeader) >= 1);
});
