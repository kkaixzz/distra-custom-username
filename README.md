# Custom Username for Distra

Pick the username and display name **you** see on your own Discord account. It is a plugin for [Distra](https://github.com/Distra-client/Distra-iOS), a Discord client mod for iPhone.

**It only changes how things look on your device.** Your Discord account is not touched, and everyone else keeps seeing your real name, unless you choose to share your custom one with other people who use this plugin.

[Download and release notes](https://github.com/kkaixzz/distra-custom-username/releases) | [Changelog](CHANGELOG.md) | [Report a problem](https://github.com/kkaixzz/distra-custom-username/issues)

## What it looks like

<img src="assets/profile-result.jpg" width="420" alt="Discord profile header showing the display name lool with the username zen under it, followed by also known as veno#0000">

*The result on a profile: display name "lool", username "zen".*

<img src="assets/plugin-settings.jpg" width="420" alt="Plugin settings with the Username field set to zen and the Display name (optional) field set to lool">

*The settings that made it: type a username, add a display name if you want one.*

## Install

You need [Distra](https://github.com/Distra-client/Distra-iOS) on your iPhone first. This plugin does not work in the normal Discord app.

1. Copy this address:

   ```
   https://raw.githubusercontent.com/kkaixzz/distra-custom-username/main/
   ```

2. In Discord, go to **Settings > Distra > Plugins** and choose to install a plugin from a URL.
3. Paste the address in the plugin URL box and tap **Install**.
4. Make sure **Custom Username** is turned on.

Opening the address in a browser shows an error. That is normal: it is a folder, and Distra finds the files inside it. You don't need to download anything from the Releases page. Distra picks up new versions by itself while auto-update is on for the plugin.

## Use it

1. Open the settings of **Custom Username**.
2. Type a **Username**. This is the name under your display name on your profile.
3. Type a **Display name** if you want. This is the big name in chat, member lists and mentions.
4. Tap **Save**.

If a screen still shows the old name, tap **Reload Discord**. Names can be up to 32 characters and are still there after a restart.

## Go back to your real name

Tap **Use my real name**. Turning the plugin off or uninstalling it works too. If Profile Copier is also on with a copied name, that name shows instead: reset it there too.

## Show @username in chat

Turn on **Show @username** in the plugin settings to see the username after your name above your messages, for example `lool (@zen)`. It is off at first.

- It shows your custom username, or your real one if you have not typed one.
- It is always there on your own messages, also when your name is only an emoji, when both names are the same, and when you have a nickname or a server tag.
- Chats that are already open change right away.
- **On other people's messages too** is a second switch, off at first. It shows their real username and follows [Show Tag by Cynosphere](https://github.com/Martinz64/Cynosphere-VendettaPlugins/tree/HEAD/plugins/ShowTag): nothing is added when both names are the same, and older bots get their number, like `Robot#1234`.
- Only you see it.

The fix in 1.2.1 passes checks that follow Discord's real chat code, but it is not yet confirmed on a real iPhone.

### If it does not show

Look at **@username status** in the plugin settings:

| It says | What it means |
| --- | --- |
| Working. Last one: ... | The tag is being added. If the chat does not show it, tap **Reload Discord** |
| Off | Turn on **Show @username** |
| Drawn by Profile Copier | The other plugin adds the tag. Look at the status there |
| ... none of yours yet | Open a chat with a message of your own |
| Not working, or Error | Discord changed something. [Open an issue](https://github.com/kkaixzz/distra-custom-username/issues) with that text |

### Together with other plugins

- **[Profile Copier](https://github.com/kkaixzz/profile-copier):** the names you type here always win. Copied names show only while both fields here are empty. The two are never mixed. It does not matter which plugin loads first. Keep both up to date: Custom Username 1.2.1 and Profile Copier 1.1.1.
- **One tag:** if the switch is on in both plugins, you still get one tag. To hide it, turn it off in both.
- **Show Tag:** while the switch here is on, this tag replaces the one from Show Tag on your messages, so you never get two.

## Community names (new in 1.1.0)

People who use this plugin can see each other's custom names. There is no server or sign-up: your names travel in your own About Me, as text that is invisible in Discord.

> **Early feature.** It passes simulated checks, but it has not been confirmed on real phones between two people yet. Please [say how it goes](https://github.com/kkaixzz/distra-custom-username/issues).

### Share yours

Sharing is off until you do this:

1. Save your custom names, then turn on **Share my names** in the plugin settings.
2. Tap **Copy community tag**.
3. Open Discord's **Edit Profile**, paste at the very end of your About Me and save. It looks like nothing was pasted, but it is there.

The plugin never edits your profile for you. If you change your names later, replace the old tag with a new one.

### Stop sharing

Remove the tag from your About Me. Because you can't see it, the plugin has a **Copy my About Me without the tag** button: paste that over your whole About Me. The button appears once Discord has loaded your own profile, so open your profile first if it is missing. Turning the switch off does not remove a tag you already pasted.

### See other people's

**See community names** is on by default, and you can turn it off. Someone's name appears after you open their profile, and lasts until Discord restarts. The plugin does not load profiles by itself.

Every community name ends in ✦, for example `lool ✦`, and the person's real username stays readable on their profile. That way nobody can use this to pass as someone else.

### Good to know

- The tag is public. Anyone who looks for it can read it, so only share names you are fine with.
- An About Me fits 190 characters and the tag counts towards that: 14 characters, plus 2 for each plain letter in your names. Emoji and accented letters take more. The settings tell you if it doesn't fit.
- Broken or suspicious tags are ignored.

## Known limits

- **Server nicknames win.** If you have a nickname in a server, Discord shows that one there.
- **"Also known as" stays.** Discord's line with your old username, as in the screenshot, is not changed.
- **Account settings and edit forms show your real name.** This is on purpose, so the custom name can't be saved to your account by accident.
- **Mentioning yourself types your real @username.** Discord needs it to make the mention work.
- **Notifications** can show your real name, because Discord's servers make them.
- A Discord update can break the plugin, because it relies on Discord's internal code.

## Troubleshooting

| Problem | Try this |
| --- | --- |
| The name in chat didn't change | Fill in **Display name** too, then tap **Reload Discord** |
| It only stays the same in one server | You have a nickname there, and that one wins |
| @username doesn't appear in chat | Read **@username status** in the plugin settings, see [If it does not show](#if-it-does-not-show) |
| The settings show a "Problem" row | Discord changed something the plugin needs. [Open an issue](https://github.com/kkaixzz/distra-custom-username/issues) with the text of that row |
| The install address shows an error in a browser | That is normal. Paste it in Distra instead |
| You don't see someone's community name | Open their profile, check that **See community names** is on, and ask if they pasted the tag at the end of their main About Me |

## Is it safe?

This is an unofficial plugin. It is not affiliated with or endorsed by Discord or Distra. **Modified Discord clients are against Discord's Terms of Service**, so use it at your own risk.

The plugin makes no network requests, does not read your login token and does not change your account. It reads the About Me of profiles Discord has already loaded, to look for community tags. All of the code is in [`index.js`](index.js).

## What's in this repo

| File | What it is |
| --- | --- |
| [`index.js`](index.js) | The plugin itself |
| [`manifest.json`](manifest.json) | Name, description and a fingerprint of `index.js`, which Distra uses to notice updates |
| [`tests/test.js`](tests/test.js) | Automated checks against a simulated Discord. Run them with `node tests/test.js` |
| [`tests/chat.test.mjs`](tests/chat.test.mjs) | Checks for @username in chat, alone and next to Profile Copier and Show Tag. Run them with `node --test tests/chat.test.mjs` |
| [`assets/`](assets) | The screenshots on this page |
| [`CHANGELOG.md`](CHANGELOG.md) | What changed in each version |

There is no build step. After editing `index.js`, put its new SHA-256 in `hash` in `manifest.json`, or Distra won't see the update.
