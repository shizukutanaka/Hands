using System;
using System.Collections.Generic;
using System.IO;
using HandsCompanion;

/* Companion logic tests: plain console harness, zero dependencies, in
   the same style as tests/run-tests.js for the web core.
   Covers: the JSON parser, profile normalization (mirroring the core
   tests), the key map, the send planner, parity with the JavaScript
   engine via generated vectors, and an end-to-end pass over the shipped
   sample profile (profile -> input sequence -> exact key operations).
   Run: dotnet run --project companion/tests/logic -- \
          companion/tests/vectors.json companion/sample-profile.json */
internal static class Tests
{
    private static int passed = 0, failed = 0;

    private static void Ok(bool cond, string name)
    {
        if (cond) passed++;
        else { failed++; Console.WriteLine("FAIL: " + name); }
    }

    private static void Eq(object a, object b, string name)
    {
        string ca = Json.Canon(a), cb = Json.Canon(b);
        Ok(ca == cb, name + " (got " + ca + ", want " + cb + ")");
    }

    private static void EqStr(string a, string b, string name)
    {
        Ok(a == b, name + " (got \"" + a + "\", want \"" + b + "\")");
    }

    private static Dictionary<string, object> Dict(params object[] kv)
    {
        var d = new Dictionary<string, object>();
        for (int i = 0; i < kv.Length; i += 2) d[(string)kv[i]] = kv[i + 1];
        return d;
    }

    private static List<object> List(params object[] items)
    {
        return new List<object>(items);
    }

    private static bool IsWellFormed(string value)
    {
        for (int i = 0; i < value.Length; i++)
        {
            if (char.IsHighSurrogate(value[i]))
            {
                if (i + 1 < value.Length && char.IsLowSurrogate(value[i + 1])) { i++; continue; }
                return false;
            }
            if (char.IsLowSurrogate(value[i])) return false;
        }
        return true;
    }

    private static int Main(string[] args)
    {
        if (args.Length < 2)
        {
            Console.WriteLine("usage: logic-tests <vectors.json> <sample-profile.json>");
            return 1;
        }
        TestJson();
        TestUtf8Decoding();
        TestNormalization();
        TestKeyMap();
        TestPlanner();
        TestVectors(args[0]);
        TestSampleProfile(args[1]);
        TestLoaderRefusals();
        TestTargetFilter();
        TestRuleIdUniqueness();
        Console.WriteLine("companion logic tests: " + passed + " passed, " + failed + " failed");
        return failed == 0 ? 0 : 1;
    }

    /* ---------------- JSON parser ---------------- */

    private static void TestJson()
    {
        var v = Json.Parse("{\"a\": [1, 2.5, \"x\\n\\u0041\", true, null], \"b\": {}}");
        var d = (Dictionary<string, object>)v;
        var a = (List<object>)d["a"];
        Ok((double)a[0] == 1.0 && (double)a[1] == 2.5, "json: numbers");
        EqStr((string)a[2], "x\nA", "json: escapes and \\u");
        Ok((bool)a[3] && a[4] == null, "json: bool and null");
        Ok(((Dictionary<string, object>)d["b"]).Count == 0, "json: empty object");
        Ok(Throws("{"), "json: unterminated object rejected");
        Ok(Throws("[1,]"), "json: trailing comma rejected");
        Ok(Throws("{\"a\":}"), "json: missing value rejected");
        Ok(Throws("nul"), "json: bad literal rejected");
        Ok(Throws("1 2"), "json: trailing characters rejected");
        EqStr(Json.Canon(Json.Parse("{\"b\":1,\"a\":[true,null]}")), "{\"a\":[true,null],\"b\":1}", "json: canon sorts keys");

        Ok(ThrowsTooDeep(Nest("[", "]", 100000, "")), "json: deeply nested arrays rejected without crashing");
        string shallowArrays = Nest("[", "]", 50, "");
        var nested = (List<object>)Json.Parse(shallowArrays);
        int nestedDepth = 0;
        while (nested.Count == 1 && nested[0] is List<object>)
        {
            nestedDepth++;
            nested = (List<object>)nested[0];
        }
        Ok(nestedDepth == 49 && nested.Count == 0, "json: depth-50 arrays still parse");
        Ok(ThrowsTooDeep(Nest("{\"a\":", "}", 101, "1")), "json: deeply nested objects rejected without crashing");
        Ok(Throws("01"), "json: leading-zero number rejected");
        Ok(Throws("00"), "json: double-zero number rejected");
        Ok(Throws("-01"), "json: negative leading-zero number rejected");
        Ok(Throws("1."), "json: fraction requires digits after the decimal point");
        Ok(Throws(".5"), "json: fraction requires an integer part");
        Ok(!Throws("0"), "json: zero accepted");
        Ok(!Throws("0.5"), "json: ordinary fraction accepted");
        Ok(!Throws("-0.5e2"), "json: signed fraction with exponent accepted");
    }

    private static bool Throws(string text)
    {
        try { Json.Parse(text); return false; }
        catch (FormatException) { return true; }
    }

    private static bool ThrowsTooDeep(string text)
    {
        try { Json.Parse(text); return false; }
        catch (FormatException ex) { return ex.Message.IndexOf("too deep") >= 0; }
    }

    private static string Nest(string open, string close, int depth, string inner)
    {
        var sb = new System.Text.StringBuilder();
        for (int i = 0; i < depth; i++) sb.Append(open);
        sb.Append(inner);
        for (int i = 0; i < depth; i++) sb.Append(close);
        return sb.ToString();
    }

    private static bool InvalidUtf8Rejected(byte[] bytes)
    {
        try { ProfileIO.DecodeUtf8(bytes); return false; }
        catch (System.Text.DecoderFallbackException) { return true; }
    }

