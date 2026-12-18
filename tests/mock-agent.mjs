import { createInterface } from "node:readline";

const mode = process.argv[2];
const lines = createInterface({ input: process.stdin });
let promptId;
let sessionId = `session-${process.pid}`;
const capabilities =
  mode === "both"
    ? { loadSession: true, sessionCapabilities: { resume: {} } }
    : mode === "resume"
      ? { sessionCapabilities: { resume: {} } }
      : ["load", "lost"].includes(mode)
        ? { loadSession: true }
        : {};
const send = (message) => console.log(JSON.stringify({ jsonrpc: "2.0", ...message }));
const respond = (id, result) => send({ id, result });

for await (const line of lines) {
  const message = JSON.parse(line);
  switch (message.method) {
    case "initialize":
      if (mode !== "hang")
        respond(message.id, { protocolVersion: 1, agentCapabilities: capabilities, authMethods: [] });
      break;
    case "session/new":
      respond(message.id, { sessionId });
      break;
    case "session/load":
    case "session/resume":
      if (mode === "lost" || (mode === "both" && message.method === "session/resume")) {
        send({ id: message.id, error: { code: -32002, message: "Session not found" } });
        break;
      }
      sessionId = message.params.sessionId;
      if (message.method === "session/load") {
        send({
          method: "session/update",
          params: {
            sessionId,
            update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "replayed history" } },
          },
        });
      }
      respond(message.id, {});
      break;
    case "session/prompt":
      promptId = message.id;
      if (mode === "exit") process.exit(1);
      if (["load", "resume", "both", "lost", "unsupported"].includes(mode)) {
        send({
          method: "session/update",
          params: {
            sessionId,
            update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: message.params.sessionId } },
          },
        });
        respond(promptId, { stopReason: "end_turn" });
      }
      if (mode === "permission") {
        send({
          id: 100,
          method: "session/request_permission",
          params: {
            sessionId,
            toolCall: { toolCallId: "tool", title: "Run command" },
            options: [
              { optionId: "always", kind: "allow_always", name: "Always allow" },
              { optionId: "once", kind: "allow_once", name: "Allow once" },
              { optionId: "reject", kind: "reject_once", name: "Reject" },
            ],
          },
        });
      }
      break;
    case "session/cancel":
      if (mode !== "ignore-cancel") respond(promptId, { stopReason: "cancelled" });
      break;
    default:
      if (message.id === 100) {
        send({
          method: "session/update",
          params: {
            sessionId,
            update: {
              sessionUpdate: "agent_message_chunk",
              content: { type: "text", text: message.result.outcome.optionId },
            },
          },
        });
        respond(promptId, { stopReason: "end_turn" });
      }
  }
}
