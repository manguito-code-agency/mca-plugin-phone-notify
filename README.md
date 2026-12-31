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

Installing it turns agent pings on. The kit calls the plugin while `gates.notify.command` is empty; if you set your own command there, pings stay as you had them and the install says so.

## Install

```sh
mca plugin add phone-notify
```

If `mca` is not found, run it as `node <engine>/current/bin/mca.mjs`, the line `mca init` prints; by default `<engine>` is `~/Documents/Projects/.manguito-code-agency`.

In your own terminal you can press Enter through it:

1. The usual choice is the free [ntfy](https://ntfy.sh) app, with a long random topic made for you. The install shows the topic.
2. Setup starts by itself. On your phone, get the ntfy app, tap + and type that topic.
3. Press Enter to send a test ping.

For a webhook or your own ntfy server you also type its address. A script, an agent or `--yes` needs every setting given with `--plugin-config`; pings then stay off, and the install prints the line to run.

## Requirements

- mca 0.3.8 or newer.
- Node 22 or newer.
- For `ntfy`: the server only, without the topic and without a path (ntfy cannot be hosted under a sub-path), and the topic. For `webhook`: an address. Both must be `https`; plain `http` is accepted only for `localhost` or a private network IP address. Over plain `http`, others on that network can read your topic, token and text.
- For `adb`: `adb` (Android platform tools) on your `PATH`, and a phone that has allowed this computer.

**An ntfy topic works like a password.** Anyone who knows it can read your pings and send you fake ones, so use a long random one. A webhook address often holds a secret too. Do not paste either into a repository, an issue or a chat. A value passed with `--plugin-config` can stay in your shell history.

## Setup

```sh
node .agents/core/bin/mca.mjs plugin phone-notify setup
node .agents/core/bin/mca.mjs plugin phone-notify test
```

Setup runs by itself after an install in your own terminal. Run it again any time; running it twice is fine.

`setup` says how to get the pings on your phone. For your own ntfy server it asks for an access token if none is saved, typed without echo (Enter skips it). `setup --token` asks on any ntfy server, where Enter keeps the saved one and `-` removes it. It sends one test ping when you say yes (Enter), never without an answer. Nothing is saved until the questions are answered, and Ctrl-C there stops with nothing changed. If an ntfy server then refuses the test ping's sign-in (401 or 403), `setup` asks for the token once more.

The topic is shown in full only in your terminal, by the install and by `setup`. Elsewhere topics and addresses are masked: of a host name only the last two parts are shown.

`test` checks the settings and sends nothing; for `adb` it lists the connected devices. `test --send` sends a ping.

If agent pings are off in a folder, `setup` and `test --send` say so. Run `mca plugin update phone-notify` in your own terminal and answer `y` to turn them on.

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

- Settings: `~/.config/mca/phone-notify.json` (`%APPDATA%\mca\phone-notify.json` on Windows). The kit writes your choices; `setup` adds the access token, with the file mode set to 0600. When you install in your own terminal, the kit turns on `gates.notify.enabled` in `.agents/kit.json`; removing the plugin turns it off again only if the install turned it on. The token is sent only to the server it was saved for.
- The plugin's own code writes nothing in your workspace or repositories.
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
