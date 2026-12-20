using System;
using System.Collections.Generic;
using System.Text;

namespace HandsCompanion
{
    /* Profile model + normalization: a faithful port of the HANDS CORE
       functions normalizeProfile / normalizeRule / normalizeAction /
       importProfile in index.html. The studio is the authoring tool; this
       code only validates and cleans what the studio exported, with the
       same rules and the same error conditions, because the design memo
       requires the shell to reject anything the core would not accept.
       Raw JSON values are the shapes produced by Json.Parse:
       Dictionary<string,object> / List<object> / string / double / bool /
       null. */

    public sealed class MacroStep
    {
        public List<string> Keys;
        public long DelayMs;
    }

    public sealed class RuleAction
    {
        public string Kind;               /* keys | macro | none */
        public List<string> Keys;         /* kind == keys */
        public List<MacroStep> Steps;     /* kind == macro */
    }

    public sealed class Trigger
    {
        public string Kind;               /* press | chord | longpress | double | sequence */
        public List<string> Buttons;
        public long WindowMs;             /* chord, sequence */
        public long HoldMs;               /* longpress */
        public long IntervalMs;           /* double */
    }

    public sealed class Rule
    {
        public string Id;
        public string Name;
        public bool Enabled;
        public Trigger Trigger;
        public RuleAction Action;
    }

    public sealed class ProfileTarget
    {
        public string TitleContains;      /* null when not specified */
        public string ProcessName;        /* null when not specified; bare name, no ".exe" */
    }

    public sealed class Profile
    {
        public string Id;
        public string Name;
        public List<Rule> Rules;
        public ProfileTarget Target;      /* null = no filtering (historical behaviour) */
    }

    public sealed class ProfileResult
    {
        public Profile Profile;           /* null when the input is not an object at all */
        public List<string> Errors;
    }

    public static class ProfileIO
    {
        public const int FormatVersion = 1;

        /* Ports of HC.MAX_PROFILE_RULES / HC.IMPORT_MAX_TEXT_LENGTH: the
           profile as a whole is bounded like every nested collection,
           and oversize input is refused with a reason before parsing
           instead of exhausting memory. See index.html for the sizing. */
        public const int MaxNameLength = 256;
        public const int MaxTokenLength = 64;
        public const int MaxIdLength = 128;
        public const int MaxProfileRules = 1000;
        public const int ImportMaxTextLength = 1000000;

        /* Pre-read file-size bound, mirroring HC.IMPORT_MAX_FILE_BYTES:
           in UTF-8 one UTF-16 code unit costs at most 3 bytes (BMP
           characters take 1-3 bytes; non-BMP take 4 bytes but decode to
           a 2-unit surrogate pair), so a file longer than
           ImportMaxTextLength * 3 bytes must decode to more characters
           than the text cap and can be refused before reading. */
        public const long ImportMaxFileBytes = (long)ImportMaxTextLength * 3;

        public static bool FileTooLarge(long fileBytes)
        {
            return fileBytes > ImportMaxFileBytes;
        }

        private static readonly Encoding StrictUtf8 = new UTF8Encoding(false, true);

        public static string DecodeUtf8(byte[] bytes)
        {
            string text = StrictUtf8.GetString(bytes);
            return text.Length > 0 && text[0] == '\uFEFF' ? text.Substring(1) : text;
        }

        private static readonly string[] TriggerKinds = { "press", "chord", "longpress", "double", "sequence" };
        private static readonly string[] ActionKinds = { "keys", "macro", "none" };

        private const long TimingMin = 10, TimingMax = 60000;
        private const long DefChordWindowMs = 100, DefHoldMs = 500, DefDoubleIntervalMs = 350,
                           DefSequenceWindowMs = 800, DefMacroDelayMs = 50;

        private static int idCounter = 0;
        private static string GenId(string prefix)
        {
            idCounter += 1;
            return prefix + "-auto-" + idCounter;
        }

        /* JS Math.round: halves round toward +infinity (C#'s Math.Round
           would do banker's rounding, so it must not be used here). */
        public static long JsRound(double v) { return (long)Math.Floor(v + 0.5); }

        private static bool IsStr(object v) { return v is string && ((string)v).Length > 0; }

        private static bool IsUsableId(object v) { return IsStr(v) && ((string)v).Length <= MaxIdLength; }

