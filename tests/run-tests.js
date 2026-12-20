'use strict';
/* Hands core tests. Zero-dependency: plain Node.
   Extracts the HANDS CORE section from index.html and exercises it.
   Run: node tests/run-tests.js */
const fs = require('fs');
const path = require('path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const m = html.match(/\/\* ==== HANDS CORE BEGIN ==== \*\/([\s\S]*?)\/\* ==== HANDS CORE END ==== \*\//);
if (!m) { console.error('FAIL: HANDS CORE section not found in index.html'); process.exit(1); }
global.window = {};
eval(m[1]);
const HC = global.window.HC;
if (!HC) { console.error('FAIL: HC not defined by core section'); process.exit(1); }

let passed = 0, failed = 0;
function ok(cond, name) {
  if (cond) { passed++; }
  else { failed++; console.error('FAIL: ' + name); }
}
function eq(a, b, name) { ok(JSON.stringify(a) === JSON.stringify(b), name + ' (got ' + JSON.stringify(a) + ')'); }

const KEYS = { kind: 'keys', keys: ['Ctrl', 'C'] };
function rule(kind, buttons, extra, action) {
  const trigger = Object.assign({ kind, buttons }, extra || {});
  return { id: 'r-' + kind + '-' + buttons.join('_'), name: kind, enabled: true, trigger, action: action || KEYS };
}
function down(e, b, t) { return e.handleEvent({ button: b, type: 'down', time: t }); }
function up(e, b, t) { return e.handleEvent({ button: b, type: 'up', time: t }); }

/* ---- namespace / config ---- */
eq(HC.version, '1.0.0', 'HC.version');
ok(HC.config.zeroDep && HC.config.singleFile && HC.config.localFirst && HC.config.zeroTelemetry, 'HC.config flags');
eq(HC.TRIGGER_KINDS, ['press', 'chord', 'longpress', 'double', 'sequence'], 'trigger kinds');

/* ---- press ---- */
{
  const e = HC.createEngine([rule('press', ['A'])]);
  eq(down(e, 'A', 0).length, 1, 'press: down fires');
  eq(up(e, 'A', 10).length, 0, 'press: up does not fire');
  eq(down(e, 'A', 20).length, 1, 'press: second press fires');
  eq(down(e, 'B', 30).length, 0, 'press: other button does not fire');
  const e2 = HC.createEngine([rule('press', ['A'])]);
  down(e2, 'A', 0);
  eq(down(e2, 'A', 50).length, 0, 'press: duplicate down without up is not a new edge');
  eq(up(e2, 'ZZ', 60).length, 0, 'press: stray up ignored');
}

/* ---- chord ---- */
{
  const mk = (w) => HC.createEngine([rule('chord', ['A', 'B'], { windowMs: w })]);
  let e = mk(100);
  eq(down(e, 'A', 0).length, 0, 'chord: first member alone does not fire');
  eq(down(e, 'B', 50).length, 1, 'chord: completes within window');
  e = mk(100);
  down(e, 'A', 0);
  eq(down(e, 'B', 100).length, 1, 'chord: spread == window fires (inclusive)');
  e = mk(100);
  down(e, 'A', 0);
  eq(down(e, 'B', 101).length, 0, 'chord: spread == window+1 does not fire');
  e = mk(0);
  down(e, 'A', 0);
  eq(down(e, 'B', 5000).length, 1, 'chord: window 0 is modifier style (any timing)');
  /* latch: no refire while held; release re-arms */
  e = mk(100);
  down(e, 'A', 0); down(e, 'B', 50);
  eq(down(e, 'B', 60).length, 0, 'chord: duplicate down while latched does not refire');
  up(e, 'A', 120);
  eq(down(e, 'A', 140).length, 1, 'chord: re-press after release can refire (spread 90 <= window)');
  eq(down(e, 'A', 160).length, 0, 'chord: still latched after refire');
  /* 3 members */
  e = HC.createEngine([rule('chord', ['A', 'B', 'C'], { windowMs: 100 })]);
  down(e, 'A', 0); down(e, 'B', 40);
  eq(down(e, 'C', 90).length, 1, 'chord: 3 members fire when all down');
  e = HC.createEngine([rule('chord', ['A', 'B', 'C'], { windowMs: 100 })]);
  down(e, 'A', 0); up(e, 'A', 30); down(e, 'B', 40);
  eq(down(e, 'C', 90).length, 0, 'chord: member released before completion -> no fire');
}

/* ---- longpress ---- */
{
  const mk = () => HC.createEngine([rule('longpress', ['A'], { holdMs: 500 })]);
  let e = mk();
  down(e, 'A', 0);
  eq(e.advanceTo(499).length, 0, 'longpress: not yet at holdMs-1');
  const f = e.advanceTo(500);
  eq(f.length, 1, 'longpress: fires at exactly holdMs (inclusive)');
  eq(f[0].time, 500, 'longpress: fired time is the threshold moment');
  eq(e.advanceTo(2000).length, 0, 'longpress: no refire while still held');
  up(e, 'A', 2100); down(e, 'A', 3000);
  eq(e.advanceTo(3500).length, 1, 'longpress: re-arms after release and fires again');
  e = mk();
  down(e, 'A', 0); up(e, 'A', 499);
  eq(e.advanceTo(5000).length, 0, 'longpress: release before holdMs cancels');
  e = mk();
  down(e, 'A', 0);
  const f2 = up(e, 'A', 500);
  eq(f2.length, 1, 'longpress: release exactly at holdMs still counts (pre-event check)');
  eq(f2[0].time, 500, 'longpress: release-at-threshold fired time');
  /* chord form: timer starts when the set completes */
  e = HC.createEngine([rule('longpress', ['A', 'B'], { holdMs: 400 })]);
  down(e, 'A', 0); down(e, 'B', 100);
  eq(e.advanceTo(499).length, 0, 'longpress chord: 399ms after completion not yet');
  eq(e.advanceTo(500).length, 1, 'longpress chord: fires 400ms after completion');
  e = HC.createEngine([rule('longpress', ['A', 'B'], { holdMs: 400 })]);
  down(e, 'A', 0); down(e, 'B', 100); up(e, 'B', 450);
  eq(e.advanceTo(5000).length, 0, 'longpress chord: member release cancels');
  e = HC.createEngine([rule('longpress', ['A', 'B'], { holdMs: 400 })]);
  down(e, 'A', 0); down(e, 'B', 100); up(e, 'B', 450); down(e, 'B', 600);
  eq(e.advanceTo(999).length, 0, 'longpress chord: restarted hold not yet complete');
  eq(e.advanceTo(1000).length, 1, 'longpress chord: re-press restarts the hold');
}

/* ---- double ---- */
{
  const mk = () => HC.createEngine([rule('double', ['A'], { intervalMs: 350 })]);
  let e = mk();
  down(e, 'A', 0); up(e, 'A', 50);
  eq(down(e, 'A', 350).length, 1, 'double: gap == interval fires (down-to-down, inclusive)');
  e = mk();
  down(e, 'A', 0); up(e, 'A', 50);
  eq(down(e, 'A', 351).length, 0, 'double: gap == interval+1 does not fire');
  up(e, 'A', 400);
  eq(down(e, 'A', 600).length, 1, 'double: expired press becomes the first of a new pair');
  e = mk();
  down(e, 'A', 0); up(e, 'A', 40); down(e, 'A', 100); /* fires */
  up(e, 'A', 140);
  eq(down(e, 'A', 200).length, 0, 'double: after firing, next press starts a new pair');
  up(e, 'A', 240);
  eq(down(e, 'A', 300).length, 1, 'double: new pair completes');
  e = mk();
  down(e, 'A', 0);
  eq(down(e, 'A', 100).length, 0, 'double: duplicate down (no up between) does not count');
  up(e, 'A', 150);
  eq(down(e, 'A', 400).length, 0, 'double: pair is measured from the real first down');
}

/* ---- sequence ---- */
{
  const mk = () => HC.createEngine([rule('sequence', ['A', 'B', 'C'], { windowMs: 800 })]);
  let e = mk();
  down(e, 'A', 0); down(e, 'B', 100);
  eq(down(e, 'C', 200).length, 1, 'sequence: in-order presses fire');
  e = mk();
  down(e, 'A', 0); down(e, 'B', 800);
  eq(down(e, 'C', 1600).length, 1, 'sequence: step gap == window counts (inclusive)');
  e = mk();
  down(e, 'A', 0);
  eq(down(e, 'B', 801).length, 0, 'sequence: step gap == window+1 breaks the chain');
  down(e, 'C', 900);
  eq(e.advanceTo(5000).length, 0, 'sequence: broken chain never fires');
  e = mk();
  down(e, 'A', 0); down(e, 'X', 100); down(e, 'B', 200);
  eq(down(e, 'C', 300).length, 0, 'sequence: wrong button resets progress');
  e = mk();
  down(e, 'A', 0); up(e, 'A', 50); down(e, 'A', 100); down(e, 'B', 200);
  eq(down(e, 'C', 300).length, 1, 'sequence: pressing the first member restarts the attempt');
  e = mk();
  down(e, 'A', 0);
  e.advanceTo(801); /* partial progress expires */
  down(e, 'B', 900);
  eq(down(e, 'C', 1000).length, 0, 'sequence: expired progress does not complete');
  e = HC.createEngine([rule('sequence', ['A', 'B', 'A'], { windowMs: 800 })]);
  down(e, 'A', 0); up(e, 'A', 50); down(e, 'B', 100); up(e, 'B', 150);
  eq(down(e, 'A', 200).length, 1, 'sequence: repeated member at the end works');
}

/* ---- independence & ordering ---- */
{
  const e = HC.createEngine([
    rule('press', ['A']),
    rule('chord', ['A', 'B'], { windowMs: 100 })
  ]);
  eq(down(e, 'A', 0).map((f) => f.triggerKind), ['press'], 'multi: press fires alone first');
  eq(down(e, 'B', 50).map((f) => f.triggerKind), ['chord'], 'multi: chord fires on completion');
  const e2 = HC.createEngine([
    { id: 'off', name: 'off', enabled: false, trigger: { kind: 'press', buttons: ['A'] }, action: KEYS },
    rule('press', ['A'])
  ]);
  eq(down(e2, 'A', 0).length, 1, 'multi: disabled rules never fire');
  const e3 = HC.createEngine([{ bogus: true }, rule('press', ['A'])]);
  ok(e3.errors.length >= 1, 'multi: invalid rules are reported in engine.errors');
  eq(down(e3, 'A', 0).length, 1, 'multi: valid rules still work beside invalid ones');
}

/* ---- time handling ---- */
{
  const e = HC.createEngine([rule('press', ['A'])]);
  const f = e.handleEvent({ button: 'A', type: 'down', time: 100 });
  eq(f[0].time, 100, 'time: event time is carried through');
  up(e, 'A', 90); /* out of order: clamped, still a valid up */
  const f2 = down(e, 'A', 50);
  eq(f2.length, 1, 'time: out-of-order events are clamped, not fatal');
  eq(f2[0].time, 100, 'time: clamped to the last seen time');
  eq(e.handleEvent({ button: 'A', type: 'sideways', time: 200 }).length, 0, 'time: malformed events ignored');
  eq(e.handleEvent(null).length, 0, 'time: null event ignored');
}

/* ---- engine state keys that collide with Object.prototype ---- */
{
  const protoTokens = ['__proto__', 'constructor', 'toString'];
  const pollution = [];
  function noticeStatePollution(label) {
    const spots = [];
    if (({}).down !== undefined) spots.push('fresh object .down');
    if (({}).downTime !== undefined) spots.push('fresh object .downTime');
    if (Object.down !== undefined) spots.push('Object.down');
    if (Object.downTime !== undefined) spots.push('Object.downTime');
    if (Object.prototype.toString.down !== undefined) spots.push('Object.prototype.toString.down');
    if (Object.prototype.toString.downTime !== undefined) spots.push('Object.prototype.toString.downTime');
    if (spots.length) pollution.push(label + ': ' + spots.join(', '));
  }
  function scrubStatePollution() {
    delete Object.prototype.down;
    delete Object.prototype.downTime;
    delete Object.down;
    delete Object.downTime;
    delete Object.prototype.toString.down;
    delete Object.prototype.toString.downTime;
  }

  protoTokens.forEach(function (token) {
    const first = HC.createEngine([rule('press', [token])]);
    const second = HC.createEngine([rule('press', [token])]);
    eq(second.isDown(token), false, 'proto-guard press: ' + token + ' starts up in an independent engine');
    eq(down(first, token, 0).length, 1, 'proto-guard press: ' + token + ' fires');
    eq(first.isDown(token), true, 'proto-guard press: ' + token + ' is down in the pressed engine');
    eq(second.isDown(token), false, 'proto-guard press: ' + token + ' does not leak into another engine');
    eq(down(second, token, 10).length, 1, 'proto-guard press: ' + token + ' still has its own down edge in another engine');
    up(second, token, 20);
    second.reset();
    eq(second.isDown(token), false, 'proto-guard press: reset recreates ' + token + ' button state as an ordinary false value');
    eq(down(second, token, 30).length, 1, 'proto-guard press: ' + token + ' fires again after reset');
    noticeStatePollution('press ' + token);
    scrubStatePollution();

    const chord = HC.createEngine([rule('chord', [token, 'Z'], { windowMs: 100 })]);
    down(chord, token, 0);
    eq(down(chord, 'Z', 50).length, 1, 'proto-guard chord: ' + token + ' member fires');
    noticeStatePollution('chord ' + token);
    scrubStatePollution();

    const long = HC.createEngine([rule('longpress', [token], { holdMs: 100 })]);
    down(long, token, 0);
    eq(long.advanceTo(100).length, 1, 'proto-guard longpress: ' + token + ' fires');
    noticeStatePollution('longpress ' + token);
    scrubStatePollution();

    const dbl = HC.createEngine([rule('double', [token], { intervalMs: 350 })]);
    down(dbl, token, 0); up(dbl, token, 10);
    eq(down(dbl, token, 100).length, 1, 'proto-guard double: ' + token + ' fires');
    noticeStatePollution('double ' + token);
    scrubStatePollution();

    const seq = HC.createEngine([rule('sequence', [token, 'Z'], { windowMs: 800 })]);
    down(seq, token, 0);
    eq(down(seq, 'Z', 100).length, 1, 'proto-guard sequence: ' + token + ' member fires');
    noticeStatePollution('sequence ' + token);
    scrubStatePollution();
  });

  ['__proto__', 'constructor'].forEach(function (id) {
    const r = rule('double', ['A'], { intervalMs: 350 });
    r.id = id;
    const e = HC.createEngine([r]);
    down(e, 'A', 0); up(e, 'A', 10);
    eq(down(e, 'A', 100).map(function (f) { return f.ruleId; }), [id],
      'proto-guard rule id: ' + id + ' keeps double-press state');
    up(e, 'A', 110);
    down(e, 'A', 200); up(e, 'A', 210);
    e.reset();
    eq(down(e, 'A', 300).length, 0,
      'proto-guard rule id: reset drops the pending pair for ' + id);
    up(e, 'A', 310);
    eq(down(e, 'A', 400).map(function (f) { return f.ruleId; }), [id],
      'proto-guard rule id: ' + id + ' fires again after reset');
  });

  eq(pollution, [], 'proto-guard pollution: button state never escapes onto shared objects');
}

/* ---- normalization ---- */
{
  const errs = [];
  eq(HC.normalizeRule({ trigger: { kind: 'chord', buttons: ['A'] }, action: KEYS }, errs), null, 'norm: chord with 1 button rejected');
  ok(errs.length >= 1, 'norm: rejection carries an error message');
  eq(HC.normalizeRule({ trigger: { kind: 'press', buttons: ['A', 'B'] }, action: KEYS }, []), null, 'norm: press with 2 buttons rejected');
  eq(HC.normalizeRule({ trigger: { kind: 'nope', buttons: ['A'] }, action: KEYS }, []), null, 'norm: unknown kind rejected');
  eq(HC.normalizeRule({ trigger: { kind: 'longpress', buttons: ['A'], holdMs: 5 }, action: KEYS }, []), null, 'norm: holdMs below range rejected');
  eq(HC.normalizeRule({ trigger: { kind: 'press', buttons: ['A'] }, action: { kind: 'keys', keys: [] } }, []), null, 'norm: empty action keys rejected');
  eq(HC.normalizeRule({ trigger: { kind: 'press', buttons: ['A'] }, action: { kind: 'macro', steps: [{ keys: [], delayMs: 10 }] } }, []), null, 'norm: macro step without keys rejected');
  const d = HC.normalizeRule({ trigger: { kind: 'double', buttons: ['A'] }, action: KEYS }, []);
  eq(d.trigger.intervalMs, 350, 'norm: double interval default applied');
  const c0 = HC.normalizeRule({ trigger: { kind: 'chord', buttons: ['A', 'B'], windowMs: 0 }, action: KEYS }, []);
  eq(c0.trigger.windowMs, 0, 'norm: chord windowMs 0 preserved (modifier style)');
  const cd = HC.normalizeRule({ trigger: { kind: 'chord', buttons: ['A', 'A', 'B'] }, action: KEYS }, []);
  eq(cd.trigger.buttons, ['A', 'B'], 'norm: chord buttons deduped');
  const sq = HC.normalizeRule({ trigger: { kind: 'sequence', buttons: ['A', 'A', 'B'] }, action: KEYS }, []);
  eq(sq.trigger.buttons, ['A', 'A', 'B'], 'norm: sequence keeps repeated buttons');
  /* Prototype-chain names are ordinary tokens as far as the file format
     is concerned: the dedupe lookup must not treat them as already-seen.
     With a plain object as the set, "constructor"/"toString" & co. are
     inherited members, so the first occurrence is skipped as a false
     duplicate and the token vanishes from the profile without a word —
     and the companion, whose dedupe uses a real set, keeps it, so the
     same file means different things on the two sides. */
  const pcKeys = HC.normalizeRule({ trigger: { kind: 'press', buttons: ['A'] }, action: { kind: 'keys', keys: ['Ctrl', 'constructor'] } }, []);
  eq(pcKeys.action.keys, ['Ctrl', 'constructor'], 'norm: prototype-chain key token is kept, not dropped as a false duplicate');
  const pcChord = HC.normalizeRule({ trigger: { kind: 'chord', buttons: ['constructor', 'g0b0'] }, action: KEYS }, []);
  eq(pcChord.trigger.buttons, ['constructor', 'g0b0'], 'norm: prototype-chain button token is kept');
  const pcProto = HC.normalizeRule({ trigger: { kind: 'chord', buttons: ['__proto__', 'g0b0'] }, action: KEYS }, []);
  eq(pcProto.trigger.buttons, ['__proto__', 'g0b0'], 'norm: __proto__ token is kept');
  const pcDup = HC.normalizeRule({ trigger: { kind: 'chord', buttons: ['constructor', 'constructor', 'g0b0'] }, action: KEYS }, []);
  eq(pcDup.trigger.buttons, ['constructor', 'g0b0'], 'norm: true duplicates of prototype-chain tokens are still deduped');
  const mc = HC.normalizeRule({ trigger: { kind: 'press', buttons: ['A'] }, action: { kind: 'macro', steps: [{ keys: ['Ctrl', 'S'] }] } }, []);
  eq(mc.action.steps[0].delayMs, 50, 'norm: macro step delay default applied');
  const en = HC.normalizeRule({ trigger: { kind: 'press', buttons: ['A'] }, action: { kind: 'none' } }, []);
  eq(en.action, { kind: 'none' }, 'norm: none action');
  eq(en.enabled, true, 'norm: enabled defaults to true');
  /* enabled must not coerce: a present non-boolean would silently turn a
     disabled rule on ("false"/0 mean false to a file's author). */
  const enStrErr = [];
  eq(HC.normalizeRule({ trigger: { kind: 'press', buttons: ['A'] }, action: KEYS, enabled: 'false' }, enStrErr), null,
    'norm: enabled "false" (string) rejected, not coerced to true');
  ok(enStrErr.some(function (e) { return e.indexOf('rule.enabled') === 0; }), 'norm: enabled type error is reported');
  eq(HC.normalizeRule({ trigger: { kind: 'press', buttons: ['A'] }, action: KEYS, enabled: 0 }, []), null,
    'norm: enabled 0 rejected, not coerced to true');
  eq(HC.normalizeRule({ trigger: { kind: 'press', buttons: ['A'] }, action: KEYS, enabled: null }, []).enabled, true,
    'norm: enabled null defaults to true (null is absent)');
  eq(HC.normalizeRule({ trigger: { kind: 'press', buttons: ['A'] }, action: KEYS, enabled: false }, []).enabled, false,
    'norm: enabled false honored');
}

/* ---- string field length caps ---- */
{
  eq(HC.MAX_NAME_LENGTH, 256, 'field caps: name cap is pinned');
  eq(HC.MAX_TOKEN_LENGTH, 64, 'field caps: token cap is pinned');
  eq(HC.MAX_ID_LENGTH, 128, 'field caps: id cap is pinned');
  eq(HC.MAX_PAD_PRESET_ENTRIES, 128, 'storage bounds: pad preset entry cap is pinned');
  eq(HC.STORAGE_MAX_TEXT_LENGTH, 1000000, 'storage bounds: whole-store text cap is pinned');

  const longName = 'n'.repeat(900000);
  const longNamedRule = rule('press', ['A']);
  longNamedRule.name = longName;
  const longNames = HC.normalizeProfile({ name: longName, rules: [longNamedRule] });
  eq(longNames.errors, [], 'field caps: oversized names are accepted for deterministic truncation');
  ok(longNames.profile.name.length === 256 && longNames.profile.name === longName.slice(0, 256),
    'field caps: 900,000-character profile name truncates to 256');
  ok(longNames.profile.rules[0].name.length === 256 && longNames.profile.rules[0].name === longName.slice(0, 256),
    'field caps: 900,000-character rule name truncates to 256');
  const normalNames = HC.normalizeProfile({ name: 'Normal', rules: [rule('press', ['A'])] });
  eq(normalNames.profile.name, 'Normal', 'field caps: ordinary profile name is unchanged');
  eq(normalNames.profile.rules[0].name, 'press', 'field caps: ordinary rule name is unchanged');

  const boundaryName = 'a'.repeat(255) + '\uD83D\uDE00' + 'xxxx';
  const boundaryRule = rule('press', ['A']);
  boundaryRule.name = boundaryName;
  const boundaryNames = HC.normalizeProfile({ name: boundaryName, rules: [boundaryRule] });
  const boundaryExpected = 'a'.repeat(255);
  eq(boundaryNames.profile.name, boundaryExpected, 'field caps: profile name drops surrogate half at the 256 boundary');
  eq(boundaryNames.profile.rules[0].name, boundaryExpected, 'field caps: rule name drops surrogate half at the 256 boundary');
  ok(boundaryNames.profile.name.isWellFormed() && boundaryNames.profile.rules[0].name.isWellFormed(),
    'field caps: boundary-truncated names are well-formed');

  const loneHighName = 'ab\uD800cd';
  const loneLowName = 'ab\uDC00cd';
  const loneRule = rule('press', ['A']);
  loneRule.name = loneLowName;
  const loneNames = HC.normalizeProfile({ name: loneHighName, rules: [loneRule] });
  eq(loneNames.profile.name, 'abcd', 'field caps: profile name drops a lone high surrogate');
  eq(loneNames.profile.rules[0].name, 'abcd', 'field caps: rule name drops a lone low surrogate');
  ok(loneNames.profile.name.isWellFormed() && loneNames.profile.rules[0].name.isWellFormed(),
    'field caps: names with lone surrogates removed are well-formed');

  const emojiName = 'Emoji \uD83D\uDE00';
  const pairRule = rule('press', ['A']);
  pairRule.name = emojiName;
  const pairNames = HC.normalizeProfile({ name: emojiName, rules: [pairRule] });
  eq(pairNames.profile.name, emojiName, 'field caps: ordinary emoji pair in profile name is unchanged');
  eq(pairNames.profile.rules[0].name, emojiName, 'field caps: ordinary emoji pair in rule name is unchanged');
  const fullPairName = 'a'.repeat(254) + '\uD83D\uDE00';
  eq(HC.normalizeProfile({ name: fullPairName, rules: [] }).profile.name, fullPairName,
    'field caps: complete pair ending exactly at 256 units is unchanged');

  const token64 = 't'.repeat(64);
  const token65 = 't'.repeat(65);
  const tokenOk = HC.normalizeRule({
    trigger: { kind: 'press', buttons: [token64] },
    action: { kind: 'keys', keys: [token64] }
  }, []);
  ok(tokenOk && tokenOk.trigger.buttons[0] === token64 && tokenOk.action.keys[0] === token64,
    'field caps: 64-character button/key tokens are accepted');
  const badButtonErrors = [];
  eq(HC.normalizeRule({
    trigger: { kind: 'press', buttons: [token65] },
    action: KEYS
  }, badButtonErrors), null, 'field caps: 65-character button token is rejected');
  ok(badButtonErrors.some(function (e) { return e.indexOf('trigger.buttons:') === 0; }),
    'field caps: oversized button token carries the existing trigger reason');
  const badKeyErrors = [];
  eq(HC.normalizeRule({
    trigger: { kind: 'press', buttons: ['A'] },
    action: { kind: 'keys', keys: [token65] }
  }, badKeyErrors), null, 'field caps: 65-character key token is rejected');
  ok(badKeyErrors.some(function (e) { return e.indexOf('action.keys:') === 0; }),
    'field caps: oversized key token carries the existing action reason');

  const id128 = 'i'.repeat(128);
  const id129 = 'i'.repeat(129);
  const exactIdRule = rule('press', ['A']);
  exactIdRule.id = id128;
  const exactIds = HC.normalizeProfile({ id: id128, name: 'P', rules: [exactIdRule] });
  eq(exactIds.profile.id, id128, 'field caps: 128-character profile id is unchanged');
  eq(exactIds.profile.rules[0].id, id128, 'field caps: 128-character rule id is unchanged');
  eq(exactIds.regeneratedId, false, 'field caps: cap-length ids need no regeneration');
  const longIdRule = rule('press', ['A']);
  longIdRule.id = id129;
  const longRuleId = HC.normalizeProfile({ id: 'p-long-rule-id', name: 'P', rules: [longIdRule] });
  ok(longRuleId.profile.rules[0].id !== id129 && longRuleId.profile.rules[0].id.length <= 128,
    'field caps: 129-character rule id is regenerated');
  eq(longRuleId.regeneratedId, true, 'field caps: regenerated overlong rule id is marked for repair');
  const longProfileId = HC.normalizeProfile({ id: id129, name: 'P', rules: [rule('press', ['A'])] });
  ok(longProfileId.profile.id !== id129 && longProfileId.profile.id.length <= 128,
    'field caps: 129-character profile id is regenerated');
  eq(longProfileId.regeneratedId, true, 'field caps: regenerated overlong profile id is marked for repair');
  eq(longRuleId.errors, [], 'field caps: overlong rule id regenerates without a profile error');
  eq(longProfileId.errors, [], 'field caps: overlong profile id regenerates without a profile error');
}

/* ---- profiles & JSON ---- */
{
  const profile = {
    id: 'p1', name: 'Test',
    rules: [rule('press', ['A']), { bogus: 1 }, rule('chord', ['A', 'B'], { windowMs: 0 })]
  };
  const n = HC.normalizeProfile(profile);
  eq(n.profile.rules.length, 2, 'profile: invalid rules dropped, valid kept');
  eq(n.errors.length, 1, 'profile: one error for the dropped rule');
  const json = HC.exportProfile(n.profile).json;
  const back = HC.importProfile(json);
  eq(back.errors, [], 'json: round trip has no errors');
  eq(back.profile.rules, n.profile.rules, 'json: export/import round trip preserves rules');
  eq(HC.importProfile('not json {').profile, null, 'json: garbage rejected');
  eq(HC.importProfile('{"app":"other","version":1,"profile":{"rules":[]}}').profile, null, 'json: foreign app rejected');
  eq(HC.importProfile('{"app":"hands","version":99,"profile":{"rules":[]}}').profile, null, 'json: newer version rejected');
  eq(HC.importProfile('{"app":"hands","version":"99","profile":{"rules":[]}}').profile, null,
    'json: string version does not slip past the newer-version rejection');
  ok(HC.importProfile('{"app":"hands","version":"99","profile":{"rules":[]}}').errors.some(function (e) { return e.indexOf('version: must be a number') === 0; }),
    'json: string version is reported');
  ok(HC.importProfile('{"app":"hands","version":null,"profile":{"rules":[]}}').profile !== null,
    'json: null version treated as absent');
  const disabledByString = HC.importProfile(JSON.stringify({ name: 'Off', rules: [Object.assign(rule('press', ['A']), { enabled: 'false' })] }));
  eq(disabledByString.profile.rules, [], 'json: rule with enabled "false" is dropped, not silently enabled');
  ok(disabledByString.errors.some(function (e) { return e.indexOf('rules[0]: rule.enabled') === 0; }),
    'json: dropped enabled-coerced rule is reported');
  const bare = HC.importProfile(JSON.stringify({ name: 'Bare', rules: [rule('press', ['A'])] }));
  eq(bare.profile.rules.length, 1, 'json: bare profile object accepted');
  const badRulesContainer = HC.importProfile(JSON.stringify({ name: 'Bad', rules: 'corrupt' }));
  eq(badRulesContainer.profile.rules, [], 'json: non-array rules container does not invent rules');
  ok(badRulesContainer.errors.some(function (e) { return e.indexOf('rules: must be an array') === 0; }),
    'json: non-array rules container is reported');
  ok(HC.importProfile(JSON.stringify({ name: 'NullRules', rules: null })).errors.some(function (e) { return e.indexOf('rules: must be an array') === 0; }),
    'json: null rules container is reported');

  /* import bounds: the profile as a whole is bounded like every nested
     collection, and oversize input is refused with a reason (never
     truncated, never parsed until the tab dies). */
  eq(HC.MAX_PROFILE_RULES, 1000, 'bounds: rule cap is pinned');
  eq(HC.IMPORT_MAX_TEXT_LENGTH, 1000000, 'bounds: text cap is pinned');
  {
    const many = [];
    for (let i = 0; i < HC.MAX_PROFILE_RULES; i++) many.push(rule('press', ['A']));
    eq(HC.importProfile(JSON.stringify({ name: 'Max', rules: many })).profile.rules.length, HC.MAX_PROFILE_RULES,
      'bounds: a profile at the rule cap is accepted');
    many.push(rule('press', ['A']));
    const over = HC.importProfile(JSON.stringify({ name: 'Over', rules: many }));
    eq(over.profile, null, 'bounds: a profile over the rule cap is refused');
    ok(over.errors.some(function (e) { return e.indexOf('rules: too many rules') === 0; }),
      'bounds: rule cap refusal is reported');
    /* a maximum-size profile's own export must stay under the text cap,
       so the two bounds can never reject a profile the app itself made */
    const maxExport = HC.exportProfile(HC.normalizeProfile({ name: 'Max', rules: many.slice(0, HC.MAX_PROFILE_RULES) }).profile).json;
    ok(maxExport.length <= HC.IMPORT_MAX_TEXT_LENGTH, 'bounds: max-size export fits the text cap');
    eq(HC.importProfile(maxExport).profile.rules.length, HC.MAX_PROFILE_RULES, 'bounds: max-size export re-imports');
    const bigText = JSON.stringify({ name: 'Big ' + 'x'.repeat(HC.IMPORT_MAX_TEXT_LENGTH), rules: [] });
    const bigRes = HC.importProfile(bigText);
    eq(bigRes.profile, null, 'bounds: text over the cap is refused before parsing');
    ok(bigRes.errors.some(function (e) { return e.indexOf('json: input is too large') === 0; }),
      'bounds: text cap refusal is reported');
  }

  /* pre-read file bound: file.size > IMPORT_MAX_FILE_BYTES guarantees a
     decode over the text cap (UTF-8 costs <= 3 bytes per UTF-16 unit),
     so the picker refuses before FileReader runs. */
  eq(HC.IMPORT_MAX_FILE_BYTES, 3000000, 'bounds: file byte cap is pinned');
  eq(HC.IMPORT_MAX_FILE_BYTES, HC.IMPORT_MAX_TEXT_LENGTH * 3, 'bounds: file byte cap derives from the text cap');
  {
    const handler = html.match(/\$\('importFile'\)\.addEventListener\('change', function \(\) \{([\s\S]*?)readAsArrayBuffer/);
    ok(!!handler, 'presize: importFile change handler found');
    ok(handler && /file\.size > HC\.IMPORT_MAX_FILE_BYTES/.test(handler[1]),
      'presize: handler checks file.size against IMPORT_MAX_FILE_BYTES before reading');
    ok(handler && /profileErr/.test(handler[1]) && /\$\('importFile'\)\.value = ''/.test(handler[1]),
      'presize: oversized file reports a reason and resets the input');
  }

  const dupA = rule('press', ['A']); dupA.id = 'dup-rule';
  const dupB = rule('press', ['B']); dupB.id = 'dup-rule';
  const dupImport = HC.importProfile(JSON.stringify({ name: 'Dup', rules: [dupA, dupB] }));
  eq(dupImport.errors, [], 'profile ids: duplicate-id import has no errors');
  eq(dupImport.profile.rules.length, 2, 'profile ids: both duplicate-id rules are kept');
  eq(dupImport.profile.rules[0].id, 'dup-rule', 'profile ids: first occurrence keeps its id');
  ok(dupImport.profile.rules[1].id !== 'dup-rule', 'profile ids: duplicate occurrence is reassigned');
  ok(dupImport.profile.rules[0].id !== dupImport.profile.rules[1].id, 'profile ids: imported rule ids are distinct');

  const uniqueA = rule('press', ['A']); uniqueA.id = 'unique-a';
  const uniqueB = rule('press', ['B']); uniqueB.id = 'unique-b';
  const uniqueImport = HC.importProfile(JSON.stringify({ name: 'Unique', rules: [uniqueA, uniqueB] }));
  eq(uniqueImport.profile.rules.map((r) => r.id), ['unique-a', 'unique-b'], 'profile ids: unique ids are unchanged');

  const holdA = { id: 'dup-hold', name: 'hold A', enabled: true, trigger: { kind: 'longpress', buttons: ['A'], holdMs: 500 }, action: KEYS };
  const holdB = { id: 'dup-hold', name: 'hold B', enabled: true, trigger: { kind: 'longpress', buttons: ['B'], holdMs: 500 }, action: KEYS };
  const dupHoldImport = HC.importProfile(JSON.stringify({ name: 'DupHold', rules: [holdA, holdB] }));
  const holdEngine = HC.createEngine(dupHoldImport.profile.rules);
  down(holdEngine, 'A', 0); down(holdEngine, 'B', 0);
  const holdFires = holdEngine.advanceTo(500);
  eq(holdFires.length, 2, 'profile ids: duplicate-id longpress rules both fire');
  ok(holdFires[0].ruleId !== holdFires[1].ruleId, 'profile ids: fired longpress rule ids are distinct');
}

/* ---- export reports normalization errors (import/share-link parity) ---- */
{
  /* exportProfile used to return only the text and discard
     normalizeProfile's errors: a profile that failed normalization was
     written out as "profile": null (a backup that only fails when it is
     restored), and dropped rules/targets vanished from the file without
     a word. It now returns { json, errors } like encodeShareLink. */
  const notObject = HC.exportProfile(null);
  eq(notObject.json, null, 'export: non-object profile produces no file');
  ok(notObject.errors.some(function (e) { return e.indexOf('profile: not an object') === 0; }),
    'export: non-object refusal is reported');

  const many = [];
  for (let i = 0; i < HC.MAX_PROFILE_RULES + 1; i++) many.push(rule('press', ['A']));
  const overCap = HC.exportProfile({ name: 'Over', rules: many });
  eq(overCap.json, null, 'export: profile over the rule cap produces no file');
  ok(overCap.errors.some(function (e) { return e.indexOf('rules: too many rules') === 0; }),
    'export: rule cap refusal is reported');

  const mixed = HC.exportProfile({
    name: 'Mixed',
    rules: [rule('press', ['A']), { bogus: 1 }, rule('press', ['B'])]
  });
  ok(typeof mixed.json === 'string', 'export: partially valid profile still exports');
  eq(mixed.errors.length, 1, 'export: the dropped rule is reported');
  eq(JSON.parse(mixed.json).profile.rules.length, 2, 'export: file holds the surviving rules');
  eq(HC.importProfile(mixed.json).profile.rules.length, 2, 'export: partial export re-imports');

  const badTarget = HC.exportProfile({
    name: 'T', rules: [rule('press', ['A'])],
    target: { titleContains: 'x'.repeat(300) }
  });
  ok(typeof badTarget.json === 'string', 'export: invalid target still exports the profile');
  ok(badTarget.errors.length >= 1, 'export: the dropped target is reported');
  eq(JSON.parse(badTarget.json).profile.target, undefined, 'export: invalid target is absent from the file');

  const clean = HC.exportProfile({ name: 'Clean', rules: [rule('press', ['A'])] });
  eq(clean.errors, [], 'export: a clean profile reports no errors');
  ok(clean.json.indexOf('"app": "hands"') >= 0, 'export: clean export is a Hands file');
}

/* ---- profile target filter (companion send-side filter) ---- */
{
  const noTarget = HC.normalizeProfile({ name: 'Old', rules: [rule('press', ['A'])] });
  eq(noTarget.errors, [], 'target: profile without target has no errors (back compat)');
  eq(noTarget.profile.target, undefined, 'target: absent target stays absent');

  const withTarget = HC.normalizeProfile({
    name: 'T', rules: [rule('press', ['A'])],
    target: { titleContains: '  Notepad  ', processName: 'notepad.exe' }
  });
  eq(withTarget.errors, [], 'target: valid target has no errors');
  eq(withTarget.profile.target, { titleContains: 'Notepad', processName: 'notepad' },
    'target: values trimmed, .exe stripped');

  const roundTrip = HC.importProfile(HC.exportProfile(withTarget.profile).json);
  eq(roundTrip.errors, [], 'target: export/import round trip has no errors');
  eq(roundTrip.profile.target, { titleContains: 'Notepad', processName: 'notepad' },
    'target: export/import round trip preserves target');
  const shareBack = HC.decodeShareLink(HC.encodeShareLink(withTarget.profile).fragment);
  eq(shareBack.profile.target, { titleContains: 'Notepad', processName: 'notepad' },
    'target: share link round trip preserves target');

  const empty = HC.normalizeProfile({ name: 'E', rules: [], target: {} });
  ok(empty.errors.length >= 1 && empty.profile.target === undefined, 'target: empty object rejected');
  const badPath = HC.normalizeProfile({ name: 'P', rules: [], target: { processName: 'C:\\apps\\notepad' } });
  ok(badPath.errors.length >= 1 && badPath.profile.target === undefined, 'target: process path rejected');
  const badWild = HC.normalizeProfile({ name: 'W', rules: [], target: { processName: 'note*' } });
  ok(badWild.errors.length >= 1, 'target: wildcard process rejected');
  const badTitle = HC.normalizeProfile({ name: 'B', rules: [], target: { titleContains: '' } });
  ok(badTitle.errors.length >= 1, 'target: empty titleContains rejected');
  const notObj = HC.normalizeProfile({ name: 'N', rules: [], target: 'notepad' });
  ok(notObj.errors.length >= 1, 'target: non-object target rejected');
  const titleOnly = HC.normalizeProfile({ name: 'TO', rules: [], target: { titleContains: 'Game' } });
  eq(titleOnly.profile.target, { titleContains: 'Game' }, 'target: title-only target accepted');
  const procOnly = HC.normalizeProfile({ name: 'PO', rules: [], target: { processName: 'GAME.EXE' } });
  eq(procOnly.profile.target, { processName: 'GAME' }, 'target: process-only target accepted, .EXE stripped');
}


/* ---- share transport rejects malformed UTF-8 instead of decoding it to a different string ---- */
{
  const prefix = '{"name":"bad';
  const suffix = '","rules":[]}';
  const bytes = [];
  for (const ch of prefix) bytes.push(ch.charCodeAt(0));
  bytes.push(0xED, 0xA0, 0x80); /* UTF-8-shaped lone surrogate U+D800: never valid UTF-8 */
  for (const ch of suffix) bytes.push(ch.charCodeAt(0));
  const malformedUtf8 = HC.decodeShareLink('#s=' + Buffer.from(bytes).toString('base64url'));
  eq(malformedUtf8.profile, null, 'share: UTF-8 lone-surrogate byte sequence is rejected');
  ok(malformedUtf8.errors.some(function (e) { return e.indexOf('share:') === 0; }),
    'share: malformed UTF-8 carries a share error');
}

/* ---- share links ---- */
{
  const src = {
    id: 'p-share', name: '共有テスト 🎮', rules: [
      rule('press', ['A']),
      rule('chord', ['A', 'B'], { windowMs: 0 }),
      rule('longpress', ['Grip'], { holdMs: 700 }),
      rule('double', ['X'], { intervalMs: 300 }),
      rule('sequence', ['A', 'B', 'A'], { windowMs: 900 }, { kind: 'macro', steps: [{ keys: ['Ctrl', 'S'], delayMs: 50 }, { keys: ['Enter'], delayMs: 150 }] }),
      { id: 'r-none', name: '', enabled: false, trigger: { kind: 'press', buttons: ['Y'] }, action: { kind: 'none' } }
    ]
  };
  const want = HC.normalizeProfile(src).profile;
  const enc = HC.encodeShareLink(src);
  ok(typeof enc.fragment === 'string' && enc.fragment.indexOf('s=') === 0, 'share: fragment starts with s=');
  ok(!/[+/=]/.test(enc.fragment.slice(2)), 'share: payload is base64url (no +, / or =)');
  eq(enc.errors, [], 'share: encode has no errors');

  const back = HC.decodeShareLink(enc.fragment);
  eq(back.errors, [], 'share: round trip has no errors');
  eq(back.profile, want, 'share: round trip preserves the profile (incl. UTF-8 name)');
  eq(HC.decodeShareLink('#' + enc.fragment).profile, want, 'share: accepts a bare hash');
  eq(HC.decodeShareLink('https://example.invalid/hands#' + enc.fragment).profile, want, 'share: accepts a full URL');
  eq(HC.decodeShareLink('file:///home/user/hands.html#' + enc.fragment).profile, want, 'share: accepts a file URL');

  eq(HC.decodeShareLink(''), null, 'share: empty input is not a share link');
  eq(HC.decodeShareLink(null), null, 'share: null is not a share link');
  eq(HC.decodeShareLink('https://example.invalid/hands'), null, 'share: URL without fragment is not a share link');
  eq(HC.decodeShareLink('#top'), null, 'share: foreign fragment is not a share link');

  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
  const broken = HC.decodeShareLink('#s=!!!not-base64!!!');
  eq(broken.profile, null, 'share: invalid characters rejected');
  ok(broken.errors.length > 0, 'share: invalid characters produce a reason');
  const truncated = HC.decodeShareLink(enc.fragment.slice(0, enc.fragment.length - 6));
  eq(truncated.profile, null, 'share: truncated link rejected');
  ok(truncated.errors.length > 0, 'share: truncated link produces a reason');
  eq(HC.decodeShareLink('#s=' + b64('this is not json')).profile, null, 'share: non-JSON payload rejected');
  eq(HC.decodeShareLink('#s=' + b64('{"app":"other","version":1,"profile":{"rules":[]}}')).profile, null, 'share: foreign app rejected');
  eq(HC.decodeShareLink('#s=' + b64('{"app":"hands","version":99,"profile":{"rules":[]}}')).profile, null, 'share: newer version rejected');
  eq(HC.decodeShareLink('#s=' + b64('{"app":"hands","version":"99","profile":{"rules":[]}}')).profile, null, 'share: string version rejected');
  const badUtf8 = HC.decodeShareLink('#s=' + Buffer.from([0xff, 0xfe, 0xfd]).toString('base64url'));
  eq(badUtf8.profile, null, 'share: invalid UTF-8 payload rejected');
  ok(badUtf8.errors.length > 0, 'share: invalid UTF-8 produces a reason');

  const big = { name: 'Big', rules: [] };
  for (let i = 0; i < 300; i++) big.rules.push(rule('press', ['B' + i], null, { kind: 'keys', keys: ['K' + i] }));
  const bigEnc = HC.encodeShareLink(big);
  eq(bigEnc.fragment, null, 'share: oversized profile is refused, not truncated');
  ok(bigEnc.errors.length > 0, 'share: oversized profile produces a reason');
  const longLink = HC.decodeShareLink('#s=' + 'A'.repeat(HC.SHARE_FRAGMENT_MAX_LENGTH));
  eq(longLink.profile, null, 'share: overlong link rejected');
  ok(longLink.errors.length > 0, 'share: overlong link produces a reason');
}

const buttonIdentitySection = html.match(/\/\* ---------------- button identity & names ---------------- \*\/([\s\S]*?)\n  \/\* ---------------- input pipeline ---------------- \*\//);

/* ---- runtime label lookup keys that collide with Object.prototype ---- */
{
  ok(!!buttonIdentitySection, 'runtime labels: button identity section extracted from index.html');
  if (buttonIdentitySection) {
    const boot = new Function('HC', 't', 'KB',
      '"use strict";' + buttonIdentitySection[1] + '\nreturn { keyLabel: keyLabel };'
    );
    const api = boot(HC, function (key) { return key; }, []);
    eq(api.keyLabel('constructor'), 'constructor', 'runtime labels: constructor key token is not mistaken for an inherited label');
    eq(api.keyLabel('toString'), 'toString', 'runtime labels: toString key token is not mistaken for an inherited label');
    eq(api.keyLabel('__proto__'), '__proto__', 'runtime labels: __proto__ key token is not mistaken for an inherited label');
    eq(api.keyLabel('ArrowUp'), '↑', 'runtime labels: a real label still wins');
    eq(api.keyLabel('X'), 'X', 'runtime labels: an ordinary token still falls through unchanged');
  }
}

/* ---- keyboard input lookup keys that collide with Object.prototype ---- */
{
  const pm = html.match(/\/\* ---------------- state & persistence ---------------- \*\/([\s\S]*?)\n  \/\* Opened via a share link/);
  ok(!!pm, 'keyboard lookup: persistence section extracted from index.html');
  if (pm) {
    const boot = new Function('localStorage', 'HC', 'I18N', 't', 'lang',
      '"use strict";' + pm[1] + '\nreturn { keyboardId: function (code) { return KB_BY_CODE[code]; } };'
    );
    const api = boot({ getItem: function () { return null; }, setItem: function () {} }, HC, { ja: {} }, function (key) { return key; }, 'ja');
    ok(api.keyboardId('constructor') === undefined, 'keyboard lookup: constructor is absent instead of reading through the prototype chain');
    ok(api.keyboardId('toString') === undefined, 'keyboard lookup: toString is absent instead of reading through the prototype chain');
    ok(api.keyboardId('__proto__') === undefined, 'keyboard lookup: __proto__ is absent instead of reading through the prototype chain');
    eq(api.keyboardId('KeyA'), 'k0', 'keyboard lookup: an ordinary key code still maps to its test button');
  }
}

/* ---- padPresets storage normalization ---- */
{
  const pm = html.match(/\/\* ---------------- state & persistence ---------------- \*\/([\s\S]*?)\n  \/\* Opened via a share link/);
  ok(!!pm, 'padPresets: persistence section extracted from index.html');
  if (pm) {
    function persistenceHarness(saved, setItem) {
      const memory = { value: saved };
      const writes = [];
      const localStorage = {
        getItem: function (key) { return key === 'hands.studio.v1' ? memory.value : null; },
        setItem: setItem || function (key, value) { writes.push(value); memory.value = value; }
      };
      const boot = new Function('localStorage', 'HC', 'I18N', 't', 'lang',
        '"use strict";' + pm[1] + '\nreturn { loadStore: loadStore, saveStore: saveStore, store: store, storageLoadResultText: storageLoadResultText, storageLoadFailedText: storageLoadFailedText, storageSaveResultText: storageSaveResultText, storageWarnings: function () { return storageLoadErrors; }, rememberPadPreset: rememberPadPreset };'
      );
      return { api: boot(localStorage, HC, { ja: {} }, function (key) { return key; }, 'ja'), writes: writes };
    }
    function loadWith(padPresets, label) {
      const profile = HC.normalizeProfile({ id: 'p-pads', name: 'Pads', rules: [rule('press', ['A'])] }).profile;
      const h = persistenceHarness(JSON.stringify({ v: 1, lang: 'ja', profiles: [profile], activeId: 'p-pads', padPresets: padPresets }));
      let err = null;
      try { h.api.loadStore(); } catch (e) { err = e; }
      ok(!err, 'padPresets: loading ' + label + ' does not throw');
      return h;
    }

    [
      ['a string', 'x-input'],
      ['an array', ['standard']],
      ['a number', 7],
      ['a boolean', true],
      ['null', null],
      ['a missing key', undefined]
    ].forEach(function (c) {
      const h = loadWith(c[1], c[0]);
      eq(h.api.store.padPresets, {}, 'padPresets: ' + c[0] + ' normalizes to an empty object');
      eq(h.api.storageWarnings(), ['padPresets: must be an object; the stored preset selections were reset'],
        'padPresets: ' + c[0] + ' is reported instead of silently reset');
      eq(JSON.parse(h.writes[0] || '{}').padPresets, {}, 'padPresets: ' + c[0] + ' repair is saved');
    });

    const mixed = loadWith({ pad1: 'standard', bad: 3, empty: '', future: 'future-preset' }, 'mixed entries');
    eq(mixed.api.store.padPresets, { pad1: 'standard', future: 'future-preset' }, 'padPresets: mixed entries keep only non-empty strings');
    eq(mixed.api.storageWarnings(), [
      'padPresets[1]: preset id must be a non-empty string; the entry was dropped',
      'padPresets[2]: preset id must be a non-empty string; the entry was dropped'
    ], 'padPresets: invalid mixed entries are reported by index');
    eq(JSON.parse(mixed.writes[0] || '{}').padPresets, { pad1: 'standard', future: 'future-preset' }, 'padPresets: mixed-entry repair is saved');

    const validValue = { pad1: 'standard', future: 'future-preset' };
    const valid = loadWith(validValue, 'valid entries');
    eq(valid.api.store.padPresets, validValue, 'padPresets: valid entries are preserved');
    eq(valid.api.storageWarnings(), [], 'padPresets: valid entries produce no warning');
    eq(valid.writes.length, 0, 'padPresets: valid entries do not trigger a repair save');

    const emptyPresets = loadWith({}, 'an empty object');
    ok(emptyPresets.api.store.padPresets.constructor === undefined,
      'padPresets proto-guard: constructor is absent instead of reading through the prototype chain');
    ok(emptyPresets.api.store.padPresets.toString === undefined,
      'padPresets proto-guard: toString is absent instead of reading through the prototype chain');
    ok(emptyPresets.api.store.padPresets.__proto__ === undefined,
      'padPresets proto-guard: __proto__ is absent instead of reading through the prototype chain');

    const protoNamed = loadWith(JSON.parse('{"__proto__":"standard","constructor":"generic","toString":"quest3-r","pad1":"standard"}'),
      'prototype-chain-named device ids');
    eq(protoNamed.api.store.padPresets.__proto__, 'standard',
      'padPresets proto-guard: a stored __proto__ device id keeps its preset');
    eq(protoNamed.api.store.padPresets.constructor, 'generic',
      'padPresets proto-guard: a stored constructor device id keeps its preset');
    eq(protoNamed.api.store.padPresets.toString, 'quest3-r',
      'padPresets proto-guard: a stored toString device id keeps its preset');
    eq(protoNamed.api.store.padPresets.pad1, 'standard',
      'padPresets proto-guard: an ordinary device id still keeps its preset');
    eq(protoNamed.api.storageWarnings(), [], 'padPresets proto-guard: prototype-chain device ids produce no warning');
    eq(protoNamed.writes.length, 0, 'padPresets proto-guard: prototype-chain device ids need no repair save');

    ok(!!buttonIdentitySection, 'padPresets proto-guard: button identity section extracted for the registerPad path');
    if (buttonIdentitySection) {
      const boot = new Function('localStorage', 'HC', 'I18N', 't', 'lang',
        '"use strict";' + pm[1] + '\n' + buttonIdentitySection[1] + '\nreturn { registerPad: registerPad, knownPads: knownPads, store: store };'
      );
      const runtime = boot({ getItem: function () { return null; }, setItem: function () {} }, HC, { ja: {} }, function (key) { return key; }, 'ja');
      [
        ['constructor', 0],
        ['toString', 1],
        ['__proto__', 2]
      ].forEach(function (c) {
        runtime.registerPad(c[1], c[0], 'standard');
        eq(runtime.knownPads[c[1]].presetId, 'standard',
          'padPresets proto-guard register: an unremembered ' + c[0] + ' device id falls through to the guessed preset');
      });
      runtime.registerPad(3, 'Xbox Wireless Controller', 'standard');
      eq(runtime.knownPads[3].presetId, 'standard',
        'padPresets proto-guard register: an ordinary unremembered device id still falls through to the guessed preset');
      runtime.store.padPresets.constructor = 'generic';
      runtime.registerPad(4, 'constructor', 'standard');
      eq(runtime.knownPads[4].presetId, 'generic',
        'padPresets proto-guard register: a remembered constructor device id still wins');
    }

    const runtimeProto = persistenceHarness(null);
    eq(runtimeProto.api.rememberPadPreset('__proto__', 'standard'), '',
      'padPresets proto-guard write: a __proto__ device id is accepted');
    eq(runtimeProto.api.rememberPadPreset('constructor', 'generic'), '',
      'padPresets proto-guard write: a constructor device id is accepted');
    eq(runtimeProto.api.rememberPadPreset('toString', 'quest3-r'), '',
      'padPresets proto-guard write: a toString device id is accepted');
    eq(runtimeProto.api.store.padPresets.__proto__, 'standard',
      'padPresets proto-guard write: the __proto__ selection is stored as a real entry');
    eq(runtimeProto.api.store.padPresets.constructor, 'generic',
      'padPresets proto-guard write: the constructor selection is stored as a real entry');
    eq(runtimeProto.api.store.padPresets.toString, 'quest3-r',
      'padPresets proto-guard write: the toString selection is stored as a real entry');

    const id128 = 'i'.repeat(128);
    const id129 = 'i'.repeat(129);
    const capValue = {};
    capValue[id128] = id128;
    const capEntries = loadWith(capValue, 'cap-length entries');
    eq(capEntries.api.store.padPresets, capValue, 'padPresets bounds: 128-character keys and preset ids are preserved');
    eq(capEntries.writes.length, 0, 'padPresets bounds: cap-length entries do not trigger a repair save');

    const overKeyValue = {};
    overKeyValue[id129] = 'standard';
    const overKey = loadWith(overKeyValue, 'a 129-character key');
    eq(overKey.api.store.padPresets, {}, 'padPresets bounds: a 129-character key is refused');
    ok(overKey.api.storageWarnings().some(function (e) {
      return e.indexOf('padPresets[0]: device id is too long (129 characters > 128 characters)') === 0;
    }), 'padPresets bounds: an overlong key is reported with its length and cap');
    eq(JSON.parse(overKey.writes[0] || '{}').padPresets, {}, 'padPresets bounds: overlong-key repair is saved');

    const overValue = loadWith({ pad1: id129 }, 'a 129-character preset id');
    eq(overValue.api.store.padPresets, {}, 'padPresets bounds: a 129-character preset id is refused');
    ok(overValue.api.storageWarnings().some(function (e) {
      return e.indexOf('padPresets[0]: preset id is too long (129 characters > 128 characters)') === 0;
    }), 'padPresets bounds: an overlong preset id is reported with its length and cap');
    eq(JSON.parse(overValue.writes[0] || '{}').padPresets, {}, 'padPresets bounds: overlong-preset repair is saved');

    const hugeKey = 'k'.repeat(900001);
    const hugeValue = 'v'.repeat(900000);
    const hugePads = {};
    hugePads[hugeKey] = 'standard';
    const huge = loadWith(hugePads, 'huge key regression');
    eq(huge.api.store.padPresets, {}, 'padPresets bounds: a huge key is refused');
    ok(huge.api.storageWarnings().some(function (e) { return e.indexOf('900001 characters > 128 characters') >= 0; }),
      'padPresets bounds: a huge key is reported by measured length');
    ok(huge.api.storageWarnings().every(function (e) { return e.length < 200; }),
      'padPresets bounds: a huge key is not copied into the warning');

    const hugePreset = loadWith({ pad1: hugeValue }, 'huge preset id regression');
    eq(hugePreset.api.store.padPresets, {}, 'padPresets bounds: a huge preset id is refused');
    ok(hugePreset.api.storageWarnings().some(function (e) { return e.indexOf('900000 characters > 128 characters') >= 0; }),
      'padPresets bounds: a huge preset id is reported by measured length');
    ok(hugePreset.api.storageWarnings().every(function (e) { return e.length < 200; }),
      'padPresets bounds: a huge preset id is not copied into the warning');

    function presetEntries(count) {
      const out = {};
      for (let i = 0; i < count; i++) out['pad-' + i] = 'standard';
      return out;
    }
    const entryCap = loadWith(presetEntries(HC.MAX_PAD_PRESET_ENTRIES), 'exactly the entry cap');
    eq(Object.keys(entryCap.api.store.padPresets).length, HC.MAX_PAD_PRESET_ENTRIES,
      'padPresets total bounds: exactly 128 entries are preserved');
    eq(entryCap.api.storageWarnings(), [], 'padPresets total bounds: exactly 128 entries produce no warning');
    eq(entryCap.writes.length, 0, 'padPresets total bounds: exactly 128 entries do not trigger a repair save');

    const overEntryCap = loadWith(presetEntries(HC.MAX_PAD_PRESET_ENTRIES + 1), 'one over the entry cap');
    eq(Object.keys(overEntryCap.api.store.padPresets).length, HC.MAX_PAD_PRESET_ENTRIES,
      'padPresets total bounds: entries over the cap are dropped');
    eq(overEntryCap.api.store.padPresets['pad-0'], 'standard',
      'padPresets total bounds: an in-cap entry is preserved');
    eq(overEntryCap.api.store.padPresets['pad-128'], undefined,
      'padPresets total bounds: the entry at the first over-cap index is dropped');
    ok(overEntryCap.api.storageWarnings().some(function (e) {
      return e === 'padPresets: too many entries (129 > 128); entries at indexes 128..128 were dropped';
    }), 'padPresets total bounds: dropped entries are reported by count, cap, and indexes');
    eq(Object.keys(JSON.parse(overEntryCap.writes[0] || '{}').padPresets).length, HC.MAX_PAD_PRESET_ENTRIES,
      'padPresets total bounds: the repair save retains only the in-cap entries');

    const runtimePads = persistenceHarness(null);
    let acceptedWithinCap = true;
    for (let i = 0; i < HC.MAX_PAD_PRESET_ENTRIES; i++) {
      if (runtimePads.api.rememberPadPreset('pad-' + i, 'standard') !== '') acceptedWithinCap = false;
    }
    ok(acceptedWithinCap, 'padPresets write bounds: all entries within the cap are accepted');
    const refusal = runtimePads.api.rememberPadPreset('pad-128', 'standard');
    ok(refusal.indexOf('padPresets: too many entries (129 > 128)') === 0,
      'padPresets write bounds: a new entry over the cap is refused with count and cap');
    ok(refusal.indexOf('not saved') >= 0,
      'padPresets write bounds: the refusal says the new selection was not saved');
    eq(Object.keys(runtimePads.api.store.padPresets).length, HC.MAX_PAD_PRESET_ENTRIES,
      'padPresets write bounds: a refused new entry is not added');
    eq(runtimePads.api.store.padPresets['pad-128'], undefined,
      'padPresets write bounds: the refused device id is absent');
    eq(runtimePads.api.rememberPadPreset('pad-0', 'generic'), '',
      'padPresets write bounds: updating an existing entry is still allowed at the cap');
    eq(runtimePads.api.store.padPresets['pad-0'], 'generic',
      'padPresets write bounds: the existing entry update is applied');

    const runtimeLength = persistenceHarness(null);
    eq(runtimeLength.api.rememberPadPreset(id128, 'standard'), '',
      'padPresets write bounds: a 128-character device id is accepted');
    eq(runtimeLength.api.store.padPresets[id128], 'standard',
      'padPresets write bounds: a cap-length device id is stored');
    const lengthRefusal = runtimeLength.api.rememberPadPreset(id129, 'standard');
    ok(lengthRefusal.indexOf('padPresets: device id is too long (129 characters > 128 characters)') === 0,
      'padPresets write bounds: a 129-character device id is refused with length and cap');
    ok(lengthRefusal.indexOf('not saved') >= 0,
      'padPresets write bounds: an overlong device id refusal says the selection was not saved');
    eq(runtimeLength.api.store.padPresets[id129], undefined,
      'padPresets write bounds: an overlong device id is not stored');

    function paddedStore(paddingLength) {
      const profile = HC.normalizeProfile({ id: 'p-total', name: 'Total', rules: [rule('press', ['A'])] }).profile;
      const base = JSON.stringify({ v: 1, lang: 'ja', profiles: [profile], activeId: 'p-total', padPresets: {} });
      return base.slice(0, -1) + ',"padding":"' + 'x'.repeat(paddingLength) + '"}';
    }
    const paddingForCap = (function () {
      const probe = paddedStore(0);
      return HC.STORAGE_MAX_TEXT_LENGTH - probe.length;
    })();
    const exactTextRaw = paddedStore(paddingForCap);
    const exactText = persistenceHarness(exactTextRaw);
    eq(exactTextRaw.length, HC.STORAGE_MAX_TEXT_LENGTH,
      'storage total bounds: test fixture can exactly reach the whole-store text cap');
    exactText.api.loadStore();
    eq(exactText.api.store.activeId, 'p-total', 'storage total bounds: a store exactly at the text cap loads normally');
    eq(exactText.api.storageLoadFailedText(), '', 'storage total bounds: a cap-length store is not a load failure');
    eq(exactText.api.storageWarnings(), [], 'storage total bounds: a cap-length store produces no warning');

    const overTextRaw = paddedStore(paddingForCap + 1);
    const overText = persistenceHarness(overTextRaw);
    overText.api.loadStore();
    ok(overTextRaw.length > HC.STORAGE_MAX_TEXT_LENGTH, 'storage total bounds: over-cap fixture is over the text cap');
    ok(overText.api.storageLoadFailedText().indexOf('storageLoadFailed') === 0,
      'storage total bounds: an over-cap store uses the localized load-failure prefix');
    ok(overText.api.storageLoadFailedText().indexOf('stored data is too large (' + overTextRaw.length + ' characters > ' + HC.STORAGE_MAX_TEXT_LENGTH + ' characters)') >= 0,
      'storage total bounds: an over-cap store is reported by measured length and cap');
    eq(overText.api.storageWarnings(), [], 'storage total bounds: an over-cap store is a load failure, not a partial-restore warning');
    overText.api.saveStore();
    eq(overText.writes.length, 0, 'storage total bounds: save after an over-cap load never overwrites the stored data');

    const largeSave = persistenceHarness(null);
    largeSave.api.store.profiles = [{ id: 'p-large-save', name: 'x'.repeat(HC.STORAGE_MAX_TEXT_LENGTH), rules: [] }];
    largeSave.api.store.activeId = 'p-large-save';
    largeSave.api.saveStore();
    eq(largeSave.writes.length, 0, 'storage total bounds: an over-cap serialized store is not written');
    ok(largeSave.api.storageSaveResultText().indexOf('storageSaveFailed') === 0,
      'storage total bounds: an over-cap save uses the localized save-failure prefix');
    ok(largeSave.api.storageSaveResultText().indexOf('characters > ' + HC.STORAGE_MAX_TEXT_LENGTH + ' characters') >= 0,
      'storage total bounds: an over-cap save is reported by measured length and cap');
    ok(largeSave.api.storageSaveResultText().indexOf('changes were not saved') >= 0,
      'storage total bounds: an over-cap save says what was not written');
    largeSave.api.store.profiles[0].name = 'small enough';
    largeSave.api.saveStore();
    eq(largeSave.writes.length, 1, 'storage total bounds: reducing the store below the cap allows saving again');
    eq(largeSave.api.storageSaveResultText(), '', 'storage total bounds: a successful save clears the over-cap failure');

    function loadProfiles(profiles, label) {
      const firstObject = profiles.filter(function (p) { return p && typeof p === 'object' && !Array.isArray(p); })[0] || {};
      const h = persistenceHarness(JSON.stringify({ v: 1, lang: 'ja', profiles: profiles, activeId: firstObject.id || null, padPresets: {} }));
      let err = null;
      try { h.api.loadStore(); } catch (e) { err = e; }
      ok(!err, 'storage restore: loading ' + label + ' does not throw');
      return h;
    }
    const validRule = rule('press', ['A']);

    const invalidRule = loadProfiles([{ id: 'p-invalid-rule', name: 'P', rules: [validRule, { bogus: 1 }] }], 'an invalid rule');
    eq(invalidRule.api.store.profiles.length, 1, 'storage restore: profile with an invalid rule is kept');
    eq(invalidRule.api.store.profiles[0].rules.length, 1, 'storage restore: valid sibling rule is kept');
    ok(invalidRule.api.storageWarnings().some(function (e) { return e.indexOf('profiles[0]: rules[1]:') === 0; }),
      'storage restore: dropped invalid rule is reported with its profile and rule positions');
    ok(invalidRule.api.storageLoadResultText().indexOf('storageLoadedWithWarnings') === 0,
      'storage restore: warning uses the localized warning prefix');
    ok(invalidRule.api.storageLoadResultText().indexOf('trigger.kind') >= 0,
      'storage restore: warning includes the normalization reason');

    const badRules = loadProfiles([{ id: 'p-bad-rules', name: 'P', rules: 'corrupt' }], 'a non-array rules container');
    eq(badRules.api.store.profiles[0].rules, [], 'storage restore: non-array rules container does not invent rules');
    ok(badRules.api.storageWarnings().some(function (e) { return e.indexOf('profiles[0]: rules: must be an array') === 0; }),
      'storage restore: non-array rules container is reported');

    const badTarget = loadProfiles([{ id: 'p-bad-target', name: 'P', rules: [validRule], target: { processName: 'C:\\apps\\notepad' } }], 'an invalid target');
    eq(badTarget.api.store.profiles[0].target, undefined, 'storage restore: invalid target is not kept');
    ok(badTarget.api.storageWarnings().some(function (e) { return e.indexOf('profiles[0]: target.processName:') === 0; }),
      'storage restore: invalid target is reported');

    const nonObject = loadProfiles(['corrupt', { id: 'p-valid', name: 'P', rules: [validRule] }], 'a non-object profile entry');
    eq(nonObject.api.store.profiles.length, 1, 'storage restore: valid sibling profile is kept');
    eq(nonObject.api.store.profiles[0].id, 'p-valid', 'storage restore: non-object profile entry is excluded');
    ok(nonObject.api.storageWarnings().some(function (e) { return e.indexOf('profiles[0]: profile: not an object') === 0; }),
      'storage restore: excluded non-object profile is reported with its position');

    const clean = loadProfiles([{ id: 'p-clean', name: 'P', rules: [validRule] }], 'a clean profile');
    eq(clean.api.storageWarnings(), [], 'storage restore: clean profile has no warnings');
    eq(clean.api.storageLoadResultText(), '', 'storage restore: clean profile has no warning text');

    let failSetItem = true;
    const successfulWrites = [];
    const save = persistenceHarness(null, function (key, value) {
      if (failSetItem) throw new Error('simulated quota');
      successfulWrites.push(value);
    });
    let saveThrown = null;
    try { save.api.saveStore(); } catch (e) { saveThrown = e; }
    ok(!saveThrown, 'storage save: setItem exception does not escape saveStore');
    ok(save.api.storageSaveResultText().indexOf('storageSaveFailed') === 0,
      'storage save: failure uses the localized failure prefix');
    ok(save.api.storageSaveResultText().indexOf('simulated quota') >= 0,
      'storage save: failure includes the exception message');
    failSetItem = false;
    save.api.saveStore();
    eq(successfulWrites.length, 1, 'storage save: successful setItem writes once');
    eq(save.api.storageSaveResultText(), '', 'storage save: successful save clears the failure text');

    function storageHarness(localStorage) {
      const boot = new Function('localStorage', 'HC', 'I18N', 't', 'lang',
        '"use strict";' + pm[1] + '\nreturn { loadStore: loadStore, saveStore: saveStore, store: store, storageLoadResultText: storageLoadResultText, storageLoadFailedText: storageLoadFailedText, storageSaveResultText: storageSaveResultText, storageWarnings: function () { return storageLoadErrors; }, rememberPadPreset: rememberPadPreset, currentLang: function () { return lang; } };'
      );
      return boot(localStorage, HC, { ja: {}, en: {} }, function (key) { return key; }, 'ja');
    }

    const unreadableWrites = [];
    const unreadable = storageHarness({
      getItem: function () { throw new Error('simulated access denied'); },
      setItem: function (key, value) { unreadableWrites.push(value); }
    });
    let loadThrown = null;
    try { unreadable.loadStore(); } catch (e) { loadThrown = e; }
    ok(!loadThrown, 'storage load: getItem exception does not escape loadStore');
    eq(unreadable.store.profiles.length, 1, 'storage load: unreadable storage still falls back to a starter profile');
    eq(unreadable.storageWarnings(), [], 'storage load: getItem failure is not reported as a partial-restore warning');
    eq(unreadable.storageLoadResultText(), '', 'storage load: getItem failure has no partial-restore warning text');
    ok(unreadable.storageLoadFailedText().indexOf('storageLoadFailed') === 0,
      'storage load: getItem failure uses the localized load-failure prefix');
    ok(unreadable.storageLoadFailedText().indexOf('simulated access denied') >= 0,
      'storage load: getItem failure includes the exception message');
    unreadable.saveStore();
    eq(unreadableWrites.length, 0, 'storage load: save after a failed load never overwrites the unreadable data');
    ok(unreadable.storageSaveResultText().indexOf('storageSaveFailed') === 0,
      'storage load: blocked save surfaces as a save failure');

    const corruptOriginal = '{"v":1,"profiles":[{"id":"p-real","name":"Real","rules":[';
    let corruptCurrent = corruptOriginal;
    const corruptWrites = [];
    const corrupt = storageHarness({
      getItem: function () { return corruptCurrent; },
      setItem: function (key, value) { corruptWrites.push(value); corruptCurrent = value; }
    });
    let corruptThrown = null;
    try { corrupt.loadStore(); } catch (e) { corruptThrown = e; }
    ok(!corruptThrown, 'storage load: corrupted JSON does not escape loadStore');
    ok(corrupt.storageLoadFailedText().indexOf('storageLoadFailed') === 0,
      'storage load: corrupted JSON uses the localized load-failure prefix');
    corrupt.saveStore();
    eq(corruptWrites.length, 0, 'storage load: save after a corrupted load never overwrites the stored data');
    eq(corruptCurrent, corruptOriginal, 'storage load: corrupted stored value is preserved for recovery');

    function shapeHarness(saved) {
      let current = saved;
      const writes = [];
      const api = storageHarness({
        getItem: function () { return current; },
        setItem: function (key, value) { writes.push(value); current = value; }
      });
      let thrown = null;
      try { api.loadStore(); } catch (e) { thrown = e; }
      return { api: api, writes: writes, thrown: thrown, current: function () { return current; } };
    }
    [
      ['a missing profiles key', JSON.stringify({ v: 1, lang: 'ja', activeId: null, padPresets: {} }), 'stored profiles are missing or not an array'],
      ['a string profiles value', JSON.stringify({ v: 1, profiles: 'corrupt' }), 'stored profiles are missing or not an array'],
      ['an object profiles value', JSON.stringify({ v: 1, profiles: { length: 1 } }), 'stored profiles are missing or not an array'],
      ['a null profiles value', JSON.stringify({ v: 1, profiles: null }), 'stored profiles are missing or not an array'],
      ['an array at the top level', JSON.stringify([{ id: 'p-real' }]), 'stored data is not an object'],
      ['a string at the top level', JSON.stringify('hello'), 'stored data is not an object'],
      ['null at the top level', 'null', 'stored data is not an object'],
      ['a number at the top level', '42', 'stored data is not an object']
    ].forEach(function (c) {
      const h = shapeHarness(c[1]);
      ok(!h.thrown, 'storage shape: loading ' + c[0] + ' does not throw');
      eq(h.api.store.profiles.length, 1, 'storage shape: ' + c[0] + ' still falls back to a starter profile');
      eq(h.api.storageWarnings(), [], 'storage shape: ' + c[0] + ' is not reported as a partial-restore warning');
      ok(h.api.storageLoadFailedText().indexOf('storageLoadFailed') === 0,
        'storage shape: ' + c[0] + ' uses the localized load-failure prefix');
      ok(h.api.storageLoadFailedText().indexOf(c[2]) >= 0,
        'storage shape: ' + c[0] + ' names the shape problem');
      h.api.saveStore();
      eq(h.writes.length, 0, 'storage shape: save after ' + c[0] + ' never overwrites the stored data');
      eq(h.current(), c[1], 'storage shape: stored value with ' + c[0] + ' is preserved for recovery');
    });

    const emptyProfiles = shapeHarness(JSON.stringify({ v: 1, lang: 'ja', profiles: [], activeId: null, padPresets: { pad1: 'standard' } }));
    ok(!emptyProfiles.thrown, 'storage shape: an empty profiles array does not throw');
    eq(emptyProfiles.api.storageLoadFailedText(), '', 'storage shape: an empty profiles array is a valid empty store, not a load failure');
    eq(emptyProfiles.api.store.profiles.length, 1, 'storage shape: an empty profiles array falls back to a starter profile');
    eq(emptyProfiles.api.store.padPresets, { pad1: 'standard' }, 'storage shape: an empty profiles array still restores pad presets');

    const healthy = loadProfiles([{ id: 'p-healthy', name: 'P', rules: [validRule] }], 'a clean profile for load-failure text');
    eq(healthy.api.storageLoadFailedText(), '', 'storage load: successful load has no load-failure text');

    function langHarness(langValue) {
      return shapeHarness(JSON.stringify({
        v: 1, lang: langValue,
        profiles: [{ id: 'p-lang', name: 'Lang', rules: [validRule] }],
        activeId: 'p-lang', padPresets: {}
      }));
    }
    eq(langHarness('en').api.currentLang(), 'en', 'storage lang: a valid stored locale is preserved');
    [
      ['an unknown locale', 'not-a-locale'],
      ['the inherited constructor member', 'constructor'],
      ['the inherited toString member', 'toString'],
      ['the inherited prototype object', '__proto__']
    ].forEach(function (c) {
      const h = langHarness(c[1]);
      eq(h.api.currentLang(), 'ja', 'storage lang: ' + c[0] + ' does not replace the default locale');
      h.api.saveStore();
      eq(JSON.parse(h.writes[h.writes.length - 1] || '{}').lang, 'ja',
        'storage lang: ' + c[0] + ' is not written back on the next save');
    });

    function activeIdHarness(saved) {
      return shapeHarness(JSON.stringify(saved));
    }
    function storedProfiles() {
      return [
        HC.normalizeProfile({ id: 'p-first', name: 'First', rules: [validRule] }).profile,
        HC.normalizeProfile({ id: 'p-second', name: 'Second', rules: [validRule] }).profile
      ];
    }
    [
      ['a dangling id', 'p-deleted'],
      ['a null selection', null],
      ['a numeric selection', 42]
    ].forEach(function (c) {
      const h = activeIdHarness({ v: 1, lang: 'ja', profiles: storedProfiles(), activeId: c[1], padPresets: {} });
      ok(!h.thrown, 'storage activeId: loading with ' + c[0] + ' does not throw');
      eq(h.api.store.activeId, 'p-first', 'storage activeId: ' + c[0] + ' falls back to the first profile');
      ok(h.api.storageWarnings().some(function (e) { return e.indexOf('activeId:') === 0; }),
        'storage activeId: ' + c[0] + ' is reported instead of silently repointed');
      ok(h.api.storageLoadResultText().indexOf('storageLoadedWithWarnings') === 0,
        'storage activeId: ' + c[0] + ' surfaces through the localized warning text');
      eq(h.api.storageLoadFailedText(), '', 'storage activeId: ' + c[0] + ' is a warning, not a load failure');
      h.api.saveStore();
      ok(h.writes.length > 0, 'storage activeId: save after ' + c[0] + ' is still allowed (profiles read fine)');
      eq(JSON.parse(h.current()).activeId, 'p-first', 'storage activeId: the saved selection matches the reported fallback for ' + c[0]);
    });

    const missingKey = activeIdHarness({ v: 1, lang: 'ja', profiles: storedProfiles(), padPresets: {} });
    ok(!missingKey.thrown, 'storage activeId: a missing activeId key does not throw');
    eq(missingKey.api.store.activeId, 'p-first', 'storage activeId: a missing activeId key falls back to the first profile');
    ok(missingKey.api.storageWarnings().some(function (e) { return e.indexOf('activeId:') === 0; }),
      'storage activeId: a missing activeId key is reported');

    const selected = activeIdHarness({ v: 1, lang: 'ja', profiles: storedProfiles(), activeId: 'p-second', padPresets: {} });
    eq(selected.api.store.activeId, 'p-second', 'storage activeId: a valid stored selection is kept');
    eq(selected.api.storageWarnings(), [], 'storage activeId: a valid stored selection produces no warning');

    const activeId128 = 'a'.repeat(128);
    const capIdProfiles = [
      HC.normalizeProfile({ id: 'p-first', name: 'First', rules: [validRule] }).profile,
      HC.normalizeProfile({ id: activeId128, name: 'Cap', rules: [validRule] }).profile
    ];
    const capSelected = activeIdHarness({ v: 1, lang: 'ja', profiles: capIdProfiles, activeId: activeId128, padPresets: {} });
    eq(capSelected.api.store.activeId, activeId128, 'storage activeId bounds: a 128-character stored selection is kept');
    eq(capSelected.api.storageWarnings(), [], 'storage activeId bounds: a cap-length stored selection produces no warning');

    const activeId129 = 'a'.repeat(129);
    const overSelected = activeIdHarness({ v: 1, lang: 'ja', profiles: storedProfiles(), activeId: activeId129, padPresets: {} });
    eq(overSelected.api.store.activeId, 'p-first', 'storage activeId bounds: a 129-character stored selection falls back to the first profile');
    ok(overSelected.api.storageWarnings().some(function (e) {
      return e.indexOf('activeId: stored selection is too long (129 characters > 128 characters); the first profile was selected') === 0;
    }), 'storage activeId bounds: an overlong stored selection is reported with its length and cap');
    eq(overSelected.api.storageLoadFailedText(), '', 'storage activeId bounds: an overlong stored selection is a warning, not a load failure');

    const hugeActiveId = 'x'.repeat(900000);
    const hugeSelection = activeIdHarness({ v: 1, lang: 'ja', profiles: storedProfiles(), activeId: hugeActiveId, padPresets: {} });
    eq(hugeSelection.api.store.activeId, 'p-first', 'storage activeId bounds: a huge stored selection is refused');
    ok(hugeSelection.api.storageWarnings().some(function (e) { return e.indexOf('900000 characters > 128 characters') >= 0; }),
      'storage activeId bounds: a huge stored selection is reported by measured length');
    ok(hugeSelection.api.storageWarnings().every(function (e) { return e.length < 200; }),
      'storage activeId bounds: a huge stored selection is not copied into the warning');

    const legacyLongId = 'l'.repeat(129);
    const legacySelection = activeIdHarness({ v: 1, lang: 'ja', profiles: [
      { id: 'p-first', name: 'First', rules: [validRule] },
      { id: legacyLongId, name: 'Legacy', rules: [validRule] }
    ], activeId: legacyLongId, padPresets: {} });
    eq(legacySelection.api.store.activeId, legacySelection.api.store.profiles[1].id,
      'storage activeId bounds: a legacy overlong profile id keeps its selection under the regenerated id');
    eq(legacySelection.api.storageWarnings(), [],
      'storage activeId bounds: a recoverable legacy overlong selection produces no repoint warning');
    ok(legacySelection.writes.length > 0,
      'storage activeId bounds: a recovered legacy overlong selection is saved as a repair');

    const emptyStore = activeIdHarness({ v: 1, lang: 'ja', profiles: [], activeId: null, padPresets: {} });
    eq(emptyStore.api.storageWarnings(), [], 'storage activeId: an empty store with no selection is not a repoint and stays silent');

    /* The stored selection can name a profile by a stored id that is not
       a usable string (a number, a boolean, an empty string). Loading
       regenerates that id, so the selection stops resolving even though
       the profile it meant is right there. The selection must be kept on
       that profile under its new id — not moved to the first profile
       behind a warning claiming nothing matched. */
    function rawProfiles() {
      return [
        { id: 'p-first', name: 'First', rules: [validRule] },
        { id: 42, name: 'Numeric', rules: [validRule] }
      ];
    }
    const numericId = activeIdHarness({ v: 1, lang: 'ja', profiles: rawProfiles(), activeId: 42, padPresets: {} });
    ok(!numericId.thrown, 'storage activeId: loading a numeric-id selection does not throw');
    const numericProfile = numericId.api.store.profiles[1];
    eq(numericId.api.store.activeId, numericProfile.id,
      'storage activeId: a selection naming a numeric id is kept on that profile under its regenerated id');
    eq(numericId.api.storageWarnings(), [], 'storage activeId: a kept numeric-id selection produces no warning');
    ok(numericId.writes.length > 0, 'storage activeId: the kept numeric-id selection is saved as a repair');
    eq(JSON.parse(numericId.current()).activeId, numericProfile.id,
      'storage activeId: the saved selection names the regenerated id');
    eq(JSON.parse(numericId.current()).profiles[1].id, numericProfile.id,
      'storage activeId: the saved profile carries the regenerated id');

    [
      ['a boolean id', true],
      ['an empty-string id', '']
    ].forEach(function (c) {
      const profiles = [
        { id: 'p-first', name: 'First', rules: [validRule] },
        { id: c[1], name: 'Odd', rules: [validRule] }
      ];
      const h = activeIdHarness({ v: 1, lang: 'ja', profiles: profiles, activeId: c[1], padPresets: {} });
      eq(h.api.store.activeId, h.api.store.profiles[1].id,
        'storage activeId: a selection naming ' + c[0] + ' is kept on that profile');
      eq(h.api.storageWarnings(), [], 'storage activeId: a kept selection naming ' + c[0] + ' produces no warning');
    });

    const stringForm = activeIdHarness({ v: 1, lang: 'ja', profiles: rawProfiles(), activeId: '42', padPresets: {} });
    eq(stringForm.api.store.activeId, 'p-first',
      'storage activeId: the string form of a numeric id does not claim the selection (the stored values disagree)');
    ok(stringForm.api.storageWarnings().some(function (e) { return e.indexOf('activeId:') === 0; }),
      'storage activeId: the string form of a numeric id is reported as an unmatched selection');

    const dupNumeric = activeIdHarness({ v: 1, lang: 'ja', profiles: [
      { id: 42, name: 'NumA', rules: [validRule] },
      { id: 42, name: 'NumB', rules: [validRule] }
    ], activeId: 42, padPresets: {} });
    eq(dupNumeric.api.store.activeId, dupNumeric.api.store.profiles[0].id,
      'storage activeId: duplicate numeric ids keep the selection on the first match');
    eq(dupNumeric.api.storageWarnings(), [], 'storage activeId: duplicate numeric ids produce no warning when the selection is kept');

    /* A regenerated id must be saved even when the profile is not the
       selected one. genId is random, so without the repair save the same
       stored profile would load under a different id every time. */
    const unselected = activeIdHarness({ v: 1, lang: 'ja', profiles: rawProfiles(), activeId: 'p-first', padPresets: {} });
    ok(!unselected.thrown, 'storage id stability: loading an unselected numeric-id profile does not throw');
    eq(unselected.api.store.activeId, 'p-first', 'storage id stability: the stored selection is untouched');
    eq(unselected.api.storageWarnings(), [], 'storage id stability: an unselected regenerated id produces no warning');
    ok(unselected.writes.length > 0, 'storage id stability: the regenerated id is saved as a repair even when unselected');
    const firstId = unselected.api.store.profiles[1].id;
    eq(JSON.parse(unselected.current()).profiles[1].id, firstId,
      'storage id stability: the saved profile carries the regenerated id');
    const unselectedSecond = shapeHarness(unselected.current());
    eq(unselectedSecond.api.store.profiles[1].id, firstId,
      'storage id stability: a second load keeps the same id');
    eq(unselectedSecond.writes.length, 0, 'storage id stability: the second load needs no further repair');

    const ruleIdProfile = { id: 'p-ruleid', name: 'RuleId', rules: [Object.assign({}, validRule, { id: 7 })] };
    const ruleId = activeIdHarness({ v: 1, lang: 'ja', profiles: [ruleIdProfile], activeId: 'p-ruleid', padPresets: {} });
    ok(ruleId.writes.length > 0, 'storage id stability: a regenerated rule id is saved as a repair');
    const firstRuleId = ruleId.api.store.profiles[0].rules[0].id;
    eq(JSON.parse(ruleId.current()).profiles[0].rules[0].id, firstRuleId,
      'storage id stability: the saved rule carries the regenerated id');
    const ruleIdSecond = shapeHarness(ruleId.current());
    eq(ruleIdSecond.api.store.profiles[0].rules[0].id, firstRuleId,
      'storage id stability: a second load keeps the same rule id');
    eq(ruleIdSecond.writes.length, 0, 'storage id stability: the second load needs no further rule repair');

    const cleanStore = activeIdHarness({ v: 1, lang: 'ja', profiles: storedProfiles(), activeId: 'p-second', padPresets: {} });
    eq(cleanStore.writes.length, 0, 'storage id stability: a store with only usable string ids is not rewritten on load');
  }
}

/* ---- presets ---- */
{
  eq(HC.guessPresetId('Oculus Touch Controller (Right)', 'xr-standard'), 'quest3-r', 'preset: Quest right');
  eq(HC.guessPresetId('Meta Quest Touch Plus Controller (Left)', 'xr-standard'), 'quest3-l', 'preset: Quest left');
  eq(HC.guessPresetId('Xbox Wireless Controller', 'standard'), 'standard', 'preset: standard mapping');
  eq(HC.guessPresetId('Unknown Device', ''), 'generic', 'preset: generic fallback');
  eq(HC.presetById('quest3-r').buttons[4], 'A', 'preset: Quest right button 4 is A');
  eq(HC.presetById('quest3-l').buttons[4], 'X', 'preset: Quest left button 4 is X');
  eq(HC.presetById('quest3-r').buttons[0], 'Trigger', 'preset: Quest trigger');
}

/* ---- descriptions ---- */
{
  ok(HC.describeTrigger({ kind: 'chord', buttons: ['A', 'B'], windowMs: 0 }).indexOf('any timing') >= 0, 'describe: modifier chord');
  ok(HC.describeAction({ kind: 'keys', keys: ['Ctrl', 'C'] }) === 'Ctrl+C', 'describe: keys action');
  ok(HC.describeAction({ kind: 'macro', steps: [{ keys: ['Ctrl', 'S'] }, { keys: ['Enter'] }] }).indexOf('macro') === 0, 'describe: macro action');
}

/* ---- locale resources ---- */
{
  const res = require('child_process').spawnSync(
    process.execPath,
    [path.join(__dirname, '..', 'tools', 'build-locales.js'), '--check'],
    { encoding: 'utf8' }
  );
  ok(res.status === 0, 'locales: key sets, placeholders, and embedded bundle are valid');
  ok(/locales: 8 locales, 112 keys each/.test(res.stdout || ''), 'locales: 8 locales x 112 keys');
}

console.log('hands core tests: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
