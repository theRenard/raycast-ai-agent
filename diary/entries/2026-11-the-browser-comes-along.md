---
title: "The browser comes along"
date: 2026-11-26
summary: "Open browser tabs become context for chat, reusable prompts and a one-command webpage summary."
tags: ["project", "raycast", "ai", "typescript", "acp"]
status: "published"
period:
  from: 2026-11-26
  to: 2026-11-26
commits:
  from: "b577133"
  to: "b577133"
  count: 1
reconstructed: false
generated: true
---

The chat could already take text from the clipboard or selected files. A webpage seemed like a sensible addition, especially for the sort of quick questions that send me to a documentation tab. Copying an entire page into the clipboard is perfectly possible, but it does rather defeat the point of having a launcher full of shortcuts.

I used the Browser Extension API provided by Raycast. It can obtain the open tabs and retrieve readable Markdown from a selected page. This means the chat can offer two different actions: attach the active tab immediately, or pick another tab from a submenu. The page title and URL travel with the content, so the agent has some idea of where the text came from.

```ts
export async function browserPage(tabId?: number): Promise<{ title: string; url: string; markdown: string }> {
  const [markdown, tabs] = await Promise.all([
    BrowserExtension.getContent({ format: "markdown", ...(tabId != null ? { tabId } : {}) }),
    BrowserExtension.getTabs().catch(() => []),
  ]);
  const tab = tabId != null ? tabs.find((t) => t.id === tabId) : tabs.find((t) => t.active);
  if (!markdown.trim()) throw new Error("The page has no readable content");
  return {
    title: tab?.title || tab?.url || "Browser tab",
    url: tab?.url ?? "",
    markdown: markdown.length > MAX_PAGE ? `${markdown.slice(0, MAX_PAGE)}\n\n[truncated]` : markdown,
  };
}
```

A page is potentially enormous, so the Markdown attachment is limited to 60,000 characters, with a truncation marker if it exceeds the limit. The browser actions are offered when the API is accessible. There is also an error for pages that contain no readable text.

I added a separate Summarize Webpage command and a `{browser-tab}` placeholder for custom prompts. A saved prompt can now work with selected text, clipboard content or the current page. That makes browser context available through the same mechanisms as the other quick actions.

The extension still relies on the user's Raycast Browser Extension for this piece. I like that the browser integration fits into the existing chat without another dedicated interface. The open page is just another attachment, and the same agent can answer a follow-up about it.
