import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const installer = fileURLToPath(new URL('./install.mjs', import.meta.url));
const plugin = '.opencode/plugins/framework/index.mjs';
const command = '.opencode/commands/framework.md';
const manifestPath = '.opencode/framework-install.json';
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');

function fixture(t) {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'framework-install-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = path.join(root, 'workspace');
  mkdirSync(workspace);
  return { root, workspace, file: (name) => path.join(workspace, name),
    run: (...args) => spawnSync(process.execPath, [installer, workspace, ...args], { encoding: 'utf8' }) };
}

test('installer previews and installs only canonical resources, preserving project configuration', (t) => {
  const { file, run } = fixture(t);
  mkdirSync(file('.opencode'));
  writeFileSync(file('.opencode/framework.json'), '{"project":"fixture"}');

  const preview = run();
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(existsSync(file(plugin)), false);
  assert.equal(existsSync(file('.opencode/framework-install.json')), false);

  const apply = run('--apply');
  assert.equal(apply.status, 0, apply.stderr);
  const manifest = JSON.parse(readFileSync(file('.opencode/framework-install.json'), 'utf8'));
  assert.match(manifest.source_revision, /^[a-f0-9]{40,64}$/);
  assert.deepEqual(JSON.parse(apply.stdout).counts.files, { create: 51 });
  assert.equal(Object.keys(manifest.files).length, 51);
  for (const resource of [plugin, command, 'tasks', 'execution-history/opencode',
    '.opencode/plugins/framework/planning.mjs', '.opencode/plugins/framework/github-reference.mjs',
    '.opencode/plugins/framework/operator.mjs', 'specifications/schemas/task.schema.json',
    'specifications/schemas/feature.schema.json', 'specifications/schemas/implementation-spec.schema.json',
    'specifications/schemas/external-reference.schema.json', 'skills/global/context-engineering/SKILL.md']) {
    assert.ok(existsSync(file(resource)), resource);
  }
  for (const resource of ['.opencode/plugins/framework/planning.mjs', '.opencode/plugins/framework/github-reference.mjs',
    'specifications/schemas/feature.schema.json', 'specifications/schemas/implementation-spec.schema.json',
    'specifications/schemas/external-reference.schema.json']) {
    assert.ok(Object.hasOwn(manifest.files, resource), `manifest owns ${resource}`);
    assert.equal(sha(readFileSync(file(resource))), manifest.files[resource].sha256);
  }
  assert.equal(existsSync(file('.opencode/plugins/framework/install.mjs')), false);
  assert.equal(existsSync(file('templates/task.yaml')), false);
  assert.equal(readFileSync(file('.opencode/framework.json'), 'utf8'), '{"project":"fixture"}');
  assert.equal(run('--apply').status, 0);

  writeFileSync(file(command), 'local edit');
  rmSync(file(plugin));
  const conflict = run('--apply');
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stdout + conflict.stderr, /framework\.md/);
  assert.equal(readFileSync(file(command), 'utf8'), 'local edit');
  assert.equal(existsSync(file(plugin)), false, 'preflight conflict blocks unrelated installation');
});

test('installer refuses a linked destination and missing source revision', (t) => {
  const { root, file, run } = fixture(t);
  const outside = path.join(root, 'outside');
  mkdirSync(outside);
  const badRevision = run('--apply', '--revision', 'invalid-bootstrap-test-revision');
  assert.notEqual(badRevision.status, 0);
  assert.equal(existsSync(file('.opencode')), false);

  symlinkSync(outside, file('.opencode'), process.platform === 'win32' ? 'junction' : 'dir');
  const linked = run('--apply');
  assert.notEqual(linked.status, 0);
  assert.match(linked.stdout + linked.stderr, /\.opencode/);
  assert.equal(existsSync(path.join(outside, 'framework-install.json')), false);
  assert.equal(existsSync(path.join(outside, 'plugins')), false);
  assert.equal(existsSync(file('tasks')), false);
});

