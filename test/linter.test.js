/**
 * Automated tests for OneLint's core logic.
 * Run with: node test/linter.test.js
 */
var fs = require('fs');
var path = require('path');
var assert = require('assert');
var lint = require('../linter.js').lint;

var passed = 0;
var failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok - ' + name);
  } catch (err) {
    failed++;
    console.log('  FAIL - ' + name);
    console.log('    ' + err.message);
  }
}

function readFixture(name) {
  return fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
}

console.log('OneLint — test suite');
console.log('');

test('empty input scores 100 with no findings', function () {
  var result = lint('');
  assert.strictEqual(result.score, 100);
  assert.strictEqual(result.findings.length, 0);
});

test('bad-example.md is flagged with a low score', function () {
  var text = readFixture('bad-example.md');
  var result = lint(text);
  assert.ok(result.score < 60, 'expected score < 60, got ' + result.score);
  var ids = result.findings.map(function (f) { return f.id; });
  assert.ok(ids.indexOf('possible-contradiction') !== -1, 'expected possible-contradiction finding');
  assert.ok(ids.indexOf('leftover-placeholder') !== -1, 'expected leftover-placeholder finding');
  assert.ok(ids.indexOf('vague-language') !== -1, 'expected vague-language finding');
  assert.ok(ids.indexOf('duplicate-lines') !== -1, 'expected duplicate-lines finding');
});

test('good-example.md scores high with no high-severity findings', function () {
  var text = readFixture('good-example.md');
  var result = lint(text);
  assert.ok(result.score >= 90, 'expected score >= 90, got ' + result.score);
  var highSeverity = result.findings.filter(function (f) { return f.severity === 'high'; });
  assert.strictEqual(highSeverity.length, 0, 'expected no high-severity findings, got ' + JSON.stringify(highSeverity));
});

test('detects a very long file', function () {
  var longText = '# Instructions\n\n' + ('This is a filler sentence about conventions. ').repeat(1500);
  var result = lint(longText);
  var ids = result.findings.map(function (f) { return f.id; });
  assert.ok(ids.indexOf('too-long') !== -1, 'expected too-long finding');
});

test('flags absence of headers in a long unstructured file', function () {
  var text = 'just a wall of text. '.repeat(200);
  var result = lint(text);
  var ids = result.findings.map(function (f) { return f.id; });
  assert.ok(ids.indexOf('no-structure') !== -1, 'expected no-structure finding');
});

console.log('');
console.log(passed + ' passed, ' + failed + ' failed');

if (failed > 0) {
  process.exit(1);
}
