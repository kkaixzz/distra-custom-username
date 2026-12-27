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
    const stores = {
        UserStore: { getCurrentUser: () => (options.loggedOut ? undefined : me), emitChange: () => emitted.push("UserStore") },
        GuildMemberStore: { emitChange: () => emitted.push("GuildMemberStore") },
        ThemeStore: { theme: "dark" }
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
    const design = { TableRow: "TableRow", TableRowGroup: "TableRowGroup", Stack: "Stack" };
    const modules = [design, UserUtils, AutocompleteUtils, MessageParser].filter(m => !(options.missing || []).some(k => k in m));

    const calls = [];
    globalThis.fetch = () => { throw new Error("network used"); };
    globalThis.distra = { metro: { findByFilePath: p => (p === "utils/GuildUtils.tsx" && !options.noGuildUtils ? GuildUtils : undefined) }, reload: () => calls.push("reload") };

    const patcher = makePatcher();
    const storage = options.storage || {};
    const vendetta = {
        patcher, plugin: { storage }, logger: { warn() { } }, ui: { toasts: { showToast() { } } },
        metro: { findByProps: (...p) => modules.find(m => p.every(k => m[k] != null)), findByStoreName: n => (options.noStores ? undefined : stores[n]), common: { React, ReactNative } }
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
    return { me, other, UserUtils, AutocompleteUtils, MessageParser, GuildUtils, patcher, storage, start, page, emitted, calls, originals };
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
console.log(`\n${count} checks passed`);
