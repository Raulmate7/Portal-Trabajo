import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');
const TESTS_DIR = path.join(FRONTEND_DIR, 'tests');

function discoverTests(dir) {
  if (!fs.existsSync(dir)) return [];
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...discoverTests(full));
    } else if (entry.isFile() && entry.name.endsWith('.test.ts')) {
      results.push(full);
    }
  }
  return results.sort();
}

const withCoverage = process.env.COVERAGE === '1' || process.argv.includes('--coverage');
const filters = process.argv
  .slice(2)
  .map((arg) => arg.trim())
  .filter((arg) => Boolean(arg) && !arg.startsWith('--'));
const allTests = discoverTests(TESTS_DIR);
const selectedTests =
  filters.length === 0
    ? allTests
    : allTests.filter((absPath) => {
        const rel = path.relative(FRONTEND_DIR, absPath).replace(/\\/g, '/');
        const base = path.basename(absPath);
        return filters.some(
          (f) => rel === f || base === f || base.replace(/\.test\.ts$/, '') === f || rel.includes(f)
        );
      });

if (selectedTests.length === 0) {
  console.error(`No se encontraron tests para los filtros: ${filters.join(', ') || '(ninguno)'}`);
  process.exit(1);
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-fe-test-'));

try {
  const tscBin = path.join(FRONTEND_DIR, 'node_modules', 'typescript', 'bin', 'tsc');
  const tscArgs = [
    tscBin,
    '--module', 'commonjs',
    '--moduleResolution', 'node',
    '--target', 'es2022',
    '--esModuleInterop',
    '--skipLibCheck',
    '--strict',
    '--rootDir', FRONTEND_DIR,
    '--outDir', tmpDir,
    ...selectedTests,
  ];

  const compileRes = spawnSync(process.execPath, tscArgs, {
    cwd: FRONTEND_DIR,
    stdio: 'inherit',
  });
  if (compileRes.status !== 0) {
    process.exit(compileRes.status ?? 1);
  }

  fs.writeFileSync(path.join(tmpDir, 'package.json'), JSON.stringify({ type: 'commonjs' }) + '\n');

  const compiledTests = selectedTests.map((absPath) => {
    const rel = path.relative(FRONTEND_DIR, absPath);
    return path.join(tmpDir, rel.replace(/\.ts$/, '.js'));
  });

  const existingNodePath = process.env.NODE_PATH ? `${path.join(FRONTEND_DIR, 'node_modules')}${path.delimiter}${process.env.NODE_PATH}` : path.join(FRONTEND_DIR, 'node_modules');
  const [nodeMajor, nodeMinor] = process.versions.node.split('.').map((n) => Number.parseInt(n, 10) || 0);
  const supportsCoverageFilter = nodeMajor > 22 || (nodeMajor === 22 && nodeMinor >= 8);
  const testArgs = withCoverage
    ? [
        '--test',
        '--experimental-test-coverage',
        ...(supportsCoverageFilter
          ? ['--test-coverage-exclude=**/tests/**', '--test-coverage-include=**/lib/**']
          : []),
        ...compiledTests,
      ]
    : ['--test', ...compiledTests];
  const testRes = spawnSync(process.execPath, testArgs, {
    cwd: FRONTEND_DIR,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_PATH: existingNodePath,
    },
  });
  process.exit(testRes.status ?? 1);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
