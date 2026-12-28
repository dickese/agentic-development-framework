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
  for (const resource of [plugin, command, 'tasks', 'execution-history/opencode',
    '.opencode/plugins/framework/planning.mjs', '.opencode/plugins/framework/github-reference.mjs',
    '.opencode/plugins/framework/operator.mjs', 'specifications/schemas/task.schema.json',
    'specifications/schemas/external-reference.schema.json', 'skills/global/context-engineering/SKILL.md']) {
    assert.ok(existsSync(file(resource)), resource);
  }
  for (const resource of ['.opencode/plugins/framework/planning.mjs', '.opencode/plugins/framework/github-reference.mjs',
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
    'specifications/schemas/external-reference.schema.json'];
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
