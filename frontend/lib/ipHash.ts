import crypto from 'crypto';
import { resolveDomainSecret } from './secrets';

/**
 * SEC-013 / M09-027: Hashea direcciones IP con HMAC-SHA256 usando secreto centralizado (>= 32 chars).
 */
export function hashClientIp(clientIp: string): string {
  const secret = resolveDomainSecret('ip-hash', ['IP_HASH_SECRET'], { minLength: 32 });
  return crypto.createHmac('sha256', secret).update(clientIp).digest('hex');
}
