// Run with: node tests/test.js
// Mocked checks. The mocks copy the behaviour of Distra's loader and Discord's helpers; no real Discord is involved.
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.join(__dirname, "..");
const code = fs.readFileSync(path.join(root, "index.js"), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
let count = 0;
const test = (name, fn) => { fn(); count++; console.log("ok   " + name); };

// Patcher with the same calls and behaviour the plugin relies on.
function makePatcher() {
    const live = new Set();
    const add = kind => (method, parent, cb) => {
        const original = parent[method];
        const patched = function (...args) {
            if (kind === "instead") return cb.call(this, args, original.bind(this));
            return original.apply(this, cb.call(this, args) || args);
        };
        parent[method] = patched;
        live.add(patched);
        return () => { if (live.delete(patched)) { assert.strictEqual(parent[method], patched, "removed in the wrong order"); parent[method] = original; } };
    };
    return { live, before: add("before"), instead: add("instead") };
}

function world(options = {}) {
    const me = { id: "1", username: "realname", globalName: options.noGlobal ? null : "Real Display", discriminator: "0" };
    Object.defineProperty(me, "tag", { get() { return this.username; } });
    Object.freeze(me);
    const other = Object.freeze({ id: "2", username: "friend", globalName: "Friend", discriminator: "0" });
    const users = { 1: me, 2: other };
    const emitted = [];
    const profiles = options.profiles || {};
    const listeners = new Set();
    const copied = [];
    const stores = {
        UserStore: { getCurrentUser: () => (options.loggedOut ? undefined : me), emitChange: () => emitted.push("UserStore") },
        GuildMemberStore: { emitChange: () => emitted.push("GuildMemberStore") },
        ThemeStore: { theme: "dark" },
        UserProfileStore: {
            getUserProfile: id => (id in profiles ? { bio: profiles[id] } : undefined),
            addChangeListener: fn => listeners.add(fn),
            removeChangeListener: fn => listeners.delete(fn)
        }
    };

    const getName = u => (u == null ? undefined : u.globalName || u.username);
    const getUserTag = u => u.username;
    const fns = { getName, useName: getName, getUserTag, useUserTag: u => u.username, getFormattedName: u => `${u.globalName} (${u.username})`, getGlobalName: u => u.globalName || undefined };
    const UserUtils = { ...fns, nameFromUser: getName, default: { ...fns } };
    const AutocompleteUtils = {
        getAutocompleteResultText: r => "@" + UserUtils.default.getUserTag(r.user),
        getMentionTextWithUser: (c, u) => "@" + UserUtils.default.getUserTag(u)
    };
    const unparseWithMeta = (text, channel, notification) => ({ content: text.replace(/<@(\d+)>/g, (_, id) => "@" + (notification ? UserUtils.default.getName(users[id]) : UserUtils.default.getUserTag(users[id]))) });
    const MessageParser = {
        parse: text => text.replace(/@(\w+)/g, (all, name) => { const u = Object.values(users).find(x => x.username === name); return u ? `<@${u.id}>` : all; }),
        parsePreprocessor() { },
        unparse: (a, b, c) => unparseWithMeta(a, b, c).content,
        unparseWithMeta
    };
    const suggestion = () => UserUtils.getName(me) + "'s server";
    const GuildUtils = { getGuildNameSuggestion: suggestion, default: { getGuildNameSuggestion: suggestion } };

    // Tiny hooks, enough to press the buttons on the settings page.
    const hooks = [];
    let at = 0;
    const React = {
        createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
        useState: init => { const i = at++; if (!(i in hooks)) hooks[i] = init; return [hooks[i], v => { hooks[i] = v; }]; },
        useReducer: (r, init) => { const i = at++; if (!(i in hooks)) hooks[i] = init; return [hooks[i], () => { hooks[i] = r(hooks[i]); }]; }
    };
    const ReactNative = { Text: "Text", TextInput: "TextInput", ScrollView: "ScrollView", View: "View", TouchableOpacity: "TouchableOpacity" };
    const design = { TableRow: "TableRow", TableRowGroup: "TableRowGroup", Stack: "Stack", TableSwitchRow: "TableSwitchRow" };
    const modules = [design, UserUtils, AutocompleteUtils, MessageParser].filter(m => !(options.missing || []).some(k => k in m));

    const calls = [];
    globalThis.fetch = () => { throw new Error("network used"); };
    globalThis.distra = { metro: { findByFilePath: p => (p === "utils/GuildUtils.tsx" && !options.noGuildUtils ? GuildUtils : undefined) }, reload: () => calls.push("reload") };

    const patcher = makePatcher();
    const storage = options.storage || {};
    const vendetta = {
        patcher, plugin: { storage }, logger: { warn() { } }, ui: { toasts: { showToast() { } } },
        metro: { findByProps: (...p) => modules.find(m => p.every(k => m[k] != null)), findByStoreName: n => (options.noStores ? undefined : stores[n]), common: { React, ReactNative, clipboard: { setString: text => copied.push(text) } } }
    };
    // The same evaluation Distra's Vendetta loader does.
    const start = () => { const plugin = (0, eval)(`vendetta=>{return ${code}}\n//# sourceURL=test`)(vendetta); plugin.onLoad(); return plugin; };
    const originals = { ...UserUtils.default };
    const page = plugin => {
        at = 0;
        const all = [];
        (function walk(n) { if (n && typeof n === "object") { all.push(n); (n.children || []).forEach(walk); } })(plugin.settings());
        return { inputs: all.filter(n => n.type === "TextInput"), press: l => all.find(n => n.props.label === l && n.props.onPress).props.onPress(), all };
    };
    return { me, other, UserUtils, AutocompleteUtils, MessageParser, GuildUtils, patcher, storage, start, page, emitted, calls, originals, profiles, listeners, copied };
}
const U = w => w.UserUtils.default;

test("manifest is valid and its hash matches index.js", () => {
    assert.strictEqual(manifest.main, "index.js");
    assert.ok(manifest.name && manifest.description && manifest.authors.length);
    assert.strictEqual(manifest.hash, crypto.createHash("sha256").update(code).digest("hex"));
    assert.ok(code.startsWith("("), "must start with an expression");
});
test("no network, token or account calls in the code", () => {
    assert.ok(!/fetch\(|XMLHttpRequest|WebSocket|getToken|\btoken\b|\.patch\(|\.post\(|\bHTTP\b/i.test(code));
});
test("empty fields show the real name", () => {
    const w = world(); w.start();
    assert.strictEqual(U(w).getName(w.me), "Real Display");
    assert.strictEqual(U(w).useUserTag(w.me), "realname");
});
test("set, change and reset through the settings page", () => {
    const w = world(); const p = w.start();
    w.page(p).inputs[0].props.onChangeText("  @new   name ");
    w.page(p).press("Save");
    assert.strictEqual(w.storage.username, "new name");
    assert.strictEqual(U(w).getUserTag(w.me), "new name");
    assert.strictEqual(U(w).getName(w.me), "Real Display");
    assert.deepStrictEqual(w.emitted, ["UserStore", "GuildMemberStore"]);
    w.page(p).inputs[0].props.onChangeText("second");
    w.page(p).inputs[1].props.onChangeText("Second Display");
    w.page(p).press("Save");
    assert.strictEqual(U(w).getUserTag(w.me), "second");
    assert.strictEqual(U(w).useName(w.me), "Second Display");
    assert.strictEqual(w.UserUtils.getName(w.me), "Second Display");
    w.page(p).press("Use my real name");
    assert.strictEqual(w.storage.username, "");
    assert.strictEqual(U(w).getUserTag(w.me), "realname");
    assert.strictEqual(U(w).getName(w.me), "Real Display");
    w.page(p).press("Reload Discord");
    assert.deepStrictEqual(w.calls, ["reload"]);
});
test("no display name: the custom username is used as the name", () => {
    const w = world({ noGlobal: true, storage: { username: "custom" } }); w.start();
    assert.strictEqual(U(w).getName(w.me), "custom");
});
test("saved names are used after a restart", () => {
    const first = world(); const p = first.start();
    first.page(p).inputs[0].props.onChangeText("kept"); first.page(p).press("Save");
    const second = world({ storage: JSON.parse(JSON.stringify(first.storage)) }); second.start();
    assert.strictEqual(U(second).getUserTag(second.me), "kept");
});
test("other people and empty users are untouched", () => {
    const w = world({ storage: { username: "custom", displayName: "Custom" } }); w.start();
    assert.strictEqual(U(w).getName(w.other), "Friend");
    assert.strictEqual(U(w).getUserTag(w.other), "friend");
    assert.strictEqual(U(w).getName(null), undefined);
    assert.strictEqual(U(w).getUserTag({ id: "3", username: "realname" }), "realname");
});
test("the stored user record keeps the real values", () => {
    const w = world({ storage: { username: "custom", displayName: "Custom" } }); w.start(); U(w).getName(w.me);
    assert.strictEqual(w.me.username, "realname");
    assert.strictEqual(w.me.globalName, "Real Display");
    assert.strictEqual(w.me.tag, "realname");
});
test("mentions and edits of your own mention send the real mention", () => {
    const w = world({ storage: { username: "custom", displayName: "Custom" } }); w.start();
    const typed = w.AutocompleteUtils.getAutocompleteResultText({ user: w.me });
    assert.strictEqual(typed, "@realname");
    assert.strictEqual(w.MessageParser.parse(typed), "<@1>");
    assert.strictEqual(w.AutocompleteUtils.getMentionTextWithUser(null, w.me), "@realname");
    assert.strictEqual(w.MessageParser.parse(w.MessageParser.unparse("hi <@1>", "c")), "hi <@1>");
    assert.strictEqual(w.MessageParser.unparse("hi <@1>", "c", true), "hi @Custom");
    assert.strictEqual(U(w).getUserTag(w.me), "custom");
});
test("the suggested server name stays real", () => {
    const w = world({ storage: { displayName: "Custom" } }); w.start();
    assert.strictEqual(w.GuildUtils.getGuildNameSuggestion(), "Real Display's server");
    assert.strictEqual(w.GuildUtils.default.getGuildNameSuggestion(), "Real Display's server");
    assert.strictEqual(w.UserUtils.getName(w.me), "Custom");
});
test("a guarded function that throws does not leave names stuck on real", () => {
    const w = world({ storage: { username: "custom" } }); w.start();
    assert.throws(() => w.AutocompleteUtils.getAutocompleteResultText(null));
    assert.strictEqual(U(w).getUserTag(w.me), "custom");
});
test("unload removes every patch, and it can start again", () => {
    const w = world({ storage: { username: "custom", displayName: "Custom" } }); const p = w.start();
    assert.ok(w.patcher.live.size > 0);
    p.onUnload();
    assert.strictEqual(w.patcher.live.size, 0);
    for (const k of Object.keys(w.originals)) assert.strictEqual(U(w)[k], w.originals[k]);
    assert.strictEqual(U(w).getName(w.me), "Real Display");
    p.onLoad();
    assert.strictEqual(U(w).getName(w.me), "Custom");
    p.onLoad(); p.onUnload();
    assert.strictEqual(w.patcher.live.size, 0);
});
test("missing modules never crash", () => {
    let w = world({ missing: ["nameFromUser"], storage: { username: "custom" } });
    let p = w.start(); assert.ok(w.page(p).all.some(n => n.props.label === "Problem")); p.onUnload();
    w = world({ noStores: true, storage: { username: "custom" } }); p = w.start(); w.page(p); assert.strictEqual(U(w).getUserTag(w.me), "realname"); p.onUnload();
    w = world({ loggedOut: true, storage: { username: "custom" } }); p = w.start(); w.page(p); p.onUnload();
    w = world({ missing: ["TableRow"] }); p = w.start(); w.page(p); p.onUnload();
});
test("without a safeguard the matching helper keeps the real name", () => {
    let w = world({ missing: ["getAutocompleteResultText"], storage: { username: "custom" } }); w.start();
    assert.strictEqual(w.AutocompleteUtils.getMentionTextWithUser(null, w.me), "@realname");
    w = world({ noGuildUtils: true, storage: { displayName: "Custom" } }); w.start();
    assert.strictEqual(w.GuildUtils.getGuildNameSuggestion(), "Real Display's server");
    assert.strictEqual(U(w).getName(w.me), "Custom");
});
test("cleaning: invisible characters, line breaks and length", () => {
    const w = world(); const p = w.start();
    const set = t => { w.page(p).inputs[0].props.onChangeText(t); w.page(p).press("Save"); return w.storage.username; };
    assert.strictEqual(set("\u200b \n "), "");
    assert.strictEqual(U(w).getUserTag(w.me), "realname");
    assert.strictEqual(set("a\nb"), "a b");
    assert.strictEqual(Array.from(set("\u{1F600}".repeat(40))).length, 32);
});

// Community names. The format is written out here on purpose, apart from the plugin's own encoder.
const invisible = text => Array.from(text, c => String.fromCodePoint(0xE0000 + c.charCodeAt(0))).join("");
const flip = (w, p, label, value) => w.page(p).all.find(n => n.props.label === label).props.onValueChange(value);
const helpText = (w, p) => w.page(p).all.filter(n => n.type === "Text").map(n => n.children.join("")).join("\n");

test("sharing is off by default and seeing is on", () => {
    const w = world({ storage: { username: "custom" } });
    const p = w.start();
    assert.strictEqual(w.storage.share, false);
    assert.strictEqual(w.storage.seeOthers, true);
    assert.ok(!w.page(p).all.some(n => n.props.label === "Copy community tag"));
    assert.deepStrictEqual(w.copied, []);
});

test("a copied tag shows the names, marked, for another plugin user", () => {
    const a = world({ storage: { username: "zen", displayName: "lool | {50%} \u{1F600}\u00e9" } });
    const p = a.start();
    flip(a, p, "Share my names", true);
    a.page(p).press("Copy community tag");
    assert.strictEqual(a.copied.length, 1);
    assert.ok(/^(?:\udb40[\udc20-\udc7e])+$/.test(a.copied[0]), "only invisible characters");
    const b = world({ profiles: { 2: "my bio " + a.copied[0] } });
    b.start();
    assert.strictEqual(U(b).getName(b.other), "lool | {50%} \u{1F600}\u00e9 \u2726");
    assert.strictEqual(U(b).useUserTag(b.other), "zen \u2726 (friend)");
    assert.strictEqual(U(b).getFormattedName(b.other), "lool | {50%} \u{1F600}\u00e9 \u2726 (friend)");
    assert.strictEqual(U(b).getUserTag(b.other), "friend");
    assert.strictEqual(b.other.username, "friend");
    assert.strictEqual(U(b).getName(b.me), "Real Display");
});

test("mentioning someone with a community name still sends the real mention", () => {
    const w = world({ profiles: { 2: invisible("{CU1:zen|lool}") } });
    w.start();
    const typed = w.AutocompleteUtils.getAutocompleteResultText({ user: w.other });
    assert.strictEqual(typed, "@friend");
    assert.strictEqual(w.MessageParser.parse(typed), "<@2>");
    assert.strictEqual(w.MessageParser.unparse("hi <@2>", "c"), "hi @friend");
});

test("only a username shared: it is used as the name", () => {
    const w = world({ profiles: { 2: invisible("{CU1:zen|}") } });
    w.start();
    assert.strictEqual(U(w).getName(w.other), "zen \u2726");
});

test("your own tag never changes your own view", () => {
    const w = world({ profiles: { 1: invisible("{CU1:zen|lool}") } });
    w.start();
    assert.strictEqual(U(w).getName(w.me), "Real Display");
});

test("seeing can be turned off", () => {
    const w = world({ profiles: { 2: invisible("{CU1:zen|lool}") } });
    const p = w.start();
    assert.strictEqual(U(w).getName(w.other), "lool \u2726");
    flip(w, p, "See community names", false);
    assert.strictEqual(U(w).getName(w.other), "Friend");
});

test("broken, unknown and hostile tags are ignored", () => {
    const bad = [
        "", "plain text", "{CU1:zen|lool}", invisible("{CU1:zen|lool"), invisible("{CU2:zen|lool}"), invisible("{CU1:zen}"),
        invisible("{CU1:|}"), invisible("{CU1:%|%}"), invisible("{CU1:%FF|%C3%28}"), invisible("{CU1:a|b|c}"), invisible("{DB:abc}"),
        invisible("{CU1:%E2%80%AE|%E2%80%8D}"), invisible("{CU1:%E3%85%A4|%C2%AD}"), invisible("{CU1:" + "a".repeat(2000) + "|x}"),
        "x".repeat(5000) + invisible("{CU1:zen|lool}"), 42, null
    ];
    bad.forEach((bio, at) => {
        const w = world({ profiles: { 2: bio } });
        w.start();
        assert.strictEqual(U(w).getName(w.other), "Friend", "case " + at);
        assert.strictEqual(U(w).useUserTag(w.other), "friend", "case " + at);
    });
});

test("control, bidirectional and line-break characters are removed and length is limited", () => {
    const w = world({ profiles: { 2: invisible("{CU1:" + encodeURIComponent("@@a\u202eb\nc\u0000") + "|" + "x".repeat(300) + "}") } });
    w.start();
    assert.strictEqual(U(w).useUserTag(w.other), "a b c \u2726 (friend)");
    assert.strictEqual(U(w).getName(w.other), "x".repeat(32) + " \u2726");
    const z = world({ profiles: { 2: invisible("{CU1:|" + encodeURIComponent("Z" + "\u0301".repeat(20)) + "}") } });
    z.start();
    assert.strictEqual(U(z).getName(z.other), "Z\u0301\u0301 \u2726");
});

test("next to Distra's fake badges, and with two tags the last one counts", () => {
    const w = world({ profiles: { 2: "hi" + invisible("{CU1:old|old}") + invisible("{DB:abc}") + invisible("{CU1:new|new}") } });
    w.start();
    assert.strictEqual(U(w).getName(w.other), "new \u2726");
});

test("the About Me limit is explained", () => {
    let w = world({ storage: { username: "zen", displayName: "lool", share: true } });
    let p = w.start();
    assert.ok(/Open your own profile once/.test(helpText(w, p)));
    w = world({ storage: { username: "zen", displayName: "lool", share: true }, profiles: { 1: "short" } });
    p = w.start();
    assert.ok(/uses 28 of 190 characters and fits/.test(helpText(w, p)));
    w = world({ storage: { username: "zen", displayName: "lool", share: true }, profiles: { 1: "x".repeat(170) } });
    p = w.start();
    assert.ok(/by 8 characters/.test(helpText(w, p)));
    w = world({ storage: { username: "\u{1F600}".repeat(32), share: true } });
    p = w.start();
    assert.ok(/too long to share/.test(helpText(w, p)));
    w.page(p).press("Copy community tag");
    assert.deepStrictEqual(w.copied, []);
});

test("the tag can be taken out again, and removing it stops sharing", () => {
    const badge = invisible("{DB:abc}");
    const w = world({ storage: { username: "zen" }, profiles: { 1: "my bio" + badge + invisible("{CU1:zen|}") } });
    const p = w.start();
    assert.ok(/still shared/.test(helpText(w, p)));
    w.page(p).press("Copy my About Me without the tag");
    assert.deepStrictEqual(w.copied, ["my bio" + badge]);
    const other = world({ profiles: { 2: "a" + invisible("{CU1:zen|lool}") } });
    other.start();
    assert.strictEqual(U(other).getName(other.other), "lool \u2726");
    other.profiles[2] = "a";
    assert.strictEqual(U(other).getName(other.other), "Friend");
});

test("missing profile store, clipboard or switch row never crash", () => {
    const w = world({ noStores: true, storage: { username: "zen", share: true }, missing: ["TableRow"] });
    const p = w.start();
    w.page(p);
    assert.strictEqual(U(w).getName(w.other), "Friend");
    p.onUnload();
});

(async () => {
    const w = world();
    const p = w.start();
    assert.strictEqual(U(w).getName(w.other), "Friend");
    assert.strictEqual(w.listeners.size, 1);
    w.profiles[2] = invisible("{CU1:zen|lool}");
    w.emitted.length = 0;
    w.listeners.forEach(fn => fn());
    assert.deepStrictEqual(w.emitted, [], "not while Discord is still busy");
    await new Promise(done => setTimeout(done, 5));
    assert.deepStrictEqual(w.emitted, ["UserStore", "GuildMemberStore"]);
    w.listeners.forEach(fn => fn());
    await new Promise(done => setTimeout(done, 5));
    assert.strictEqual(w.emitted.length, 2, "no second redraw without a change");
    p.onUnload();
    assert.strictEqual(w.listeners.size, 0);
    assert.strictEqual(U(w).getName(w.other), "Friend");
    test("names redraw when a profile loads, and nothing keeps listening after unload", () => { });
    console.log(`\n${count} checks passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });
