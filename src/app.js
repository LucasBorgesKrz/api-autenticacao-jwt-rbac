import express from 'express';
import swaggerUi from 'swagger-ui-express';
import { UsuarioRepository } from './repositories/usuario.repository.js';
import { criarTokenService } from './services/token.service.js';
import { AuthService } from './services/auth.service.js';
import { UsuarioService } from './services/usuario.service.js';
import { criarAuthenticate } from './middlewares/authenticate.js';
import { criarAuthRouter } from './routes/auth.routes.js';
import { criarUsuariosRouter } from './routes/usuarios.routes.js';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler.js';
import { openapi } from './docs/openapi.js';

/**
 * Monta a aplicação Express (separada do `listen` para poder ser testada).
 * @param {{ config: { jwtSecret: string, jwtExpiresIn: string, bcryptRounds: number },
 *           repository?: UsuarioRepository }} deps
 */
export const createApp = ({ config, repository = new UsuarioRepository() }) => {
  const app = express();

  const tokenService = criarTokenService({ secret: config.jwtSecret, expiresIn: config.jwtExpiresIn });
  const authService = new AuthService({ repository, tokenService, bcryptRounds: config.bcryptRounds });
  const usuarioService = new UsuarioService(repository);
  const authenticate = criarAuthenticate({ tokenService, repository });

  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));

  // Documentação Swagger UI (com botão "Authorize" para o Bearer token) + spec em JSON.
  app.get('/api-docs.json', (_req, res) => res.json(openapi));
  app.use(
    '/api-docs',
    swaggerUi.serve,
    swaggerUi.setup(openapi, {
      customSiteTitle: 'API de Autenticação – Documentação',
      swaggerOptions: { persistAuthorization: true }, // mantém o token ao recarregar a página
    }),
  );

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));

  app.use(criarAuthRouter({ authService, authenticate })); // /register, /login, /perfil
  app.use('/usuarios', criarUsuariosRouter({ usuarioService, authenticate })); // somente admin

  // A ORDEM IMPORTA: 404 depois de todas as rotas, handler de erros por último.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
};