        private static string StripLoneSurrogates(string v)
        {
            System.Text.StringBuilder outChars = null;
            int start = 0;
            for (int i = 0; i < v.Length; i++)
            {
                char c = v[i];
                if (char.IsHighSurrogate(c))
                {
                    if (i + 1 < v.Length && char.IsLowSurrogate(v[i + 1])) { i++; continue; }
                }
                else if (!char.IsLowSurrogate(c)) continue;
                if (outChars == null) outChars = new System.Text.StringBuilder(v.Length);
                outChars.Append(v, start, i - start);
                start = i + 1;
            }
            if (start == 0) return v;
            outChars.Append(v, start, v.Length - start);
            return outChars.ToString();
        }

        private static string CapName(string v)
        {
            v = StripLoneSurrogates(v);
            if (v.Length <= MaxNameLength) return v;
            v = v.Substring(0, MaxNameLength);
            if (char.IsHighSurrogate(v[v.Length - 1])) v = v.Substring(0, v.Length - 1);
            return v;
        }

        private static bool IsJsTrimWhitespace(char c)
        {
            return c == '\u0009' || c == '\u000A' || c == '\u000B' || c == '\u000C' || c == '\u000D'
                || c == '\u0020' || c == '\u00A0' || c == '\u1680'
                || (c >= '\u2000' && c <= '\u200A')
                || c == '\u2028' || c == '\u2029' || c == '\u202F' || c == '\u205F' || c == '\u3000'
                || c == '\uFEFF';
        }

        internal static string TrimJsWhitespace(string v)
        {
            int start = 0, end = v.Length;
            while (start < end && IsJsTrimWhitespace(v[start])) start++;
            while (end > start && IsJsTrimWhitespace(v[end - 1])) end--;
            return start == 0 && end == v.Length ? v : v.Substring(start, end - start);
        }

        private static Dictionary<string, object> AsDict(object v)
        {
            return v as Dictionary<string, object>;
        }

        private static object Get(Dictionary<string, object> d, string key)
        {
            if (d == null) return null;
            object v;
            return d.TryGetValue(key, out v) ? v : null;
        }

        private static List<string> CleanTokens(object listObj, bool dedupe, int maxLen)
        {
            var list = listObj as List<object>;
            if (list == null || list.Count == 0) return null;
            if (list.Count > maxLen) return null;
            var outList = new List<string>();
            var seen = new HashSet<string>();
            for (int i = 0; i < list.Count; i++)
            {
                if (!IsStr(list[i]) || ((string)list[i]).Length > MaxTokenLength) return null;
                string v = (string)list[i];
                if (dedupe)
                {
                    if (seen.Contains(v)) continue;
                    seen.Add(v);
                }
                outList.Add(v);
            }
            return outList.Count > 0 ? outList : null;
        }

        private static long TimingField(object value, long def, List<string> errors, string field)
        {
            if (value == null) return def;
            if (!(value is double) || double.IsNaN((double)value) || double.IsInfinity((double)value)
                || (double)value < TimingMin || (double)value > TimingMax)
            {
                errors.Add(field + ": must be a number between " + TimingMin + " and " + TimingMax + " (ms)");
                return def;
            }
            return JsRound((double)value);
        }

        public static RuleAction NormalizeAction(object rawObj, List<string> errors)
        {
            var raw = AsDict(rawObj);
            if (raw == null) { errors.Add("action: missing"); return null; }
            string kind = Get(raw, "kind") as string;
            if (kind == null || Array.IndexOf(ActionKinds, kind) < 0)
            {
                errors.Add("action.kind: unknown \"" + (kind ?? "") + "\"");
                return null;
            }
            if (kind == "none") return new RuleAction { Kind = "none" };
            if (kind == "keys")
            {
                var keys = CleanTokens(Get(raw, "keys"), true, 8);
                if (keys == null) { errors.Add("action.keys: must be 1..8 key names"); return null; }
                return new RuleAction { Kind = "keys", Keys = keys };
            }
            /* macro */
            var rawSteps = Get(raw, "steps") as List<object>;
            if (rawSteps == null || rawSteps.Count == 0 || rawSteps.Count > 64)
            {
                errors.Add("action.steps: must be 1..64 steps");
                return null;
            }
            var steps = new List<MacroStep>();
            for (int i = 0; i < rawSteps.Count; i++)
            {
                var s = AsDict(rawSteps[i]);
                var sk = CleanTokens(s == null ? null : Get(s, "keys"), true, 8);
                if (sk == null) { errors.Add("action.steps[" + i + "].keys: must be 1..8 key names"); return null; }
                object dObj = s == null ? null : Get(s, "delayMs");
                double d = DefMacroDelayMs;
                if (dObj != null)
                {
                    if (!(dObj is double) || double.IsNaN((double)dObj) || double.IsInfinity((double)dObj)
                        || (double)dObj < 0 || (double)dObj > TimingMax)
                    {
                        errors.Add("action.steps[" + i + "].delayMs: must be 0.." + TimingMax);
                        return null;
                    }
                    d = (double)dObj;
                }
                steps.Add(new MacroStep { Keys = sk, DelayMs = JsRound(d) });
            }
            return new RuleAction { Kind = "macro", Steps = steps };
        }

