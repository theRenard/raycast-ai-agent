import { LocalStorage, showToast, Toast } from "@raycast/api";
import { useCallback, useEffect, useState } from "react";
import type { SessionReference } from "./acp";

export type StoredTurn = { prompt: string; answer: string };
export type Conversation = {
  id: string;
  title: string;
  agent: string;
  session?: SessionReference;
  updatedAt: number;
  turns: StoredTurn[];
};
export type SavedAnswer = { id: string; prompt: string; answer: string; savedAt: number };
export type PromptTemplate = {
  id: string;
  title: string;
  /** May contain {selection} and {clipboard}. */
  prompt: string;
  /** Offer "Replace Selection" for the result. */
  replace?: boolean;
  /** Let tool permission requests follow global preferences. Off by default. */
  allowTools?: boolean;
};

const MAX_CONVERSATIONS = 50;

const listeners = new Map<string, Set<(value: unknown) => void>>();
const pendingWrites = new Map<string, Promise<unknown>>();

async function read<T>(key: string, fallback: T): Promise<T> {
  const raw = await LocalStorage.getItem<string>(key);
  return raw ? (JSON.parse(raw) as T) : fallback;
}

/** Serialize read/modify/write operations within this command's process. */
function modify<T>(key: string, fallback: T, update: (previous: T) => T): Promise<T> {
  const previous = pendingWrites.get(key) ?? Promise.resolve();
  const operation = previous
    .catch(() => undefined)
    .then(async () => {
      const next = update(await read(key, fallback));
      await LocalStorage.setItem(key, JSON.stringify(next));
      listeners.get(key)?.forEach((listener) => listener(next));
      return next;
    });
  pendingWrites.set(key, operation);
  const clear = () => {
    if (pendingWrites.get(key) === operation) pendingWrites.delete(key);
  };
  operation.then(clear, clear);
  return operation;
}

export const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** A small persisted-list hook: `items` loads asynchronously, `update` writes through. */
export function useStoredList<T>(key: string, fallback: T[] = []) {
  const [items, setItems] = useState<T[]>(fallback);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let mounted = true;
    let changed = false;
    const apply = (value: unknown) => {
      changed = true;
      setItems(value as T[]);
      setLoading(false);
    };
    const subscribers = listeners.get(key) ?? new Set<(value: unknown) => void>();
    subscribers.add(apply);
    listeners.set(key, subscribers);
    read<T[]>(key, fallback)
      .then((value) => {
        if (mounted && !changed) apply(value);
      })
      .catch((error) => {
        if (mounted && !changed) {
          setLoading(false);
          showToast({ style: Toast.Style.Failure, title: "Couldn't load saved data", message: String(error) });
        }
      });
    return () => {
      mounted = false;
      subscribers.delete(apply);
      if (!subscribers.size) listeners.delete(key);
    };
  }, [key]);
  const update = useCallback((fn: (prev: T[]) => T[]) => modify(key, fallback, fn), [key]);
  return { items, loading, update };
}

export async function upsertConversation(c: Conversation) {
  await modify<Conversation[]>("conversations", [], (all) =>
    [c, ...all.filter((x) => x.id !== c.id)].slice(0, MAX_CONVERSATIONS),
  );
}

export async function saveAnswer(prompt: string, answer: string) {
  await modify<SavedAnswer[]>("saved-answers", [], (all) => [
    { id: newId(), prompt, answer, savedAt: Date.now() },
    ...all,
  ]);
}

export const DEFAULT_PROMPTS: PromptTemplate[] = [
  {
    id: "improve",
    title: "Improve Writing",
    prompt:
      "Improve the clarity and flow of this text. Keep the meaning and language. Output only the result.\n\n{selection}",
    replace: true,
  },
  {
    id: "reply",
    title: "Draft a Reply",
    prompt: "Draft a concise, friendly reply to this message. Output only the reply.\n\n{selection}",
  },
  {
    id: "tests",
    title: "Write Tests",
    prompt: "Write unit tests for this code. Output only code.\n\n{selection}",
  },
  {
    id: "summarize-page",
    title: "Summarize Webpage",
    prompt: "Summarize this web page in a few bullet points, then list any action items or key facts.\n\n{browser-tab}",
  },
  {
    id: "clipboard",
    title: "Explain Clipboard",
    prompt: "Explain this simply:\n\n{clipboard}",
  },
];

export const PROMPTS_KEY = "prompts";