test('explicit adoption migrates only known bytes and records canonical ownership', (t) => {
  const fresh = fixture(t);
  assert.equal(fresh.run('--apply').status, 0);
  const manifest = JSON.parse(readFileSync(fresh.file(manifestPath)));
  const source = path.join(fresh.root, 'source');
  const adoptionPath = path.join(source, 'adapters/opencode/adoptions/test-adoption.json');
  mkdirSync(path.dirname(adoptionPath), { recursive: true });
  const localInstaller = path.join(source, 'adapters/opencode/install.mjs');
  copyFileSync(installer, localInstaller);
  for (const [target, entry] of Object.entries(manifest.files)) {
    const file = path.join(source, entry.source);
    mkdirSync(path.dirname(file), { recursive: true });
    copyFileSync(fresh.file(target), file);
  }
  const schema = 'specifications/schemas/task.schema.json';
  const skill = 'skills/global/context-engineering/SKILL.md';
  const old = { [schema]: 'old schema', [skill]: 'old skill' };
  writeFileSync(adoptionPath, JSON.stringify({
    ...Object.fromEntries(Object.entries(manifest.files).map(([name, entry]) => [name, entry.sha256])),
    ...Object.fromEntries(Object.entries(old).map(([name, bytes]) => [name, sha(bytes)])) }));
  const git = (...args) => execFileSync('git', args, { cwd: source, stdio: 'pipe' });
  git('init');
  git('add', '--', 'adapters', 'skills', 'specifications');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'fixture release');

  const target = fixture(t);
  for (const [name, bytes] of Object.entries({ ...old,
    [command]: readFileSync(fresh.file(command)), '.opencode/framework.json': 'project config' })) {
    mkdirSync(path.dirname(target.file(name)), { recursive: true });
    writeFileSync(target.file(name), bytes);
  }
  const run = (...args) => spawnSync(process.execPath, [localInstaller, target.workspace, ...args], { encoding: 'utf8' });
  const optIn = ['--adopt', 'test-adoption'];
  assert.deepEqual(JSON.parse(run().stdout).counts.files,
    { create: Object.keys(manifest.files).length - 3, reuse: 1, conflict: 2 });
  const preview = run(...optIn);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(JSON.parse(preview.stdout).counts.files.migrate, 2);
  assert.equal(JSON.parse(preview.stdout).counts.files.adopt, 1);
  assert.equal(readFileSync(target.file(skill), 'utf8'), old[skill]);
  assert.equal(existsSync(target.file(manifestPath)), false);

  writeFileSync(target.file(skill), 'unreviewed local edit');
  assert.equal(run(...optIn, '--apply').status, 1);
  assert.equal(readFileSync(target.file(schema), 'utf8'), old[schema]);
  assert.equal(readFileSync(target.file(skill), 'utf8'), 'unreviewed local edit');
  writeFileSync(target.file(skill), old[skill]);

  const preload = path.join(target.root, 'fail-manifest.mjs');
  writeFileSync(preload, `
    import fs from 'node:fs';
    import path from 'node:path';
    import { syncBuiltinESMExports } from 'node:module';
    const write = fs.writeFileSync;
    fs.writeFileSync = (file, ...args) => {
      if (path.basename(file).startsWith('.framework-install.json.')) throw new Error('Injected manifest failure');
      return write(file, ...args);
    };
    syncBuiltinESMExports();
  `);
  const interrupted = spawnSync(process.execPath,
    ['--import', pathToFileURL(preload).href, localInstaller, target.workspace, ...optIn, '--apply'], { encoding: 'utf8' });
  assert.equal(interrupted.status, 1);
  assert.match(interrupted.stderr, /Injected manifest failure/);
  assert.equal(existsSync(target.file(manifestPath)), false);
  assert.equal(sha(readFileSync(target.file(skill))), manifest.files[skill].sha256);
  const apply = run(...optIn, '--apply');
  assert.equal(apply.status, 0, apply.stderr);
  const installed = JSON.parse(readFileSync(target.file(manifestPath)));
  assert.equal(Object.keys(installed.files).length, Object.keys(manifest.files).length);
  for (const [name, entry] of Object.entries(installed.files)) {
    assert.equal(sha(readFileSync(target.file(name))), entry.sha256);
    assert.equal(sha(git('show', `${installed.source_revision}:${entry.source}`)), entry.sha256);
  }
  assert.equal(readFileSync(target.file('.opencode/framework.json'), 'utf8'), 'project config');
  assert.deepEqual(JSON.parse(run().stdout).counts.files, { 'reuse-owned': Object.keys(installed.files).length });

  const unowned = 'local file with a forged ownership record';
  writeFileSync(target.file(command), unowned);
  installed.files[command].sha256 = sha(unowned);
  writeFileSync(target.file(manifestPath), JSON.stringify(installed));
  const forged = run(...optIn, '--apply');
  assert.equal(forged.status, 1);
  assert.match(forged.stdout, /Manifest entry does not match its canonical source/);
  assert.equal(readFileSync(target.file(command), 'utf8'), unowned);
});

