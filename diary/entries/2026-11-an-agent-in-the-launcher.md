---
title: "An agent in the launcher"
date: 2026-11-16
summary: "I brought Claude and Codex into Raycast through ACP, with quick text actions, follow-ups and the accounts I already use."
tags: ["project", "raycast", "ai", "typescript", "acp"]
status: "published"
period:
  from: 2026-11-16
  to: 2026-11-16
commits:
  from: "58afcc4"
  to: "dc79029"
  count: 14
reconstructed: false
generated: true
cover: "assets/raycast-chat.png"
---

I wanted to bring the agents I already use into Raycast. Sometimes all I need is to explain a regular expression, fix a sentence or ask a quick question. A small launcher window seems like a natural place for that.

The Agent Client Protocol (ACP) gives the extension a common way to talk to Claude and Codex. Raycast starts the selected adapter as a child process and uses JSON-RPC over its standard input and output. The adapter can use the Claude Code or Codex account that is already signed in. I also left a custom command preference, so another compatible agent can join the party.

![The Codex chat showing a code answer and context usage](assets/raycast-chat.png)

The client uses the ACP SDK for the initial handshake and session. The same session stays alive while I ask follow-up questions. The interface uses Raycast's native search field for input, a list of turns and a detail panel for the answer.

```ts
    const init = await Promise.race([
      connection.agent.request("initialize", {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: "raycast-acp", version: "0.1.0" },
      }),
      spawnError,
    ]);
    void init;

    agent.session = await Promise.race([connection.agent.buildSession(cwd).start(), spawnError]);
    agent.configOptions = toConfigOptions(agent.session.newSessionResponse.configOptions);
    return agent;
```

A chat is only half of the idea. There are dedicated commands for summarising, translating, fixing grammar and explaining selected text, as well as a library of editable prompts. Clipboard and Finder attachments fit into the chat, and answers can be saved for later.

![The extension's selection, conversation and prompt commands](assets/raycast-commands.png)

![The actions menu with answer shortcuts](assets/raycast-actions.png)

I added automated dependency updates, CI, security scanning and an MIT licence. Even the screenshots needed a small correction: Raycast's linter interprets the metadata directory as Store artwork, and my screenshots had other plans. They moved into the documentation folder, where they could be screenshots in peace.

The result is already a reasonably busy little extension, given that its entire conversation takes place inside a launcher.