    private static void TestUtf8Decoding()
    {
        Ok(InvalidUtf8Rejected(new byte[] { 0x7b, 0x22, 0x6e, 0x22, 0x3a, 0x22, 0xff, 0x22, 0x7d }),
            "utf-8: isolated 0xff byte rejected instead of becoming U+FFFD");
        Ok(InvalidUtf8Rejected(new byte[] { 0x22, 0xed, 0xa0, 0x80, 0x22 }),
            "utf-8: encoded lone surrogate rejected");
        EqStr(ProfileIO.DecodeUtf8(new byte[] { 0xef, 0xbb, 0xbf, 0x7b, 0x7d }), "{}",
            "utf-8: BOM is accepted and stripped");
        EqStr(ProfileIO.DecodeUtf8(new byte[] { 0x7b, 0x7d }), "{}",
            "utf-8: valid ASCII unchanged");
    }

    /* ---------------- normalization (mirrors the core tests) ---------------- */

    private static Dictionary<string, object> KeysAction()
    {
        return Dict("kind", "keys", "keys", List("Ctrl", "C"));
    }

    private static Dictionary<string, object> RawRule(string kind, List<object> buttons, Dictionary<string, object> extra, object action)
    {
        var t = Dict("kind", kind, "buttons", buttons);
        if (extra != null) foreach (var kv in extra) t[kv.Key] = kv.Value;
        return Dict("id", "r-" + kind, "name", kind, "enabled", true, "trigger", t, "action", action ?? KeysAction());
    }

