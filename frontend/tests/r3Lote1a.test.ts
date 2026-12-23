import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  cacheSetJson,
  closeLocalRedisPoolForTests,
  execLocalRedisCommands,
  RedisReplyError,
} from '../lib/redis';
import {
  computeInternalSessionCheckTokenNode,
  isStrictLoopbackRequest,
  verifyInternalSessionCheckTokenNode,
} from '../lib/internalLoopback';

const REPO_DIR = path.resolve(process.cwd(), '..');
const FE_DIR = process.cwd();

function startMockRedisServer(handler: (cmd: string, socket: net.Socket) => void) {
  return new Promise<{ server: net.Server; port: number; sockets: net.Socket[] }>((resolve) => {
    const sockets: net.Socket[] = [];
    const server = net.createServer((socket) => {
      sockets.push(socket);
      socket.on('data', (chunk) => {
        handler(chunk.toString('utf8'), socket);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as net.AddressInfo;
      resolve({ server, port: addr.port, sockets });
    });
  });
}

test('R3-M09-003: PooledLocalRedisClient rechaza -WRONGPASS, -OOM y -READONLY y maneja chunking TCP', async () => {
  const { server: authSrv, port: authPort } = await startMockRedisServer((cmd, socket) => {
    if (cmd.includes('AUTH')) {
      socket.write('-WRONGPASS invalid username-password pair\r\n');
    }
  });

  try {
    await assert.rejects(
      () => execLocalRedisCommands(`redis://:badpass@127.0.0.1:${authPort}`, [['PING']]),
      (err: unknown) => err instanceof RedisReplyError && /WRONGPASS/i.test((err as Error).message)
    );
  } finally {
    closeLocalRedisPoolForTests();
    authSrv.close();
  }

  let closedPrevSocket = false;
  const { server: srv1, port: port1, sockets: sockets1 } = await startMockRedisServer((cmd, socket) => {
    if (cmd.includes('SETEX')) {
      // Responder en dos fragmentos TCP para verificar reensamblado RESP
      socket.write('-OOM command not allowed');
      setTimeout(() => socket.write(" when used memory > 'maxmemory'.\r\n"), 10);
      return;
    }
    if (cmd.includes('PING')) {
      socket.write('+PONG\r\n');
      return;
    }
    socket.write('-READONLY You can\'t write against a read only replica.\r\n');
  });

  const { server: srv2, port: port2 } = await startMockRedisServer((_cmd, socket) => {
    socket.write('+PONG\r\n');
  });

  const prevUrl = process.env.REDIS_URL;
  try {
    const pingRes = await execLocalRedisCommands(`redis://127.0.0.1:${port1}`, [['PING']]);
    assert.equal(pingRes[0], 'PONG');
    sockets1[0]?.once('close', () => {
      closedPrevSocket = true;
    });

    process.env.REDIS_URL = `redis://127.0.0.1:${port1}`;
    const setRes = await cacheSetJson('test:oom', { a: 1 }, 60);
    assert.equal(setRes, false, 'cacheSetJson debe devolver false ante -OOM');

    // Payload > 512 KB rechazado antes de enviar a Redis
    const oversized = await cacheSetJson('test:big', { data: 'x'.repeat(520 * 1024) }, 60);
    assert.equal(oversized, false);

    // -READONLY propagado como RedisReplyError
    await assert.rejects(
      () => execLocalRedisCommands(`redis://127.0.0.1:${port1}`, [['SET', 'k', 'v']]),
      (err: unknown) => err instanceof RedisReplyError && /READONLY/i.test((err as Error).message)
    );

    // Cambio de URL debe cerrar el socket anterior
    const ping2 = await execLocalRedisCommands(`redis://127.0.0.1:${port2}`, [['PING']]);
    assert.equal(ping2[0], 'PONG');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(closedPrevSocket, true, 'execLocalRedisCommands debe cerrar pool previo si cambia REDIS_URL');
  } finally {
    if (prevUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = prevUrl;
    closeLocalRedisPoolForTests();
    srv1.close();
    srv2.close();
  }
});

test('R3-M09-007: internalLoopback bloquea cabeceras proxy y valida HMAC con expiración y ruta', () => {
  const prevSecret = process.env.ADMIN_SESSION_SECRET;
  process.env.ADMIN_SESSION_SECRET = 'a'.repeat(48);
  try {
    const reqOk = new Request('http://127.0.0.1:3000/api/admin/session-check', {
      headers: { host: '127.0.0.1:3000' },
    });
    assert.equal(isStrictLoopbackRequest(reqOk), true);

    const reqCf = new Request('http://127.0.0.1:3000/api/admin/session-check', {
      headers: { host: '127.0.0.1:3000', 'cf-connecting-ip': '203.0.113.10' },
    });
    assert.equal(isStrictLoopbackRequest(reqCf), false);

    const reqXff = new Request('http://127.0.0.1:3000/api/auth/session-check', {
      headers: { host: '127.0.0.1:3000', 'x-forwarded-for': '198.51.100.7' },
    });
    assert.equal(isStrictLoopbackRequest(reqXff), false);

    const now = 1_766_534_400;
    const tok = computeInternalSessionCheckTokenNode('/api/admin/session-check', now);
    assert.equal(verifyInternalSessionCheckTokenNode(tok, '/api/admin/session-check', 30, now + 10), true);
    assert.equal(verifyInternalSessionCheckTokenNode(tok, '/api/admin/session-check', 30, now + 31), false);
    assert.equal(verifyInternalSessionCheckTokenNode(tok, '/api/auth/session-check', 30, now + 5), false);
  } finally {
    if (prevSecret === undefined) delete process.env.ADMIN_SESSION_SECRET;
    else process.env.ADMIN_SESSION_SECRET = prevSecret;
  }
});

test('R3-M09-004, R3-M09-010, R3-M10-001..004: contratos estáticos de Lote 1A', () => {
  const gdprRoute = fs.readFileSync(path.join(FE_DIR, 'app/api/admin/gdpr/route.ts'), 'utf8');
  assert.match(gdprRoute, /START TRANSACTION/);
  assert.match(gdprRoute, /ROLLBACK/);
  assert.match(gdprRoute, /postBodySchema/);
  assert.match(gdprRoute, /NO_STORE_HEADERS/);

  const actionsSrc = fs.readFileSync(path.join(FE_DIR, 'app/actions.ts'), 'utf8');
  assert.match(actionsSrc, /FROM companies WHERE slug = \$1 LIMIT 1/);
  assert.match(actionsSrc, /content_hash/);
  assert.match(actionsSrc, /ER_BAD_FIELD_ERROR/);
  assert.match(actionsSrc, /const getCompanyReviewsCached = cache\(/);
  assert.match(actionsSrc, /LIMIT 100/);

  const svc = fs.readFileSync(path.join(REPO_DIR, 'scripts/systemd/portal-web.service'), 'utf8');
  assert.match(svc, /UMask=0002/);
  assert.match(svc, /next\/dist\/bin\/next start/);
  assert.match(svc, /KillSignal=SIGTERM/);

  const deployYml = fs.readFileSync(path.join(REPO_DIR, '.github/workflows/deploy_server.yml'), 'utf8');
  assert.match(deployYml, /if \[ -z "\$HEALTH_SECRET" \]; then[\s\S]*false/);
  assert.match(deployYml, /\(\s*if \[ -f \/etc\/proyecto_empleo_migrator\.env \]/);

  const deploySh = fs.readFileSync(path.join(REPO_DIR, 'deploy.sh'), 'utf8');
  assert.match(deploySh, /umask 0002/);
  assert.match(deploySh, /chmod g\+s/);
  assert.match(deploySh, /flock -n 201/);
  assert.match(deploySh, /proyecto_empleo_migrator\.env/);
  assert.doesNotMatch(deploySh, /chgrp -R portal-web \.next 2>\/dev\/null \|\| true/);

  const backupSh = fs.readFileSync(path.join(REPO_DIR, 'scripts/backup_mysql.sh'), 'utf8');
  assert.match(backupSh, /rclone delete --config "\$RCLONE_CONF" "\$\{RCLONE_S3_FLAGS\[@\]\}"/);
  assert.match(backupSh, /rclone size --config "\$RCLONE_CONF" "\$\{RCLONE_S3_FLAGS\[@\]\}"/);
  assert.match(backupSh, /r2_retention_ok/);

  const verifySh = fs.readFileSync(path.join(REPO_DIR, 'scripts/verify_backup_restore.sh'), 'utf8');
  assert.match(verifySh, /--s3-no-check-bucket/);
  assert.match(verifySh, /Manifiesto SHA-256 ausente \(fail-closed\)/);
  assert.match(verifySh, /VERIFY_MYSQL_CNF/);
});
