const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const output = path.resolve(process.argv[2] || 'build-artifacts/hub-review');
const inputs = process.argv.slice(3);
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const runs = new Map();
const expected = new Map();
const save = (name, content) => fs.writeFileSync(path.join(output, name), content);
async function main() {
  const collect = async (title, ...steps) =>
    expected.set(
      title,
      steps.filter((x) => typeof x === 'string'),
    );
  await require('./mock-hub-scenarios.cjs')(collect);
  await require('./mock-hub-flows.cjs')(collect);
  for (const input of inputs.length ? inputs : ['build-artifacts/hub-parity']) {
    const result = read(path.join(input, 'results.json'));
    assert.equal(
      result.groups.flatMap((g) => g.errors).length,
      result.errors.length,
      'unassigned errors',
    );
    // A later run can replace only a whole scenario, never individual screenshots.
    for (const g of result.groups)
      runs.set(g.title, { ...g, input, rows: result.rows.filter((r) => r.group === g.title) });
  }
  fs.mkdirSync(output, { recursive: true });
  const checks = read('build-artifacts/hub-native/native.json');
  const groups = [],
    rows = [];
  for (const [title, steps] of expected) {
    const run = runs.get(title);
    assert.ok(run, 'Missing scenario ' + title);
    assert.deepEqual(run.errors, [], title);
    assert.deepEqual(
      run.actions,
      steps.filter((s) => !s.startsWith('=')),
      title,
    );
    assert.deepEqual(
      run.rows.map((r) => '=' + r.label),
      steps.filter((s) => s.startsWith('=')),
      title,
    );
    groups.push({ title, actions: run.actions });
    for (const row of run.rows) {
      assert.ok(row.equal && row.sameText);
      const name = String(rows.length + 1).padStart(3, '0');
      for (const v of ['design', 'client', 'diff']) {
        const file = path.join(run.input, row.name + '-' + v + '.png');
        fs.copyFileSync(file, path.join(output, name + '-' + v + '.png'));
      }
      rows.push({ ...row, name });
    }
  }
  const total = groups.reduce((n, g) => n + g.actions.length, 0);
  const differences = rows.filter((r) => r.pixels);
  save('results.json', JSON.stringify({ total, groups, rows, checks }, null, 2));
  const data = JSON.stringify({ groups, rows, checks }).replaceAll('<', '\\u003c');
  const template = fs.readFileSync(path.join(__dirname, 'mock-hub-report.html'), 'utf8');
  save(
    'index.html',
    template.replace('/*DATA*/', () => data),
  );
  console.log({
    scenarios: groups.length,
    actions: total,
    captures: rows.length,
    checks: checks.length,
    differences,
  });
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
