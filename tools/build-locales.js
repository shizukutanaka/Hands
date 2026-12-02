'use strict';
/* Builds the locale bundle embedded in index.html from locales/*.json.
   The JSON files are the canonical translations; the generated bundle keeps
   the shipped web UI single-file. Run: node tools/build-locales.js */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const localesDir = path.join(root, 'locales');
const htmlPath = path.join(root, 'index.html');
const checkOnly = process.argv.includes('--check');
const manifest = JSON.parse(fs.readFileSync(path.join(localesDir, 'manifest.json'), 'utf8'));
const ids = manifest.locales.map(l => l.id);

function fail(msg) {
  console.error('build-locales: ' + msg);
  process.exit(1);
}
function placeholders(s) {
  return Array.from(new Set((String(s).match(/\{[A-Za-z0-9_]+\}/g) || []))).sort();
}
function readLocale(id) {
  let data;
  const file = path.join(localesDir, id + '.json');
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { fail(id + '.json is not valid JSON: ' + e.message); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail(id + '.json must contain a flat object');
  for (const k of Object.keys(data)) {
    if (typeof data[k] !== 'string' || !data[k]) fail(id + '.json key ' + k + ' must be a non-empty string');
  }
  return data;
}

const locales = {};
for (const id of ids) locales[id] = readLocale(id);
if (!locales.ja) fail('manifest must include ja as the canonical locale');
const canonicalKeys = Object.keys(locales.ja).sort();
const errors = [];
for (const id of ids) {
  const keys = Object.keys(locales[id]).sort();
  const missing = canonicalKeys.filter(k => !keys.includes(k));
  const extra = keys.filter(k => !canonicalKeys.includes(k));
  if (missing.length) errors.push(id + ': missing keys: ' + missing.join(', '));
  if (extra.length) errors.push(id + ': extra keys: ' + extra.join(', '));
  for (const k of canonicalKeys) {
    if (!locales[id][k]) continue;
    const a = placeholders(locales.ja[k]).join(' ');
    const b = placeholders(locales[id][k]).join(' ');
    if (a !== b) errors.push(id + ':' + k + ': placeholders differ (' + a + ' vs ' + b + ')');
  }
}
const htmlBefore = fs.readFileSync(htmlPath, 'utf8');
const usedKeys = new Set();
for (const m of htmlBefore.matchAll(/data-i18n(?:-placeholder|-aria-label)?="([^"]+)"/g)) usedKeys.add(m[1]);
for (const m of htmlBefore.matchAll(/\b(?:t|fmt)\('([^']+)'/g)) usedKeys.add(m[1]);
for (const key of usedKeys) {
  if (!canonicalKeys.includes(key)) errors.push('index.html: locale key missing from ja.json: ' + key);
}
for (const id of ids) {
  if (!htmlBefore.includes('<option value="' + id + '">')) errors.push('index.html: language option missing: ' + id);
}
if (errors.length) fail('\n' + errors.join('\n'));

function inlineJson(value) {
  return JSON.stringify(value, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
const bundle = '  var I18N = ' + inlineJson(locales) + ';';
const html = htmlBefore;
const re = /  \/\* ==== HANDS LOCALES BEGIN ==== \*\/[\s\S]*?  \/\* ==== HANDS LOCALES END ==== \*\//;
if (!re.test(html)) fail('locale markers not found in index.html');
const out = html.replace(re, '  /* ==== HANDS LOCALES BEGIN ==== */\n' + bundle + '\n  /* ==== HANDS LOCALES END ==== */');
if (out !== html) {
  if (checkOnly) fail('index.html locale bundle is stale; run node tools/build-locales.js');
  fs.writeFileSync(htmlPath, out);
}
console.log('locales: ' + ids.length + ' locales, ' + canonicalKeys.length + ' keys each; index.html ' + (out === html ? 'up to date' : (checkOnly ? 'stale' : 'updated')));