        public static Rule NormalizeRule(object rawObj, List<string> errors)
        {
            var raw = AsDict(rawObj);
            if (raw == null) { errors.Add("rule: not an object"); return null; }
            var t = AsDict(Get(raw, "trigger"));
            if (t == null) t = new Dictionary<string, object>();
            string kind = Get(t, "kind") as string;
            if (kind == null || Array.IndexOf(TriggerKinds, kind) < 0)
            {
                errors.Add("trigger.kind: unknown \"" + (kind ?? "") + "\"");
                return null;
            }
            int before = errors.Count;
            var trigger = new Trigger { Kind = kind };
            if (kind == "press" || kind == "double")
            {
                var one = CleanTokens(Get(t, "buttons"), true, 4);
                if (one == null || one.Count != 1)
                {
                    errors.Add("trigger.buttons: " + kind + " needs exactly 1 button");
                    return null;
                }
                trigger.Buttons = one;
                if (kind == "double")
                    trigger.IntervalMs = TimingField(Get(t, "intervalMs"), DefDoubleIntervalMs, errors, "trigger.intervalMs");
            }
            else if (kind == "chord")
            {
                var set = CleanTokens(Get(t, "buttons"), true, 10);
                if (set == null || set.Count < 2)
                {
                    errors.Add("trigger.buttons: chord needs at least 2 buttons");
                    return null;
                }
                trigger.Buttons = set;
                object w = Get(t, "windowMs");
                if (w == null) trigger.WindowMs = DefChordWindowMs;
                else if (!(w is double) || double.IsNaN((double)w) || double.IsInfinity((double)w)
                         || (double)w < 0 || (double)w > TimingMax)
                {
                    errors.Add("trigger.windowMs: must be 0.." + TimingMax);
                    return null;
                }
                else trigger.WindowMs = JsRound((double)w);
            }
            else if (kind == "longpress")
            {
                var held = CleanTokens(Get(t, "buttons"), true, 10);
                if (held == null)
                {
                    errors.Add("trigger.buttons: longpress needs at least 1 button");
                    return null;
                }
                trigger.Buttons = held;
                trigger.HoldMs = TimingField(Get(t, "holdMs"), DefHoldMs, errors, "trigger.holdMs");
            }
            else if (kind == "sequence")
            {
                var seq = CleanTokens(Get(t, "buttons"), false, 16);
                if (seq == null || seq.Count < 2)
                {
                    errors.Add("trigger.buttons: sequence needs at least 2 buttons");
                    return null;
                }
                trigger.Buttons = seq;
                trigger.WindowMs = TimingField(Get(t, "windowMs"), DefSequenceWindowMs, errors, "trigger.windowMs");
            }
            if (errors.Count > before) return null;
            var action = NormalizeAction(Get(raw, "action"), errors);
            if (action == null) return null;
            object enabledRaw = Get(raw, "enabled");
            /* Same rule as HC.normalizeRule: a present non-boolean enabled
               (the string "false", a 0) must not silently turn a disabled
               rule on. Absent/null keeps the default (enabled). */
            if (enabledRaw != null && !(enabledRaw is bool))
            {
                errors.Add("rule.enabled: must be a boolean");
                return null;
            }
            return new Rule
            {
                Id = IsUsableId(Get(raw, "id")) ? (string)Get(raw, "id") : GenId("rule"),
                Name = Get(raw, "name") is string ? CapName((string)Get(raw, "name")) : "",
                Enabled = !(enabledRaw is bool && (bool)enabledRaw == false),
                Trigger = trigger,
                Action = action
            };
        }

