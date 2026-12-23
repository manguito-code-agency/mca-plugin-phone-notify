import { test } from "node:test";
import assert from "node:assert/strict";
import { noteFrom, send } from "../lib/send.mjs";
import { settingsProblem } from "../lib/settings.mjs";
import { fakeDeps, fakeRequest } from "./helpers/fakes.mjs";

const ntfy = {
  transport: "ntfy",
  server: "https://ntfy.example.com",
  topic: "secret-topic-42",
};
const webhook = {
  transport: "webhook",
  url: "https://hooks.example.com/T000/secret-part?key=hidden",
};
const transports = [ntfy, webhook];
const note = noteFrom({
  title: 'a"\nb\u0007',
  message: "$(id) `x` 'y' \\z\r\nnext",
});

const sent = [
  [ntfy, ntfy.server, { topic: ntfy.topic }],
  [webhook, webhook.url, {}],
];

for (const [settings, address, extra] of sent) {
  test(`${settings.transport} posts hostile text as JSON data`, async () => {
    const fake = fakeRequest();
    const deps = fakeDeps({}, { request: fake.request });
    const result = await send(note, settings, deps);
    assert.equal(result.status, "done");
    const [{ url, options, body }] = fake.calls;
    assert.equal(url, address);
    assert.equal(options.method, "POST");
    assert.equal(options.headers.authorization, undefined);
    assert.deepEqual(body, {
      ...extra,
      title: 'a" b',
      message: "$(id) `x` 'y' \\z  next",
    });
  });
}

const replies = [
  [{ status: 204 }, null],
  [{ status: 301 }, /redirected/],
  [{ status: 307 }, /redirected/],
  [{ status: 401 }, /refused the sign-in \(401\)/],
  [{ status: 403 }, /refused the sign-in \(403\)/],
  [{ status: 429 }, /answered 429/],
  [{ status: 500 }, /answered 500/],
  [{ fail: "getaddrinfo" }, /could not be reached/],
  [{ hang: true }, /no answer within 0\.02 s/],
];

for (const settings of transports) {
  for (const [behaviour, reason] of replies) {
    const name = JSON.stringify(behaviour);
    test(`${settings.transport} with a server that does ${name}`, async () => {
      const fake = fakeRequest(behaviour);
      const deps = fakeDeps({}, { request: fake.request, timeoutMs: 20 });
      const result = await send(note, settings, deps);
      assert.equal(fake.calls.length, 1);
      assert.equal(result.status, reason ? "refused" : "done");
      if (reason) assert.match(result.reason, reason);
      assert.doesNotMatch(JSON.stringify(result), /secret|hidden|example/);
    });
  }
}

const tokens = [
  ["for this server", "https://ntfy.example.com", "Bearer tk_value"],
  ["saved for another server", "https://other.example.com", undefined],
  ["saved with no server", undefined, undefined],
];

for (const [name, tokenFor, expected] of tokens) {
  test(`ntfy token ${name}`, async () => {
    const fake = fakeRequest();
    const settings = { ...ntfy, token: "tk_value", tokenFor };
    await send(note, settings, fakeDeps({}, { request: fake.request }));
    assert.equal(fake.calls[0].options.headers.authorization, expected);
  });
}

const allowed = [
  "https://ntfy.sh",
  "https://host.example.com:8443/",
  "http://localhost:2586",
  "http://127.0.0.1",
  "http://10.1.2.3",
  "http://172.16.0.1",
  "http://172.31.255.1",
  "http://192.168.1.20:80",
  "http://[::1]:8080",
  "http://[fd00::1]",
];

for (const server of allowed) {
  test(`server ${server} is accepted`, () => {
    assert.equal(settingsProblem({ ...ntfy, server }), null);
  });
}

const refusedSettings = [
  {},
  { transport: "sms" },
  { transport: "toString" },
  { ...ntfy, server: undefined },
  { ...ntfy, server: "ntfy.sh" },
  { ...ntfy, server: "http://ntfy.example.com" },
  { ...ntfy, server: "http://8.8.8.8" },
  { ...ntfy, server: "http://172.32.0.1" },
  { ...ntfy, server: "http://169.254.169.254" },
  { ...ntfy, server: "http://10.0.0.1.example.com" },
  { ...ntfy, server: "http://[2001:db8::1]" },
  { ...ntfy, server: "ftp://127.0.0.1" },
  { ...ntfy, server: "https://me:pw@localhost" },
  { ...ntfy, server: "https://ntfy.example.com/?a=1" },
  { ...ntfy, server: "https://ntfy.example.com/secret-topic-42" },
  { ...ntfy, server: "https://ntfy.example.com/ntfy/" },
  { ...ntfy, topic: undefined },
  { ...ntfy, topic: "a/b" },
  { ...ntfy, topic: ["x"] },
  { ...ntfy, topic: "t".repeat(65) },
  { ...webhook, url: "http://hooks.example.com/x" },
  { ...webhook, url: "https://hooks.example.com/#secret" },
  { ...webhook, url: 7 },
];

for (const settings of refusedSettings) {
  test(`bad settings ${JSON.stringify(settings)} send nothing`, async () => {
    const fake = fakeRequest();
    const result = await send(
      note,
      settings,
      fakeDeps({}, { request: fake.request }),
    );
    assert.equal(result.status, "refused");
    assert.doesNotMatch(result.reason, /secret|example|pw/);
    assert.equal(fake.calls.length, 0);
  });
}
