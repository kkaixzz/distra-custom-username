(function () {
    "use strict";

    // Custom Username for Distra. Vendetta plugin format: Distra evaluates this file as one
    // expression with `vendetta` in scope, so the file has to start with "(".
    //
    // How it works: Discord draws names through a few helper functions (utils/UserUtils.tsx).
    // While the plugin runs, those helpers get a stand-in for YOUR user object that has the
    // chosen names on it. The real user object is never changed, so forms that read it
    // (change username, edit profile) keep the real values.

    var metro = vendetta.metro;
    var patcher = vendetta.patcher;
    var store = vendetta.plugin.storage;

    var MAX_LENGTH = 32;

    var unpatches = [];
    var active = false;
    /** Above zero while Discord builds text that can be sent. Names are real then. */
    var realNameDepth = 0;
    var userStore = null;
    /** What could not be set up, shown on the settings page. */
    var problems = [];

    function log(message, error) {
        try {
            vendetta.logger.warn("[Custom Username] " + message, error === undefined ? "" : error);
        } catch (e) { /* logging must never break anything */ }
    }

    // ------------------------------------------------------------------
    // Names

    /** One line, no invisible characters, at most 32 characters. Empty means "use the real name". */
    function clean(value, isUsername) {
        var text = String(value == null ? "" : value)
            .replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, " ")
            .replace(/\s+/g, " ")
            .trim();
        // Discord adds the @ itself where it wants one.
        if (isUsername) text = text.replace(/^@+\s*/, "");
        return Array.from(text).slice(0, MAX_LENGTH).join("").trim();
    }

    function chosenUsername() { return clean(store.username, true); }
    function chosenDisplayName() { return clean(store.displayName, false); }

    function currentUser() {
        try {
            if (!userStore) userStore = metro.findByStoreName("UserStore");
            return userStore ? userStore.getCurrentUser() || null : null;
        } catch (e) {
            return null; // not logged in yet
        }
    }

    /** The stand-in for your own user object, or the same object when nothing has to change. */
    function disguise(user) {
        if (!active || realNameDepth > 0 || user == null || typeof user !== "object" || user.id == null) return user;
        var username = chosenUsername();
        var displayName = chosenDisplayName();
        if (!username && !displayName) return user;
        var me = currentUser();
        if (!me || String(me.id) !== String(user.id)) return user;

        var changes = {};
        if (username) changes.username = { value: username, enumerable: true, configurable: true, writable: true };
        if (displayName) {
            changes.globalName = { value: displayName, enumerable: true, configurable: true, writable: true };
            changes.global_name = { value: displayName, enumerable: true, configurable: true, writable: true };
        }
        // Everything else is read through from the real object.
        return Object.create(user, changes);
    }

    // ------------------------------------------------------------------
    // Patches

    function canPatch(parent, method) {
        if (parent == null || typeof parent[method] !== "function") return false;
        var own = Object.getOwnPropertyDescriptor(parent, method);
        return !own || !!own.writable || !!own.set;
    }

    function patch(kind, parent, method, callback) {
        if (!canPatch(parent, method)) return false;
        try {
            unpatches.push(patcher[kind](method, parent, callback));
            return true;
        } catch (e) {
            log("Could not patch " + method, e);
            return false;
        }
    }

    function lookup(label, find) {
        try {
            var found = find();
            if (found != null) return found;
        } catch (e) {
            log("Lookup failed: " + label, e);
        }
        return null;
    }

    /** Swaps the user argument (always the first) of a name helper. */
    function patchName(parent, method) {
        return patch("before", parent, method, function (args) {
            var shown = disguise(args[0]);
            if (shown === args[0]) return undefined;
            var next = Array.prototype.slice.call(args);
            next[0] = shown;
            return next;
        });
    }

    /** Runs `method` with real names. `only` can limit this to some calls. */
    function guard(parent, method, only) {
        return patch("instead", parent, method, function (args, original) {
            if (only && !only(args)) return original.apply(this, args);
            realNameDepth += 1;
            try {
                return original.apply(this, args);
            } finally {
                realNameDepth -= 1;
            }
        });
    }

    /**
     * Mentions: Discord first writes "@username" into the message box and turns it into a
     * mention by matching the real username when you send. That text has to stay real.
     */
    function guardMentions() {
        var autocomplete = lookup("AutocompleteUtils", function () { return metro.findByProps("getAutocompleteResultText", "getMentionTextWithUser"); });
        var parser = lookup("MessageParser", function () { return metro.findByProps("unparseWithMeta", "parsePreprocessor"); });
        function editable(args) { return !args[2]; } // third argument: text for a notification, never sent
        return [
            guard(autocomplete, "getAutocompleteResultText"),
            guard(autocomplete, "getMentionTextWithUser"),
            guard(parser, "unparse", editable),
            guard(parser, "unparseWithMeta", editable)
        ].every(Boolean);
    }

    /** Create Server prefills "<your name>'s server", which is sent when you create it. */
    function guardServerName() {
        var guildUtils = lookup("GuildUtils", function () { return globalThis.distra.metro.findByFilePath("utils/GuildUtils.tsx"); });
        if (!guildUtils || !guildUtils.default) return false;
        return [
            guard(guildUtils, "getGuildNameSuggestion"),
            guard(guildUtils.default, "getGuildNameSuggestion")
        ].every(Boolean);
    }

    function applyPatches() {
        var named = lookup("UserUtils", function () { return metro.findByProps("nameFromUser", "getUserTag"); });
        if (!named) {
            problems.push("Discord's name functions were not found, so nothing is changed.");
            return;
        }
        // Guards first. Without its guard a helper keeps the real name: never risk sending the custom one.
        var mentionsSafe = guardMentions();
        var serverNameSafe = guardServerName();
        if (!mentionsSafe) problems.push("The mention safeguard could not be set up, so some places keep the real @username.");

        var targets = named.default && named.default !== named ? [named.default, named] : [named];
        var patched = 0;
        targets.forEach(function (target) {
            var methods = ["useName", "getFormattedName", "getGlobalName", "useUserTag"];
            if (target !== named || serverNameSafe) methods.push("getName");
            if (mentionsSafe) methods.push("getUserTag");
            methods.forEach(function (method) { if (patchName(target, method)) patched += 1; });
        });
        if (!patched) problems.push("Discord's name functions could not be changed.");
    }

    function removePatches() {
        unpatches.splice(0).reverse().forEach(function (unpatch) {
            try {
                if (typeof unpatch === "function") unpatch();
            } catch (e) {
                log("Could not remove a patch", e);
            }
        });
    }

    /** Asks the screens that are open to read names again. Local only. */
    function refresh() {
        if (!currentUser()) return;
        ["UserStore", "GuildMemberStore"].forEach(function (name) {
            try {
                var found = metro.findByStoreName(name);
                if (found && typeof found.emitChange === "function") found.emitChange();
            } catch (e) {
                log("Could not refresh " + name, e);
            }
        });
    }

    // ------------------------------------------------------------------
    // Settings page

    function toast(message) {
        try {
            vendetta.ui.toasts.showToast(message);
        } catch (e) { /* the page itself shows the result */ }
    }

    function reloadDiscord() {
        try {
            globalThis.distra.reload();
        } catch (e) {
            toast("Close and reopen Discord instead");
        }
    }

    function h() {
        var React = metro.common.React;
        return React.createElement.apply(React, arguments);
    }

    function palette() {
        var light = false;
        try {
            light = metro.findByStoreName("ThemeStore").theme === "light";
        } catch (e) { /* dark is the default */ }
        return light
            ? { light: true, field: "#ffffff", border: "#d4d6da", text: "#1e1f22", faint: "#6d6f78" }
            : { light: false, field: "#0b0b0c", border: "#232428", text: "#f2f3f5", faint: "#80848e" };
    }

    function Settings() {
        var React = metro.common.React;
        var RN = metro.common.ReactNative;
        var username = React.useState(chosenUsername());
        var displayName = React.useState(chosenDisplayName());
        var redraw = React.useReducer(function (n) { return n + 1; }, 0)[1];
        var colors = palette();
        var ui = lookup("settings components", function () { return metro.findByProps("TableRow", "TableRowGroup", "Stack"); });

        function save(nextUsername, nextDisplayName, message) {
            store.username = clean(nextUsername, true);
            store.displayName = clean(nextDisplayName, false);
            username[1](store.username);
            displayName[1](store.displayName);
            refresh();
            redraw();
            toast(message);
        }
        function onSave() { save(username[0], displayName[0], "Saved. Only you can see this."); }
        function onReset() { save("", "", "Your real name is back"); }

        function label(key, text) {
            return h(RN.Text, { key: key, style: { color: colors.text, fontSize: 16, fontWeight: "600" } }, text);
        }
        function hint(key, text) {
            return h(RN.Text, { key: key, style: { color: colors.faint, fontSize: 13, lineHeight: 18 } }, text);
        }
        function field(key, state, placeholder) {
            return h(RN.TextInput, {
                key: key,
                value: state[0],
                onChangeText: state[1],
                onSubmitEditing: onSave,
                placeholder: placeholder,
                placeholderTextColor: colors.faint,
                keyboardAppearance: colors.light ? "light" : "dark",
                returnKeyType: "done",
                autoCorrect: false,
                autoCapitalize: "none",
                spellCheck: false,
                maxLength: 64,
                clearButtonMode: "always",
                style: {
                    backgroundColor: colors.field,
                    borderColor: colors.border,
                    borderWidth: 1,
                    borderRadius: 12,
                    color: colors.text,
                    fontSize: 16,
                    minHeight: 44,
                    paddingHorizontal: 14,
                    paddingVertical: 12
                }
            });
        }
        function row(key, title, subLabel, onPress) {
            if (ui) return h(ui.TableRow, { key: key, label: title, subLabel: subLabel || undefined, onPress: onPress });
            return h(RN.TouchableOpacity, { key: key, onPress: onPress, style: { paddingVertical: 12 } }, label("label", title), subLabel ? hint("hint", subLabel) : null);
        }
        function group(key, title, rows) {
            return ui ? h.apply(null, [ui.TableRowGroup, { key: key, title: title }].concat(rows)) : h.apply(null, [RN.View, { key: key }].concat(rows));
        }

        var me = currentUser();
        var shownUsername = chosenUsername();
        var shownDisplayName = chosenDisplayName();
        var block = { gap: 8 };

        return h(RN.ScrollView, { style: { flex: 1 }, contentContainerStyle: { padding: 16, paddingBottom: 64, gap: 24 }, keyboardShouldPersistTaps: "handled" },
            h(RN.View, { key: "username", style: block },
                label("label", "Username"),
                field("field", username, "Empty: your real username"),
                hint("hint", "The @name on your profile. Discord also shows it as your name if you have no display name.")
            ),
            h(RN.View, { key: "display", style: block },
                label("label", "Display name (optional)"),
                field("field", displayName, "Empty: your real display name"),
                hint("hint", "The big name in chat, member lists and mentions. Fill this in too if your chat name does not change. A server nickname still wins in that server.")
            ),
            group("actions", undefined, [
                row("save", "Save", null, onSave),
                row("reset", "Use my real name", "Clears both fields", onReset),
                row("reload", "Reload Discord", "Updates names in chats that are already open", reloadDiscord)
            ]),
            group("status", "What you see now", [
                row("u", "Username", shownUsername || (me && me.username ? me.username + " (real)" : "Real username")),
                row("d", "Display name", shownDisplayName || (me && me.globalName ? me.globalName + " (real)" : "Real display name"))
            ].concat(problems.map(function (problem, at) { return row("p" + at, "Problem", problem); }))),
            hint("note", "Only you see this, on this device. Your Discord account is not changed and other people still see your real name.")
        );
    }

    // ------------------------------------------------------------------

    function onLoad() {
        removePatches();
        realNameDepth = 0;
        problems = [];
        if (typeof store.username !== "string") store.username = "";
        if (typeof store.displayName !== "string") store.displayName = "";
        applyPatches();
        active = true;
        problems.forEach(function (problem) { log(problem); });
        if (chosenUsername() || chosenDisplayName()) refresh();
    }

    function onUnload() {
        active = false;
        removePatches();
        refresh();
        userStore = null;
    }

    return { onLoad: onLoad, onUnload: onUnload, settings: Settings };
})()
