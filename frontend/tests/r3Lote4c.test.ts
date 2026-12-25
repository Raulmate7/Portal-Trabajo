import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(process.cwd());
const REPO = path.resolve(ROOT, '..');

test('R3-M10-007 & 008: metricas/route.ts usa utcDateStartSql y admin/page.tsx corrige tabla movil', () => {
  const metricas = fs.readFileSync(path.join(ROOT, 'app/api/admin/metricas/route.ts'), 'utf8');
  assert.ok(!metricas.includes('WHERE occurred_at >= ${dateStartSql}'));
  assert.ok(metricas.includes('ORDER BY views DESC'));
  assert.ok(metricas.includes("JSON_EXTRACT(metadata_json, '$.note')"));

  const adminPage = fs.readFileSync(path.join(ROOT, 'app/(es)/admin/page.tsx'), 'utf8');
  assert.ok(adminPage.includes('nlResSettled,'));
  const campSection = adminPage.slice(adminPage.indexOf('Aperturas por Campaña'));
  const mobileBlock = campSection.slice(0, campSection.indexOf('hidden sm:block'));
  assert.ok(mobileBlock.includes('opensByCampaign'));
  assert.ok(!mobileBlock.includes('newsletterSponsors'));
});

test('R3-M10-010 & 030: Nginx bloquea session-check, usa upstream keepalive y protege /api/og/', () => {
  const nginx = fs.readFileSync(path.join(REPO, 'deploy/nginx/proyecto_empleo.conf'), 'utf8');
  assert.ok(nginx.includes('upstream portal_nextjs'));
  assert.ok(nginx.includes('keepalive 16;'));
  assert.ok(nginx.includes('location = /api/admin/session-check'));
  assert.ok(nginx.includes('location ^~ /api/og/'));
  assert.ok(nginx.includes('proxy_set_header X-Forwarded-Host $host;'));
});

test('R3-M10-011 & 012: adminAuth fail-closed y health/deep fail-closed', () => {
  const adminAuth = fs.readFileSync(path.join(ROOT, 'lib/adminAuth.ts'), 'utf8');
  assert.ok(adminAuth.includes('AND revoked = FALSE'));
  assert.ok(adminAuth.includes('fail-closed'));

  const deep = fs.readFileSync(path.join(ROOT, 'app/api/health/deep/route.ts'), 'utf8');
  assert.ok(deep.includes("'agents_unknown'"));
  assert.ok(deep.includes("'redis_unconfigured'"));
  assert.ok(deep.includes("console.error('[health/deep] Error:'"));
});

test('R3-M10-019/020/021/022: UX admin y pureza de SiteMetricsTracker', () => {
  const login = fs.readFileSync(path.join(ROOT, 'app/(es)/admin/AdminLoginForm.tsx'), 'utf8');
  assert.ok(login.includes('useState(false)'));
  assert.ok(!login.includes('const [trustDevice, setTrustDevice] = useState(true)'));

  const mod = fs.readFileSync(path.join(ROOT, 'app/(es)/admin/PendingJobsModeration.tsx'), 'utf8');
  assert.ok(mod.includes('data.failed'));
  assert.ok(mod.includes('min-w-[44px] min-h-[44px]'));

  const dev = fs.readFileSync(path.join(ROOT, 'app/(es)/admin/AdminTrustedDevicesCard.tsx'), 'utf8');
  assert.ok(dev.includes('Inspeccionar accesos'));
  assert.ok(!dev.includes('Inspectar accesos'));
  assert.ok(dev.includes('confirmDeviceId'));

  const tracker = fs.readFileSync(path.join(ROOT, 'components/SiteMetricsTracker.tsx'), 'utf8');
  const beforeEffect = tracker.slice(0, tracker.indexOf('useEffect('));
  assert.ok(!beforeEffect.includes('sessionStorage'));
});

test('R3-M10-026/028/029: limpieza de deuda y @next/third-parties retirado', () => {
  assert.equal(fs.existsSync(path.join(REPO, 'backend/package.json')), false);
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.equal(Boolean(pkg.dependencies?.['@next/third-parties']), false);

  const indice = fs.readFileSync(path.join(REPO, 'docs/cerebro/00_INDICE.md'), 'utf8');
  assert.ok(indice.includes('portal-web.service'));

  const topo = fs.readFileSync(path.join(REPO, 'docs/cerebro/01_ARQUITECTURA/topologia_ecosierraserver.md'), 'utf8');
  assert.ok(topo.includes('deploy/nginx/proyecto_empleo.conf'));
  assert.ok(!topo.includes('nginx.conf.template'));

  const runbook = fs.readFileSync(path.join(REPO, 'docs/cerebro/04_MEMORIA_OPERATIVA/runbooks_emergencia.md'), 'utf8');
  assert.ok(runbook.includes('--s3-no-check-bucket'));
  assert.ok(runbook.includes('portal-web.service'));
});