test('phase 2 adoption plan stays valid as resources grow and never claims unlisted new resources', (t) => {
  const { file, run } = fixture(t);
  const adoption = JSON.parse(readFileSync(fileURLToPath(new URL('./adoptions/photo-app-phase2.json', import.meta.url)), 'utf8'));
  const added = ['.opencode/plugins/framework/planning.mjs', '.opencode/plugins/framework/github-reference.mjs',
    '.opencode/plugins/framework/worktree.mjs', '.opencode/plugins/framework/verification-integrity.mjs',
    '.opencode/plugins/framework/dependency-integration.mjs',
    'specifications/schemas/external-reference.schema.json', 'specifications/schemas/feature.schema.json',
    'specifications/schemas/implementation-spec.schema.json'];
  assert.equal(Object.keys(adoption).length, 43);
  for (const rel of added) assert.equal(Object.hasOwn(adoption, rel), false, rel);

  const preview = run('--adopt', 'photo-app-phase2');
  assert.equal(preview.status, 0, preview.stderr);
  const report = JSON.parse(preview.stdout);
  assert.deepEqual(report.counts.files, { create: Object.keys(adoption).length + added.length });
  assert.equal(report.adoption, 'photo-app-phase2');

  // An existing unowned copy of a new resource that differs from the pinned bytes conflicts; it is not adopted.
  mkdirSync(path.dirname(file(added[0])), { recursive: true });
  writeFileSync(file(added[0]), 'unowned local planning module');
  const conflict = run('--adopt', 'photo-app-phase2');
  assert.notEqual(conflict.status, 0);
  assert.match(conflict.stdout, /EXISTING_FILE_CONFLICT/);
  assert.match(conflict.stdout, /differs and is not installer-owned/);
  assert.equal(readFileSync(file(added[0]), 'utf8'), 'unowned local planning module');

  // An existing identical copy is reused without being claimed when it is not in the adoption plan.
  const canonical = fixture(t);
  assert.equal(canonical.run('--apply').status, 0);
  writeFileSync(file(added[0]), readFileSync(canonical.file(added[0])));
  const identical = run();
  assert.equal(identical.status, 0, identical.stderr);
  assert.equal(JSON.parse(identical.stdout).counts.files.reuse, 1);
  assert.equal(JSON.parse(identical.stdout).files.find(({ path: name }) => name === added[0]).owned_after, false);
});

test('upgrade from a pre-Issue9 43-resource install to the 51-resource set validates the historical manifest strictly', (t) => {
  const seed = fixture(t);
  const seedApply = seed.run('--apply');
  assert.equal(seedApply.status, 0, seedApply.stderr);
  const fullManifest = JSON.parse(readFileSync(seed.file(manifestPath), 'utf8'));
  assert.equal(Object.keys(fullManifest.files).length, 51);
  const targetOf = (source) => Object.entries(fullManifest.files).find(([, entry]) => entry.source === source)[0];
  const addedSources = ['adapters/opencode/planning.mjs', 'adapters/opencode/github-reference.mjs',
    'adapters/opencode/worktree.mjs', 'adapters/opencode/verification-integrity.mjs',
    'adapters/opencode/dependency-integration.mjs',
    'specifications/schemas/external-reference.schema.json', 'specifications/schemas/feature.schema.json',
    'specifications/schemas/implementation-spec.schema.json'];

  // Commit A is a genuine pre-Issue9 revision: its installer manages the 43 earlier resources and its tree lacks the five later ones.
  const source = path.join(seed.root, 'source');
  const localInstaller = path.join(source, 'adapters/opencode/install.mjs');
  mkdirSync(path.dirname(localInstaller), { recursive: true });
  for (const [rel, entry] of Object.entries(fullManifest.files)) {
    const file = path.join(source, entry.source);
    mkdirSync(path.dirname(file), { recursive: true });
    copyFileSync(seed.file(rel), file);
  }
  const currentInstaller = readFileSync(installer, 'utf8');
  const preIssue9Installer = currentInstaller
    .replace(/const SCHEMAS = \[[\s\S]*?\];/, "const SCHEMAS = ['specifications/schemas/task.schema.json'];")
    .replace(/const RUNTIME = \[[\s\S]*?\];/,
      "const RUNTIME = ['index.mjs', 'artifacts.mjs', 'governance.mjs', 'allocation.mjs', 'orchestrator.mjs', 'engineering.mjs', 'operator.mjs'];");
  assert.notEqual(preIssue9Installer, currentInstaller);
  writeFileSync(localInstaller, preIssue9Installer);
  for (const sourcePath of addedSources) rmSync(path.join(source, sourcePath));
  const git = (...args) => execFileSync('git', args, { cwd: source, stdio: 'pipe' });
  git('init');
  git('add', '--', 'adapters', 'skills', 'specifications');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'pre-Issue9 release');
  const commitA = git('rev-parse', 'HEAD').toString('utf8').trim();

  const target = fixture(t);
  const runSource = (...args) => spawnSync(process.execPath, [localInstaller, target.workspace, ...args], { encoding: 'utf8' });
  const installA = runSource('--revision', commitA, '--apply');
  assert.equal(installA.status, 0, installA.stderr);
  const manifestA = JSON.parse(readFileSync(target.file(manifestPath), 'utf8'));
  assert.equal(manifestA.source_revision, commitA);
  assert.equal(Object.keys(manifestA.files).length, 43);
  for (const sourcePath of addedSources) assert.equal(existsSync(target.file(targetOf(sourcePath))), false);

  // Commit B adds the Issue #9 runtime, the external-reference schema, and the planning schemas.
  writeFileSync(localInstaller, currentInstaller);
  for (const sourcePath of addedSources) {
    const file = path.join(source, sourcePath);
    mkdirSync(path.dirname(file), { recursive: true });
    copyFileSync(seed.file(targetOf(sourcePath)), file);
  }
  git('add', '--', 'adapters', 'skills', 'specifications');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', '51-resource release');
  const commitB = git('rev-parse', 'HEAD').toString('utf8').trim();

  // The historical manifest is validated against commit A's installer and tree, not commit B's resource list.
  const previewAB = runSource('--revision', commitB);
  assert.equal(previewAB.status, 0, previewAB.stderr);
  const reportAB = JSON.parse(previewAB.stdout);
  assert.equal(reportAB.previously_installed_revision, commitA);
  assert.deepEqual(reportAB.issues, []);
  assert.deepEqual(reportAB.counts.files, { 'reuse-owned': 43, create: 8 });
  assert.equal(reportAB.manifest.owned_files, 51);
  for (const sourcePath of addedSources) {
    const entry = reportAB.files.find(({ path: rel }) => rel === targetOf(sourcePath));
    assert.equal(entry.action, 'create');
    assert.equal(entry.owned_after, true);
  }

  // A historical manifest may record a legitimate subset: dropping an entry only relinquishes ownership.
  const manifestBytes = readFileSync(target.file(manifestPath));
  const taskSchema = 'specifications/schemas/task.schema.json';
  const dropped = structuredClone(manifestA);
  delete dropped.files[taskSchema];
  writeFileSync(target.file(manifestPath), JSON.stringify(dropped));
  const subsetPreview = runSource('--revision', commitB);
  assert.equal(subsetPreview.status, 0, subsetPreview.stderr);
  const subsetReport = JSON.parse(subsetPreview.stdout);
  assert.deepEqual(subsetReport.issues, []);
  assert.equal(subsetReport.previously_installed_revision, commitA);
  assert.equal(subsetReport.manifest.owned_files, 50);
  assert.deepEqual(subsetReport.counts.files, { 'reuse-owned': 42, reuse: 1, create: 8 });
  const droppedEntry = subsetReport.files.find(({ path: rel }) => rel === taskSchema);
  assert.equal(droppedEntry.action, 'reuse');
  assert.equal(droppedEntry.owned_after, false);
  // The dropped file is now unowned: differing bytes conflict instead of being overwritten.
  const taskSchemaBytes = readFileSync(target.file(taskSchema));
  writeFileSync(target.file(taskSchema), 'dropped entry local edit');
  const droppedConflict = runSource('--revision', commitB, '--apply');
  assert.equal(droppedConflict.status, 1);
  assert.match(droppedConflict.stdout, /EXISTING_FILE_CONFLICT/);
  assert.match(droppedConflict.stdout, /differs and is not installer-owned/);
  assert.equal(readFileSync(target.file(taskSchema), 'utf8'), 'dropped entry local edit');
  writeFileSync(target.file(taskSchema), taskSchemaBytes);

  // Historical validation stays strict: forged digests, forged entries for paths absent at commit A, and forged
  // ownership of a path in commit A's tree that is not an installer-managed target are rejected.
  const forged = [
    [(() => { const copy = structuredClone(manifestA);
      copy.files['specifications/schemas/task.schema.json'].sha256 = '0'.repeat(64);
      return copy; })(), /Manifest entry does not match its canonical source: specifications\/schemas\/task\.schema\.json/],
    [(() => { const copy = structuredClone(manifestA);
      copy.files['.opencode/plugins/framework/planning.mjs'] = { source: 'adapters/opencode/planning.mjs',
        sha256: fullManifest.files['.opencode/plugins/framework/planning.mjs'].sha256 };
      return copy; })(), /Manifest entry does not match its canonical source: \.opencode\/plugins\/framework\/planning\.mjs/],
    [(() => { const copy = structuredClone(manifestA);
      copy.files['.opencode/plugins/framework/install.mjs'] = { source: 'adapters/opencode/install.mjs',
        sha256: sha(git('show', `${commitA}:adapters/opencode/install.mjs`)) };
      return copy; })(), /Manifest entry does not match its canonical source: \.opencode\/plugins\/framework\/install\.mjs/],
  ];
  for (const [tampered, pattern] of forged) {
    writeFileSync(target.file(manifestPath), JSON.stringify(tampered));
    const rejected = runSource('--revision', commitB, '--apply');
    assert.equal(rejected.status, 1);
    assert.match(rejected.stdout, /INVALID_MANIFEST/);
    assert.match(rejected.stdout, pattern);
  }
  writeFileSync(target.file(manifestPath), manifestBytes);

  const applyB = runSource('--revision', commitB, '--apply');
  assert.equal(applyB.status, 0, applyB.stderr);
  const manifestB = JSON.parse(readFileSync(target.file(manifestPath), 'utf8'));
  assert.equal(manifestB.source_revision, commitB);
  assert.equal(Object.keys(manifestB.files).length, 51);
  for (const [rel, entry] of Object.entries(manifestB.files)) {
    assert.equal(sha(readFileSync(target.file(rel))), entry.sha256);
    assert.equal(sha(git('show', `${commitB}:${entry.source}`)), entry.sha256);
  }
  for (const sourcePath of addedSources) assert.ok(Object.hasOwn(manifestB.files, targetOf(sourcePath)), sourcePath);

  // Post-apply preview at the same revision is idempotent: every resource is owned and reused.
  const again = runSource('--revision', commitB);
  assert.equal(again.status, 0, again.stderr);
  const againReport = JSON.parse(again.stdout);
  assert.deepEqual(againReport.issues, []);
  assert.deepEqual(againReport.counts.files, { 'reuse-owned': 51 });
  assert.ok(againReport.files.every(({ owned_after: owned }) => owned));

  // A modified installer-owned file is never overwritten or silently accepted.
  const manifestBBytes = readFileSync(target.file(manifestPath));
  const tampered = target.file('.opencode/commands/framework.md');
  writeFileSync(tampered, 'tampered owned file');
  const conflict = runSource('--revision', commitB, '--apply');
  assert.equal(conflict.status, 1);
  assert.match(conflict.stdout, /EXISTING_FILE_CONFLICT/);
  assert.match(conflict.stdout, /differs from the previously installed manifest digest/);
  assert.equal(readFileSync(tampered, 'utf8'), 'tampered owned file');
  assert.deepEqual(readFileSync(target.file(manifestPath)), manifestBBytes);
});