    private static void TestNormalization()
    {
        var errs = new List<string>();
        Ok(ProfileIO.NormalizeRule(RawRule("chord", List("A"), null, null), errs) == null, "norm: chord with 1 button rejected");
        Ok(errs.Count >= 1, "norm: rejection carries an error message");
        Ok(ProfileIO.NormalizeRule(RawRule("press", List("A", "B"), null, null), new List<string>()) == null, "norm: press with 2 buttons rejected");
        Ok(ProfileIO.NormalizeRule(RawRule("nope", List("A"), null, null), new List<string>()) == null, "norm: unknown kind rejected");
        Ok(ProfileIO.NormalizeRule(RawRule("longpress", List("A"), Dict("holdMs", 5.0), null), new List<string>()) == null, "norm: holdMs below range rejected");
        Ok(ProfileIO.NormalizeRule(RawRule("press", List("A"), null, Dict("kind", "keys", "keys", List())), new List<string>()) == null, "norm: empty action keys rejected");
        Ok(ProfileIO.NormalizeRule(RawRule("press", List("A"), null,
            Dict("kind", "macro", "steps", List(Dict("keys", List(), "delayMs", 10.0)))), new List<string>()) == null,
            "norm: macro step without keys rejected");
        var dbl = ProfileIO.NormalizeRule(RawRule("double", List("A"), null, null), new List<string>());
        Ok(dbl != null && dbl.Trigger.IntervalMs == 350, "norm: double interval default applied");
        var c0 = ProfileIO.NormalizeRule(RawRule("chord", List("A", "B"), Dict("windowMs", 0.0), null), new List<string>());
        Ok(c0 != null && c0.Trigger.WindowMs == 0, "norm: chord windowMs 0 preserved (modifier style)");
        var cd = ProfileIO.NormalizeRule(RawRule("chord", List("A", "A", "B"), null, null), new List<string>());
        EqStr(string.Join(",", cd.Trigger.Buttons.ToArray()), "A,B", "norm: chord buttons deduped");
        var sq = ProfileIO.NormalizeRule(RawRule("sequence", List("A", "A", "B"), null, null), new List<string>());
        EqStr(string.Join(",", sq.Trigger.Buttons.ToArray()), "A,A,B", "norm: sequence keeps repeated buttons");
        /* Parity pin for the studio-side fix in index.html cleanTokens:
           prototype-chain member names are ordinary tokens for the file
           format. The companion's HashSet dedupe always kept them; the
           studio's plain-object lookup dropped them as false duplicates.
           Both sides must keep first occurrences and still drop true
           duplicates, so a profile means the same thing on either side. */
        var pcKeys = ProfileIO.NormalizeRule(RawRule("press", List("A"), null,
            Dict("kind", "keys", "keys", List("Ctrl", "constructor"))), new List<string>());
        Ok(pcKeys != null && pcKeys.Action.Keys.Count == 2 && pcKeys.Action.Keys[1] == "constructor",
            "norm: prototype-chain key token is kept, not dropped as a false duplicate");
        var pcChord = ProfileIO.NormalizeRule(RawRule("chord", List("constructor", "g0b0"), null, null), new List<string>());
        Ok(pcChord != null && pcChord.Trigger.Buttons.Count == 2 && pcChord.Trigger.Buttons[0] == "constructor",
            "norm: prototype-chain button token is kept");
        var pcProto = ProfileIO.NormalizeRule(RawRule("chord", List("__proto__", "g0b0"), null, null), new List<string>());
        Ok(pcProto != null && pcProto.Trigger.Buttons.Count == 2 && pcProto.Trigger.Buttons[0] == "__proto__",
            "norm: __proto__ token is kept");
        var pcDup = ProfileIO.NormalizeRule(RawRule("chord", List("constructor", "constructor", "g0b0"), null, null), new List<string>());
        EqStr(string.Join(",", pcDup.Trigger.Buttons.ToArray()), "constructor,g0b0",
            "norm: true duplicates of prototype-chain tokens are still deduped");
        var mc = ProfileIO.NormalizeRule(RawRule("press", List("A"), null,
            Dict("kind", "macro", "steps", List(Dict("keys", List("Ctrl", "S"))))), new List<string>());
        Ok(mc != null && mc.Action.Steps[0].DelayMs == 50, "norm: macro step delay default applied");
        var en = ProfileIO.NormalizeRule(RawRule("press", List("A"), null, Dict("kind", "none")), new List<string>());
        Ok(en != null && en.Action.Kind == "none" && en.Enabled, "norm: none action, enabled defaults true");
        var off = ProfileIO.NormalizeRule(
            Dict("id", "x", "enabled", false, "trigger", Dict("kind", "press", "buttons", List("A")), "action", KeysAction()),
            new List<string>());
        Ok(off != null && !off.Enabled, "norm: enabled:false honored");
        /* enabled must not coerce: a present non-boolean ("false", 0) is an
           error, not a silent "on". Null stays the default (enabled). */
        var enStrErr = new List<string>();
        var enStr = ProfileIO.NormalizeRule(
            Dict("id", "x", "enabled", "false", "trigger", Dict("kind", "press", "buttons", List("A")), "action", KeysAction()),
            enStrErr);
        Ok(enStr == null, "norm: enabled \"false\" (string) rejected, not coerced to true");
        bool enErrReported = false;
        foreach (var err in enStrErr)
            if (err.StartsWith("rule.enabled")) enErrReported = true;
        Ok(enErrReported, "norm: enabled type error is reported");
        var enZero = ProfileIO.NormalizeRule(
            Dict("id", "x", "enabled", 0.0, "trigger", Dict("kind", "press", "buttons", List("A")), "action", KeysAction()),
            new List<string>());
        Ok(enZero == null, "norm: enabled 0 rejected, not coerced to true");
        var enNull = ProfileIO.NormalizeRule(
            Dict("id", "x", "enabled", null, "trigger", Dict("kind", "press", "buttons", List("A")), "action", KeysAction()),
            new List<string>());
        Ok(enNull != null && enNull.Enabled, "norm: enabled null defaults to true (null is absent)");

        /* profile + envelope level */
        var prof = Dict("id", "p1", "name", "Test", "rules", List(
            RawRule("press", List("A"), null, null), Dict("bogus", 1.0),
            RawRule("chord", List("A", "B"), Dict("windowMs", 0.0), null)));
        var n = ProfileIO.NormalizeProfile(prof);
        Ok(n.Profile.Rules.Count == 2, "profile: invalid rules dropped, valid kept");
        Ok(n.Errors.Count == 1, "profile: one error for the dropped rule");
        Ok(ProfileIO.ImportProfile("not json {").Profile == null, "json: garbage rejected");
        Ok(ProfileIO.ImportProfile("{\"app\":\"other\",\"version\":1,\"profile\":{\"rules\":[]}}").Profile == null, "json: foreign app rejected");
        Ok(ProfileIO.ImportProfile("{\"app\":\"hands\",\"version\":99,\"profile\":{\"rules\":[]}}").Profile == null, "json: newer version rejected");
        Ok(ProfileIO.ImportProfile("{\"app\":\"hands\",\"version\":\"99\",\"profile\":{\"rules\":[]}}").Profile == null,
            "json: string version does not slip past the newer-version rejection");
        bool verErrReported = false;
        foreach (var err in ProfileIO.ImportProfile("{\"app\":\"hands\",\"version\":\"99\",\"profile\":{\"rules\":[]}}").Errors)
            if (err.StartsWith("version: must be a number")) verErrReported = true;
        Ok(verErrReported, "json: string version is reported");
        Ok(ProfileIO.ImportProfile("{\"app\":\"hands\",\"version\":null,\"profile\":{\"rules\":[]}}").Profile != null,
            "json: null version treated as absent");
        var bare = ProfileIO.ImportProfile("{\"name\":\"Bare\",\"rules\":[]}");
        Ok(bare.Profile != null && bare.Profile.Name == "Bare", "json: bare profile object accepted");
        var badRulesContainer = ProfileIO.ImportProfile("{\"name\":\"Bad\",\"rules\":\"corrupt\"}");
        Ok(badRulesContainer.Profile != null && badRulesContainer.Profile.Rules.Count == 0,
            "json: non-array rules container does not invent rules");
        bool rulesContainerReported = false;
        foreach (var err in badRulesContainer.Errors)
            if (err.StartsWith("rules: must be an array")) rulesContainerReported = true;
        Ok(rulesContainerReported, "json: non-array rules container is reported");
        bool nullRulesReported = false;
        foreach (var err in ProfileIO.ImportProfile("{\"name\":\"NullRules\",\"rules\":null}").Errors)
            if (err.StartsWith("rules: must be an array")) nullRulesReported = true;
        Ok(nullRulesReported, "json: null rules container is reported");
        /* string field length caps (mirror of the HC field-cap tests):
           names truncate deterministically, overlong tokens keep the
           existing token-list rejection, and overlong ids regenerate. */
        var maxNameField = typeof(ProfileIO).GetField("MaxNameLength");
        var maxTokenField = typeof(ProfileIO).GetField("MaxTokenLength");
        var maxIdField = typeof(ProfileIO).GetField("MaxIdLength");
        Ok(maxNameField != null && (int)maxNameField.GetValue(null) == 256, "field caps: name cap is pinned");
        Ok(maxTokenField != null && (int)maxTokenField.GetValue(null) == 64, "field caps: token cap is pinned");
        Ok(maxIdField != null && (int)maxIdField.GetValue(null) == 128, "field caps: id cap is pinned");
        string longName = new string('n', 900000);
        var longNamedRule = RawRule("press", List("A"), null, null);
        longNamedRule["name"] = longName;
        var longNames = ProfileIO.NormalizeProfile(Dict("name", longName, "rules", List(longNamedRule)));
        Ok(longNames.Profile != null && longNames.Errors.Count == 0,
            "field caps: oversized names are accepted for deterministic truncation");
        Ok(longNames.Profile != null && longNames.Profile.Name == longName.Substring(0, 256),
            "field caps: 900,000-character profile name truncates to 256");
        Ok(longNames.Profile != null && longNames.Profile.Rules.Count == 1
            && longNames.Profile.Rules[0].Name == longName.Substring(0, 256),
            "field caps: 900,000-character rule name truncates to 256");
        var normalNames = ProfileIO.NormalizeProfile(Dict("name", "Normal", "rules", List(RawRule("press", List("A"), null, null))));
        Ok(normalNames.Profile != null && normalNames.Profile.Name == "Normal",
            "field caps: ordinary profile name is unchanged");
        Ok(normalNames.Profile != null && normalNames.Profile.Rules.Count == 1
            && normalNames.Profile.Rules[0].Name == "press",
            "field caps: ordinary rule name is unchanged");

        string emojiPair = char.ConvertFromUtf32(0x1F600);
        string boundaryName = new string('a', 255) + emojiPair + "xxxx";
        var boundaryRule = RawRule("press", List("A"), null, null);
        boundaryRule["name"] = boundaryName;
        var boundaryNames = ProfileIO.NormalizeProfile(Dict("name", boundaryName, "rules", List(boundaryRule)));
        string boundaryExpected = new string('a', 255);
        EqStr(boundaryNames.Profile.Name, boundaryExpected,
            "field caps: profile name drops surrogate half at the 256 boundary");
        EqStr(boundaryNames.Profile.Rules[0].Name, boundaryExpected,
            "field caps: rule name drops surrogate half at the 256 boundary");
        Ok(IsWellFormed(boundaryNames.Profile.Name) && IsWellFormed(boundaryNames.Profile.Rules[0].Name),
            "field caps: boundary-truncated names are well-formed");

        string loneHighName = "ab" + (char)0xD800 + "cd";
        string loneLowName = "ab" + (char)0xDC00 + "cd";
        var loneRule = RawRule("press", List("A"), null, null);
        loneRule["name"] = loneLowName;
        var loneNames = ProfileIO.NormalizeProfile(Dict("name", loneHighName, "rules", List(loneRule)));
        EqStr(loneNames.Profile.Name, "abcd", "field caps: profile name drops a lone high surrogate");
        EqStr(loneNames.Profile.Rules[0].Name, "abcd", "field caps: rule name drops a lone low surrogate");
        Ok(IsWellFormed(loneNames.Profile.Name) && IsWellFormed(loneNames.Profile.Rules[0].Name),
            "field caps: names with lone surrogates removed are well-formed");

        string emojiName = "Emoji " + emojiPair;
        var pairRule = RawRule("press", List("A"), null, null);
        pairRule["name"] = emojiName;
        var pairNames = ProfileIO.NormalizeProfile(Dict("name", emojiName, "rules", List(pairRule)));
        EqStr(pairNames.Profile.Name, emojiName, "field caps: ordinary emoji pair in profile name is unchanged");
        EqStr(pairNames.Profile.Rules[0].Name, emojiName, "field caps: ordinary emoji pair in rule name is unchanged");
        string fullPairName = new string('a', 254) + emojiPair;
        EqStr(ProfileIO.NormalizeProfile(Dict("name", fullPairName, "rules", List())).Profile.Name, fullPairName,
            "field caps: complete pair ending exactly at 256 units is unchanged");

        string token64 = new string('t', 64);
        string token65 = new string('t', 65);
        var tokenOk = ProfileIO.NormalizeRule(
            Dict("trigger", Dict("kind", "press", "buttons", List(token64)),
                 "action", Dict("kind", "keys", "keys", List(token64))),
            new List<string>());
        Ok(tokenOk != null && tokenOk.Trigger.Buttons[0] == token64 && tokenOk.Action.Keys[0] == token64,
            "field caps: 64-character button/key tokens are accepted");
        var badButtonErrors = new List<string>();
        var badButton = ProfileIO.NormalizeRule(
            Dict("trigger", Dict("kind", "press", "buttons", List(token65)), "action", KeysAction()),
            badButtonErrors);
        Ok(badButton == null, "field caps: 65-character button token is rejected");
        bool badButtonReported = false;
        foreach (var err in badButtonErrors)
            if (err.StartsWith("trigger.buttons:")) badButtonReported = true;
        Ok(badButtonReported, "field caps: oversized button token carries the existing trigger reason");
        var badKeyErrors = new List<string>();
        var badKey = ProfileIO.NormalizeRule(
            Dict("trigger", Dict("kind", "press", "buttons", List("A")),
                 "action", Dict("kind", "keys", "keys", List(token65))),
            badKeyErrors);
        Ok(badKey == null, "field caps: 65-character key token is rejected");
        bool badKeyReported = false;
        foreach (var err in badKeyErrors)
            if (err.StartsWith("action.keys:")) badKeyReported = true;
        Ok(badKeyReported, "field caps: oversized key token carries the existing action reason");

        string id128 = new string('i', 128);
        string id129 = new string('i', 129);
        var exactIdRule = RawRule("press", List("A"), null, null);
        exactIdRule["id"] = id128;
        var exactIds = ProfileIO.NormalizeProfile(Dict("id", id128, "name", "P", "rules", List(exactIdRule)));
        Ok(exactIds.Profile != null && exactIds.Profile.Id == id128,
            "field caps: 128-character profile id is unchanged");
        Ok(exactIds.Profile != null && exactIds.Profile.Rules.Count == 1 && exactIds.Profile.Rules[0].Id == id128,
            "field caps: 128-character rule id is unchanged");
        var longIdRule = RawRule("press", List("A"), null, null);
        longIdRule["id"] = id129;
        var longRuleId = ProfileIO.NormalizeProfile(Dict("id", "p-long-rule-id", "name", "P", "rules", List(longIdRule)));
        Ok(longRuleId.Profile != null && longRuleId.Profile.Rules.Count == 1
            && longRuleId.Profile.Rules[0].Id != id129 && longRuleId.Profile.Rules[0].Id.Length <= 128,
            "field caps: 129-character rule id is regenerated");
        var longProfileId = ProfileIO.NormalizeProfile(Dict("id", id129, "name", "P", "rules", List(RawRule("press", List("A"), null, null))));
        Ok(longProfileId.Profile != null && longProfileId.Profile.Id != id129 && longProfileId.Profile.Id.Length <= 128,
            "field caps: 129-character profile id is regenerated");
        Ok(longRuleId.Errors.Count == 0, "field caps: overlong rule id regenerates without a profile error");
        Ok(longProfileId.Errors.Count == 0, "field caps: overlong profile id regenerates without a profile error");

        var env = ProfileIO.ImportProfile("{\"app\":\"hands\",\"version\":1,\"profile\":{\"name\":\"Env\",\"rules\":[]}}");
        Ok(env.Profile != null && env.Profile.Name == "Env" && env.Errors.Count == 0, "json: envelope accepted");

        /* import bounds (mirror of the HC bounds tests): oversize input
           is refused with a reason, never truncated or parsed to death */
        Ok(ProfileIO.MaxProfileRules == 1000, "bounds: rule cap is pinned");
        Ok(ProfileIO.ImportMaxTextLength == 1000000, "bounds: text cap is pinned");
        var manySb = new System.Text.StringBuilder("{\"name\":\"Many\",\"rules\":[");
        for (int i = 0; i <= ProfileIO.MaxProfileRules; i++)
        {
            if (i > 0) manySb.Append(",");
            manySb.Append("{\"id\":\"r").Append(i).Append("\",\"name\":\"r\",\"enabled\":true,\"trigger\":{\"kind\":\"press\",\"buttons\":[\"A\"]},\"action\":{\"kind\":\"keys\",\"keys\":[\"Ctrl\",\"C\"]}}");
        }
        manySb.Append("]}");
        var overCap = ProfileIO.ImportProfile(manySb.ToString());
        Ok(overCap.Profile == null, "bounds: a profile over the rule cap is refused");
        bool capReported = false;
        foreach (var err in overCap.Errors)
            if (err.StartsWith("rules: too many rules")) capReported = true;
        Ok(capReported, "bounds: rule cap refusal is reported");
        var atCapSb = new System.Text.StringBuilder("{\"name\":\"Many\",\"rules\":[");
        for (int i = 0; i < ProfileIO.MaxProfileRules; i++)
        {
            if (i > 0) atCapSb.Append(",");
            atCapSb.Append("{\"id\":\"r").Append(i).Append("\",\"name\":\"r\",\"enabled\":true,\"trigger\":{\"kind\":\"press\",\"buttons\":[\"A\"]},\"action\":{\"kind\":\"keys\",\"keys\":[\"Ctrl\",\"C\"]}}");
        }
        atCapSb.Append("]}");
        var atCap = ProfileIO.ImportProfile(atCapSb.ToString());
        Ok(atCap.Profile != null && atCap.Profile.Rules.Count == ProfileIO.MaxProfileRules,
            "bounds: a profile at the rule cap is accepted");
        var bigText = "{\"name\":\"Big " + new string('x', ProfileIO.ImportMaxTextLength) + "\",\"rules\":[]}";
        var bigRes = ProfileIO.ImportProfile(bigText);
        Ok(bigRes.Profile == null, "bounds: text over the cap is refused before parsing");
        bool bigReported = false;
        foreach (var err in bigRes.Errors)
            if (err.StartsWith("json: input is too large")) bigReported = true;
        Ok(bigReported, "bounds: text cap refusal is reported");

        /* pre-read file bound (mirror of HC.IMPORT_MAX_FILE_BYTES):
           UTF-8 costs at most 3 bytes per UTF-16 code unit, so a file
           over ImportMaxFileBytes must exceed the text cap and can be
           refused before reading */
        Ok(ProfileIO.ImportMaxFileBytes == 3000000L, "bounds: file byte cap is pinned");
        Ok(ProfileIO.ImportMaxFileBytes == (long)ProfileIO.ImportMaxTextLength * 3,
            "bounds: file byte cap derives from the text cap");
        Ok(!ProfileIO.FileTooLarge(0), "presize: empty file is not too large");
        Ok(!ProfileIO.FileTooLarge(ProfileIO.ImportMaxFileBytes), "presize: file at the cap is not too large");
        Ok(ProfileIO.FileTooLarge(ProfileIO.ImportMaxFileBytes + 1), "presize: file over the cap is too large");
    }

