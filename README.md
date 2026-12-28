<picture>
  <source media="(max-width: 767px)" srcset="docs/banner-phone.webp">
  <img src="docs/banner.webp" width="100%" alt="mca-plugin-phone-notify. Pings your phone when an agent needs you.">
</picture>

# phone-notify

A plugin for `manguito-code-agency` (mca) that sends a ping to your phone when an agent needs you.

## What it does

It gives the kit one notification job, `send`, with a title and a message. You pick how it travels:

| Transport | What happens                                                                         |
| --------- | ------------------------------------------------------------------------------------ |
| `ntfy`    | An HTTPS POST to [ntfy.sh](https://ntfy.sh) or your own ntfy server, with your topic |
| `webhook` | An HTTPS POST of `{"title": "...", "message": "..."}` to your address                |
| `adb`     | A notification posted on an Android phone connected over USB or wireless debugging   |

The kit decides when to ping. This plugin only delivers. It is Claude Code and Antigravity compatible and is never pre-ticked at install.

The kit calls it from version 0.3.1, when its notify gate is on (`gates.notify.enabled`) and `gates.notify.command` is empty. The gate is off until you turn it on.

## Install

```sh
mca plugin add phone-notify
```

`mca` is the kit's installer and is not on your PATH. Run it as `node <engine>/current/bin/mca.mjs`, the line `mca init` prints; by default `<engine>` is `~/Documents/Projects/.manguito-code-agency`.

It asks for the transport and then for its address or topic.

## Requirements

- mca 0.3.1 or newer.
- Node 22 or newer.
- For `ntfy`: the server only, without the topic and without a path (ntfy cannot be hosted under a sub-path), and the topic. For `webhook`: an address. Both must be `https`; plain `http` is accepted only for `localhost` or a private network IP address. Over plain `http`, others on that network can read your topic, token and text.
- For `adb`: `adb` (Android platform tools) on your `PATH`, and a phone that has allowed this computer.

**An ntfy topic works like a password.** Anyone who knows it can read your pings and send you fake ones, so use a long random one. A webhook address often holds a secret too. Do not paste either into a repository, an issue or a chat. A value passed with `--plugin-config` can stay in your shell history.

## Setup

```sh
node .agents/core/bin/mca.mjs plugin phone-notify setup
node .agents/core/bin/mca.mjs plugin phone-notify test
```

`setup` shows what is configured, with topics and addresses masked: of a host name only the last two parts are shown. For `ntfy` it offers to save an access token, typed without echo (Enter keeps the saved one, `-` removes it). It sends one test ping only if you answer yes. Nothing is saved until both questions are answered, and Ctrl-C stops with nothing changed.

`test` checks the settings and sends nothing; for `adb` it lists the connected devices. `test --send` sends a ping.

## Turn on agent pings

`test --send` works without this, but agents do not ping you until the gate is on. `setup` and `test --send` tell you when it is off.

1. Open `.agents/kit.json` yourself and set `gates.notify.enabled` to `true`. Agents are not allowed to edit this file.
2. In your own terminal, from the workspace folder, run `node ~/Documents/Projects/.manguito-code-agency/current/bin/mca.mjs init` (use your engine's folder if you moved it).
3. Answer yes to "Apply this plan?" and to "Use these settings from this folder?".

Pings are one-way: nothing reads messages from your topic.

## Change a setting

`setup` changes only the access token. Change anything else with `update`:

```sh
mca plugin update phone-notify --plugin-config phone-notify.topic=<new-topic>
```

The keys are `transport`, `server`, `topic` and `url`, and the flag can be repeated. When you switch the transport, `update` asks for what is still missing.

## Update

```sh
mca plugin update phone-notify
```

## Remove

```sh
mca plugin remove phone-notify
```

Your settings file stays, so delete it yourself if you saved a token in it.

## What it reads and writes

- Settings: `~/.config/mca/phone-notify.json` (`%APPDATA%\mca\phone-notify.json` on Windows). The kit writes your choices; `setup` adds the access token, with the file mode set to 0600. The token is sent only to the server it was saved for.
- Nothing is written in your workspace or repositories.
- Runs: `adb devices` and one `adb shell cmd notification post`, only for the `adb` transport. `adb` may start its own background server, which stays running.
- Contacts: only the ntfy server or webhook address you set.
- The provider also accepts the title and message as arguments or in `MCA_NOTIFY_TITLE` and `MCA_NOTIFY_MESSAGE`. It exits 0 when sent, 1 when not sent and 2 when there is no message, the request cannot be read or the job is not `send`.

## Limits

- Text for `adb` passes through the phone's own shell, so quotes, backslashes, backticks and `$` are removed, line breaks become spaces and title and message are each cut at 240 characters.
- For `ntfy` and `webhook`, control characters are removed, the title is cut at 120 characters and the message at 1000.
- With several phones connected, the first ready one gets the ping. An emulator (a serial that starts with `emulator-`) is used only when no real phone is connected, and the reply says so. An emulator connected by network address counts as a phone.
- One attempt, no queue and no retry. A send has one 10 second limit, including reading the request. A failed ping is one line saying why.
- Redirects are never followed. Set the final address.
- The server's reply body is never read; only the status counts.
- No proxy is used, even when your environment asks Node for one.
- On Windows only `adb.exe` is used.
