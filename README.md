# AI Agent (ACP) for Raycast

Talks to Claude, Codex (ChatGPT) or any ACP agent over the [Agent Client Protocol](https://agentclientprotocol.com), the same way Zed does: the extension spawns the agent's ACP adapter as a child process and speaks JSON-RPC to it over stdio. The adapters use your existing Claude Code or ChatGPT login, so you don't need an API key.

![Chat with usage sidebar, agent and model dropdown](docs/screenshots/chat-usage.png)

![Actions menu: copy, paste, save, regenerate, attachments](docs/screenshots/actions.png)

![All commands in Raycast](docs/screenshots/commands.png)

## Commands

- **Ask AI Agent**: chat. Type in the search bar, press Enter. Selected text is attached automatically (preference). Actions: copy/paste/save answer (⌘S), regenerate (⌘R), attach selection (⌘T), clipboard (⌘B) or Finder files and images (⌘F), new conversation (⌘N), history (⌘H), stop (⌘.). The Agent submenu switches mode, model and thinking level live, whatever the agent offers.
- **Browser tabs** (needs the [Raycast Browser Extension](https://www.raycast.com/browser-extension), not available on Windows): ⇧⌘T attaches the current tab as markdown, or pick any open tab from "Attach Browser Tab…". **Summarize Webpage** summarizes the active tab, and custom prompts can use `{browser-tab}`.
- **AI Agent Conversations**: past chats, saved locally. Resuming reopens the original ACP session when the agent supports loading or resuming sessions. If the stored session is unavailable, the extension starts a fresh session with the recent transcript as context. Removing a conversation from history removes its local Raycast record. The agent manages its own saved sessions.
- **Saved Answers**: answers saved with ⌘S.
- **Run Prompt / Manage Prompts**: your own prompts with `{selection}`, `{clipboard}` and `{browser-tab}` variables, optional "Replace Selection", and tool permission requests rejected by default.
- **Summarize / Fix Grammar / Translate / Explain Selected Text**: act on the selected text. Try Again with ⌘R.

## Setup

```sh
npm install
npm run dev        # opens in Raycast in dev mode
```

Requirements: Node 22.22.2+, and a login for the agent you pick: Claude Code (`claude` → `/login`) or Codex (`codex login`), or set the optional API key preference.

## Preferences

- **Agent**: Claude (`@agentclientprotocol/claude-agent-acp`), Codex (`@agentclientprotocol/codex-acp`) or Custom.
- **Agent Command**: used only for Custom, e.g. `gemini --experimental-acp`, or a globally installed adapter for faster startup.
- **Extra PATH**: Raycast doesn't load your shell profile, so add the folder holding `node`/`npx` if they're not in `/opt/homebrew/bin` or `/usr/local/bin` (e.g. your nvm folder).
- **Working Directory**: where the agent runs, which determines which files it can see.
- **Tool Permissions**: ask, always allow, or always reject ACP tool permission requests. The text and webpage commands reject these requests by default even if the global setting is `Always allow`. Agents may have internal tools that do not request client permission.

## Checks

```sh
npm test             # tests with a simulated ACP agent
npm run lint
npm run build
```

## Layout

- `src/lib/acp.ts`: spawns the agent, ACP handshake (`initialize` → `session/new`, `session/load`, or `session/resume`), streams `session/update`, handles `session/request_permission`
- `src/lib/useAgent.ts`: React hook that keeps one agent/session per open command
- `src/ask-agent.tsx` + `src/lib/Chat.tsx`: chat UI
- `src/lib/SelectionCommand.tsx` + `src/*-selection.tsx`, `fix-grammar.tsx`: text actions