    /* ---------------- key map ---------------- */

    private static void ExpectScan(string token, int scan, bool ext)
    {
        KeyStroke s;
        Ok(KeyMap.TryMap(token, out s) && s.Scan == scan && s.Extended == ext,
            "keymap: " + token + " -> 0x" + scan.ToString("X2") + (ext ? " E0" : ""));
    }

    private static void TestKeyMap()
    {
        ExpectScan("Ctrl", 0x1D, false);
        ExpectScan("Shift", 0x2A, false);
        ExpectScan("Alt", 0x38, false);
        ExpectScan("Meta", 0x5B, true);
        ExpectScan("Enter", 0x1C, false);
        ExpectScan("Esc", 0x01, false);
        ExpectScan("Escape", 0x01, false);
        ExpectScan("Space", 0x39, false);
        ExpectScan("Tab", 0x0F, false);
        ExpectScan("Backspace", 0x0E, false);
        ExpectScan("A", 0x1E, false);
        ExpectScan("Z", 0x2C, false);
        ExpectScan("a", 0x1E, false); /* hand-edited lowercase */
        ExpectScan("0", 0x0B, false);
        ExpectScan("F1", 0x3B, false);
        ExpectScan("F5", 0x3F, false);
        ExpectScan("F12", 0x58, false);
        ExpectScan("ArrowUp", 0x48, true);
        ExpectScan("ArrowDown", 0x50, true);
        ExpectScan("Delete", 0x53, true);
        ExpectScan("Home", 0x47, true);
        ExpectScan("PageDown", 0x51, true);
        ExpectScan(";", 0x27, false);
        ExpectScan("!", 0x02, false); /* shifted punctuation -> base key */
        ExpectScan("?", 0x35, false);
        KeyStroke s;
        Ok(!KeyMap.TryMap("Banana", out s), "keymap: unknown token has no mapping");
        Ok(!KeyMap.TryMap("PrintScreen", out s), "keymap: PrintScreen deliberately unmapped");
        Ok(!KeyMap.TryMap("F13", out s), "keymap: F13 unmapped");
    }

