const fs = require('fs');
const path = require('path');
const { getProjectConfigDir } = require('./path-util.cjs');

const SOURCE_EXTENSIONS = new Set([
  'js', 'ts', 'mjs', 'cjs', 'jsx', 'tsx',
  'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'cs', 'php',
]);

// Framework-conventional filenames that are legitimately identical across directories.
const FRAMEWORK_CONVENTIONAL_BASENAMES = new Set([
  // Next.js App Router
  'page.tsx', 'page.jsx', 'page.ts', 'page.js',
  'layout.tsx', 'layout.jsx', 'layout.ts', 'layout.js',
  'loading.tsx', 'loading.jsx', 'loading.ts', 'loading.js',
  'error.tsx', 'error.jsx', 'error.ts', 'error.js',
  'not-found.tsx', 'not-found.jsx', 'not-found.ts', 'not-found.js',
  'template.tsx', 'template.jsx', 'template.ts', 'template.js',
  'route.tsx', 'route.ts', 'route.js',
  'default.tsx', 'default.jsx', 'default.ts', 'default.js',
  // Remix
  'root.tsx', 'root.jsx', 'root.ts', 'root.js',
  'entry.server.tsx', 'entry.server.ts', 'entry.client.tsx', 'entry.client.ts',
  // Expo Router
  '_layout.tsx', '_layout.jsx', '_layout.ts', '_layout.js',
  // Nuxt / SvelteKit
  'index.vue', 'app.vue',
  '+page.svelte', '+layout.svelte', '+page.server.ts', '+page.server.js',
  '+error.svelte', '+layout.server.ts', '+layout.server.js',
  // Common JS/TS barrel & config files
  'index.ts', 'index.js', 'index.tsx', 'index.jsx',
  'types.ts', 'types.d.ts',
  'tailwind.config.ts', 'tailwind.config.js', 'tailwind.config.mjs',
  'postcss.config.js', 'postcss.config.mjs', 'postcss.config.cjs',
  'next.config.ts', 'next.config.js', 'next.config.mjs',
  'vite.config.ts', 'vite.config.js', 'vite.config.mjs',
  'tsconfig.json', 'jest.config.ts', 'jest.config.js', 'vitest.config.ts',
  // Python / Django / FastAPI
  '__init__.py', 'conftest.py', 'models.py', 'views.py', 'urls.py',
  'admin.py', 'apps.py', 'serializers.py', 'schemas.py',
  'manage.py', 'wsgi.py', 'asgi.py', 'settings.py',
  // Go
  'main.go', 'doc.go', 'wire.go', 'routes.go',
  // Rust
  'mod.rs', 'lib.rs', 'main.rs', 'build.rs',
  // PHP / Laravel
  'Kernel.php', 'routes.php', 'web.php', 'api.php',
  // .NET / C#
  'Program.cs', 'Startup.cs', 'AssemblyInfo.cs',
]);

const FRAMEWORK_CONVENTIONAL_SUFFIXES = [
  '.component.ts', '.component.js', '.module.ts', '.service.ts',
  '.pipe.ts', '.directive.ts', '.guard.ts', '.resolver.ts',
  '.stories.tsx', '.stories.jsx', '.stories.ts', '.stories.js',
  '.spec.ts', '.spec.tsx', '.spec.js', '.spec.jsx',
  '.test.ts', '.test.tsx', '.test.js', '.test.jsx',
  '_test.go', '_test.py', 'Test.php', 'Tests.cs',
  'Controller.php', 'Controller.cs', 'ServiceProvider.php', 'Migration.php',
];

const LOC_DELTA_THRESHOLD = 30;
const NEW_FILE_LINE_THRESHOLD = 50;
const SESSION_DRIFT_THRESHOLD = 4;
const LADDER_PULSE_INTERVAL = 3;
const BLAST_RADIUS_FILE_THRESHOLD = 5;
const BLAST_RADIUS_LOC_THRESHOLD = 250;

function loadDedupConfig(cwd = process.cwd()) {
  const candidates = [
    path.join(getProjectConfigDir(cwd), 'dedup-config.json'),
    path.join(cwd, '.asc', 'dedup-config.json'),
    path.join(cwd, '.agents', 'dedup-config.json'),
  ];
  for (let i = 0; i < candidates.length; i++) {
    try {
      if (fs.existsSync(candidates[i])) {
        return JSON.parse(fs.readFileSync(candidates[i], 'utf8'));
      }
    } catch (_) { }
  }
  return {};
}

function getThresholds(cwd = process.cwd()) {
  const config = loadDedupConfig(cwd);
  const num = (value, fallback) => (typeof value === 'number' ? value : fallback);
  return {
    NEW_FILE_LINE_THRESHOLD: num(config.NEW_FILE_LINE_THRESHOLD, NEW_FILE_LINE_THRESHOLD),
    LOC_DELTA_THRESHOLD: num(config.LOC_DELTA_THRESHOLD, LOC_DELTA_THRESHOLD),
    SESSION_DRIFT_THRESHOLD: num(config.SESSION_DRIFT_THRESHOLD, SESSION_DRIFT_THRESHOLD),
    LADDER_PULSE_INTERVAL: num(config.LADDER_PULSE_INTERVAL, LADDER_PULSE_INTERVAL),
  };
}

module.exports = {
  SOURCE_EXTENSIONS,
  FRAMEWORK_CONVENTIONAL_BASENAMES,
  FRAMEWORK_CONVENTIONAL_SUFFIXES,
  LOC_DELTA_THRESHOLD,
  NEW_FILE_LINE_THRESHOLD,
  SESSION_DRIFT_THRESHOLD,
  LADDER_PULSE_INTERVAL,
  BLAST_RADIUS_FILE_THRESHOLD,
  BLAST_RADIUS_LOC_THRESHOLD,
  getThresholds,
  loadDedupConfig,
};
