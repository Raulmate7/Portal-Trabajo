import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();

function read(rel: string): string {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

// R3-M08-026: OficinaClient muestra rollup, last_success_at, filtros, XP relativa y deshabilita Ejecutar cuando !is_enabled
{
  const typesSrc = read('app/(es)/admin/oficina/types.ts');
  assert.match(typesSrc, /lastRollupAt\?:/);
  assert.match(typesSrc, /lastRollupStatus\?:/);

  const apiSrc = read('app/api/admin/oficina/route.ts');
  assert.match(apiSrc, /recentEventsRes/);
  assert.match(apiSrc, /LIMIT 50/);
  assert.match(apiSrc, /LIMIT 30/);

  const clientSrc = read('app/(es)/admin/oficina/OficinaClient.tsx');
  assert.match(clientSrc, /timeZone:\s*'Europe\/Madrid'/);
  assert.match(clientSrc, /lastRollupAt/);
  assert.match(clientSrc, /last_success_at/);
  assert.match(clientSrc, /severityFilter/);
  assert.match(clientSrc, /eventSearch/);
  assert.match(clientSrc, /prevLvlXp/);
  assert.match(clientSrc, /disabled=\{!enabled \|\| busyKey ===/);
  assert.match(clientSrc, /window\.confirm/);
}

// R3-M08-027: action/route.ts limpia mensajes de Telegram en toggle_enabled y reset_circuit_breaker
{
  const actionSrc = read('app/api/admin/oficina/action/route.ts');
  const matches = actionSrc.match(/cleanupResolvedTelegramMessages\(client,/g) || [];
  assert.ok(matches.length >= 2, `Expected >=2 cleanupResolvedTelegramMessages calls, got ${matches.length}`);
}

// R3-M08-028: /bot declara retardo mínimo coherente con freshness.py (1,5 segundos)
{
  const botSrc = read('app/(es)/bot/page.tsx');
  assert.match(botSrc, /1,5 segundos/);
  assert.doesNotMatch(botSrc, /entre 3 y 5 segundos/);
}

console.log('✅ r3Lote2b.test.ts passed');