    /* ---------------- planner ---------------- */

    private static string OpsCanon(List<SendOp> ops)
    {
        var parts = new List<string>();
        foreach (var op in ops)
            parts.Add((op.DelayBeforeMs > 0 ? "w" + op.DelayBeforeMs + " " : "") +
                      (op.IsUp ? "up " : "dn ") + "0x" + op.Scan.ToString("X2") + (op.Extended ? "e" : ""));
        return string.Join(", ", parts.ToArray());
    }

    private static void TestPlanner()
    {
        var keys = new RuleAction { Kind = "keys", Keys = new List<string> { "Ctrl", "Shift", "P" } };
        EqStr(OpsCanon(Planner.Plan(keys)), "dn 0x1D, dn 0x2A, dn 0x19, up 0x19, up 0x2A, up 0x1D",
            "planner: keys tap downs in order, ups in reverse");
        var macro = new RuleAction
        {
            Kind = "macro",
            Steps = new List<MacroStep>
            {
                new MacroStep { Keys = new List<string> { "Ctrl", "S" }, DelayMs = 50 },
                new MacroStep { Keys = new List<string> { "Enter" }, DelayMs = 150 }
            }
        };
        EqStr(OpsCanon(Planner.Plan(macro)), "w50 dn 0x1D, dn 0x1F, up 0x1F, up 0x1D, w150 dn 0x1C, up 0x1C",
            "planner: macro waits each step delay before the step (studio cumulative semantics)");
        Ok(Planner.Plan(new RuleAction { Kind = "none" }).Count == 0, "planner: none action sends nothing");
    }