test('partial-ownership installs produce subset manifests that validate on later previews and upgrades', (t) => {
  const seed = fixture(t);
  const seedApply = seed.run('--apply');
  assert.equal(seedApply.status, 0, seedApply.stderr);
  const fullManifest = JSON.parse(readFileSync(seed.file(manifestPath), 'utf8'));
  assert.equal(Object.keys(fullManifest.files).length, 51);

  // Fixture source repository holding the current 51 resources; the local installer derives its root from its own path.
  const source = path.join(seed.root, 'source');
  const localInstaller = path.join(source, 'adapters/opencode/install.mjs');
  mkdirSync(path.dirname(localInstaller), { recursive: true });
  copyFileSync(installer, localInstaller);
  for (const [rel, entry] of Object.entries(fullManifest.files)) {
    const file = path.join(source, entry.source);
    mkdirSync(path.dirname(file), { recursive: true });
    copyFileSync(seed.file(rel), file);
  }
  const git = (...args) => execFileSync('git', args, { cwd: source, stdio: 'pipe' });
  git('init');
  git('add', '--', 'adapters', 'skills', 'specifications');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'fixture release');
  const commit1 = git('rev-parse', 'HEAD').toString('utf8').trim();

  // Pre-existing unowned files: one byte-identical and three differing only in CRLF line endings.
  const unownedIdentical = 'specifications/schemas/task.schema.json';
  const unownedCrlf = ['skills/global/skill-selection/SKILL.md', '.opencode/agents/framework-reviewer.md',
    '.opencode/plugins/framework/index.mjs'];
  const toCrlf = (bytes) => Buffer.from(bytes.toString('latin1').replace(/\r\n/g, '\n').replace(/\n/g, '\r\n'), 'latin1');
  const target = fixture(t);
  for (const rel of [unownedIdentical, ...unownedCrlf]) {
    const canonical = readFileSync(seed.file(rel));
    const existing = rel === unownedIdentical ? canonical : toCrlf(canonical);
    if (rel !== unownedIdentical) assert.equal(existing.equals(canonical), false, `fixture ${rel} differs only by line endings`);
    mkdirSync(path.dirname(target.file(rel)), { recursive: true });
    writeFileSync(target.file(rel), existing);
  }
  const run = (...args) => spawnSync(process.execPath, [localInstaller, target.workspace, ...args], { encoding: 'utf8' });

  const preview = run('--revision', commit1);
  assert.equal(preview.status, 0, preview.stderr);
  const firstReport = JSON.parse(preview.stdout);
  assert.deepEqual(firstReport.issues, []);
  assert.equal(firstReport.manifest.owned_files, 47);
  assert.deepEqual(firstReport.counts.files, { create: 47, reuse: 1, 'reuse-line-endings': 3 });
  assert.equal(existsSync(target.file(manifestPath)), false);

  const apply = run('--revision', commit1, '--apply');
  assert.equal(apply.status, 0, apply.stderr);
  const manifest = JSON.parse(readFileSync(target.file(manifestPath), 'utf8'));
  assert.equal(manifest.source_revision, commit1);
  assert.equal(Object.keys(manifest.files).length, 47);
  for (const rel of [unownedIdentical, ...unownedCrlf]) {
    assert.equal(Object.hasOwn(manifest.files, rel), false, `manifest omits unowned ${rel}`);
  }

  // The next preview must accept the installer's own subset manifest instead of reporting INVALID_MANIFEST.
  const second = run('--revision', commit1);
  assert.equal(second.status, 0, second.stderr);
  const secondReport = JSON.parse(second.stdout);
  assert.deepEqual(secondReport.issues, []);
  assert.equal(secondReport.previously_installed_revision, commit1);
  assert.equal(secondReport.manifest.owned_files, 47);
  assert.deepEqual(secondReport.counts.files, { 'reuse-owned': 47, reuse: 1, 'reuse-line-endings': 3 });
  assert.equal(secondReport.files.find(({ path: rel }) => rel === unownedIdentical).action, 'reuse');
  assert.equal(secondReport.files.find(({ path: rel }) => rel === unownedIdentical).owned_after, false);
  for (const rel of unownedCrlf) {
    const entry = secondReport.files.find(({ path: name }) => name === rel);
    assert.equal(entry.action, 'reuse-line-endings');
    assert.equal(entry.owned_after, false);
  }

  // Re-applying at the same revision keeps the same subset and stable idempotent counts.
  const reapply = run('--revision', commit1, '--apply');
  assert.equal(reapply.status, 0, reapply.stderr);
  assert.equal(Object.keys(JSON.parse(readFileSync(target.file(manifestPath), 'utf8')).files).length, 47);
  const third = run('--revision', commit1);
  assert.equal(third.status, 0, third.stderr);
  assert.deepEqual(JSON.parse(third.stdout).issues, []);
  assert.deepEqual(JSON.parse(third.stdout).counts.files, { 'reuse-owned': 47, reuse: 1, 'reuse-line-endings': 3 });

  // A newer revision validates the subset manifest against commit1 and updates owned files only.
  const upgraded = path.join(source, 'adapters/opencode/commands/framework.md');
  writeFileSync(upgraded, `${readFileSync(upgraded, 'utf8')}\n<!-- fixture upgrade -->\n`);
  git('add', '--', 'adapters', 'skills', 'specifications');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'fixture upgrade');
  const commit2 = git('rev-parse', 'HEAD').toString('utf8').trim();
  assert.notEqual(commit2, commit1);
  const upgradePreview = run('--revision', commit2);
  assert.equal(upgradePreview.status, 0, upgradePreview.stderr);
  const upgradeReport = JSON.parse(upgradePreview.stdout);
  assert.deepEqual(upgradeReport.issues, []);
  assert.equal(upgradeReport.previously_installed_revision, commit1);
  assert.equal(upgradeReport.manifest.owned_files, 47);
  assert.deepEqual(upgradeReport.counts.files, { update: 1, 'reuse-owned': 46, reuse: 1, 'reuse-line-endings': 3 });
  const upgradeApply = run('--revision', commit2, '--apply');
  assert.equal(upgradeApply.status, 0, upgradeApply.stderr);
  const upgradedManifest = JSON.parse(readFileSync(target.file(manifestPath), 'utf8'));
  assert.equal(upgradedManifest.source_revision, commit2);
  assert.equal(Object.keys(upgradedManifest.files).length, 47);
  const afterUpgrade = run('--revision', commit2);
  assert.equal(afterUpgrade.status, 0, afterUpgrade.stderr);
  assert.deepEqual(JSON.parse(afterUpgrade.stdout).issues, []);
  assert.deepEqual(JSON.parse(afterUpgrade.stdout).counts.files, { 'reuse-owned': 47, reuse: 1, 'reuse-line-endings': 3 });
});

