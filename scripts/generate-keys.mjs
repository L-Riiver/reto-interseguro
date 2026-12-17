// Genera el par de claves RSA para los JWT y lo escribe en .env.
//
// Uso: node scripts/generate-keys.mjs
//
// Usa Node (que el proyecto ya necesita) en lugar de openssl para funcionar
// igual en Windows, macOS y Linux. Las claves van en una sola línea con "\n"
// literales: así caben en .env y en el panel de Render; ambos servicios los
// convierten en saltos de línea al leerlas.
import { generateKeyPairSync } from 'node:crypto';
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const envPath = join(root, '.env');

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});

const oneLine = (pem) => pem.trim().replaceAll('\n', '\\n');

if (!existsSync(envPath)) {
  copyFileSync(join(root, '.env.example'), envPath);
  console.log('Se creó .env a partir de .env.example');
}

let env = readFileSync(envPath, 'utf8');
const setVar = (name, value) => {
  const line = `${name}="${value}"`;
  const pattern = new RegExp(`^${name}=.*$`, 'm');
  env = pattern.test(env) ? env.replace(pattern, () => line) : `${env.trimEnd()}\n${line}\n`;
};
setVar('JWT_PRIVATE_KEY', oneLine(privateKey));
setVar('JWT_PUBLIC_KEY', oneLine(publicKey));
writeFileSync(envPath, env);

console.log('Claves escritas en .env (JWT_PRIVATE_KEY y JWT_PUBLIC_KEY).');
console.log('Para Render: copia esos dos valores, sin comillas, en el panel de cada servicio.');
console.log('matrix-api necesita ambas; statistics-api solo JWT_PUBLIC_KEY. Nunca subas .env al repo.');