    /* ---------------- parity vectors vs the JavaScript engine ---------------- */

    private static void TestVectors(string path)
    {
        var root = (Dictionary<string, object>)Json.Parse(File.ReadAllText(path));
        var scenarios = (List<object>)root["scenarios"];
        foreach (var scObj in scenarios)
        {
            var sc = (Dictionary<string, object>)scObj;
            string name = (string)sc["name"];
            var rules = (List<object>)sc["rules"];
            var engine = new Engine(rules);
            Ok(engine.Errors.Count == (int)(double)sc["expectErrors"], "vectors/" + name + ": engine error count");
            var fired = new List<FiredEntry>();
            foreach (var stObj in (List<object>)sc["steps"])
            {
                var st = (List<object>)stObj;
                string kind = (string)st[0];
                if (kind == "advance")
                    fired.AddRange(engine.AdvanceTo((long)(double)st[1]));
                else
                    fired.AddRange(engine.HandleEvent((string)st[1], kind == "down", (long)(double)st[2]));
            }
            var got = new List<object>();
            foreach (var f in fired)
            {
                got.Add(Dict("ruleId", f.RuleId, "triggerKind", f.TriggerKind,
                             "time", (double)f.Time, "action", ProfileIO.ActionToRaw(f.Action)));
            }
            Eq(got, sc["expectFired"], "vectors/" + name + ": fired entries identical to the JS engine");
        }
    }

    /* ---------------- sample profile end-to-end ---------------- */

    private static void TestSampleProfile(string path)
    {
        string text = File.ReadAllText(path);
        var loaded = ProfileIO.ImportProfile(text);
        Ok(loaded.Profile != null && loaded.Errors.Count == 0, "sample: loads with no errors");
        Ok(KeyMap.ValidateProfileKeys(loaded.Profile).Count == 0, "sample: every key token is sendable");

        var root = (Dictionary<string, object>)Json.Parse(text);
        var inner = (Dictionary<string, object>)root["profile"];
        var engine = new Engine((List<object>)inner["rules"]);
        Ok(engine.RuleCount == 5, "sample: 5 active rules");

        var fired = new List<FiredEntry>();
        fired.AddRange(engine.HandleEvent("g0b0", true, 0));            /* press A */
        fired.AddRange(engine.HandleEvent("g0b0", false, 50));
        fired.AddRange(engine.HandleEvent("g0b4", true, 100));          /* LB held... */
        fired.AddRange(engine.HandleEvent("g0b5", true, 900));          /* ...RB tapped: modifier chord */
        fired.AddRange(engine.HandleEvent("g0b5", false, 950));
        fired.AddRange(engine.HandleEvent("g0b4", false, 960));
        fired.AddRange(engine.HandleEvent("g0b1", true, 1000));         /* hold B */
        fired.AddRange(engine.AdvanceTo(1599));
        Ok(fired.Count == 2, "sample: longpress has not fired at 599ms");
        fired.AddRange(engine.AdvanceTo(1600));                          /* fires at 600ms */
        fired.AddRange(engine.HandleEvent("g0b1", false, 1700));
        fired.AddRange(engine.HandleEvent("g0b2", true, 2000));         /* double X */
        fired.AddRange(engine.HandleEvent("g0b2", false, 2050));
        fired.AddRange(engine.HandleEvent("g0b2", true, 2300));
        fired.AddRange(engine.HandleEvent("g0b2", false, 2350));
        fired.AddRange(engine.HandleEvent("g0b12", true, 3000));        /* sequence Up, Down */
        fired.AddRange(engine.HandleEvent("g0b13", true, 3500));

        Ok(fired.Count == 5, "sample: all five bindings fired (got " + fired.Count + ")");
        if (fired.Count == 5)
        {
            EqStr(ProfileIO.DescribeAction(fired[0].Action), "Space", "sample: A -> Space");
            EqStr(OpsCanon(Planner.Plan(fired[0].Action)), "dn 0x39, up 0x39", "sample: Space ops");
            EqStr(ProfileIO.DescribeAction(fired[1].Action), "Esc", "sample: LB+RB -> Esc");
            EqStr(OpsCanon(Planner.Plan(fired[2].Action)), "dn 0x1C, up 0x1C", "sample: hold B -> Enter ops");
            EqStr(OpsCanon(Planner.Plan(fired[3].Action)), "dn 0x1D, dn 0x2F, up 0x2F, up 0x1D", "sample: double X -> Ctrl+V ops");
            EqStr(OpsCanon(Planner.Plan(fired[4].Action)),
                "w50 dn 0x1D, dn 0x1F, up 0x1F, up 0x1D, w150 dn 0x1C, up 0x1C", "sample: sequence -> save macro ops");
        }
    }

    /* ---------------- target filter (profile target + send decision) ---------------- */

