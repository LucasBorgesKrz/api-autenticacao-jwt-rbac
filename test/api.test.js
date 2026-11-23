import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import SwaggerParser from '@apidevtools/swagger-parser';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config/env.js';
import { openapi } from '../src/docs/openapi.js';
import { UsuarioRepository } from '../src/repositories/usuario.repository.js';
import { seedAdmin } from '../src/services/seedAdmin.js';

const SEGREDO = 'segredo-de-teste-com-mais-de-32-caracteres-aleatorios';
const config = { jwtSecret: SEGREDO, jwtExpiresIn: '1h', bcryptRounds: 4 }; // rounds baixo = testes rápidos

const maria = { nome: 'Maria Silva', email: 'maria@exemplo.com', senha: 'Senha123' };
const admin = { nome: 'Admin', email: 'admin@exemplo.com', senha: 'Admin@12345' };

let server;
let base;
let repository;

const iniciar = async () => {
  repository = new UsuarioRepository();
  await seedAdmin({ repository, admin, bcryptRounds: 4 });
  server = createApp({ config, repository }).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
};

const chamar = async (metodo, caminho, { body, token, cabecalhos } = {}) => {
  const res = await fetch(base + caminho, {
    method: metodo,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...cabecalhos,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const texto = await res.text();
  let json = null;
  try { json = JSON.parse(texto); } catch { /* resposta sem JSON (204, HTML) */ }
  return { status: res.status, body: json, texto, headers: res.headers };
};

const registrar = (dados = maria) => chamar('POST', '/register', { body: dados });
const login = async (dados) => (await chamar('POST', '/login', { body: { email: dados.email, senha: dados.senha } })).body;
const tokenDe = async (dados) => (await login(dados)).token;

const assertErro = (res, status, error) => {
  assert.equal(res.status, status);
  assert.deepEqual(Object.keys(res.body).sort(), ['details', 'error', 'message', 'status', 'timestamp']);
  assert.equal(res.body.status, status);
  assert.equal(res.body.error, error);
};

const base64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

beforeEach(iniciar);
afterEach(() => new Promise((r) => server.close(r)));

describe('Parte 1 – POST /register e hash de senha', () => {
  it('cria usuário (201) com perfil comum e NÃO retorna senha nem hash', async () => {
    const res = await registrar();
    assert.equal(res.status, 201);
    assert.deepEqual(Object.keys(res.body).sort(), ['criadoEm', 'email', 'id', 'nome', 'perfil']);
    assert.equal(res.body.perfil, 'comum');
    assert.doesNotMatch(res.texto, /senha|hash|\$2[aby]\$|Senha123/i);
  });

  it('salva a senha como hash bcrypt (nunca em texto plano) e o hash confere', async () => {
    await registrar();
    const salvo = repository.findByEmail('maria@exemplo.com');
    assert.notEqual(salvo.senhaHash, maria.senha);
    assert.match(salvo.senhaHash, /^\$2[aby]\$\d{2}\$.{53}$/); // formato bcrypt
    assert.equal(await bcrypt.compare(maria.senha, salvo.senhaHash), true);
    assert.equal(await bcrypt.compare('outra-senha1', salvo.senhaHash), false);
  });

  it('a mesma senha gera hashes diferentes (salt aleatório por usuário)', async () => {
    await registrar();
    await registrar({ ...maria, email: 'outra@exemplo.com' });
    assert.notEqual(
      repository.findByEmail('maria@exemplo.com').senhaHash,
      repository.findByEmail('outra@exemplo.com').senhaHash,
    );
  });

  it('e-mail é único (409), inclusive com maiúsculas/espaços diferentes', async () => {
    await registrar();
    const res = await registrar({ ...maria, email: '  MARIA@Exemplo.com ' });
    assertErro(res, 409, 'USER_ALREADY_EXISTS');
  });

  it('cadastros simultâneos com o mesmo e-mail: só um é criado', async () => {
    const resultados = await Promise.all(Array.from({ length: 5 }, () => registrar({ ...maria, email: 'corrida@exemplo.com' })));
    assert.equal(resultados.filter((r) => r.status === 201).length, 1);
    assert.equal(resultados.filter((r) => r.status === 409).length, 4);
  });

  it('valida entrada: e-mail inválido, senha fraca, nome ausente -> 400 com details', async () => {
    const res = await registrar({ email: 'nao-e-email', senha: 'curta' });
    assertErro(res, 400, 'VALIDATION_ERROR');
    const campos = res.body.details.map((d) => d.field);
    assert.ok(campos.includes('nome') && campos.includes('email') && campos.includes('senha'));
  });

  it('política de senha: exige letra e número; limita a 72 bytes', async () => {
    for (const senha of ['somenteletras', '1234567890', 'a1'.repeat(40)]) {
      const res = await registrar({ ...maria, senha });
      assertErro(res, 400, 'VALIDATION_ERROR');
    }
  });

  it('NÃO permite se cadastrar como admin (escalada de privilégio)', async () => {
    const res = await registrar({ ...maria, perfil: 'admin' });
    assertErro(res, 400, 'VALIDATION_ERROR');
    assert.equal(res.body.details[0].field, 'perfil');
    assert.equal(repository.findByEmail('maria@exemplo.com'), null);
  });

  it('ignora campos extras como id e senhaHash', async () => {
    const res = await registrar({ ...maria, id: 'forjado', senhaHash: 'x' });
    assert.equal(res.status, 201);
    assert.notEqual(res.body.id, 'forjado');
    assert.match(repository.findByEmail('maria@exemplo.com').senhaHash, /^\$2/);
  });
});

describe('Parte 2 – POST /login, JWT e GET /perfil', () => {
  it('login válido devolve JWT com id e perfil no payload e validade', async () => {
    const criado = (await registrar()).body;
    const res = await chamar('POST', '/login', { body: { email: maria.email, senha: maria.senha } });
    assert.equal(res.status, 200);
    assert.equal(res.body.tokenType, 'Bearer');
    assert.equal(res.body.expiresIn, 3600);
    assert.equal(res.body.usuario.email, maria.email);
    assert.doesNotMatch(res.texto, /senhaHash|\$2[aby]\$/);

    const payload = jwt.verify(res.body.token, SEGREDO, { algorithms: ['HS256'] });
    assert.equal(payload.id, criado.id);
    assert.equal(payload.perfil, 'comum');
    assert.equal(payload.exp - payload.iat, 3600);
    assert.equal(payload.senha, undefined); // o token não carrega senha
  });

  it('e-mail é normalizado no login (maiúsculas não importam)', async () => {
    await registrar();
    const res = await chamar('POST', '/login', { body: { email: 'MARIA@EXEMPLO.COM', senha: maria.senha } });
    assert.equal(res.status, 200);
  });

  it('senha errada e e-mail inexistente dão a MESMA resposta 401 (sem revelar quais e-mails existem)', async () => {
    await registrar();
    const senhaErrada = await chamar('POST', '/login', { body: { email: maria.email, senha: 'Errada123' } });
    const semUsuario = await chamar('POST', '/login', { body: { email: 'ninguem@exemplo.com', senha: 'Errada123' } });
    assertErro(senhaErrada, 401, 'INVALID_CREDENTIALS');
    assertErro(semUsuario, 401, 'INVALID_CREDENTIALS');
    assert.equal(senhaErrada.body.message, semUsuario.body.message);
    assert.equal(senhaErrada.headers.get('www-authenticate'), 'Bearer');
  });

  it('login com campos ausentes -> 400', async () => {
    assertErro(await chamar('POST', '/login', { body: { email: maria.email } }), 400, 'VALIDATION_ERROR');
  });

  it('GET /perfil com token válido -> 200 e sem dados sensíveis', async () => {
    await registrar();
    const res = await chamar('GET', '/perfil', { token: await tokenDe(maria) });
    assert.equal(res.status, 200);
    assert.equal(res.body.email, maria.email);
    assert.doesNotMatch(res.texto, /senha|hash/i);
  });

  it('GET /perfil sem token -> 401 UNAUTHORIZED', async () => {
    const res = await chamar('GET', '/perfil');
    assertErro(res, 401, 'UNAUTHORIZED');
    assert.equal(res.headers.get('www-authenticate'), 'Bearer');
  });

  it('cabeçalho Authorization mal formado -> 401', async () => {
    await registrar();
    const token = await tokenDe(maria);
    for (const valor of [token, `Basic ${token}`, 'Bearer', 'Bearer a b']) {
      const res = await chamar('GET', '/perfil', { cabecalhos: { Authorization: valor } });
      assertErro(res, 401, 'INVALID_TOKEN');
    }
  });

  it('token lixo ou com assinatura adulterada -> 401 INVALID_TOKEN', async () => {
    await registrar();
    const token = await tokenDe(maria);
    const adulterado = token.slice(0, -4) + (token.endsWith('AAAA') ? 'BBBB' : 'AAAA');
    for (const t of ['abc.def.ghi', 'lixo', adulterado]) {
      assertErro(await chamar('GET', '/perfil', { token: t }), 401, 'INVALID_TOKEN');
    }
  });

  it('token expirado -> 401 TOKEN_EXPIRED', async () => {
    const { body: u } = await registrar();
    const expirado = jwt.sign({ id: u.id, perfil: 'comum' }, SEGREDO, { algorithm: 'HS256', expiresIn: -10 });
    assertErro(await chamar('GET', '/perfil', { token: expirado }), 401, 'TOKEN_EXPIRED');
  });

  it('token assinado com OUTRO segredo (forjado) -> 401', async () => {
    const { body: u } = await registrar();
    const forjado = jwt.sign({ id: u.id, perfil: 'admin' }, 'segredo-do-atacante-segredo-do-atacante', { algorithm: 'HS256' });
    assertErro(await chamar('GET', '/perfil', { token: forjado }), 401, 'INVALID_TOKEN');
  });

  it('token com alg "none" (sem assinatura) -> 401', async () => {
    const { body: u } = await registrar();
    const semAssinatura = `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url({ id: u.id, perfil: 'admin' })}.`;
    assertErro(await chamar('GET', '/perfil', { token: semAssinatura }), 401, 'INVALID_TOKEN');
  });

  it('token de usuário que foi excluído deixa de funcionar', async () => {
    const { body: u } = await registrar();
    const tokenMaria = await tokenDe(maria);
    const tokenAdmin = await tokenDe(admin);
    assert.equal((await chamar('GET', '/perfil', { token: tokenMaria })).status, 200);
    await chamar('DELETE', `/usuarios/${u.id}`, { token: tokenAdmin });
    assertErro(await chamar('GET', '/perfil', { token: tokenMaria }), 401, 'INVALID_TOKEN');
  });
});

describe('Parte 3 – RBAC (403) e rotas administrativas', () => {
  it('DELETE /usuarios/:id sem token -> 401 (não é 403)', async () => {
    assertErro(await chamar('DELETE', '/usuarios/3f1c2b7e-8a4d-4c1e-9b0a-5d6e7f8a9b0c'), 401, 'UNAUTHORIZED');
  });

  it('usuário COMUM é bloqueado com 403 Forbidden e o usuário alvo NÃO é excluído', async () => {
    const { body: alvo } = await registrar();
    await registrar({ ...maria, nome: 'Comum Dois', email: 'comum2@exemplo.com' });
    const tokenComum = await tokenDe({ email: 'comum2@exemplo.com', senha: maria.senha });

    const res = await chamar('DELETE', `/usuarios/${alvo.id}`, { token: tokenComum });
    assertErro(res, 403, 'FORBIDDEN');
    assert.ok(repository.findById(alvo.id), 'o usuário não pode ter sido excluído');
  });

  it('GET /usuarios: comum -> 403; admin -> 200 sem senhas', async () => {
    await registrar();
    assertErro(await chamar('GET', '/usuarios', { token: await tokenDe(maria) }), 403, 'FORBIDDEN');

    const res = await chamar('GET', '/usuarios', { token: await tokenDe(admin) });
    assert.equal(res.status, 200);
    assert.equal(res.body.length, 2);
    assert.doesNotMatch(res.texto, /senha|hash|\$2[aby]\$/i);
  });

  it('ADMIN exclui usuário -> 204 e ele some da lista', async () => {
    const { body: alvo } = await registrar();
    const tokenAdmin = await tokenDe(admin);
    const res = await chamar('DELETE', `/usuarios/${alvo.id}`, { token: tokenAdmin });
    assert.equal(res.status, 204);
    assert.equal(repository.findById(alvo.id), null);
    const lista = await chamar('GET', '/usuarios', { token: tokenAdmin });
    assert.ok(!lista.body.some((u) => u.id === alvo.id));
  });

  it('admin: id inexistente -> 404; id inválido -> 400; excluir a si mesmo -> 422', async () => {
    const tokenAdmin = await tokenDe(admin);
    const adminId = repository.findByEmail(admin.email).id;
    assertErro(await chamar('DELETE', '/usuarios/3f1c2b7e-8a4d-4c1e-9b0a-5d6e7f8a9b0c', { token: tokenAdmin }), 404, 'USER_NOT_FOUND');
    assertErro(await chamar('DELETE', '/usuarios/abc', { token: tokenAdmin }), 400, 'VALIDATION_ERROR');
    assertErro(await chamar('DELETE', `/usuarios/${adminId}`, { token: tokenAdmin }), 422, 'CANNOT_DELETE_SELF');
    assert.ok(repository.findById(adminId));
  });

  it('perfil "admin" escrito no token NÃO basta: vale o perfil real do usuário (assinado com o segredo certo)', async () => {
    const { body: u } = await registrar();
    const tokenInflado = jwt.sign({ id: u.id, perfil: 'admin' }, SEGREDO, { algorithm: 'HS256', expiresIn: '1h' });
    assertErro(await chamar('GET', '/usuarios', { token: tokenInflado }), 403, 'FORBIDDEN');
  });

  it('o registro público nunca resulta em admin: o único admin é o criado pelo seed', async () => {
    await registrar();
    await registrar({ ...maria, email: 'b@exemplo.com', perfil: 'comum' });
    const admins = repository.findAll().filter((u) => u.perfil === 'admin');
    assert.equal(admins.length, 1);
    assert.equal(admins[0].email, admin.email);
  });
});

describe('Documentação Swagger/OpenAPI', () => {
  it('GET /api-docs serve a interface do Swagger UI', async () => {
    const res = await fetch(`${base}/api-docs/`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    assert.match(html, /swagger-ui/i);
  });

  it('GET /api-docs.json é uma especificação OpenAPI 3 válida', async () => {
    const res = await chamar('GET', '/api-docs.json');
    assert.equal(res.status, 200);
    assert.equal(res.body.openapi, '3.0.3');
    await SwaggerParser.validate(structuredClone(openapi)); // lança erro se a spec for inválida
  });

  it('documenta todos os endpoints e o esquema Bearer JWT', async () => {
    const { body: spec } = await chamar('GET', '/api-docs.json');
    assert.deepEqual(Object.keys(spec.paths).sort(), ['/health', '/login', '/perfil', '/register', '/usuarios', '/usuarios/{id}']);
    assert.deepEqual(spec.components.securitySchemes.bearerAuth, {
      type: 'http', scheme: 'bearer', bearerFormat: 'JWT',
      description: spec.components.securitySchemes.bearerAuth.description,
    });
    // rotas privadas declaram segurança; as públicas não
    assert.ok(spec.paths['/perfil'].get.security);
    assert.ok(spec.paths['/usuarios/{id}'].delete.security);
    assert.equal(spec.paths['/register'].post.security, undefined);
    assert.equal(spec.paths['/login'].post.security, undefined);
    // o schema de Usuario não expõe senha
    assert.equal(spec.components.schemas.Usuario.properties.senha, undefined);
  });
});

describe('Erros padronizados e robustez', () => {
  it('rota inexistente -> 404 e JSON inválido -> 400 no formato padrão', async () => {
    assertErro(await chamar('GET', '/nao-existe'), 404, 'ROUTE_NOT_FOUND');
    const res = await fetch(`${base}/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{ "email": ' });
    assertErro({ status: res.status, body: await res.json() }, 400, 'INVALID_JSON');
  });

  it('erro interno -> 500 genérico, sem vazar detalhes, e a API segue de pé', async () => {
    const log = mock.method(console, 'error', () => {});
    mock.method(repository, 'findByEmail', () => { throw new Error('ECONNREFUSED 10.0.0.5:5432 SELECT * FROM usuarios'); });
    const res = await chamar('POST', '/login', { body: { email: maria.email, senha: maria.senha } });
    assertErro(res, 500, 'INTERNAL_SERVER_ERROR');
    assert.doesNotMatch(res.texto, /ECONNREFUSED|SELECT|10\.0\./);
    assert.equal(log.mock.callCount(), 1);
    mock.restoreAll();
    assert.equal((await chamar('GET', '/health')).status, 200);
  });
});

describe('Configuração (JWT_SECRET)', () => {
  const ok = 'x'.repeat(48);
  it('aceita um segredo forte e aplica padrões', () => {
    const c = loadConfig({ JWT_SECRET: ok });
    assert.equal(c.jwtSecret, ok);
    assert.equal(c.jwtExpiresIn, '1h');
    assert.equal(c.bcryptRounds, 10);
    assert.equal(c.admin, null);
  });

  it('recusa segredo ausente, curto ou o valor de exemplo', () => {
    for (const JWT_SECRET of [undefined, '', 'curto', 'troque-este-valor-por-um-segredo-aleatorio']) {
      assert.throws(() => loadConfig({ JWT_SECRET }), /JWT_SECRET/);
    }
  });

  it('lê a conta admin das variáveis ADMIN_*', () => {
    const c = loadConfig({ JWT_SECRET: ok, ADMIN_EMAIL: 'a@b.com', ADMIN_PASSWORD: 'Senha123' });
    assert.deepEqual(c.admin, { nome: 'Administrador', email: 'a@b.com', senha: 'Senha123' });
  });
});

describe('seedAdmin', () => {
  it('cria o admin com senha em hash, que consegue fazer login; é idempotente', async () => {
    const adminRepo = repository.findByEmail(admin.email);
    assert.equal(adminRepo.perfil, 'admin');
    assert.match(adminRepo.senhaHash, /^\$2/);
    assert.equal(await seedAdmin({ repository, admin, bcryptRounds: 4 }), null); // já existe
    assert.equal((await login(admin)).usuario.perfil, 'admin');
  });
});
