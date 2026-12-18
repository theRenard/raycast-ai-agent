---
title: "A conversation with a memory"
date: 2026-12-18
summary: "I hardened agent lifecycles and verified native session recovery with Claude and Codex inside Raycast."
tags: ["project", "raycast", "ai", "typescript", "acp", "testing"]
status: "published"
period:
  from: 2026-12-18
  to: 2026-12-18
commits:
  from: "ddb5ab3"
  to: "0e360ef"
  count: 2
reconstructed: false
generated: true
---

The extension already had a history, but reopening a chat meant starting a fresh ACP session and inserting a shortened transcript into the prompt. That worked for simple questions. An agent's actual session can hold a great deal more context, including things that never made it into the saved conversation.

I decided to sort out the underlying process management before adding more interface features. Startup now has a timeout, abandoned initialisations are cancelled, and a broken connection can be recovered. If an agent ignores the stop request, the client closes it. I also made prompt-specific permission handling reject ACP tool requests by default for quick text actions, even when the global preference would allow them. An agent can still have internal tools outside the client's permission mechanism.

Then I saved the agent's real session identifier, the agent type and its working directory alongside the local conversation. The handshake tells the client which session features the adapter supports. It can try `session/resume`, then `session/load` when advertised. If the original session cannot be restored, the previous transcript mechanism remains available.

```ts
        const methods: ("session/resume" | "session/load")[] = [];
        if (init.agentCapabilities?.sessionCapabilities?.resume) methods.push("session/resume");
        if (init.agentCapabilities?.loadSession) methods.push("session/load");
        for (const method of methods) {
          agent.sessionId = resume.sessionId;
          try {
            const response = await Promise.race([
              connection.agent.request<acp.LoadSessionResponse | null>(
                method,
                { sessionId: resume.sessionId, cwd, mcpServers: [] },
                requestOptions,
              ),
              spawnError,
            ]);
            agent.resumed = true;
            if (response?.configOptions) agent.configOptions = toConfigOptions(response.configOptions);
            break;
```

The simulated agent tests cover startup cancellation, crashes, ignored stop requests, permission decisions and session recovery. All thirteen automated tests passed. I also checked the actual Claude and Codex adapters with my existing logins.

The Raycast window refused to cooperate with the graphical automation. I temporarily put a test inside the extension itself. It saved two short synthetic conversations, closed the Raycast window through its API, reopened a command and read the real local history. Both agents returned the token they had been asked to remember, and both retained their original session identifier. The graphical interaction itself remains to be checked by hand. I removed the diagnostic code and rebuilt the extension.

The publication checks found advisories in two transitive dependencies. I updated the affected packages, reran the checks and included the ACP test suite in CI. The dependency audit came back clean.

I am leaving the interface improvements for another round. Attachments, a clearer agent status and easier access to the working directory are the priorities we discussed. With the session behaviour checked, I have a more reliable foundation to work on.
