// Cria o arquivo .env a partir do .env.example, com um JWT_SECRET aleatório,
// SE ele ainda não existir. Roda automaticamente antes de `npm start` / `npm run dev`.
// Não faz nada em produção (lá as variáveis vêm do ambiente, não de arquivo).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

if (process.env.NODE_ENV === 'production') process.exit(0);

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(raiz, '.env');

if (!existsSync(destino)) {
  const modelo = readFileSync(join(raiz, '.env.example'), 'utf8');
  const segredo = randomBytes(48).toString('hex');
  writeFileSync(destino, modelo.replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${segredo}`));
  console.log('Arquivo .env criado com um JWT_SECRET aleatório (ele não vai para o GitHub).');
}
