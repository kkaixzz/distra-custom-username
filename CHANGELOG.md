# Changelog

## 1.2.1 (2026-12-27)

Fix: **Show @username** could stay invisible in chat.

- Your own messages now always get the tag. Before, it was left out when your name and username were the same, for example the same emoji.
- Chats that are already open now change right away, for the tag and for your names. Before, only new messages did.
- The settings show **@username status**: whether it works, what is missing, or the error. Tap it to check again.
- The tag is only on your own messages now. **On other people's messages too** is a new switch, off by default.
- If Discord's message list is not ready at startup, the plugin looks again.

Tested with simulated checks that follow Discord's real chat code. Not yet confirmed on a real iPhone.

## 1.2.0 (2026-12-27)

New: @username in chat, and it now works together with Profile Copier.

- **Show @username**, off by default. It adds the username after names above messages, like `lool (@zen)`. Yours shows your custom username.
- With [Profile Copier](https://github.com/kkaixzz/profile-copier) 1.1.0 or newer, the names you type here win. Copied names show only while both fields here are empty.
- There is one tag per name, even if the switch is on in both plugins or Cynosphere's Show Tag is on too.

Tested with simulated checks only, not yet on a real iPhone.

## 1.1.0 (2026-12-27)

New: community names. People who use this plugin can see each other's custom names.

- **Share my names**, off by default. It gives you a **Copy community tag** button for invisible text to paste at the end of your About Me. The plugin never edits your profile.
- **See community names**, on by default. Names appear after you open someone's profile.
- Community names always end in ✦, and the person's real username stays readable on their profile.
- The settings show whether the tag fits in your About Me.
- **Copy my About Me without the tag** helps you stop sharing.
- The version now shows in Distra's plugin details.

Tested with simulated checks only, not yet between two real accounts.

## 1.0.0 (2026-12-27)

First version.

- Set your own username and display name, only on your device.
- **Use my real name** button to undo it, and **Reload Discord** for chats that still show the old name.
- Mentions, message edits and the suggested name for a new server keep using your real name.
- The settings show a "Problem" row if Discord changes something the plugin needs.

[Release 1.2.1](https://github.com/kkaixzz/distra-custom-username/releases/tag/v1.2.1) | [Release 1.2.0](https://github.com/kkaixzz/distra-custom-username/releases/tag/v1.2.0) | [Release 1.1.0](https://github.com/kkaixzz/distra-custom-username/releases/tag/v1.1.0) | [Release 1.0.0](https://github.com/kkaixzz/distra-custom-username/releases/tag/v1.0.0)
