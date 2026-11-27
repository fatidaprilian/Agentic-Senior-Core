// Zero-dependency UI component and layout-shell inventory scanner.
// Emits a compact registry summary for PreInvocation / SessionStart context
// so agents reuse existing primitives instead of regenerating duplicates.

const fs = require('fs');
const path = require('path');

const IGNORE_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', 'coverage', 'obj', 'bin', '.asc', '.worktrees']);
const COMPONENT_ROOTS = [
  'components', 'src/components', 'app/components', 'client/src/components',
  'Components', 'Shared', 'packages/ui', 'packages/ui/src', 'src/features',
];
const COMPONENT_EXTS = new Set(['.tsx', '.jsx', '.vue', '.svelte', '.razor']);
const LAYOUT_BASENAME_RE = /^(?:_?layout|applayout|mainlayout|rootlayout|\+layout)\.(?:tsx|jsx|ts|js|vue|svelte|razor|cshtml)$/i;
const UI_PACKAGES = [
  '@mui/material', 'antd', '@chakra-ui/react', '@mantine/core',
  '@radix-ui/react-dialog', '@headlessui/react', 'primevue', 'tailwindcss', 'lucide-react',
];
const CSS_TOKEN_FILES = [
  'app/globals.css', 'src/app/globals.css', 'src/globals.css',
  'src/index.css', 'src/app.css', 'resources/css/app.css',
];

function isIgnoredDir(name) {
  return IGNORE_DIRS.has(name) || name.startsWith('.');
}

function walkLimited(dir, depth, maxDepth, out, limit) {
  if (depth > maxDepth || out.length >= limit || !fs.existsSync(dir)) return;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (_) {
    return;
  }
  for (let i = 0; i < entries.length && out.length < limit; i++) {
    const entry = entries[i];
    if (isIgnoredDir(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkLimited(fullPath, depth + 1, maxDepth, out, limit);
    } else if (entry.isFile()) {
      out.push(fullPath);
    }
  }
}

function findLayoutShells(workspaceRoot) {
  if (!workspaceRoot || !fs.existsSync(workspaceRoot)) return [];
  const candidates = [];
  walkLimited(workspaceRoot, 0, 4, candidates, 250);
  const shells = [];
  for (let i = 0; i < candidates.length; i++) {
    const rel = path.relative(workspaceRoot, candidates[i]).replace(/\\/g, '/');
    if (rel.startsWith('benchmarks/') || rel.startsWith('tests/')) continue;
    if (LAYOUT_BASENAME_RE.test(path.basename(rel))) {
      shells.push(rel);
    }
  }
  return shells;
}

function extractExports(source, fallbackName) {
  const names = new Set();
  let match;
  const declRe = /export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class)\s+([A-Z][A-Za-z0-9_]*)/g;
  while ((match = declRe.exec(source)) !== null) {
    names.add(match[1]);
  }
  const namedRe = /export\s*\{([^}]+)\}/g;
  while ((match = namedRe.exec(source)) !== null) {
    const parts = match[1].split(',');
    for (let i = 0; i < parts.length; i++) {
      const sym = parts[i].trim().split(/\s+as\s+/)[0].trim();
      if (/^[A-Z][A-Za-z0-9_]*$/.test(sym)) names.add(sym);
    }
  }
  if (names.size === 0 && /^[A-Z]/.test(fallbackName)) {
    names.add(fallbackName);
  }
  return Array.from(names).slice(0, 6);
}

