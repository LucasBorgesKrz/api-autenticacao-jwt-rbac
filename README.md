# API com Autenticação JWT, Senhas com Hash, RBAC e Swagger

API REST em **Node.js + Express 5** com:

- **Registro** de usuários com senha protegida por **hash bcrypt** (`POST /register`);
- **Login** que gera um **token JWT** com `id` e `perfil` (`POST /login`);
- **Middleware de autenticação** que protege rotas privadas (`GET /perfil`);
- **RBAC**: middleware de autorização que bloqueia rotas administrativas com **403 Forbidden** (`DELETE /usuarios/:id`);
- **Documentação Swagger/OpenAPI** em `/api-docs`, com botão **Authorize** para testar rotas protegidas com o Bearer token.

## Como rodar

Requer Node.js 20+ (os testes pedem Node.js 22.19+).

```bash
npm install
npm start          # cria o .env sozinho (com JWT_SECRET aleatório) e sobe a API
npm test           # 37 testes automatizados
```

- API: http://localhost:3000
- **Swagger UI: http://localhost:3000/api-docs** (spec em JSON: `/api-docs.json`)

O `npm start` gera o arquivo `.env` a partir do `.env.example` com um `JWT_SECRET` aleatório, caso ele ainda não exista. O `.env` está no `.gitignore` e **nunca vai para o GitHub**. A API se recusa a iniciar se o `JWT_SECRET` estiver ausente, tiver menos de 32 caracteres ou for o valor de exemplo.

### Variáveis de ambiente (`.env`)

| Variável         | Descrição                                                        | Padrão |
| ---------------- | ---------------------------------------------------------------- | ------ |
| `JWT_SECRET`     | Segredo que assina os tokens (mín. 32 caracteres, aleatório)     | gerado pelo `npm start` |
| `JWT_EXPIRES_IN` | Validade do token                                                | `1h`   |
| `BCRYPT_ROUNDS`  | Custo do bcrypt                                                  | `10`   |
| `PORT`           | Porta da API                                                     | `3000` |
| `ADMIN_*`        | Nome, e-mail e senha da conta admin criada ao iniciar (**só para desenvolvimento/demo**) | `admin@exemplo.com` / `Admin@12345` |

> Conta admin de demonstração: **`admin@exemplo.com`** / **`Admin@12345`**. Em produção, troque por valores próprios e fortes.

## Como testar no Swagger (sem Postman)

1. Abra http://localhost:3000/api-docs.
2. Em `POST /login`, clique em **Try it out → Execute** (o exemplo já vem com o admin) e copie o valor de `token`.
3. Clique no botão **Authorize** (cadeado), cole **só o token** (sem escrever "Bearer") e confirme.
4. Execute `GET /perfil`, `GET /usuarios` ou `DELETE /usuarios/{id}`. O Swagger envia o cabeçalho `Authorization: Bearer <token>` sozinho.

Também há exemplos prontos em [`api.http`](api.http) (VS Code REST Client / Insomnia / Postman).

## Rotas

| Método | Rota             | Acesso                | Descrição                                    | Respostas             |
| ------ | ---------------- | --------------------- | -------------------------------------------- | --------------------- |
| POST   | `/register`      | pública               | Cria usuário (sempre perfil `comum`)         | 201, 400, 409         |
| POST   | `/login`         | pública               | Valida credenciais e devolve o JWT           | 200, 400, 401         |
| GET    | `/perfil`        | autenticado           | Dados do usuário logado                      | 200, 401              |
| GET    | `/usuarios`      | **admin**             | Lista usuários                               | 200, 401, 403         |
| DELETE | `/usuarios/:id`  | **admin**             | Exclui um usuário                            | 204, 400, 401, 403, 404, 422 |
| GET    | `/health`        | pública               | Verifica se a API está no ar                 | 200                   |
| GET    | `/api-docs`      | pública               | Swagger UI                                   | 200                   |

### Modelo de usuário (tabela `Usuarios`)

