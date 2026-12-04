#!/usr/bin/env node
// Uso: node scripts/hash-admin-password.mjs   (pide la contraseña sin eco y imprime ADMIN_PASSWORD_HASH=...)
// SEC-2026-016: genera un hash scrypt con sal aleatoria. No guarda ni muestra la contraseña.
import crypto from 'node:crypto';
import readline from 'node:readline';

const rl = readline.createInterface({ input: process.stdin, output: process.stderr, terminal: true });
rl._writeToOutput = function (s) { if (s.includes('Contraseña')) rl.output.write(s); };
rl.question('Contraseña de administración (mín. 24 caracteres): ', (pw) => {
  rl.close();
  process.stderr.write('\n');
  if (!pw || pw.length < 24) {
    console.error('Error: usa al menos 24 caracteres (frase larga o clave aleatoria de tu gestor).');
    process.exit(1);
  }
  const N = 32768, r = 8, p = 1;
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64, { N, r, p, maxmem: 128 * N * r * 2 });
  console.log(`ADMIN_PASSWORD_HASH=scrypt:${N}:${r}:${p}:${salt.toString("hex")}:${hash.toString("hex")}`);
});
