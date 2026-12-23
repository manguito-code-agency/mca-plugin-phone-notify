import { test } from "node:test";
import assert from "node:assert/strict";
import { setup } from "../lib/commands.mjs";
import { readSettings } from "../lib/store.mjs";
import { fakeDeps, fakeRequest, sandbox } from "./helpers/fakes.mjs";

const SAVED = {
  transport: "webhook",
  url: "https://hooks.example.com/abc",
  server: "https://ntfy.example.com",
  topic: "secret-topic",
};
const chose = (transport) => JSON.stringify({ transport });

const rows = [
  ["the workspace chose", chose("ntfy"), "ntfy"],
  ["no variable", undefined, "webhook"],
  ["an unreadable variable", "{", "webhook"],
  ["a variable that is no object", "null", "webhook"],
  ["a value that is not allowed", chose("sms"), "webhook"],
];

for (const [name, choices, transport] of rows) {
  test(`transport with ${name}`, (t) => {
    const env = { ...sandbox(t, SAVED).env, MCA_PLUGIN_CHOICES: choices };
    assert.equal(readSettings(env).values.transport, transport);
  });
}

test("setup never writes the workspace's choice to the file", async (t) => {
  const box = sandbox(t, SAVED);
  const env = { ...box.env, MCA_PLUGIN_CHOICES: chose("ntfy") };
  const deps = fakeDeps(env, {
    request: fakeRequest().request,
    answers: ["tk_value", "n"],
  });
  assert.equal(await setup([], deps), 0);
  assert.equal(box.stored().token, "tk_value");
  assert.equal(box.stored().transport, "webhook");
});