| Campo       | Tipo                | Observação                                           |
| ----------- | ------------------- | ---------------------------------------------------- |
| `id`        | UUID                | chave primária                                       |
| `nome`      | texto               | 2 a 100 caracteres                                   |
| `email`     | texto, **único**    | sempre salvo em minúsculas                           |
| `senhaHash` | texto               | hash bcrypt; **a senha em si nunca é guardada**      |
| `perfil`    | `comum` \| `admin`  |                                                      |
| `criadoEm`  | data ISO            |                                                      |

Os dados ficam em memória (repositório em `src/repositories/usuario.repository.js`) e reiniciam com o servidor. Para usar um banco real, só essa classe precisa ser trocada.

### Exemplo: login e uso do token

```http
POST /login
{ "email": "admin@exemplo.com", "senha": "Admin@12345" }
```

```json
{
  "token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "tokenType": "Bearer",
  "expiresIn": 3600,
  "usuario": { "id": "…", "nome": "Administrador", "email": "admin@exemplo.com", "perfil": "admin", "criadoEm": "…" }
}
```

O payload do token (decodificável em jwt.io) contém:

```json
{ "id": "9050475f-f9c5-4667-8ed7-54236d3faf40", "perfil": "admin", "iat": 1795403301, "exp": 1795406901 }
```

Nas rotas privadas, envie `Authorization: Bearer <token>`. Erros seguem o padrão `status / error / message / details / timestamp` da atividade anterior.

## Como a segurança foi implementada

| Tema | Decisão |
| ---- | ------- |
| **Senha** | Hash **bcrypt** com *salt* aleatório (a mesma senha gera hashes diferentes). Política: 8 a 72 bytes, com letra e número. O limite de 72 existe porque o bcrypt ignora o que passa disso. |
| **Nunca retornar a senha** | Toda saída de usuário passa por `usuarioPublico()` (`src/utils/usuarioPublico.js`), uma lista de campos **permitidos**. Senha e hash nunca saem pela API, e há testes que conferem isso. |
| **Segredo do JWT** | Vem do `.env` (fora do Git). Segredo fraco ou de exemplo impede a API de iniciar. |
| **Algoritmo do JWT** | Fixado em `HS256` na verificação, então um token `alg: none` (sem assinatura) é rejeitado. |
| **401 x 403** | **401** = não sei quem você é (token ausente, inválido, expirado, ou usuário excluído). **403** = sei quem você é, mas seu perfil não permite. |
| **Perfil vem do banco** | A autorização usa o perfil atual do usuário no banco, não o escrito no token. Um token com `"perfil": "admin"` de quem é `comum` continua dando 403. |
| **Sem escalada de privilégio** | `POST /register` só cria contas `comum`; pedir `perfil: "admin"` retorna 400. O único admin vem do seed (`ADMIN_*`). |
| **Login sem vazar informação** | No login, e-mail inexistente e senha errada dão a **mesma** resposta 401 e levam tempo parecido (hash de mentira). O cadastro responde 409 para e-mail já usado. |
| **E-mail único** | Garantido de forma atômica no repositório (equivale a `UNIQUE`): 5 cadastros simultâneos geram 1 usuário e 4 respostas 409. |
| **Erros 500** | Mensagem genérica ao cliente; o detalhe só vai para o log do servidor. |

### Ordem dos middlewares nas rotas administrativas

`authenticate` (401) → `authorize('admin')` (403) → validação do `id` (400) → ação. Quem não tem permissão recebe 403 antes de qualquer outra informação.

### Limitações e próximos passos (honestidade técnica)

- **HTTPS é obrigatório em produção:** sem ele, o token pode ser interceptado na rede (*Man-in-the-Middle*). Em `localhost`, HTTP é aceitável.
- **JWT não pode ser revogado** antes de expirar. Por isso a validade é curta (1h) e o usuário excluído é rejeitado pela checagem no banco. Em produção, o usual é *access token* curto + *refresh token*.
- **Sem limite de tentativas de login:** em produção, adicionar *rate limiting* (ex.: `express-rate-limit`) contra força bruta.
- **Dados em memória:** reiniciam com o servidor.

## Arquitetura