    private static void TestTargetFilter()
    {
        /* normalization: absent = no filter (back compat with old profiles) */
        var old = ProfileIO.ImportProfile("{\"app\":\"hands\",\"version\":1,\"profile\":{\"name\":\"Old\",\"rules\":[]}}");
        Ok(old.Profile != null && old.Profile.Target == null && old.Errors.Count == 0,
            "target: profile without target loads with no filter");
        var bareOld = ProfileIO.ImportProfile("{\"name\":\"Bare\",\"rules\":[]}");
        Ok(bareOld.Profile != null && bareOld.Profile.Target == null, "target: bare old profile has no filter");

        /* normalization: values are cleaned like the studio cleans them */
        var withT = ProfileIO.ImportProfile(
            "{\"app\":\"hands\",\"version\":1,\"profile\":{\"name\":\"T\",\"rules\":[]," +
            "\"target\":{\"titleContains\":\"  Notepad  \",\"processName\":\"notepad.exe\"}}}");
        Ok(withT.Profile != null && withT.Errors.Count == 0, "target: valid target loads");
        Ok(withT.Profile.Target != null && withT.Profile.Target.TitleContains == "Notepad",
            "target: titleContains trimmed");
        Ok(withT.Profile.Target != null && withT.Profile.Target.ProcessName == "notepad",
            "target: processName .exe stripped");

        var nelTarget = ProfileIO.ImportProfile(
            "{\"app\":\"hands\",\"version\":1,\"profile\":{\"rules\":[],\"target\":{\"titleContains\":\"\\u0085Notepad\\u0085\",\"processName\":\"\\u0085notepad.exe\\u0085\"}}}");
        Ok(nelTarget.Errors.Count == 0, "target parity: U+0085-wrapped target remains structurally valid");
        Ok(nelTarget.Profile.Target.TitleContains == "\u0085Notepad\u0085",
            "target parity: U+0085 is not trimmed from titleContains (JavaScript trim semantics)");
        Ok(nelTarget.Profile.Target.ProcessName == "\u0085notepad.exe\u0085",
            "target parity: U+0085 is not trimmed before .exe stripping");
        var feffTarget = ProfileIO.ImportProfile(
            "{\"app\":\"hands\",\"version\":1,\"profile\":{\"rules\":[],\"target\":{\"titleContains\":\"\\uFEFFNotepad\\uFEFF\",\"processName\":\"\\uFEFFnotepad.exe\\uFEFF\"}}}");
        Ok(feffTarget.Errors.Count == 0, "target parity: U+FEFF-wrapped target remains structurally valid");
        Ok(feffTarget.Profile.Target.TitleContains == "Notepad",
            "target parity: U+FEFF is trimmed from titleContains (JavaScript trim semantics)");
        Ok(feffTarget.Profile.Target.ProcessName == "notepad",
            "target parity: U+FEFF is trimmed before .exe stripping");
        var x256 = new string('x', 256);
        var feffBoundary = ProfileIO.ImportProfile(
            "{\"app\":\"hands\",\"version\":1,\"profile\":{\"rules\":[],\"target\":{\"titleContains\":\"\\uFEFF" + x256 + "\\uFEFF\"}}}");
        Ok(feffBoundary.Errors.Count == 0 && feffBoundary.Profile.Target.TitleContains == x256,
            "target parity: U+FEFF padding is removed before the 256-character length check");
        var nelBoundary = ProfileIO.ImportProfile(
            "{\"app\":\"hands\",\"version\":1,\"profile\":{\"rules\":[],\"target\":{\"titleContains\":\"\\u0085" + x256 + "\\u0085\"}}}");
        Ok(nelBoundary.Errors.Count >= 1 && nelBoundary.Profile.Target == null,
            "target parity: non-trimmable U+0085 padding still counts toward the 256-character limit");
        var titleOnly = ProfileIO.ImportProfile("{\"profile\":{\"rules\":[],\"target\":{\"titleContains\":\"Game\"}},\"app\":\"hands\",\"version\":1}");
        Ok(titleOnly.Profile.Target != null && titleOnly.Profile.Target.ProcessName == null, "target: title-only accepted");

        /* normalization: invalid targets are load errors (companion refuses to start) */
        Ok(ProfileIO.ImportProfile("{\"app\":\"hands\",\"version\":1,\"profile\":{\"rules\":[],\"target\":{}}}").Errors.Count >= 1,
            "target: empty target object rejected");
        Ok(ProfileIO.ImportProfile("{\"app\":\"hands\",\"version\":1,\"profile\":{\"rules\":[],\"target\":{\"titleContains\":\"\"}}}").Errors.Count >= 1,
            "target: empty titleContains rejected");
        Ok(ProfileIO.ImportProfile("{\"app\":\"hands\",\"version\":1,\"profile\":{\"rules\":[],\"target\":{\"processName\":\"C:\\\\apps\\\\notepad\"}}}").Errors.Count >= 1,
            "target: process path rejected");
        Ok(ProfileIO.ImportProfile("{\"app\":\"hands\",\"version\":1,\"profile\":{\"rules\":[],\"target\":{\"processName\":\"note*\"}}}").Errors.Count >= 1,
            "target: wildcard process rejected");
        Ok(ProfileIO.ImportProfile("{\"app\":\"hands\",\"version\":1,\"profile\":{\"rules\":[],\"target\":\"notepad\"}}").Errors.Count >= 1,
            "target: non-object target rejected");

        /* decision: the three required cases */
        var target = new ProfileTarget { TitleContains = "Notepad", ProcessName = "notepad" };
        Ok(TargetFilter.Matches(target, "Untitled - Notepad", "notepad.exe"),
            "target decision: match (title substring + process, .exe on foreground side) -> send");
        Ok(!TargetFilter.Matches(target, "Untitled - Notepad", "code.exe"),
            "target decision: title matches but process differs -> do not send");
        Ok(!TargetFilter.Matches(target, "Calculator", "notepad.exe"),
            "target decision: process matches but title differs -> do not send (AND)");
        Ok(TargetFilter.Matches(null, "Anything at all", "whatever.exe"),
            "target decision: no target specified -> send (historical behaviour)");
        Ok(TargetFilter.Matches(null, "", ""), "target decision: no target, no foreground info -> send");

        if (Environment.OSVersion.Platform != PlatformID.Win32NT)
            EqStr(WindowsSender.ForegroundTitleForFilter(), "",
                "target runtime: an unavailable foreground title is empty for filtering, not a display sentinel");
        Ok(!TargetFilter.Matches(new ProfileTarget { TitleContains = "title unavailable" }, "", "anything.exe"),
            "target runtime: an empty/unavailable title cannot satisfy a title filter");

        /* decision: single-field and case handling */
        Ok(TargetFilter.Matches(new ProfileTarget { TitleContains = "note" }, "My NOTEbook", "anything.exe"),
            "target decision: title match is case-insensitive substring");
        Ok(TargetFilter.Matches(new ProfileTarget { ProcessName = "NotePad" }, "any title", "NOTEPAD.EXE"),
            "target decision: process match is case-insensitive and .exe-insensitive");
        Ok(!TargetFilter.Matches(new ProfileTarget { TitleContains = "Notepad" }, "", "notepad.exe"),
            "target decision: empty foreground title cannot satisfy a title filter");
        Ok(!TargetFilter.Matches(new ProfileTarget { ProcessName = "notepad" }, "Notepad", ""),
            "target decision: unknown foreground process cannot satisfy a process filter");
        Ok(!TargetFilter.Matches(new ProfileTarget { ProcessName = "\u0085notepad.exe\u0085" }, "Notepad", "notepad.exe"),
            "target decision: U+0085 survives matching because JavaScript trim does not remove it");

        /* a skipped send carries a reason that names both sides */
        string reason = TargetFilter.MismatchReason(target, "Calculator", "calc.exe");
        Ok(reason.IndexOf("Calculator") >= 0 && reason.IndexOf("Notepad") >= 0 && reason.IndexOf("not sending") >= 0,
            "target decision: mismatch reason names the foreground window and the target");
        Ok(TargetFilter.Describe(target).IndexOf("Notepad") >= 0, "target: describe names the target");
    }

