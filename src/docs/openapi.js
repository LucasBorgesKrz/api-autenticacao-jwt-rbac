/**
 * Especificação OpenAPI 3.0 da API — servida em /api-docs (Swagger UI) e /api-docs.json.
 * É o "contrato" da API: endpoints, parâmetros de entrada, schemas de resposta e
 * a autenticação Bearer JWT (botão "Authorize" no Swagger UI).
 */

const erro = (status, codigo, mensagem, detalhes = []) => ({
  status,
  error: codigo,
  message: mensagem,
  details: detalhes,
  timestamp: '2026-11-23T10:00:00.000Z',
});

const respostaErro = (descricao, exemplo) => ({
  description: descricao,
  content: { 'application/json': { schema: { $ref: '#/components/schemas/Erro' }, example: exemplo } },
});

export const openapi = {
  openapi: '3.0.3',
  info: {
    title: 'API de Autenticação (JWT + RBAC)',
    version: '1.0.0',
    description: [
      'API com registro de usuários (senha com **hash bcrypt**), login com **JWT** e controle de acesso por perfil (**RBAC**).',
      '',
      '### Como testar rota protegida aqui no Swagger',
      '1. Faça `POST /login` (clique em **Try it out**) e copie o valor de `token` da resposta.',
      '2. Clique no botão **Authorize** (cadeado), cole **apenas o token** (sem escrever "Bearer") e confirme.',
      '3. Execute `GET /perfil`, `GET /usuarios` ou `DELETE /usuarios/{id}`.',
      '',
      '**Conta admin de demonstração** (criada ao iniciar a API em desenvolvimento): `admin@exemplo.com` / `Admin@12345`.',
      'O registro público (`POST /register`) só cria contas com perfil `comum`.',
      '',
      '### Códigos de erro',
      '`401` = não autenticado (token ausente, inválido ou expirado). `403` = autenticado, mas sem permissão (perfil insuficiente).',
    ].join('\n'),
  },
  servers: [{ url: '/', description: 'Servidor atual' }],
  tags: [
    { name: 'Autenticação', description: 'Registro, login e dados do usuário logado' },
    { name: 'Administração', description: 'Rotas restritas ao perfil **admin** (RBAC)' },
    { name: 'Sistema', description: 'Saúde da API' },
  ],
  paths: {
    '/register': {
      post: {
        tags: ['Autenticação'],
        summary: 'Registra um novo usuário (rota pública)',
        description:
          'Cria um usuário com perfil `comum`. A senha é guardada somente como hash bcrypt e **nunca** é retornada. ' +
          'Política de senha: 8 a 72 caracteres, com pelo menos uma letra e um número.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/RegisterRequest' },
              example: { nome: 'Maria Silva', email: 'maria@exemplo.com', senha: 'Senha123' },
            },
          },
        },
        responses: {
          201: {
            description: 'Usuário criado',
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Usuario' },
                example: {
                  id: '3f1c2b7e-8a4d-4c1e-9b0a-5d6e7f8a9b0c',
                  nome: 'Maria Silva',
                  email: 'maria@exemplo.com',
                  perfil: 'comum',
                  criadoEm: '2026-11-23T10:00:00.000Z',
                },
              },
            },
          },
          400: respostaErro(
            'Dados inválidos (e-mail, senha fraca, nome ausente, perfil diferente de comum)',
            erro(400, 'VALIDATION_ERROR', 'Os dados fornecidos são inválidos.', [
              { field: 'email', message: 'O formato do e-mail está incorreto.' },
              { field: 'senha', message: 'A senha deve ter pelo menos 8 caracteres.' },
            ]),
          ),
          409: respostaErro(
            'E-mail já cadastrado',
            erro(409, 'USER_ALREADY_EXISTS', 'Já existe um usuário cadastrado com este e-mail.', [
              { field: 'email', message: "O e-mail 'maria@exemplo.com' já está em uso." },
            ]),
          ),
        },
      },
    },

    '/login': {
      post: {
        tags: ['Autenticação'],
        summary: 'Autentica e devolve um token JWT (rota pública)',
        description:
          'Compara a senha enviada com o hash salvo. Em caso de sucesso devolve um JWT (HS256) cujo payload contém ' +
          '`id` e `perfil` do usuário, além de `iat` e `exp`. Envie o token nas rotas privadas no cabeçalho ' +
          '`Authorization: Bearer <token>`.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/LoginRequest' },
              example: { email: 'admin@exemplo.com', senha: 'Admin@12345' },
            },
          },
        },
        responses: {
          200: {
            description: 'Login realizado',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/LoginResponse' } } },
          },
          400: respostaErro(
            'Dados inválidos',
            erro(400, 'VALIDATION_ERROR', 'Os dados fornecidos são inválidos.', [
              { field: 'senha', message: 'Campo obrigatório.' },
            ]),
          ),
          401: respostaErro(
            'Credenciais incorretas (a mensagem é a mesma para e-mail inexistente e senha errada)',
            erro(401, 'INVALID_CREDENTIALS', 'E-mail ou senha incorretos.'),
          ),
        },
      },
    },

    '/perfil': {
      get: {
        tags: ['Autenticação'],
        summary: 'Dados do usuário logado (rota privada)',
        description: 'Qualquer usuário autenticado (`comum` ou `admin`) pode acessar.',
        security: [{ bearerAuth: [] }],
        responses: {
          200: { description: 'Usuário logado', content: { 'application/json': { schema: { $ref: '#/components/schemas/Usuario' } } } },
          401: { $ref: '#/components/responses/NaoAutenticado' },
        },
      },
    },

    '/usuarios': {
      get: {
        tags: ['Administração'],
        summary: 'Lista todos os usuários (somente admin)',
        security: [{ bearerAuth: [] }],
        responses: {
          200: {
            description: 'Lista de usuários (sem senha)',
            content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Usuario' } } } },
          },
          401: { $ref: '#/components/responses/NaoAutenticado' },
          403: { $ref: '#/components/responses/SemPermissao' },
        },
      },
    },

    '/usuarios/{id}': {
      delete: {
        tags: ['Administração'],
        summary: 'Exclui um usuário (somente admin)',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'id',
            in: 'path',
            required: true,
            description: 'UUID do usuário a excluir (veja `GET /usuarios`)',
            schema: { type: 'string', format: 'uuid' },
          },
        ],
        responses: {
          204: { description: 'Usuário excluído (sem corpo)' },
          400: respostaErro(
            'id não é um UUID válido',
            erro(400, 'VALIDATION_ERROR', 'Os dados fornecidos são inválidos.', [{ field: 'id', message: 'O id deve ser um UUID válido.' }]),
          ),
          401: { $ref: '#/components/responses/NaoAutenticado' },
          403: { $ref: '#/components/responses/SemPermissao' },
          404: respostaErro(
            'Usuário não encontrado',
            erro(404, 'USER_NOT_FOUND', "Usuário com id '3f1c2b7e-8a4d-4c1e-9b0a-5d6e7f8a9b0c' não foi encontrado."),
          ),
          422: respostaErro(
            'O admin tentou excluir a própria conta',
            erro(422, 'CANNOT_DELETE_SELF', 'Você não pode excluir a sua própria conta.'),
          ),
        },
      },
    },

    '/health': {
      get: {
        tags: ['Sistema'],
        summary: 'Verifica se a API está no ar',
        responses: {
          200: {
            description: 'OK',
            content: { 'application/json': { schema: { type: 'object', properties: { status: { type: 'string', example: 'ok' } } } } },
          },
        },
      },
    },
  },

  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Cole o token retornado por `POST /login` (sem o prefixo "Bearer").',
      },
    },
    responses: {
      NaoAutenticado: respostaErro(
        'Não autenticado: token ausente, inválido ou expirado',
        erro(401, 'UNAUTHORIZED', 'Autenticação necessária. Envie o cabeçalho "Authorization: Bearer <token>".'),
      ),
      SemPermissao: respostaErro(
        'Autenticado, mas sem permissão (perfil não é admin)',
        erro(403, 'FORBIDDEN', 'Você não tem permissão para acessar este recurso.'),
      ),
    },
    schemas: {
      RegisterRequest: {
        type: 'object',
        required: ['nome', 'email', 'senha'],
        properties: {
          nome: { type: 'string', minLength: 2, maxLength: 100, example: 'Maria Silva' },
          email: { type: 'string', format: 'email', example: 'maria@exemplo.com' },
          senha: { type: 'string', format: 'password', minLength: 8, maxLength: 72, example: 'Senha123', description: 'Pelo menos uma letra e um número.' },
          perfil: { type: 'string', enum: ['comum'], description: "Opcional. Só aceita 'comum'; contas admin não são criadas por esta rota." },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'senha'],
        properties: {
          email: { type: 'string', format: 'email', example: 'admin@exemplo.com' },
          senha: { type: 'string', format: 'password', example: 'Admin@12345' },
        },
      },
      Usuario: {
        type: 'object',
        description: 'Usuário. O campo de senha (ou seu hash) nunca é retornado.',
        properties: {
          id: { type: 'string', format: 'uuid' },
          nome: { type: 'string' },
          email: { type: 'string', format: 'email' },
          perfil: { type: 'string', enum: ['comum', 'admin'] },
          criadoEm: { type: 'string', format: 'date-time' },
        },
      },
      LoginResponse: {
        type: 'object',
        properties: {
          token: { type: 'string', description: 'JWT assinado (HS256). Payload: { id, perfil, iat, exp }.', example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...' },
          tokenType: { type: 'string', example: 'Bearer' },
          expiresIn: { type: 'integer', description: 'Validade do token, em segundos.', example: 3600 },
          usuario: { $ref: '#/components/schemas/Usuario' },
        },
      },
      Erro: {
        type: 'object',
        description: 'Formato padrão de TODA resposta de erro da API.',
        properties: {
          status: { type: 'integer', example: 401 },
          error: { type: 'string', example: 'UNAUTHORIZED', description: 'Código estável para o frontend tratar o erro.' },
          message: { type: 'string' },
          details: {
            type: 'array',
            items: { type: 'object', properties: { field: { type: 'string' }, message: { type: 'string' } } },
          },
          timestamp: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
};