```
src/
├── app.js                          # monta o Express (Swagger, rotas, 404, handler de erros)
├── server.js                       # carrega o .env, cria o admin inicial e sobe o servidor
├── config/env.js                   # valida as variáveis de ambiente (JWT_SECRET forte)
├── routes/
│   ├── auth.routes.js              # /register, /login, /perfil
│   └── usuarios.routes.js          # /usuarios (somente admin)
├── middlewares/
│   ├── authenticate.js             # verifica o JWT -> 401
│   ├── authorize.js                # RBAC por perfil -> 403
│   ├── validate.js                 # validação com Zod
│   └── errorHandler.js             # Global Exception Handler + 404
├── services/
│   ├── auth.service.js             # registro (hash) e login (compare + JWT)
│   ├── token.service.js            # gerar/verificar JWT
│   ├── usuario.service.js          # listar/excluir
│   └── seedAdmin.js                # cria o admin inicial
├── repositories/usuario.repository.js
├── schemas/auth.schema.js          # regras de validação (e-mail, senha forte...)
├── docs/openapi.js                 # especificação OpenAPI/Swagger
├── errors/AppError.js              # exceções customizadas
└── utils/                          # logger e usuarioPublico
scripts/setup-env.js                # gera o .env com JWT_SECRET aleatório
test/api.test.js                    # 37 testes (inclui ataques: token forjado, alg none, expirado...)
```

## Reflexão (Parte 4)

### Por que armazenar senhas em texto plano (ou com criptografia reversível) é uma das maiores falhas de segurança?

Porque **o banco de dados vaza**: por SQL Injection, backup esquecido, funcionário mal-intencionado, servidor invadido. Se as senhas estão em texto plano, o atacante já tem **todas as senhas, prontas para uso**. E como as pessoas **reutilizam a mesma senha** em vários serviços (e-mail, banco, redes sociais), o estrago passa muito além do nosso sistema.

A criptografia reversível é quase tão ruim: quem consegue decifrar uma senha também consegue decifrar todas, porque a chave fica no mesmo servidor ou no mesmo código que foi invadido. Além disso, a própria empresa não precisa conhecer a senha do usuário; ela só precisa **conferir** se a senha digitada está certa.

Por isso usamos **hash de mão única** (bcrypt):

- **Irreversível:** não existe função que transforme o hash de volta na senha. Se o banco vazar, o atacante tem apenas os hashes.
- **Salt aleatório por usuário:** duas pessoas com a mesma senha têm hashes diferentes, o que inutiliza as *rainbow tables* (tabelas de hashes pré-calculados) e impede descobrir quem repete senha.
- **Propositalmente lento (custo configurável):** cada tentativa de adivinhar uma senha custa tempo, o que torna a força bruta em massa muito cara. Hashes rápidos como MD5 e SHA-1 não servem para senhas.
- **Conferência sem revelar a senha:** no login, a API faz o hash da senha enviada e compara com o hash salvo (`bcrypt.compare`).

Mesmo assim, o hash não é desculpa para relaxar: por isso a API **nunca retorna o campo de senha**, nem o hash, em nenhuma resposta.

### Por que a documentação Swagger/OpenAPI não é só uma "formalidade"?

- **É o contrato da API.** Endpoints, parâmetros, formatos de entrada e saída e códigos de erro ficam definidos em um único lugar. Frontend, mobile e outros times integram com base no contrato, sem adivinhar nem pedir explicação por mensagem. Isso evita erros de integração.
- **Permite testar rápido, inclusive a autenticação.** Com o esquema `Bearer JWT` configurado, qualquer pessoa (o professor, um colega novo, o QA) faz login, clica em **Authorize** e testa as rotas protegidas na própria página, sem montar requisições à mão no Postman.
- **Ajuda na segurança.** O contrato deixa explícito **quais rotas exigem login, quais exigem perfil admin e quais são públicas**. Rotas esquecidas sem proteção ficam visíveis na revisão, e o schema de resposta documenta que o campo de senha **não** é retornado. Também serve de base para ferramentas de teste e para auditorias.
- **Agiliza o time e reduz retrabalho.** Quem entra no projeto entende a API em minutos; a spec pode gerar clientes e testes automaticamente; e como a documentação é gerada a partir de um arquivo versionado junto com o código, ela muda no mesmo commit que a API e não fica desatualizada.
- **É tratar o software como produto.** Uma API sem documentação só é utilizável por quem a escreveu; com ela, qualquer pessoa autorizada consegue usá-la e mantê-la.
