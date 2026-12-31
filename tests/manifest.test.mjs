import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AGENT_MARKERS } from "../lib/terminal.mjs";
import { root } from "./helpers/genericity-patterns.mjs";
import { kitModule } from "./helpers/kit.mjs";

const manifests = kitModule("plugins/manifest.mjs");
const sessions = kitModule("agent-session.mjs");

test("the kit accepts mca-plugin.json", manifests.options, async () => {
  const { parseManifest } = await manifests.load();
  const parsed = parseManifest(readFileSync(join(root, "mca-plugin.json")));
  assert.equal(parsed.reason, undefined);
  assert.equal(parsed.ok, true);
});

test("the agent markers match the kit's", sessions.options, async () => {
  const { agentMarkers } = await sessions.load();
  const everything = new Proxy({}, { get: () => "1" });
  assert.deepEqual(agentMarkers(everything), AGENT_MARKERS);
});

test("package.json and mca-plugin.json carry one version", () => {
  const version = (file) =>
    JSON.parse(readFileSync(join(root, file), "utf8")).version;
  assert.equal(version("mca-plugin.json"), version("package.json"));
});

test("install picks the usual choices and starts the setup", () => {
  const manifest = JSON.parse(
    readFileSync(join(root, "mca-plugin.json"), "utf8"),
  );
  const settings = Object.fromEntries(
    manifest.requires.map((item) => [item.key ?? item.name, item]),
  );
  assert.equal(manifest.afterInstall, "setup");
  assert.equal(manifest.minKit, "0.3.8");
  assert.equal(settings.transport.default, "ntfy");
  assert.deepEqual(
    Object.keys(settings.transport.labels),
    settings.transport.choices,
  );
  assert.equal(settings.server.default, "https://ntfy.sh");
  assert.equal(settings.topic.generate, true);
});
