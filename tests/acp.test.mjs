import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

const fixture = fileURLToPath(new URL("./mock-agent.mjs", import.meta.url));
let mode = "permission";
let policy = "allow";
let confirmations = 0;
globalThis.testRaycast = {
  getPreferenceValues: () => ({ agentCommand: `node '${fixture}' ${mode}`, permissionPolicy: policy }),
  confirmAlert: async () => {
    confirmations++;
    return true;
  },
};
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@raycast/api") {
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const { getPreferenceValues, confirmAlert } = globalThis.testRaycast; export const Alert = { ActionStyle: { Cancel: 'cancel' } };",
      };
    }
    return next(specifier, context);
  },
});
const { AcpAgent } = await import("../src/lib/acp.ts");

async function runPermission(t, allowTools, permissionPolicy) {
  mode = "permission";
  policy = permissionPolicy;
  confirmations = 0;
  const agent = await AcpAgent.start("custom", { allowTools });
  t.after(() => agent.dispose());
  const events = [];
  assert.equal(await agent.prompt("hello", (event) => events.push(event)), "end_turn");
  return events.find((event) => event.type === "text").text;
}

test("text-only command rejects permission even with global allow", async (t) => {
  assert.equal(await runPermission(t, false, "allow"), "reject");
  assert.equal(confirmations, 0);
});

test("ask policy prefers a one-time approval", async (t) => {
  assert.equal(await runPermission(t, true, "ask"), "once");
  assert.equal(confirmations, 1);
});

test("abort during initialization rejects the startup", async () => {
  mode = "hang";
  const controller = new AbortController();
  const startup = AcpAgent.start("custom", { signal: controller.signal });
  await delay(50);
  controller.abort();
  await assert.rejects(startup, { name: "AbortError" });
});

test("cancel ends the active prompt and permits cancelling another prompt", async (t) => {
  mode = "cancel";
  const agent = await AcpAgent.start("custom");
  t.after(() => agent.dispose());
  for (let i = 0; i < 2; i++) {
    const prompt = agent.prompt("hello", () => {});
    await agent.cancel();
    assert.equal(await prompt, "cancelled");
  }
});

test("agent process exit rejects the prompt", async (t) => {
  mode = "exit";
  const agent = await AcpAgent.start("custom");
  t.after(() => agent.dispose());
  await assert.rejects(agent.prompt("hello", () => {}));
  assert.equal(agent.closed, true);
});

test("stop disposes a session whose agent ignores cancellation", async (t) => {
  mode = "ignore-cancel";
  const agent = await AcpAgent.start("custom");
  t.after(() => agent.dispose());
  const prompt = agent.prompt("hello", () => {});
  await agent.cancel();
  await assert.rejects(prompt);
  assert.equal(agent.closed, true);
});

for (const capability of ["load", "resume", "both"]) {
  test(`native ${capability} reuses the saved session and streams only the new turn`, async (t) => {
    mode = capability;
    const first = await AcpAgent.start("custom");
    const reference = first.reference;
    first.dispose();
    const agent = await AcpAgent.start("custom", { resume: reference });
    t.after(() => agent.dispose());
    assert.equal(agent.resumed, true);
    assert.deepEqual(agent.reference, reference);
    const chunks = [];
    await agent.prompt("follow-up", (event) => chunks.push(event));
    assert.deepEqual(chunks, [{ type: "text", text: reference.sessionId }]);
  });
}

for (const capability of ["lost", "unsupported"]) {
  test(`a ${capability} native session falls back to a new session`, async (t) => {
    mode = capability;
    const first = await AcpAgent.start("custom");
    const reference = first.reference;
    first.dispose();
    const agent = await AcpAgent.start("custom", { resume: reference });
    t.after(() => agent.dispose());
    assert.equal(agent.resumed, false);
    assert.notEqual(agent.reference.sessionId, reference.sessionId);
    const chunks = [];
    await agent.prompt("follow-up", (event) => chunks.push(event));
    assert.deepEqual(chunks, [{ type: "text", text: agent.reference.sessionId }]);
  });
}
