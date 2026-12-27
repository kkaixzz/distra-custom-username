# Custom Username for Distra

A small plugin for [Distra](https://github.com/Distra-client/Distra-iOS), the Discord client mod for iOS. It changes how **your own** username and display name look on your device.

**Only you see the change.** Your Discord account is not touched, and everyone else still sees your real name.

## Install

1. In Distra, open the plugins page and choose to install a plugin.
2. Paste this in the **Plugin URL** box:

   ```
   https://raw.githubusercontent.com/kkaixzz/distra-custom-username/main/
   ```

3. Tap Install and make sure the plugin is on.

This is a folder address, so opening it in a browser shows an error. That is normal: Distra adds `manifest.json` itself.

## Set your name

1. Open the settings of **Custom Username** in Distra.
2. Type a **Username**. This is the @name on your profile.
3. If you have a display name, fill in **Display name** too. Discord shows that one in chat, member lists and mentions.
4. Tap **Save**.
5. If a chat that was already open still shows the old name, tap **Reload Discord**.

Names are saved and come back after a restart. They can be up to 32 characters.

## Go back to your real name

Tap **Use my real name**, or clear a field and tap Save. Turning the plugin off or removing it also brings your real name back.

## Where it changes

| Place | Name used |
| --- | --- |
| Your profile and the You tab | Display name and username |
| Your messages | Display name, or username if you have none |
| Member lists | Display name, or username if you have none |
| Mentions of you | Display name, or username if you have none |

## Known limits

- **Server nicknames win.** If you have a nickname in a server, Discord shows that nickname there.
- **The account settings and edit forms show your real name.** This is on purpose, so the custom name cannot be saved to your account.
- **Mentioning yourself writes your real @username in the message box.** Discord needs it to make the mention work. The sent message shows the custom name to you.
- Push notifications are made by Discord's servers and can show your real name.
- Screens that read the username directly, without Discord's shared name functions, keep the real name.
- Names on screens that are already open may need a reload.
- It uses Discord's internal functions. The names were checked against decompiled Discord code and the Distra source, not on a phone. A Discord update can break it. The settings page then shows a "Problem" row.

## Privacy

The plugin makes no network requests and does not read your token. It passes a stand-in with the custom name to the functions that draw names, and leaves the stored account data alone. While Discord builds text that can be sent (mentions, message edits, the suggested name of a new server), the plugin steps aside and the real name is used.

## For developers

`manifest.json` and `index.js` are the whole plugin (Vendetta format, no build step). `node tests/test.js` runs the mocked checks. After a change to `index.js`, put its new SHA-256 in `hash` in `manifest.json`, because Distra uses that to notice updates.