    /* ---------------- rule id uniqueness (parity with the JS core) ---------------- */

    private static Dictionary<string, object> RawLongpress(string id, string button)
    {
        return Dict("id", id, "name", id + ":" + button, "enabled", true,
            "trigger", Dict("kind", "longpress", "buttons", List(button), "holdMs", 100.0),
            "action", KeysAction());
    }

    private static void TestRuleIdUniqueness()
    {
        /* import: both rules are kept, the first id is preserved, the
           duplicate is reassigned, and there are no errors */
        var res = ProfileIO.ImportProfile(
            "{\"app\":\"hands\",\"version\":1,\"profile\":{\"name\":\"Dup\",\"rules\":[" +
            "{\"id\":\"dup\",\"trigger\":{\"kind\":\"press\",\"buttons\":[\"g0b0\"]},\"action\":{\"kind\":\"keys\",\"keys\":[\"A\"]}}," +
            "{\"id\":\"dup\",\"trigger\":{\"kind\":\"press\",\"buttons\":[\"g0b1\"]},\"action\":{\"kind\":\"keys\",\"keys\":[\"B\"]}}]}}");
        Ok(res.Profile != null && res.Errors.Count == 0, "ruleids: duplicate-id profile imports without errors");
        Ok(res.Profile != null && res.Profile.Rules.Count == 2, "ruleids: both duplicate-id rules kept");
        if (res.Profile != null && res.Profile.Rules.Count == 2)
        {
            EqStr(res.Profile.Rules[0].Id, "dup", "ruleids: first occurrence keeps its id");
            Ok(res.Profile.Rules[1].Id != "dup", "ruleids: duplicate reassigned a different id");
        }

        /* unique ids are left untouched */
        var uniq = ProfileIO.ImportProfile(
            "{\"app\":\"hands\",\"version\":1,\"profile\":{\"name\":\"Uniq\",\"rules\":[" +
            "{\"id\":\"r-one\",\"trigger\":{\"kind\":\"press\",\"buttons\":[\"g0b0\"]},\"action\":{\"kind\":\"keys\",\"keys\":[\"A\"]}}," +
            "{\"id\":\"r-two\",\"trigger\":{\"kind\":\"press\",\"buttons\":[\"g0b1\"]},\"action\":{\"kind\":\"keys\",\"keys\":[\"B\"]}}]}}");
        Ok(uniq.Profile != null && uniq.Profile.Rules.Count == 2
            && uniq.Profile.Rules[0].Id == "r-one" && uniq.Profile.Rules[1].Id == "r-two",
            "ruleids: unique ids unchanged");

        /* engine: two longpress rules sharing an id (different buttons)
           must not share state — both fire */
        var rawRules = List(RawLongpress("dup", "g0b0"), RawLongpress("dup", "g0b1"));
        var engine = new Engine(rawRules);
        Ok(engine.RuleCount == 2 && engine.Errors.Count == 0, "ruleids: engine accepts both duplicate-id rules");
        var fired = new List<FiredEntry>();
        fired.AddRange(engine.HandleEvent("g0b0", true, 0));
        fired.AddRange(engine.HandleEvent("g0b1", true, 10));
        fired.AddRange(engine.AdvanceTo(200));
        Ok(fired.Count == 2, "ruleids: both same-id longpress rules fire (got " + fired.Count + ")");
        if (fired.Count == 2)
            Ok(fired[0].RuleId != fired[1].RuleId, "ruleids: fired entries carry distinct rule ids");
    }

    /* ---------------- loader refusals (fail loudly, never partially) ---------------- */

    private static void TestLoaderRefusals()
    {
        var badKey = ProfileIO.ImportProfile(
            "{\"app\":\"hands\",\"version\":1,\"profile\":{\"name\":\"Bad\",\"rules\":[" +
            "{\"id\":\"r1\",\"trigger\":{\"kind\":\"press\",\"buttons\":[\"g0b0\"]},\"action\":{\"kind\":\"keys\",\"keys\":[\"Banana\"]}}]}}");
        Ok(badKey.Profile != null && badKey.Errors.Count == 0, "refusal: structurally valid profile loads");
        Ok(KeyMap.ValidateProfileKeys(badKey.Profile).Count == 1, "refusal: unmappable key is a load-time error");
        var broken = ProfileIO.ImportProfile(
            "{\"app\":\"hands\",\"version\":1,\"profile\":{\"rules\":[{\"trigger\":{\"kind\":\"chord\",\"buttons\":[\"g0b0\"]},\"action\":{\"kind\":\"keys\",\"keys\":[\"A\"]}}]}}");
        Ok(broken.Errors.Count == 1, "refusal: invalid rule produces a load error (companion refuses to start)");
    }
}
