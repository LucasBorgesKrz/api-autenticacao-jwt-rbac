/**
 * Lê e valida a configuração a partir das variáveis de ambiente.
 * A API se recusa a subir sem um JWT_SECRET forte: um segredo fraco ou o valor
 * de exemplo permitiria a qualquer pessoa forjar tokens (inclusive de admin).
 */
export const loadConfig = (env = process.env) => {
  const jwtSecret = env.JWT_SECRET;

  if (!jwtSecret || jwtSecret.length < 32 || jwtSecret.startsWith('troque-')) {
    throw new Error(
      'JWT_SECRET ausente, curto (mínimo 32 caracteres) ou ainda com o valor de exemplo. ' +
        'Rode `npm run setup` ou defina um segredo aleatório no arquivo .env.',
    );
  }

  const bcryptRounds = Number(env.BCRYPT_ROUNDS) || 10;
  if (bcryptRounds < 4 || bcryptRounds > 15) {
    throw new Error('BCRYPT_ROUNDS deve estar entre 4 e 15.');
  }

  return {
    port: Number(env.PORT) || 3000,
    jwtSecret,
    jwtExpiresIn: env.JWT_EXPIRES_IN || '1h',
    bcryptRounds,
    admin:
      env.ADMIN_EMAIL && env.ADMIN_PASSWORD
        ? { nome: env.ADMIN_NOME || 'Administrador', email: env.ADMIN_EMAIL, senha: env.ADMIN_PASSWORD }
        : null,
  };
};