test('a historical 13-entry subset manifest with canonical entries is accepted and preview proceeds', (t) => {
  const seed = fixture(t);
  assert.equal(seed.run('--apply').status, 0);
  const fullManifest = JSON.parse(readFileSync(seed.file(manifestPath), 'utf8'));
  const source = path.join(seed.root, 'source');
  const localInstaller = path.join(source, 'adapters/opencode/install.mjs');
  mkdirSync(path.dirname(localInstaller), { recursive: true });
  copyFileSync(installer, localInstaller);
  for (const [rel, entry] of Object.entries(fullManifest.files)) {
    const file = path.join(source, entry.source);
    mkdirSync(path.dirname(file), { recursive: true });
    copyFileSync(seed.file(rel), file);
  }
  const git = (...args) => execFileSync('git', args, { cwd: source, stdio: 'pipe' });
  git('init');
  git('add', '--', 'adapters', 'skills', 'specifications');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'partial ownership release');
  const revision = git('rev-parse', 'HEAD').toString('utf8').trim();

  // 13 canonical entries with correct digests, referencing the previous fixture revision.
  const subset = Object.fromEntries(Object.entries(fullManifest.files).slice(0, 13));
  assert.equal(Object.keys(subset).length, 13);
  const target = fixture(t);
  mkdirSync(path.dirname(target.file(manifestPath)), { recursive: true });
  writeFileSync(target.file(manifestPath), JSON.stringify({
    schema_version: 1, source_revision: revision, requested_revision: revision,
    installed_at: new Date().toISOString(), files: subset }));
  const run = (...args) => spawnSync(process.execPath, [localInstaller, target.workspace, ...args], { encoding: 'utf8' });
  const preview = run('--revision', revision);
  assert.equal(preview.status, 0, preview.stderr);
  const report = JSON.parse(preview.stdout);
  assert.deepEqual(report.issues, []);
  assert.equal(report.previously_installed_revision, revision);
  assert.equal(report.manifest.owned_files, 51);
  assert.deepEqual(report.counts.files, { restore: 13, create: 38 });

  const apply = run('--revision', revision, '--apply');
  assert.equal(apply.status, 0, apply.stderr);
  assert.equal(Object.keys(JSON.parse(readFileSync(target.file(manifestPath), 'utf8')).files).length, 51);
  const again = run('--revision', revision);
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(JSON.parse(again.stdout).counts.files, { 'reuse-owned': 51 });
});

