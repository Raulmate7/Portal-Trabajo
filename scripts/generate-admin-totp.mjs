#!/usr/bin/env node
// Uso: node scripts/generate-admin-totp.mjs [--label admin@portalempleoit.com]
// M10-013: Genera ADMIN_TOTP_SECRET (20 bytes -> 32 chars Base32 RFC 4648) y URI otpauth:// sin dependencias externas.
import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function encodeBase32(buf) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

const args = process.argv.slice(2);
const labelIdx = args.indexOf('--label');
const accountLabel =
  (labelIdx >= 0 && args[labelIdx + 1]) ? args[labelIdx + 1].trim() : 'admin@portalempleoit.com';
const issuer = 'Portal Trabajo IT';

const secret = encodeBase32(crypto.randomBytes(20));
const encodedLabel = encodeURIComponent(`${issuer}:${accountLabel}`);
const otpauthUri =
  `otpauth://totp/${encodedLabel}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

console.log(`ADMIN_TOTP_SECRET=${secret}`);
console.log(`# Escanea o importa esta URI en Google Authenticator / 1Password / Bitwarden:`);
console.log(otpauthUri);