function extractPropKeys(source) {
  const keys = new Set();
  const ifaceMatch = source.match(/(?:interface|type)\s+[A-Z][A-Za-z0-9_]*Props\s*(?:=\s*)?\{([\s\S]{1,800}?)\}/);
  if (ifaceMatch) {
    const fieldRe = /^\s*([a-zA-Z_][a-zA-Z0-9_]*)\??\s*:/gm;
    let m;
    while ((m = fieldRe.exec(ifaceMatch[1])) !== null && keys.size < 8) {
      keys.add(m[1]);
    }
  }
  if (keys.size === 0) {
    const destructMatch = source.match(/(?:function|const)\s+[A-Z][A-Za-z0-9_]*[^({]*\(\s*\{\s*([^}]{1,240})\}/);
    if (destructMatch) {
      const items = destructMatch[1].split(',');
      for (let i = 0; i < items.length && keys.size < 8; i++) {
        const clean = items[i].trim().split(/[=:]/)[0].trim();
        if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(clean) && !clean.startsWith('...')) {
          keys.add(clean);
        }
      }
    }
  }
  if (keys.size === 0) {
    const blazorRe = /\[Parameter\][\s\S]{0,60}?public\s+[^\s]+\s+([A-Z][A-Za-z0-9_]*)/g;
    let m;
    while ((m = blazorRe.exec(source)) !== null && keys.size < 8) {
      keys.add(m[1]);
    }
  }
  return Array.from(keys);
}

function detectDesignSystem(workspaceRoot) {
  const packages = [];
  const cssTokens = [];
  let shadcnUiAlias = '';

  if (!workspaceRoot || !fs.existsSync(workspaceRoot)) {
    return { packages, cssTokens, shadcnUiAlias };
  }

  try {
    const pkgPath = path.join(workspaceRoot, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const allDeps = Object.assign({}, pkg.dependencies || {}, pkg.devDependencies || {});
      for (let i = 0; i < UI_PACKAGES.length; i++) {
        if (allDeps[UI_PACKAGES[i]]) packages.push(UI_PACKAGES[i]);
      }
    }
  } catch (_) {}

  try {
    const compJsonPath = path.join(workspaceRoot, 'components.json');
    if (fs.existsSync(compJsonPath)) {
      const compCfg = JSON.parse(fs.readFileSync(compJsonPath, 'utf8'));
      const rawAlias = (compCfg.aliases && (compCfg.aliases.ui || compCfg.aliases.components)) || '';
      if (typeof rawAlias === 'string' && rawAlias.trim()) {
        shadcnUiAlias = rawAlias.trim().replace(/^@\//, '').replace(/^~\//, '');
      }
    }
  } catch (_) {}

  const tokenSet = new Set();
  for (let i = 0; i < CSS_TOKEN_FILES.length && tokenSet.size < 12; i++) {
    const cssPath = path.join(workspaceRoot, CSS_TOKEN_FILES[i]);
    if (!fs.existsSync(cssPath)) continue;
    try {
      const css = fs.readFileSync(cssPath, 'utf8');
      const tokenRe = /(--(?:background|foreground|primary|secondary|muted|accent|destructive|border|input|ring|radius|card|popover|spacing)[a-z0-9-]*)\s*:/gi;
      let m;
      while ((m = tokenRe.exec(css)) !== null && tokenSet.size < 12) {
        tokenSet.add(m[1]);
      }
    } catch (_) {}
  }

  return { packages, cssTokens: Array.from(tokenSet), shadcnUiAlias };
}

function scanComponentRegistry(workspaceRoot, options) {
  const opts = options || {};
  const maxComponents = opts.maxComponents || 25;
  const maxChars = opts.maxChars || 1600;
  const layoutShells = findLayoutShells(workspaceRoot);
  const designSystem = detectDesignSystem(workspaceRoot);
  const componentFiles = [];

  const roots = COMPONENT_ROOTS.slice();
  if (designSystem.shadcnUiAlias && roots.indexOf(designSystem.shadcnUiAlias) === -1) {
    roots.unshift(designSystem.shadcnUiAlias);
    roots.unshift(path.join('src', designSystem.shadcnUiAlias));
  }

  if (workspaceRoot && fs.existsSync(workspaceRoot)) {
    for (let i = 0; i < roots.length && componentFiles.length < 60; i++) {
      const rootDir = path.join(workspaceRoot, roots[i]);
      if (fs.existsSync(rootDir)) {
        walkLimited(rootDir, 0, 4, componentFiles, 60);
      }
    }
  }

  const components = [];
  for (let i = 0; i < componentFiles.length && components.length < maxComponents; i++) {
    const absPath = componentFiles[i];
    const ext = path.extname(absPath);
    if (!COMPONENT_EXTS.has(ext)) continue;
    let source = '';
    try {
      source = fs.readFileSync(absPath, 'utf8');
    } catch (_) {
      continue;
    }
    const relPath = path.relative(workspaceRoot, absPath).replace(/\\/g, '/');
    const baseName = path.basename(absPath, ext);
    const exportsList = extractExports(source, baseName);
    const props = extractPropKeys(source);
    if (exportsList.length > 0) {
      components.push({ path: relPath, exports: exportsList, props: props });
    }
  }

  const lines = [];
  if (designSystem.packages.length > 0 || designSystem.cssTokens.length > 0) {
    const dsParts = [];
    if (designSystem.packages.length > 0) dsParts.push('kits=' + designSystem.packages.join(', '));
    if (designSystem.cssTokens.length > 0) dsParts.push('tokens=' + designSystem.cssTokens.join(', '));
    lines.push('[ASC Design System Active] ' + dsParts.join(' | '));
  }
  if (layoutShells.length > 0) {
    lines.push('[ASC Layout Shell Active] Existing shell(s): ' + layoutShells.slice(0, 4).join(', ')
      + '. Page components must NOT declare duplicate <nav>, page header bars, or outer wrappers.');
  }
  if (components.length > 0) {
    lines.push('[ASC Component Registry — REUSE before creating new UI files]');
    for (let i = 0; i < components.length; i++) {
      const c = components[i];
      const propPart = c.props.length > 0 ? ' (props: ' + c.props.join(', ') + ')' : '';
      const entry = '- ' + c.path + ': ' + c.exports.join(', ') + propPart;
      if ((lines.join('\n').length + entry.length + 1) > maxChars) break;
      lines.push(entry);
    }
  }

  return {
    components: components,
    layoutShells: layoutShells,
    designSystem: designSystem,
    formatted: lines.join('\n'),
  };
}

module.exports = {
  detectDesignSystem,
  findLayoutShells,
  scanComponentRegistry,
};