test('fresh install ships every schema planning loads, and the installed runtime inspects Feature and implementation-spec YAML', (t) => {
  const { workspace, file, run } = fixture(t);
  const apply = run('--apply');
  assert.equal(apply.status, 0, apply.stderr);
  const manifest = JSON.parse(readFileSync(file(manifestPath), 'utf8'));
  assert.equal(Object.keys(manifest.files).length, 51);
  for (const name of ['task', 'feature', 'implementation-spec', 'external-reference']) {
    const rel = `specifications/schemas/${name}.schema.json`;
    assert.ok(existsSync(file(rel)), rel);
    assert.ok(Object.hasOwn(manifest.files, rel), `manifest owns ${rel}`);
    assert.equal(sha(readFileSync(file(rel))), manifest.files[rel].sha256);
  }
  // The installed plugin resolves npm packages from its own directory (after `npm ci`); reuse the adapter's installed packages.
  symlinkSync(fileURLToPath(new URL('./node_modules', import.meta.url)), file('.opencode/plugins/framework/node_modules'),
    process.platform === 'win32' ? 'junction' : 'dir');
  const installedRuntime = ['worktree.mjs', 'verification-integrity.mjs', 'dependency-integration.mjs']
    .map((name) => pathToFileURL(file(`.opencode/plugins/framework/${name}`)).href);
  const imports = spawnSync(process.execPath, ['--input-type=module', '-e',
    `await Promise.all(${JSON.stringify(installedRuntime)}.map((url) => import(url)));`], { cwd: workspace, encoding: 'utf8' });
  assert.equal(imports.status, 0, imports.stderr);

  const write = (rel, body) => { mkdirSync(path.dirname(file(rel)), { recursive: true }); writeFileSync(file(rel), body); };
  const implementation = `schema_version: "1.0"
implementation:
  id: IMPL-FEAT-001-BE
  feature_id: FEAT-001
  repository: backend
  repository_role: backend
  status: draft
  source_refs:
    design: project-docs/features/FEAT-001/design.md
    requirements:
      - project-docs/requirements/FR-001-example.md
  scope:
    in:
      - src/example.ts
    out: []
  interfaces: []
  validation:
    checks:
      - unit
`;
  write('project-docs/requirements/FR-001-example.md', '# FR-001: Example\n\nOutcome.\n');
  write('project-docs/features/FEAT-001/design.md', '# FEAT-001 design\n');
  write('project-docs/features/FEAT-001/implementation-spec.yaml', implementation);
  write('project-docs/features/FEAT-001.yaml', `schema_version: "1.0"
feature:
  id: FEAT-001
  title: Example feature
  status: draft
  requirements:
    - id: FR-001
      path: project-docs/requirements/FR-001-example.md
      version: "1"
  design:
    path: project-docs/features/FEAT-001/design.md
    version: "1"
  adr_refs: []
  implementations:
    - id: IMPL-FEAT-001-BE
      repository: backend
      path: project-docs/features/FEAT-001/implementation-spec.yaml
      status: draft
  tasks:
    - id: TASK-001
      path: tasks/TASK-001.yaml
`);
  write('tasks/TASK-001.yaml', JSON.stringify({ schema_version: '1.0', task: {
    id: 'TASK-001', status: 'draft', type: 'implementation', repository: 'repo', title: 'Task TASK-001',
    scope: { in: ['a.txt'], out: [] }, acceptance_criteria: [{ id: 'AC-1', description: 'a.txt exists' }],
    dependencies: [], execution: { strategy: 'dynamic', allocation: { required_capabilities: ['test'] },
      workspace: { isolation: 'git-worktree', write_scope: ['repo/a.txt'] } },
    verification: { profile: 'low', risk_level: 'low', required: [] } } }));
  write('requests/feature-inspect.json', JSON.stringify({
    entry: { kind: 'feature', id: 'FEAT-001', path: 'project-docs/features/FEAT-001.yaml' } }));

  const operator = file('.opencode/plugins/framework/operator.mjs');
  const inspect = () => spawnSync(process.execPath, [operator, 'plan-inspect', 'requests/feature-inspect.json'],
    { cwd: workspace, encoding: 'utf8' });
  const ok = inspect();
  assert.equal(ok.status, 0, ok.stderr);
  const view = JSON.parse(ok.stdout);
  // Feature expansion validates feature.schema.json and the YAML implementation document against implementation-spec.schema.json.
  assert.deepEqual(view.artifacts.map(({ kind }) => kind).sort(), ['design', 'feature', 'implementation', 'requirement', 'task']);
  const spec = view.artifacts.find(({ kind }) => kind === 'implementation');
  assert.equal(spec.id, 'IMPL-FEAT-001-BE');
  assert.equal(spec.revision, sha(readFileSync(file('project-docs/features/FEAT-001/implementation-spec.yaml'))));
  assert.equal(view.basis.length, 64);

  // The installed implementation-spec schema is enforced, not merely present: dropping its required validation section fails inspection.
  write('project-docs/features/FEAT-001/implementation-spec.yaml', implementation.replace(/  validation:[\s\S]*$/, ''));
  const invalid = inspect();
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /Invalid implementation artifact: IMPL-FEAT-001-BE/);
});

