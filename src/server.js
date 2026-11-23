import dotenv from 'dotenv';
import { loadConfig } from './config/env.js';
import { createApp } from './app.js';
import { UsuarioRepository } from './repositories/usuario.repository.js';
import { seedAdmin } from './services/seedAdmin.js';
import { logger } from './utils/logger.js';

dotenv.config({ quiet: true }); // carrega o arquivo .env (JWT_SECRET etc.)

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(`Configuração inválida: ${err.message}`);
  process.exit(1);
}

process.on('unhandledRejection', (reason) => {
  logger.error('unhandledRejection', reason instanceof Error ? reason : new Error(String(reason)));
});

const repository = new UsuarioRepository();
const admin = await seedAdmin({ repository, admin: config.admin, bcryptRounds: config.bcryptRounds });

createApp({ config, repository }).listen(config.port, () => {
  console.log(`API rodando em http://localhost:${config.port}`);
  console.log(`Documentação Swagger: http://localhost:${config.port}/api-docs`);
  if (admin) console.log(`Conta admin criada: ${admin.email}`);
});
