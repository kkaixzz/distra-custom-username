(function () {
    "use strict";

    // Custom Username for Distra. Vendetta plugin format: Distra evaluates this file as one
    // expression with `vendetta` in scope, so the file has to start with "(".
    //
    // How it works: Discord draws names through a few helper functions (utils/UserUtils.tsx).
    // While the plugin runs, those helpers get a stand-in for YOUR user object that has the
    // chosen names on it, and for people who share a community name (see below). The real user object
    // is never changed, so forms that read it (change username, edit profile) keep the real values.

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

    // Community names
    /** Shown after every name that came from someone else's tag, so it can't pass for a real one. */
    var MARKER = " \u2726";
    /** Discord's About Me limit, in the same units Discord counts (String length). */
    var BIO_LIMIT = 190;
    var MAX_KNOWN = 500;
    var profileStore = null;
    var profileStoreRetryAt = 0;
    var refreshTimer = null;
    /** User id -> { bio, names } for people whose name was drawn. */
    var known = new Map();

    /** This plugin's place in the shared list, see "One name, one tag". */
    var member = {
        title: "Custom Username",
        order: 1,
        names: function () {
            var username = chosenUsername();
            var displayName = chosenDisplayName();
            return active && (username || displayName) ? { username: username, displayName: displayName } : null;
        },
        tag: function () { return active && store.showTag === true && messageRows !== null; },
        others: function () { return active && store.showTag === true && store.tagOthers === true; }
    };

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

    function isMe(id) {
        var me = id == null ? null : currentUser();
        return !!me && String(me.id) === String(id);
    }

    // ------------------------------------------------------------------
    // Community names
    //
    // A person who wants to share puts a tag in their own About Me: {CU1:username|display name},
    // written in invisible Unicode tag characters (the kind Distra's Fake Badges uses). Only the
    // owner of an account can edit its About Me, so nobody can pick a name for someone else.
    // Tags are read from profiles Discord has already loaded. The plugin never asks for profiles.

    var COMBINING = "\\u0300-\\u036f\\u0483-\\u0489\\u1ab0-\\u1aff\\u1dc0-\\u1dff\\u20d0-\\u20ff\\ufe20-\\ufe2f";
    var STACKED_MARKS = new RegExp("([" + COMBINING + "]{2})[" + COMBINING + "]+", "g");
    var TAG_RUN = /(?:\udb40[\udc20-\udc7e])+/g;
    /** Any version of the tag, so old and newer ones can be removed too. */
    var ANY_TAG = new RegExp(toInvisible("{CU") + "(?:\\udb40[\\udc30-\\udc39])+" + toInvisible(":") + "(?:\\udb40[\\udc20-\\udc7a\\udc7c\\udc7e])*" + toInvisible("}"), "g");

    function toInvisible(ascii) {
        var out = "";
        for (var i = 0; i < ascii.length; i++) out += String.fromCharCode(0xdb40, 0xdc00 + ascii.charCodeAt(i));
        return out;
    }

    /** Stricter than clean(): for text that comes from, or goes to, other people. */
    function cleanShared(value, isUsername) {
        var text = String(value == null ? "" : value)
            .replace(/\udb40[\udc00-\udfff]/g, "")
            .replace(/[\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u2061-\u206f\u3164\uffa0\ufff0-\uffff]/g, "")
            .replace(STACKED_MARKS, "$1");
        text = clean(text, isUsername);
        // Joiners and variation selectors alone draw nothing.
        return /[^\s\u200c\u200d\ufe00-\ufe0f]/.test(text) ? text : "";
    }

    /** The invisible tag for these names, or "" when there is nothing to share. */
    function encodeTag(username, displayName) {
        function part(text) {
            return Array.from(text).map(function (char) {
                return /^[ -~]$/.test(char) && !/[%{}|]/.test(char) ? char : encodeURIComponent(char);
            }).join("");
        }
        try {
            var name = cleanShared(username, true);
            var display = cleanShared(displayName, false);
            return name || display ? toInvisible("{CU1:" + part(name) + "|" + part(display) + "}") : "";
        } catch (e) {
            return ""; // half an emoji can't be encoded
        }
    }

    /** The names in an About Me, or null. Everything in here was written by a stranger. */
    function decodeTag(bio) {
        if (typeof bio !== "string" || bio.length > 4000) return null;
        var runs = bio.match(TAG_RUN);
        if (!runs) return null;
        var found = null;
        runs.forEach(function (run) {
            var ascii = "";
            for (var i = 1; i < run.length; i += 2) ascii += String.fromCharCode(run.charCodeAt(i) - 0xdc00);
            var pattern = /\{CU1:([^{}|]{0,384})\|([^{}|]{0,384})\}/g;
            var match;
            while ((match = pattern.exec(ascii))) found = match; // the last one is the newest
        });
        if (!found) return null;
        try {
            var username = cleanShared(decodeURIComponent(found[1]), true);
            var displayName = cleanShared(decodeURIComponent(found[2]), false);
            return username || displayName ? { username: username, displayName: displayName } : null;
        } catch (e) {
            return null; // broken escapes
        }
    }

    function withoutTag(bio) { return bio.replace(ANY_TAG, ""); }

    /** The About Me of a profile Discord has loaded, or null. */
    function loadedBio(userId) {
        try {
            if (!profileStore) {
                if (Date.now() < profileStoreRetryAt) return null;
                profileStoreRetryAt = Date.now() + 5000;
                profileStore = metro.findByStoreName("UserProfileStore") || null;
                if (!profileStore) return null;
                if (active && typeof profileStore.addChangeListener === "function") profileStore.addChangeListener(onProfilesChanged);
            }
            var profile = profileStore.getUserProfile(userId);
            return profile && typeof profile.bio === "string" ? profile.bio : null;
        } catch (e) {
            return null;
        }
    }

    function sharedNames(userId) {
        var bio = loadedBio(userId);
        var entry = known.get(userId);
        if (entry && entry.bio === bio) return entry.names;
        if (!entry && known.size >= MAX_KNOWN) known.clear();
        var names = decodeTag(bio);
        known.set(userId, { bio: bio, names: names });
        return names;
    }

    /** A profile was loaded or changed: redraw names if a tag appeared, changed or went away. */
    function onProfilesChanged() {
        if (!active || store.seeOthers === false || refreshTimer !== null) return;
        var changed = false;
        Array.from(known.keys()).forEach(function (id) {
            var before = JSON.stringify(known.get(id).names);
            if (JSON.stringify(sharedNames(id)) !== before) changed = true;
        });
        if (!changed) return;
        // Later, because Discord is still handling the change that got us here.
        refreshTimer = setTimeout(function () {
            refreshTimer = null;
            if (active) refresh();
        }, 0);
    }

    function forgetProfiles() {
        if (refreshTimer !== null) clearTimeout(refreshTimer);
        refreshTimer = null;
        try {
            if (profileStore && typeof profileStore.removeChangeListener === "function") profileStore.removeChangeListener(onProfilesChanged);
        } catch (e) {
            log("Could not stop watching profiles", e);
        }
        profileStore = null;
        profileStoreRetryAt = 0;
        known.clear();
    }

    /** Stand-in for someone who shares a name. Always marked, and the real @username stays readable. */
    function disguiseOther(user, method) {
        // getUserTag also ends up in text that is copied or sent, so it stays real for other people.
        if (store.seeOthers === false || method === "getUserTag") return user;
        var names = sharedNames(String(user.id));
        if (!names) return user;
        if (method === "useUserTag") {
            if (!names.username) return user;
            return Object.create(user, {
                username: { value: names.username + MARKER + " (" + user.username + ")", enumerable: true, configurable: true, writable: true }
            });
        }
        var shown = (names.displayName || names.username) + MARKER;
        return Object.create(user, {
            globalName: { value: shown, enumerable: true, configurable: true, writable: true },
            global_name: { value: shown, enumerable: true, configurable: true, writable: true }
        });
    }

    /** The stand-in for a user object, or the same object when nothing has to change. */
    function disguise(user, method) {
        if (!active || realNameDepth > 0 || user == null || typeof user !== "object" || user.id == null) return user;
        var me = currentUser();
        if (!me) return user;
        if (String(me.id) !== String(user.id)) return disguiseOther(user, method);
        var names = member.names();
        if (!names || nameOwner() !== member) return user;
        var username = names.username;
        var displayName = names.displayName;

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
            var shown = disguise(args[0], method);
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

    // ------------------------------------------------------------------
    // One name, one tag
    //
    // Custom Username and Profile Copier share a list of who is running. Both follow the same rules,
    // so the order they load in does not matter:
    // - Names: Custom Username decides while a name is typed there. Otherwise Profile Copier does.
    // - "@username in chat": one plugin draws it, and on your messages it shows the username you see for yourself.
    // The idea and the format of the tag come from Cynosphere's Show Tag.

    var TEAM = Symbol.for("kkaixzz.distra.names");
    var messageRows = null;
    var undoTagPatch = null;
    /** Row message -> its name before any plugin added something to it. */
    var cleanNames = new WeakMap();
    /** What the tag has done since the plugin started, for the status on the settings page. */
    var seen = { rows: 0, own: 0, last: "", error: "" };

    function team() {
        return Array.isArray(globalThis[TEAM]) ? globalThis[TEAM] : [];
    }

    function joinTeam() {
        globalThis[TEAM] = team().filter(function (other) { return other.title !== member.title; })
            .concat(member).sort(function (a, b) { return a.order - b.order; });
    }

    function leaveTeam() {
        var rest = team().filter(function (other) { return other !== member; });
        if (rest.length) globalThis[TEAM] = rest;
        else delete globalThis[TEAM];
    }

    function firstInTeam(question) {
        return team().find(function (other) {
            try {
                return !!other[question]();
            } catch (e) {
                return false;
            }
        }) || null;
    }

    /** The plugin that decides your names right now, or null when they are real. */
    function nameOwner() { return firstInTeam("names"); }

    function drawsTag() { return active && firstInTeam("tag") === member; }

    function withTag(name, user, isReply, mine) {
        var username = user.username;
        var number = user.discriminator;
        if (mine) {
            var owner = nameOwner();
            var chosen = owner && owner.names();
            if (chosen && chosen.username) {
                username = chosen.username;
                number = chosen.discriminator || number;
            }
        }
        if (!username) return name;
        var plainName = isReply ? name.replace(/^@/, "") : name; // a reply that pings starts with @
        if (!number || number === "0") {
            // Your own name always gets the tag. Without it, two equal names look like a broken switch.
            return !mine && plainName.toLowerCase() === username.toLowerCase() ? name : name + " (@" + username + ")";
        }
        return name + (plainName === username ? "#" + number : " (" + username + "#" + number + ")");
    }

    /** True when Show Tag has already put the real username in this name. */
    function hasShowTag(name, user) {
        var full = user.username + "#" + user.discriminator;
        return name.replace(/^@/, "") === "\u200b" + user.username
            || [" (@" + user.username + ")", " (" + full + ")", full].some(function (end) { return name.slice(-end.length) === end; });
    }

    function tagMessage(message, user, isReply) {
        if (!message || typeof message.username !== "string" || !message.username || !user) return;
        if (user.bot && user.discriminator === "0000") return; // webhooks have no username
        var mine = isMe(user.id);
        if (!mine && !firstInTeam("others")) return;
        var name = message.username;
        var clean = cleanNames.get(message);
        if (clean !== undefined && clean !== name && hasShowTag(name, user)) name = clean;
        message.username = withTag(name, user, isReply, mine);
        if (mine) {
            seen.own += 1;
            seen.last = message.username;
        }
    }

    function repliedMessage(message) {
        return message && message.referencedMessage && message.referencedMessage.message || null;
    }

    function tagFailed(error) {
        seen.error = String(error && error.message || error);
        log("The tag could not be drawn", error);
    }

    function drawTag(args, result) {
        try {
            var row = args[0];
            var message = result && result.message;
            if (!drawsTag() || !message || !row || row.rowType !== 1 || !row.message) return undefined;
            tagMessage(message, row.message.author, false);
            var replied = repliedMessage(message);
            if (replied && currentUser()) tagMessage(replied, userStore.getUser(replied.authorId), true);
        } catch (e) {
            tagFailed(e);
        }
        return undefined;
    }

    /** A class of Discord's, by name or else by the file it is in. It must have `method`. */
    function findClass(name, path, method) {
        var found = null;
        [
            function () { return metro.findByName(name); },
            function () { return globalThis.distra.metro.findByFilePath(path); }
        ].some(function (find) {
            var file = lookup(name, find);
            found = [file, file && file.default, file && file[name]].find(function (one) {
                return typeof one === "function" && !!one.prototype && typeof one.prototype[method] === "function";
            }) || null;
            return found !== null;
        });
        return found;
    }

    function patchMessageRows() {
        var RowManager = findClass("RowManager", "modules/messages/native/renderer/RowGenerator.tsx", "generate");
        var rows = RowManager && RowManager.prototype;
        var done = patch("instead", rows, "generate", function (args, original) {
            var result = original.apply(this, args);
            var message = result && result.message;
            if (message && args[0] && args[0].rowType === 1) seen.rows += 1;
            if (!drawsTag()) return result;
            try {
                [message, repliedMessage(message)].forEach(function (one) {
                    if (one) cleanNames.set(one, one.username);
                });
                // Hooks that run after Discord's function run in the order they were added. Adding this one
                // again puts it last, so it also sees what Show Tag did, whichever was loaded first.
                if (undoTagPatch) undoTagPatch();
                undoTagPatch = patcher.after("generate", rows, drawTag);
            } catch (e) {
                tagFailed(e);
            }
            return result;
        });
        messageRows = done ? rows : null;
    }

    function unpatchMessageRows() {
        if (undoTagPatch) undoTagPatch();
        undoTagPatch = null;
        messageRows = null;
        chatsWatched = false;
        if (retryTimer !== null) clearTimeout(retryTimer);
        retryTimer = null;
    }

    /** Discord's chat code can be missing while the app is still starting. Looks once more, a bit later. */
    function retryIfMissing() {
        if (messageRows && chatsWatched) return;
        retryTimer = setTimeout(function () {
            retryTimer = null;
            if (active) redrawChats();
        }, RETRY_MS);
    }

    // Chats that are already open --------------------------------------
    //
    // Discord skips a message that did not change since it was last drawn, so a new name or tag would
    // only show on new messages. Each open chat has a manager that remembers what it drew. To redraw,
    // that memory is blanked and the chat is told there is a new list. The messages stay as they are,
    // and nothing is loaded or sent.

    var MAX_CHATS = 20;
    var chatsWatched = false;
    /** Goes up when names or tags changed. */
    var redrawVersion = 1;
    /** Chat manager -> the version it last drew. */
    var drawnVersion = new WeakMap();
    /** Chat managers that drew something while the plugin was on, so turning it off can clean them up. */
    var chats = [];
    var RETRY_MS = 3000;
    var retryTimer = null;

    function forgetDrawn(chat) {
        var old = chat._messages;
        if (!old || Array.isArray(old) || !old._map) return; // nothing drawn yet
        var blank = {};
        Object.keys(old._map).forEach(function (id) {
            var message = old._map[id];
            if (message) blank[id] = { id: message.id, blocked: message.blocked, ignored: message.ignored };
        });
        chat._messages = Object.create(old, { _map: { value: blank, enumerable: true, configurable: true, writable: true } });
    }

    function watchChats() {
        var ChatManager = findClass("ChatManager", "modules/messages/native/renderer/ChatManager.tsx", "setup");
        // Discord calls setup right before it compares the messages with what it drew last time.
        chatsWatched = patch("before", ChatManager && ChatManager.prototype, "setup", function () {
            if (drawnVersion.get(this) === redrawVersion) return undefined;
            drawnVersion.set(this, redrawVersion);
            if (chats.indexOf(this) === -1) chats.push(this);
            if (chats.length > MAX_CHATS) chats.shift();
            forgetDrawn(this);
            return undefined;
        });
    }

    /** Draws the names in chats that are open again. Local only. */
    function redrawChats() {
        redrawVersion += 1;
        if (active) {
            if (!messageRows) patchMessageRows();
            if (!chatsWatched) watchChats();
        } else {
            chats.splice(0).forEach(forgetDrawn);
        }
        try {
            var file = lookup("ChannelMessages", function () { return globalThis.distra.metro.findByFilePath("lib/ChannelMessages.tsx"); })
                || lookup("ChannelMessages", function () { return metro.findByProps("getOrCreate", "commit", "hasPresent"); });
            var loaded = [file && file.default, file].find(function (one) {
                return !!one && typeof one.forEach === "function" && typeof one.commit === "function";
            });
            var messageStore = metro.findByStoreName("MessageStore");
            if (!loaded || !messageStore) return;
            var lists = [];
            loaded.forEach(function (list) { lists.push(list); });
            lists.forEach(function (list) {
                if (!list || !list.ready || typeof list.mutate !== "function") return;
                var copy = list.mutate({}); // the same messages in a new list
                if (copy && copy !== list && copy.channelId === list.channelId && copy.length === list.length) loaded.commit(copy);
            });
            messageStore.emitChange();
        } catch (e) {
            log("Open chats could not be redrawn", e);
        }
    }

    function tagStatus() {
        if (!messageRows) return "Not working: Discord's message list was not found";
        if (seen.error) return "Error: " + seen.error;
        var drawer = firstInTeam("tag");
        if (drawer && drawer !== member) return "Drawn by " + drawer.title + ". See the status there.";
        if (!drawer) return "Off. Discord's message list was found.";
        if (!currentUser()) return "On, but Discord has not loaded your account yet";
        var later = chatsWatched ? "" : " Reopen a chat to see a change in it.";
        if (!seen.rows) return "On, but Discord has not drawn a message yet. Open a chat and check again." + later;
        if (!seen.own) return "On. " + seen.rows + " messages drawn, but none of yours yet." + later;
        return "Working. Last one: " + seen.last + later;
    }

    function checkTag() {
        seen.error = "";
        refresh();
    }

    // ------------------------------------------------------------------

    function applyPatches() {
        patchMessageRows();
        watchChats();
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
        unpatchMessageRows();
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
        redrawChats();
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
        var switches = lookup("switch row", function () { return metro.findByProps("TableSwitchRow"); });

        function save(nextUsername, nextDisplayName, message) {
            store.username = clean(nextUsername, true);
            store.displayName = clean(nextDisplayName, false);
            username[1](store.username);
            displayName[1](store.displayName);
            refresh();
            redraw();
            toast(message);
        }
        function onSave() {
            save(username[0], displayName[0], store.share ? "Saved. Copy a new community tag to share the change." : "Saved. Only you can see this.");
        }
        function onReset() {
            var other = team().find(function (one) { return one !== member && one.names(); });
            save("", "", other ? "Cleared. " + other.title + " sets your name now." : "Your real name is back");
        }
        function setShowTag(value) {
            store.showTag = value;
            refresh();
            redraw();
        }
        function setTagOthers(value) {
            store.tagOthers = value;
            refresh();
            redraw();
        }
        function onCheckTag() {
            checkTag();
            redraw();
        }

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

        function toggle(key, title, subLabel, value, onChange) {
            var Switch = switches && switches.TableSwitchRow;
            if (ui && Switch) return h(Switch, { key: key, label: title, subLabel: subLabel, value: value, onValueChange: onChange });
            return row(key, title + ": " + (value ? "On" : "Off"), subLabel, function () { onChange(!value); });
        }
        function setSeeOthers(value) {
            store.seeOthers = value;
            refresh();
            redraw();
        }
        function setShare(value) {
            store.share = value;
            redraw();
        }
        function copy(text, message) {
            try {
                metro.common.clipboard.setString(text);
                toast(message);
            } catch (e) {
                log("Could not copy", e);
                toast("Could not copy");
            }
        }
        function onCopyTag() {
            if (!tag) return toast("Save a custom name first");
            if (tag.length > BIO_LIMIT) return toast("These names are too long to share. Use shorter ones.");
            copy(tag, room < 0 ? "Copied, but your About Me is " + -room + " characters too long for it" : "Copied. Paste it at the end of your About Me.");
        }

        var me = currentUser();
        var seeOthers = store.seeOthers !== false;
        var share = store.share === true;
        var tag = encodeTag(store.username, store.displayName);
        var bio = me ? loadedBio(String(me.id)) : null;
        var ownText = bio === null ? "" : withoutTag(bio);
        var hasTag = bio !== null && ownText !== bio;
        var room = BIO_LIMIT - ownText.length - tag.length;
        var community = [
            toggle("see", "See community names", "Show names that other plugin users chose to share, marked with" + MARKER, seeOthers, setSeeOthers),
            toggle("share", "Share my names", "Off unless you turn it on", share, setShare)
        ];
        if (share) community.push(row("copy", "Copy community tag", "Invisible text with the names you saved", onCopyTag));
        if (hasTag) community.push(row("untag", "Copy my About Me without the tag", "Paste it over your About Me to stop sharing", function () {
            copy(ownText, "Copied. Replace your whole About Me with it.");
        }));

        function shareHelp() {
            if (!share) return hasTag ? "Your About Me still has a tag, so your names are still shared. This switch can't remove it: take it out of your About Me." : "";
            var text = "To share: copy the tag, open Discord's Edit Profile, paste it at the very end of your About Me and save. It looks empty, but it is there. "
                + "Anyone can read the tag, so only share names you are fine with being public. "
                + "To stop, remove the tag from your About Me. Turning this off does not remove it. After changing your names, replace the old tag with a new one.";
            if (!tag) return text + "\n\nSave a custom name first.";
            if (tag.length > BIO_LIMIT) return text + "\n\nThese names are too long to share: the tag needs " + tag.length + " characters and an About Me fits " + BIO_LIMIT + ". Emoji and accented letters take the most room.";
            if (bio === null) return text + "\n\nThe tag uses " + tag.length + " of the " + BIO_LIMIT + " characters in an About Me. Open your own profile once to check whether it fits.";
            if (room < 0) return text + "\n\nIt does not fit yet: shorten your About Me or your names by " + -room + " characters.";
            return text + "\n\nThe tag uses " + tag.length + " of " + BIO_LIMIT + " characters and fits in your About Me." + (hasTag ? " Your About Me already has a tag." : "");
        }

        var help = shareHelp();
        var owner = nameOwner();
        var shown = owner && owner.names() || {};
        var from = owner && owner !== member ? " (" + owner.title + ")" : "";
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
                row("reload", "Reload Discord", "If a screen still shows the old name", reloadDiscord)
            ]),
            group("chat", "In chat", [
                toggle("tag", "Show @username", "Adds it after your name above your messages, only for you", store.showTag === true, setShowTag),
                toggle("others", "On other people's messages too", "Shows their real username", store.tagOthers === true, setTagOthers),
                row("tagStatus", "@username status", tagStatus() + "\nTap to check again.", onCheckTag)
            ]),
            hint("rules", "If you also use Profile Copier: the names you type here always win. Copied names show only while both fields here are empty. "
                + "Your messages get one tag, even if the switch is on in both plugins. On your messages it also replaces the tag from Cynosphere's Show Tag."),
            group("community", "Community names", community),
            help ? hint("help", help) : null,
            group("status", "What you see now", [
                row("u", "Username", shown.username ? shown.username + from : (me && me.username ? me.username + " (real)" : "Real username")),
                row("d", "Display name", shown.displayName ? shown.displayName + from : (me && me.globalName ? me.globalName + " (real)" : "Real display name"))
            ].concat(problems.map(function (problem, at) { return row("p" + at, "Problem", problem); }))),
            hint("note", "The plugin never changes your Discord account. Other people see your real name, unless you share a community tag and they use this plugin too.")
        );
    }

    // ------------------------------------------------------------------

    function onLoad() {
        forgetProfiles();
        removePatches();
        realNameDepth = 0;
        seen = { rows: 0, own: 0, last: "", error: "" };
        problems = [];
        if (typeof store.username !== "string") store.username = "";
        if (typeof store.displayName !== "string") store.displayName = "";
        if (typeof store.share !== "boolean") store.share = false;
        if (typeof store.seeOthers !== "boolean") store.seeOthers = true;
        if (typeof store.showTag !== "boolean") store.showTag = false;
        if (typeof store.tagOthers !== "boolean") store.tagOthers = false;
        applyPatches();
        active = true;
        joinTeam();
        retryIfMissing();
        problems.forEach(function (problem) { log(problem); });
        if (member.names() || member.tag()) refresh();
    }

    function onUnload() {
        active = false;
        leaveTeam();
        forgetProfiles();
        removePatches();
        refresh();
        userStore = null;
    }

    return { onLoad: onLoad, onUnload: onUnload, settings: Settings };
})()