test('installer preserves the previous manifest if a reused owned resource changes during apply', (t) => {
  const { root, workspace, file, run } = fixture(t);
  const first = run('--apply');
  assert.equal(first.status, 0, first.stderr);
  const manifest = file('.opencode/framework-install.json');
  const previous = readFileSync(manifest);
  const preload = path.join(root, 'change-resource.mjs');
  // Inject the change at manifest staging so there is no timing dependency.
  writeFileSync(preload, `
    import fs from 'node:fs';
    import path from 'node:path';
    import { syncBuiltinESMExports } from 'node:module';
    const write = fs.writeFileSync;
    fs.writeFileSync = (file, ...args) => {
      if (path.basename(file).startsWith('.framework-install.json.')) {
        write(${JSON.stringify(file(command))}, 'changed after preflight');
      }
      return write(file, ...args);
    };
    syncBuiltinESMExports();
  `);
  const apply = spawnSync(process.execPath, ['--import', pathToFileURL(preload).href, installer, workspace, '--apply'], { encoding: 'utf8' });
  assert.notEqual(apply.status, 0);
  assert.match(apply.stderr, /Installed resource changed during apply: .*framework\.md/);
  assert.deepEqual(readFileSync(manifest), previous);
  assert.equal(readFileSync(file(command), 'utf8'), 'changed after preflight');
});