        /* Port of HC.normalizeTarget in index.html — identical rules:
           absent/null means no filtering; when present, at least one of
           titleContains / processName must be given (both = AND).
           titleContains is trimmed, 1..256 chars. processName is a bare
           process name: trimmed, a trailing ".exe" is stripped, 1..128
           chars, and path separators / wildcards are rejected so the
           field can only narrow the destination. */
        public static ProfileTarget NormalizeTarget(object rawObj, List<string> errors)
        {
            if (rawObj == null) return null;
            var raw = AsDict(rawObj);
            if (raw == null) { errors.Add("target: must be an object"); return null; }
            int before = errors.Count;
            var target = new ProfileTarget();
            object titleRaw = Get(raw, "titleContains");
            if (titleRaw != null)
            {
                string title = titleRaw as string;
                string trimmedTitle = title == null ? null : TrimJsWhitespace(title);
                if (title == null || trimmedTitle.Length == 0 || trimmedTitle.Length > 256)
                    errors.Add("target.titleContains: must be a string of 1..256 characters");
                else target.TitleContains = trimmedTitle;
            }
            object procRaw = Get(raw, "processName");
            if (procRaw != null)
            {
                string proc = procRaw as string;
                if (proc == null)
                {
                    errors.Add("target.processName: must be a process name (no path, no wildcards), 1..128 characters");
                }
                else
                {
                    string pn = TrimJsWhitespace(proc);
                    if (pn.Length >= 4 && pn.Substring(pn.Length - 4).Equals(".exe", StringComparison.OrdinalIgnoreCase))
                        pn = pn.Substring(0, pn.Length - 4);
                    if (pn.Length == 0 || pn.Length > 128 || pn.IndexOfAny(new char[] { '\\', '/', ':', '*', '?', '"', '<', '>', '|' }) >= 0)
                        errors.Add("target.processName: must be a process name (no path, no wildcards), 1..128 characters");
                    else target.ProcessName = pn;
                }
            }
            if (errors.Count == before && target.TitleContains == null && target.ProcessName == null)
                errors.Add("target: specify at least one of titleContains or processName");
            return errors.Count > before ? null : target;
        }

        public static ProfileResult NormalizeProfile(object rawObj)
        {
            var errors = new List<string>();
            var raw = AsDict(rawObj);
            if (raw == null)
            {
                errors.Add("profile: not an object");
                return new ProfileResult { Profile = null, Errors = errors };
            }
            var rules = new List<Rule>();
            object rawRulesObj = Get(raw, "rules");
            var rawRules = rawRulesObj as List<object>;
            if (raw.ContainsKey("rules") && rawRules == null) errors.Add("rules: must be an array");
            if (rawRules == null) rawRules = new List<object>();
            /* Port of the rule-count bound in HC.normalizeProfile: a
               count over the bound refuses the profile as a whole. */
            if (rawRules.Count > MaxProfileRules)
            {
                errors.Add("rules: too many rules (" + rawRules.Count + " > " + MaxProfileRules + ")");
                return new ProfileResult { Profile = null, Errors = errors };
            }
            for (int i = 0; i < rawRules.Count; i++)
            {
                var rErrors = new List<string>();
                var r = NormalizeRule(rawRules[i], rErrors);
                if (r != null) rules.Add(r);
                else errors.Add("rules[" + i + "]: " + string.Join("; ", rErrors.ToArray()));
            }
            /* Port of the rule-id de-duplication in HC.normalizeProfile:
               reserve every id first, then walk in order — the first
               occurrence keeps its id, later duplicates get a fresh
               GenId that collides with neither used nor reserved ids.
               Rules themselves are never dropped here. */
            var reservedRuleIds = new HashSet<string>();
            for (int j = 0; j < rules.Count; j++) reservedRuleIds.Add(rules[j].Id);
            var usedRuleIds = new HashSet<string>();
            for (int k = 0; k < rules.Count; k++)
            {
                if (usedRuleIds.Contains(rules[k].Id))
                {
                    string fresh;
                    do { fresh = GenId("rule"); }
                    while (usedRuleIds.Contains(fresh) || reservedRuleIds.Contains(fresh));
                    rules[k].Id = fresh;
                }
                usedRuleIds.Add(rules[k].Id);
            }
            object nameRaw = Get(raw, "name");
            var target = NormalizeTarget(Get(raw, "target"), errors);
            return new ProfileResult
            {
                Profile = new Profile
                {
                    Id = IsUsableId(Get(raw, "id")) ? (string)Get(raw, "id") : GenId("profile"),
                    Name = (nameRaw is string && ((string)nameRaw).Length > 0) ? CapName((string)nameRaw) : "Profile",
                    Rules = rules,
                    Target = target
                },
                Errors = errors
            };
        }

