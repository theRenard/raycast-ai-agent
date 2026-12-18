import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const values = new Map();
globalThis.testStorage = {
  getItem: async (key) => {
    await delay(5);
    return values.get(key);
  },
  setItem: async (key, value) => {
    await delay(5);
    values.set(key, value);
  },
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@raycast/api") {
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const LocalStorage = globalThis.testStorage; export const showToast = () => {}; export const Toast = {};",
      };
    }
    return next(specifier, context);
  },
});
const { upsertConversation } = await import("../src/lib/store.ts");
const conversation = (id, session) => ({
  id,
  title: id,
  agent: "Codex",
  updatedAt: 1,
  turns: [{ prompt: "hello", answer: "world" }],
  ...(session ? { session } : {}),
});

test("concurrent history saves preserve legacy and native-session conversations", async () => {
  const legacy = conversation("legacy");
  values.set("conversations", JSON.stringify([legacy]));
  const reference = { sessionId: "native", kind: "codex", cwd: "/tmp", adapter: "hash" };
  const native = conversation("native", reference);
  const other = conversation("other");
  await Promise.all([upsertConversation(native), upsertConversation(other)]);
  assert.deepEqual(JSON.parse(values.get("conversations")), [other, native, legacy]);
  const updated = { ...native, turns: [...native.turns, { prompt: "follow-up", answer: "response" }] };
  await upsertConversation(updated);
  assert.deepEqual(JSON.parse(values.get("conversations")), [updated, other, legacy]);
});

test("corrupt history is preserved and a later save can recover", async () => {
  values.set("conversations", "invalid JSON");
  await assert.rejects(upsertConversation(conversation("new")), SyntaxError);
  assert.equal(values.get("conversations"), "invalid JSON");
  values.delete("conversations");
  await upsertConversation(conversation("new"));
  assert.equal(JSON.parse(values.get("conversations"))[0].id, "new");
});
