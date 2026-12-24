import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const requireCJS = createRequire(import.meta.url);

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');

async function computeDirSize(dirPath) {
  let total = 0;
  const entries = await fs.readdir(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      total += await computeDirSize(full);
    } else {
      const st = await fs.stat(full);
      total += st.size;
    }
  }
  return total;
}

describe('UI Engineering Structure & Quality Floor', () => {
  const pluginDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core');
  const uiSkillDir = path.join(pluginDir, 'skills', 'asc-ui');

  it('keeps asc-ui/SKILL.md as a lean deterministic router (<= 130 lines)', async () => {
    const skillPath = path.join(uiSkillDir, 'SKILL.md');
    const content = await fs.readFile(skillPath, 'utf8');
    const lineCount = content.split('\n').length;

    assert.ok(
      lineCount <= 130,
      `asc-ui/SKILL.md must be a lean router <= 130 lines (currently ${lineCount} lines)`
    );

    assert.ok(content.includes('## 1. The Quality Floor'), 'Must include Quality Floor');
    assert.ok(content.includes('## 2. Pre-Flight & Reuse Gate'), 'Must include Pre-Flight & Reuse Gate');
    assert.ok(content.includes('## 3. Data-to-Structure Mapping'), 'Must include Data-to-Structure Mapping');
    assert.ok(content.includes('## 4. On-Demand Engineering References'), 'Must include On-Demand Engineering References');
    assert.ok(content.includes('## 5. Verification & Handoff Sweep'), 'Must include Verification & Handoff Sweep');
  });

  it('purges bloated visuals/ directory and keeps total asc-ui footprint under 100 KB with 4 engineering references', async () => {
    const visualsStat = await fs.stat(path.join(uiSkillDir, 'references', 'visuals')).catch(() => null);
    assert.strictEqual(visualsStat, null, 'references/visuals bloat directory must not exist');

    const expectedRefs = [
      'copy-deck.md',
      'data-to-structure.md',
      'states-and-a11y.md',
      'responsive-and-copy.md',
    ];

    const actualEntries = await fs.readdir(path.join(uiSkillDir, 'references'));
    assert.deepStrictEqual(
      actualEntries.slice().sort(),
      expectedRefs.slice().sort(),
      'references/ must contain strictly the 4 deterministic engineering reference files'
    );

    for (const ref of expectedRefs) {
      const refPath = path.join(uiSkillDir, 'references', ref);
      const stat = await fs.stat(refPath);
      assert.ok(stat.size > 500, `Reference file must have substantive content: ${ref}`);
    }

    const totalBytes = await computeDirSize(uiSkillDir);
    assert.ok(
      totalBytes < 100 * 1024,
      `Total asc-ui directory must stay under 100 KB (currently ${totalBytes} bytes)`
    );
  });

  it('validates 46 slop regexes in known-ui-slop-patterns.json with positive and negative cases', async () => {
    const slopPath = path.join(pluginDir, 'hooks', 'lib', 'known-ui-slop-patterns.json');
    const raw = await fs.readFile(slopPath, 'utf8');
    const catalog = JSON.parse(raw);

    assert.ok(Array.isArray(catalog.patterns), 'patterns must be an array');
    assert.strictEqual(catalog.patterns.length, 46, 'must have exactly 46 slop patterns');

    const testCases = {
      'ui-gradient-purple-blue': {
        pos: 'className="from-purple-500 to-blue-500"',
        neg: 'className="from-slate-900 to-slate-800"'
      },
      'ui-generic-card-shadcn': {
        pos: 'className="shadow-lg rounded-2xl p-6"',
        neg: 'className="border border-border p-4"'
      },
      'ui-inter-font-unpaired': {
        pos: "font-family: 'Inter';",
        neg: "font-family: 'Inter', sans-serif;"
      },
      'ui-colored-left-border': {
        pos: 'className="border-l-4 border-blue-500"',
        neg: 'className="border border-border"'
      },
      'ui-glassmorphism': {
        pos: 'className="backdrop-blur-md bg-white/10"',
        neg: 'className="bg-background"'
      },
      'ui-pill-badge-generic': {
        pos: 'className="rounded-full px-4 py-1 text-sm font-medium bg-blue-100 text-blue-800"',
        neg: 'className="rounded-md px-2 py-0.5 text-xs bg-muted"'
      },
      'ui-gradient-text-cliche': {
        pos: 'className="bg-clip-text text-transparent"',
        neg: 'className="text-foreground font-semibold"'
      },
      'ui-transition-all-layout-cost': {
        pos: 'className="transition-all duration-200"',
        neg: 'className="transition-colors duration-150"'
      },
      'ui-stripped-focus-ring': {
        pos: '<button className="outline-none">Click</button>',
        neg: '<button className="focus:outline-none focus-visible:ring-2">Click</button>'
      },
      'copy-marketing-buzzwords': {
        pos: 'Manage your databases at your fingertips.',
        neg: 'Manage your databases directly.'
      },
      'code-decorative-banner': {
        pos: '// =====================',
        neg: '// Handle edge case for empty array'
      },
      'code-step-narration': {
        pos: '// Step 1: validate user input',
        neg: '// Reject requests exceeding rate limit'
      },
      'ui-eyebrow-tracked-caps': {
        pos: '<div className="text-[11px] uppercase tracking-wider text-muted-foreground">Category</div>',
        neg: '<h2 className="text-xl font-bold">Category Overview</h2>'
      },
      'ui-hard-offset-shadow': {
        pos: "style={{ boxShadow: '4px 4px 0 #000' }}",
        neg: 'className="shadow-sm"'
      },
      'ui-zero-offset-glow': {
        pos: 'className="shadow-[0_0_20px_rgba(120,50,255,0.5)]"',
        neg: 'className="shadow-md"'
      },
      'ui-ghost-card': {
        pos: 'className="border border-border shadow-lg rounded-lg"',
        neg: 'className="border border-border rounded-lg"'
      },
      'ui-viewport-100vh-mobile': {
        pos: '<div className="h-screen flex flex-col">',
        neg: '<div className="min-h-dvh flex flex-col">'
      },
      'ui-fixed-button-width': {
        pos: '<button className="w-[120px] px-4 py-2">Save</button>',
        neg: '<button className="min-w-[5rem] px-4 py-2">Save</button>'
      },
      'ui-empty-state-essay': {
        pos: '<p>Your workspace is a blank canvas awaiting your creativity!</p>',
        neg: '<p>No webhooks configured. Create one to receive events.</p>'
      },
      'ui-modal-by-default': {
        pos: '<Dialog open={true}><form onSubmit={handleSubmit}><input /></form></Dialog>',
        neg: '<form onSubmit={handleSubmit} className="space-y-4"><input /></form>'
      },
      'ui-missing-reduced-motion': {
        pos: '@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }',
        neg: '@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } } @media (prefers-reduced-motion: reduce) { .spin { animation: none; } }'
      },
      'ui-hover-scale-bounce': {
        pos: '<button className="hover:scale-105 transition-transform">Submit</button>',
        neg: '<button className="active:scale-[0.98] transition-colors">Submit</button>'
      },
      'copy-hybrid-neologism': {
        pos: 'Tombol ini digunakan untuk meng-generate laporan bulanan.',
        neg: 'Tombol ini digunakan untuk menghasilkan laporan bulanan.'
      },
      'ui-card-in-card-nesting': {
        pos: '<div className="rounded-2xl border p-6"><div className="rounded-xl border p-4">Nested</div></div>',
        neg: '<div className="rounded-2xl border p-6"><div className="p-4 border-b">Row</div></div>'
      },
      'ui-terracotta-cream-cliche': {
        pos: '<div className="bg-[#fdfbf7] p-8"><h1 className="text-[#c2410c] font-serif italic">Artisan</h1></div>',
        neg: '<div className="bg-background text-foreground"><h1 className="text-2xl font-bold">Artisan</h1></div>'
      },
      'ui-index-number-trope': {
        pos: '<span className="text-xs">01 / 04</span>',
        neg: '<span className="text-xs">Page 1 of 4</span>'
      },
      'ui-broadsheet-cosplay': {
        pos: '<div className="border-b border-border/40 rounded-none p-4">Section</div>',
        neg: '<div className="border border-border rounded-lg p-4">Section</div>'
      },
      'ui-agency-micro-meta': {
        pos: '<span className="text-muted-foreground">37.7749° N</span>',
        neg: '<span className="text-muted-foreground">San Francisco, CA</span>'
      },
      'copy-ai-buzzwords': {
        pos: 'Our cutting-edge engine supercharges your development workflow.',
        neg: 'The compiler processes requests in 45 milliseconds on standard hardware.'
      },
      'copy-cadence-tricolon': {
        pos: 'Install once. Works across all projects. Supports 23+ AI coding agents.',
        neg: 'Deploy your application with automated tests and safe rollbacks. J. R. Tolkien wrote classics.'
      },
      'copy-cadence-rebuttal': {
        pos: "Not just a tool, it's a workflow for engineering teams.",
        neg: 'A deployment tool for engineering teams.'
      },
      'copy-filler-preamble': {
        pos: "In today's fast-paced world, software must be reliable.",
        neg: 'Real-time crash reporting with sub-second alert latency.'
      },
      'copy-clumsy-indonesian-translations': {
        pos: 'Buka laci sembul untuk melihat detail indikator.',
        neg: 'Buka panel samping untuk melihat detail indikator.'
      },
      'ui-numbered-step-card': {
        pos: '<div className="rounded-xl border p-6"><span className="badge">01</span><h3>Step One</h3></div>',
        neg: '<ol className="divide-y divide-border"><li className="py-3">1. Verify account</li></ol>'
      },
      'copy-parenthetical-gloss': {
        pos: 'Klik tombol Simpan (Save) atau Pengaturan (Settings).',
        neg: 'Use an explicit Data Transfer Object (DTO) for API contracts.'
      },
      'copy-nominalization-bloat': {
        pos: 'This service is responsible for performing validation on incoming webhooks.',
        neg: 'This service validates incoming webhooks.'
      },
      'copy-anticipatory-rebuttal-calque': {
        pos: "While fast, this doesn't mean the cache avoids memory spikes.",
        neg: 'While fast, this cache raises peak memory usage by 14%.'
      },
      'ui-raw-hex-color': {
        pos: '<button className="bg-[#6366f1] text-white">Save</button>',
        neg: '<button className="bg-primary text-primary-foreground">Save</button>'
      },
      'ui-placeholder-slop': {
        pos: '<span>Created by John Doe at Acme Corp</span>',
        neg: '<span>Created by Finance Operations</span>'
      },
      'code-decorative-emoji': {
        pos: '// \uD83D\uDE80 Ship feature fast',
        neg: '// Handle retry backoff cleanly'
      },
      'ui-clickable-non-semantic': {
        pos: '<div className="cursor-pointer" onClick={handleOpen}>Open</div>',
        neg: '<button type="button" onClick={handleOpen}>Open</button>'
      },
      'ui-img-missing-alt': {
        pos: '<img src="/logo.png" className="h-8" />',
        neg: '<img src="/logo.png" alt="Company logo" className="h-8" />'
      },
      'ui-reduced-motion-kill-hack': {
        pos: '@media (prefers-reduced-motion: reduce) { * { animation-duration: 0.01ms !important; } }',
        neg: '@media (prefers-reduced-motion: reduce) { .panel { transition-property: opacity; } }'
      },
      'code-silent-catch': {
        pos: 'try { parse(raw); } catch (err) { return null; }',
        neg: 'try { parse(raw); } catch (err) { log.error(err); throw err; }'
      },
      'code-ts-any-escape': {
        pos: 'const payload = input as any;',
        neg: 'const payload: unknown = input;'
      },
      'code-leftover-debugger': {
        pos: 'function handle() { debugger; return ok; }',
        neg: 'function handle() { return ok; }'
      }
    };

    for (const pattern of catalog.patterns) {
      assert.ok(pattern.id, 'Pattern must have id');
      assert.ok(['engineering', 'aesthetic'].includes(pattern.category), `Pattern ${pattern.id} must define category engineering or aesthetic`);
      assert.ok(pattern.regex, `Pattern ${pattern.id} must have regex`);
      assert.ok(pattern.message, `Pattern ${pattern.id} must have message`);

      const tc = testCases[pattern.id];
      assert.ok(tc, `Test case must be defined for pattern: ${pattern.id}`);

      const rePos = new RegExp(pattern.regex, 'ig');
      assert.ok(
        rePos.test(tc.pos),
        `Pattern ${pattern.id} should match positive sample: "${tc.pos}"`
      );

      const reNeg = new RegExp(pattern.regex, 'ig');
      assert.strictEqual(
        reNeg.test(tc.neg),
        false,
        `Pattern ${pattern.id} should NOT match negative sample: "${tc.neg}"`
      );
    }

    // Verify bilingual (Indonesian) branch parity on upgraded & newly added prose rules
    const byId = Object.fromEntries(catalog.patterns.map((p) => [p.id, new RegExp(p.regex, 'i')]));
    assert.ok(byId['copy-cadence-rebuttal'].test('Bukan sekadar tabel, melainkan pusat kendali operasional.'));
    assert.equal(byId['copy-cadence-rebuttal'].test('Gunakan indeks komposit, bukan pencarian sekuensial.'), false);
    assert.ok(byId['copy-filler-preamble'].test('Di era digital saat ini, keamanan data menjadi prioritas.'));
    assert.ok(byId['copy-nominalization-bloat'].test('Modul ini melakukan validasi terhadap tanda tangan permintaan.'));
    assert.equal(byId['copy-nominalization-bloat'].test('Modul ini memvalidasi tanda tangan permintaan.'), false);
    assert.ok(byId['copy-anticipatory-rebuttal-calque'].test('Meskipun cepat, bukan berarti indeks ini bebas biaya memori.'));
    assert.ok(byId['copy-anticipatory-rebuttal-calque'].test('Partisi tabel yang mana hal tersebut meningkatkan throughput.'));
    assert.ok(byId['copy-ai-buzzwords'].test('This crucial abstraction elevates throughput.'));
    assert.equal(byId['copy-ai-buzzwords'].test('This abstraction reduces p95 latency.'), false);
    assert.equal(byId['copy-ai-buzzwords'].test('--bg-elevated: #ded8ce; .surface-elevated { color: red; } is-robust'), false);
    assert.equal(
      byId['ui-missing-reduced-motion'].test('@keyframes pulse { from { opacity: 0; } to { opacity: 1; } }\n' + 'a'.repeat(1600) + '\n@media (prefers-reduced-motion: reduce) { * { animation: none; } }'),
      false
    );
    assert.ok(byId['ui-viewport-100vh-mobile'].test('<div className="min-h-screen flex">'));
    assert.equal(byId['ui-viewport-100vh-mobile'].test('<div className="min-h-dvh flex">'), false);
    assert.ok(byId['code-silent-catch'].test('except Exception: pass'));

    const { auditPageSource } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/page-copy-audit.cjs');
    const ctaRes = auditPageSource('<div><button className="bg-blue-600">Save</button><button className="bg-blue-600">Export</button></div>');
    assert.ok(ctaRes.violations.some((v) => v.type === 'MULTIPLE_PRIMARY_CTA'), 'Must catch repeated bg-blue-600 primary CTAs');
  });

  it('guarantees zero codebase contamination in UI references', async () => {
    const files = await fs.readdir(path.join(uiSkillDir, 'references'), { recursive: true });
    for (const file of files) {
      if (typeof file === 'string' && file.endsWith('.md')) {
        const fullPath = path.join(uiSkillDir, 'references', file);
        const content = await fs.readFile(fullPath, 'utf8');
        assert.ok(!content.includes('SAURAN'), `Found project contamination in ${file}`);
        assert.ok(!content.includes('THEME LOCKED:'), `Found forced lock command in ${file}`);
      }
    }
  });

  it('verifies UI delegation to /asc-ui in rules and Enterprise UI Invariants across skills', async () => {
    const ruleContent = await fs.readFile(
      path.join(pluginDir, 'rules', 'agentic-senior-core.md'),
      'utf8'
    );
    assert.ok(
      ruleContent.includes('Frontend & UI work:'),
      'Rule must delegate Frontend & UI work cleanly'
    );
    assert.ok(
      ruleContent.includes('/asc-ui'),
      'Rule must delegate UI details to /asc-ui'
    );
    assert.ok(
      ruleContent.includes('zero data echoing'),
      'Rule delegation summary must reference zero data echoing'
    );

    const uiSkillContent = await fs.readFile(path.join(uiSkillDir, 'SKILL.md'), 'utf8');
    assert.ok(
      uiSkillContent.includes('Shell & action boundary invariants:'),
      'asc-ui/SKILL.md must include Shell & action boundary invariants'
    );
    assert.ok(
      uiSkillContent.includes('Zero data echoing & enterprise tabular rigor:'),
      'asc-ui/SKILL.md must include Zero data echoing & enterprise tabular rigor'
    );
    assert.ok(
      uiSkillContent.includes('Action Boundary & Anti-Echoing Check'),
      'asc-ui/SKILL.md must include Action Boundary & Anti-Echoing Check'
    );
    assert.ok(
      uiSkillContent.includes('Lock Visual Direction on Open-Ended Persuade Redesigns:'),
      'asc-ui/SKILL.md must include Persuade visual direction clarification gate'
    );
    assert.ok(
      uiSkillContent.includes('across all apps including developer tools'),
      'asc-ui/SKILL.md must extend fake-telemetry ban to developer tools'
    );
    assert.ok(
      uiSkillContent.includes('derive versions and measured counts from a single source of truth'),
      'asc-ui/SKILL.md must require SSOT derivation for measured counts'
    );

    const copyDeckContent = await fs.readFile(
      path.join(uiSkillDir, 'references', 'copy-deck.md'),
      'utf8'
    );
    assert.ok(
      copyDeckContent.includes('Single Source of Truth for Measured Values'),
      'copy-deck.md must define Single Source of Truth for Measured Values'
    );

    const dataStructContent = await fs.readFile(
      path.join(uiSkillDir, 'references', 'data-to-structure.md'),
      'utf8'
    );
    assert.ok(
      dataStructContent.includes('Shell Boundary Invariant'),
      'data-to-structure.md must include Shell Boundary Invariant'
    );
    assert.ok(
      dataStructContent.includes('Action Boundary Hierarchy'),
      'data-to-structure.md must include Action Boundary Hierarchy'
    );
    assert.ok(
      dataStructContent.includes('Data Projection Invariant'),
      'data-to-structure.md must include Data Projection Invariant'
    );
    assert.ok(
      dataStructContent.includes('Edge-to-Edge Enterprise Table'),
      'data-to-structure.md must include Edge-to-Edge Enterprise Table'
    );

    const developSkillContent = await fs.readFile(
      path.join(pluginDir, 'skills', 'asc-develop', 'SKILL.md'),
      'utf8'
    );
    assert.ok(
      developSkillContent.includes('layout shell boundaries'),
      'asc-develop/SKILL.md must include layout shell boundaries check'
    );
    assert.ok(
      developSkillContent.includes('single action boundaries'),
      'asc-develop/SKILL.md must include single action boundaries check'
    );
  });

  it('ignores i18n translation keys in page-copy-audit.cjs', () => {
    const { auditPageSource } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/page-copy-audit.cjs');
    const source = `
      export function OrdersPage({ t }) {
        return (
          <main>
            <h1>{t('orders.title')}</h1>
            <button>{i18n.t('actions.saveChanges')}</button>
          </main>
        );
      }
    `;
    const result = auditPageSource(source);
    assert.equal(result.totalViolations, 0, `i18n keys must not trigger copy violations: ${JSON.stringify(result.violations)}`);
  });

  it('detects installed UI kits and CSS tokens in component-registry.cjs', async () => {
    const { scanComponentRegistry } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/component-registry.cjs');
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-ds-detect-'));
    try {
      await fs.writeFile(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ dependencies: { '@mui/material': '^6.0.0', 'lucide-react': '^0.400.0' } }),
        'utf8'
      );
      await fs.mkdir(path.join(tmpDir, 'src', 'app'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, 'src', 'app', 'globals.css'),
        ':root { --primary: 220 90% 56%; --background: 0 0% 100%; --radius: 0.5rem; }\n',
        'utf8'
      );
      const res = scanComponentRegistry(tmpDir);
      assert.ok(res.designSystem.packages.includes('@mui/material'), 'Must detect @mui/material from package.json');
      assert.ok(res.designSystem.cssTokens.includes('--primary'), 'Must detect --primary CSS token');
      assert.match(res.formatted, /\[ASC Design System Active\]/);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('parses lowercase dotted JSX tags, Web Components, JS comparisons, and dynamic .map() loop variables without DATA_ECHO false positives', () => {
    const { auditPageSource } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/page-copy-audit.cjs');
    const cleanSource = `
      const NAV_LINKS = [{ id: 'home', label: 'Home' }];
      export function StudioHero({ activeLayer, dialog, x, obj, y }) {
        if (x < obj.prop && y > 0) return null;
        return (
          <section>
            <nav>
              {NAV_LINKS.map((link) => (
                <a key={link.id} href="#top"><span>{link.label}</span></a>
              ))}
            </nav>
            <div className="drawer">
              {NAV_LINKS.map((link) => (
                <a key={link.id} href="#top"><span>{link.label}</span></a>
              ))}
            </div>
            <motion.div
              key={activeLayer.id}
              aria-labelledby={\`tab-\${activeLayer.id}\`}
            >
              <h2>{activeLayer.title}</h2>
            </motion.div>
            <sl-dialog open={dialog.isOpen}>
              <p>Dialog body</p>
            </sl-dialog>
          </section>
        );
      }
    `;
    const cleanRes = auditPageSource(cleanSource);
    const cleanEchoes = cleanRes.redundancyViolations.filter((v) => v.type === 'DATA_ECHO');
    assert.equal(cleanEchoes.length, 0, `Unexpected DATA_ECHO: ${JSON.stringify(cleanEchoes)}`);

    const echoedSource = `
      export function OrderPanel({ order }) {
        return (
          <section>
            <p>{order.total}</p>
            <span>{order.total}</span>
          </section>
        );
      }
    `;
    const echoRes = auditPageSource(echoedSource);
    assert.ok(echoRes.redundancyViolations.some((v) => v.type === 'DATA_ECHO'), 'Must still catch genuine duplicated child data expressions');
  });

  it('eliminates false positives in copy, comment, button, glassmorphism, and nav-chrome checks', async () => {
    const { evaluateSingleEdit } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/post-edit-eval.cjs');
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-slop-precision-'));
    const prevCfg = process.env.ASC_CONFIG_HOME;
    const tmpCfg = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-slop-precision-cfg-'));
    process.env.ASC_CONFIG_HOME = tmpCfg;

    try {
      const srcDir = path.join(tmpDir, 'src');
      await fs.mkdir(srcDir, { recursive: true });

      // 1. Regex literals and new RegExp(...) must not trigger copy-ai-buzzwords; real prose still must
      const regexFile = path.join(srcDir, 'detector.js');
      const regexCode = 'const BOILERPLATE_RE = /\\b(?:seamlessly?|robust(?:ness)?|cutting-edge)\\b/i;\nconst dyn = new RegExp("seamless|supercharge", "i");\n';
      const regexRes = evaluateSingleEdit('Write', { file_path: regexFile, content: regexCode }, tmpDir, { skipSessionCounter: true });
      assert.equal(regexRes.findings.some((f) => /buzzword/i.test(f)), false, `Unexpected buzzword FP: ${regexRes.findings.join(' | ')}`);

      const proseFile = path.join(srcDir, 'banner.js');
      const proseCode = 'export const tagline = "Our cutting-edge engine supercharges your workflow.";\n';
      const proseRes = evaluateSingleEdit('Write', { file_path: proseFile, content: proseCode }, tmpDir, { skipSessionCounter: true });
      assert.equal(proseRes.findings.some((f) => /buzzword/i.test(f)), true, 'Must still catch real buzzword prose');

      // 2. String literals and .md docs must not trigger code-decorative-banner / code-step-narration; real comments still must
      const strFile = path.join(srcDir, 'fmt.js');
      const strCode = 'const sep = "// =====================";\nconst lbl = "// Step 1: validate";\n';
      const strRes = evaluateSingleEdit('Write', { file_path: strFile, content: strCode }, tmpDir, { skipSessionCounter: true });
      assert.equal(strRes.findings.some((f) => /banner|narration/i.test(f)), false);

      const mdFile = path.join(srcDir, 'guide.md');
      const mdCode = '# Guide\n// =====================\n// Step 1: example\n';
      const mdRes = evaluateSingleEdit('Write', { file_path: mdFile, content: mdCode }, tmpDir, { skipSessionCounter: true });
      assert.equal(mdRes.findings.some((f) => /banner|narration/i.test(f)), false);

      const commentFile = path.join(srcDir, 'worker.py');
      const commentCode = '# =====================\n# Step 2: compute total\nx = 1\n';
      const commentRes = evaluateSingleEdit('Write', { file_path: commentFile, content: commentCode }, tmpDir, { skipSessionCounter: true });
      assert.equal(commentRes.findings.some((f) => /banner/i.test(f)), true);
      assert.equal(commentRes.findings.some((f) => /narration/i.test(f)), true);

      // 3. Icon/square buttons skip ui-fixed-button-width; wide text buttons still caught
      const btnFile = path.join(srcDir, 'Actions.tsx');
      const iconBtn = 'export const A = () => <button className="w-[44px] h-[44px]" aria-label="Close"><svg /></button>;\n';
      const iconRes = evaluateSingleEdit('Write', { file_path: btnFile, content: iconBtn }, tmpDir, { skipSessionCounter: true });
      assert.equal(iconRes.findings.some((f) => /fixed-width button/i.test(f)), false);

      const wideBtn = 'export const B = () => <button className="w-[120px] px-4 py-2">Save</button>;\n';
      const wideRes = evaluateSingleEdit('Write', { file_path: btnFile, content: wideBtn }, tmpDir, { skipSessionCounter: true });
      assert.equal(wideRes.findings.some((f) => /fixed-width button/i.test(f)), true);

      // 4. Opaque sticky header CSS skips ui-glassmorphism; translucent blur still caught
      const cssFile = path.join(srcDir, 'header.css');
      const opaqueCss = '.sticky-bar { background: rgba(15, 23, 42, 0.88); backdrop-filter: blur(8px); }\n';
      const opaqueRes = evaluateSingleEdit('Write', { file_path: cssFile, content: opaqueCss }, tmpDir, { skipSessionCounter: true });
      assert.equal(opaqueRes.findings.some((f) => /glassmorphism/i.test(f)), false);

      const glassCss = '.card { background: rgba(255, 255, 255, 0.12); backdrop-filter: blur(12px); }\n';
      const glassRes = evaluateSingleEdit('Write', { file_path: cssFile, content: glassCss }, tmpDir, { skipSessionCounter: true });
      assert.equal(glassRes.findings.some((f) => /glassmorphism/i.test(f)), true);

      // 5. Chrome components skip page-copy-audit; real page components still audited
      const navFile = path.join(srcDir, 'Navbar.tsx');
      const navCode = 'export function Navbar() { return <nav><h1>This page is used to manage all orders</h1></nav>; }\n';
      const navRes = evaluateSingleEdit('Write', { file_path: navFile, content: navCode }, tmpDir, { skipSessionCounter: true });
      assert.equal(navRes.findings.some((f) => /Page Copy Audit/i.test(f)), false);

      const pageFile = path.join(srcDir, 'DashboardPage.tsx');
      const pageCode = 'export function DashboardPage() { return <main><p>This page is used to manage all orders</p></main>; }\n';
      const pageRes = evaluateSingleEdit('Write', { file_path: pageFile, content: pageCode }, tmpDir, { skipSessionCounter: true });
      assert.equal(pageRes.findings.some((f) => /Page Copy Audit/i.test(f)), true);
    } finally {
      if (prevCfg === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevCfg;
      await fs.rm(tmpDir, { recursive: true, force: true });
      await fs.rm(tmpCfg, { recursive: true, force: true });
    }
  });

  it('enforces advisory microcopy quality checks without inflating blocking totalViolations', async () => {
    const copyDeck = await fs.readFile(path.join(uiSkillDir, 'references', 'copy-deck.md'), 'utf8');
    assert.ok(copyDeck.includes('Terminology Glossary'), 'copy-deck.md must define Terminology Glossary Lock');
    assert.ok(copyDeck.includes('Slot Contracts'), 'copy-deck.md must define Slot Contracts');
    assert.ok(copyDeck.includes('1-Pass Self-Critique Gate'), 'copy-deck.md must include 1-Pass Self-Critique Gate');

    const { auditPageSource } = requireCJS(path.join(pluginDir, 'hooks', 'page-copy-audit.cjs'));
    const badUi = [
      'export function Form() {',
      '  return (',
      '    <section>',
      '      <p>Apakah Anda yakin?</p>',
      '      <p>Terjadi kesalahan!</p>',
      '      <button type="submit">Submit</button>',
      '      <button aria-label="Tutup">OK</button>',
      '    </section>',
      '  );',
      '}',
    ].join('\n');
    const badAudit = auditPageSource(badUi);
    const types = badAudit.microcopyAdvisoryViolations.map((v) => v.type);
    assert.ok(types.includes('VAGUE_CTA_COPY'), 'Must flag generic Submit button');
    assert.ok(types.includes('UNHELPFUL_ERROR_COPY'), 'Must flag unhelpful error copy');
    assert.ok(types.includes('AMBIGUOUS_CONFIRMATION_COPY'), 'Must flag ambiguous confirmation');
    assert.ok(types.includes('OPERATIONAL_EXCLAMATION_FLUFF'), 'Must flag exclamation on error copy');
    assert.equal(badAudit.microcopyAdvisoryViolations.filter((v) => v.type === 'VAGUE_CTA_COPY').length, 1, 'Icon/aria-label button must be skipped');

    const cleanUi = [
      'export function InvoiceForm() {',
      '  return (',
      '    <section>',
      '      <p>Hapus faktur #1042? Data tidak bisa dipulihkan.</p>',
      '      <p>Gagal menyimpan jadwal. Tanggal selesai harus sesudah tanggal mulai.</p>',
      '      <button type="submit">Simpan faktur</button>',
      '    </section>',
      '  );',
      '}',
    ].join('\n');
    const cleanAudit = auditPageSource(cleanUi);
    assert.equal(cleanAudit.totalAdvisoryViolations, 0, 'Specific human-readable copy must pass cleanly');
  });
});