        /* Port of HC.importProfile: accepts the exported envelope
           {"app":"hands","version":1,"profile":{...}} or a bare profile. */
        public static ProfileResult ImportProfile(string jsonText)
        {
            /* Port of the size refusal in HC.importProfile: checked
               before parsing, so an oversized file is an error, not an
               out-of-memory death. */
            if (jsonText != null && jsonText.Length > ImportMaxTextLength)
                return new ProfileResult { Profile = null, Errors = new List<string> { "json: input is too large (" + jsonText.Length + " characters > " + ImportMaxTextLength + " characters)" } };
            object data;
            try { data = Json.Parse(jsonText); }
            catch (Exception e) { return new ProfileResult { Profile = null, Errors = new List<string> { "json: " + e.Message } }; }
            var dict = AsDict(data);
            if (dict == null)
                return new ProfileResult { Profile = null, Errors = new List<string> { "json: not an object" } };
            object inner = dict;
            if (dict.ContainsKey("app") || dict.ContainsKey("profile"))
            {
                object app = Get(dict, "app");
                if (!(app is string) || (string)app != "hands")
                    return new ProfileResult { Profile = null, Errors = new List<string> { "app: not a Hands profile file" } };
                object ver = Get(dict, "version");
                /* Same guard as HC.importProfile: a present non-numeric
                   version must not slip past the newer-version rejection. */
                if (ver != null && !(ver is double))
                    return new ProfileResult { Profile = null, Errors = new List<string> { "version: must be a number" } };
                if (ver is double && (double)ver > FormatVersion)
                    return new ProfileResult { Profile = null, Errors = new List<string> { "version: file version " + (double)ver + " is newer than supported " + FormatVersion } };
                inner = Get(dict, "profile");
            }
            return NormalizeProfile(inner);
        }

        /* ---- human-readable one-liners (ports of HC.describe*) ---- */

        public static string DescribeTrigger(Trigger trigger)
        {
            if (trigger == null) return "";
            string b = string.Join(" + ", trigger.Buttons.ToArray());
            switch (trigger.Kind)
            {
                case "press": return "press " + b;
                case "chord": return "chord " + b + (trigger.WindowMs != 0 ? " within " + trigger.WindowMs + "ms" : " (any timing)");
                case "longpress": return "hold " + b + " for " + trigger.HoldMs + "ms";
                case "double": return "double-press " + b + " within " + trigger.IntervalMs + "ms";
                case "sequence": return "sequence " + string.Join(" -> ", trigger.Buttons.ToArray()) + " (" + trigger.WindowMs + "ms/step)";
                default: return trigger.Kind;
            }
        }

        public static string DescribeAction(RuleAction action)
        {
            if (action == null) return "";
            if (action.Kind == "keys") return string.Join("+", action.Keys.ToArray());
            if (action.Kind == "macro")
            {
                var parts = new List<string>();
                foreach (var s in action.Steps) parts.Add(string.Join("+", s.Keys.ToArray()));
                return "macro[" + string.Join(", ", parts.ToArray()) + "]";
            }
            return "(no action)";
        }

        /* Structural view of an action, for structural comparisons. */
        public static object ActionToRaw(RuleAction action)
        {
            var d = new Dictionary<string, object>();
            d["kind"] = action.Kind;
            if (action.Kind == "keys")
            {
                var ks = new List<object>();
                foreach (var k in action.Keys) ks.Add(k);
                d["keys"] = ks;
            }
            else if (action.Kind == "macro")
            {
                var ss = new List<object>();
                foreach (var s in action.Steps)
                {
                    var sd = new Dictionary<string, object>();
                    var ks = new List<object>();
                    foreach (var k in s.Keys) ks.Add(k);
                    sd["keys"] = ks;
                    sd["delayMs"] = (double)s.DelayMs;
                    ss.Add(sd);
                }
                d["steps"] = ss;
            }
            return d;
        }
    }
}
