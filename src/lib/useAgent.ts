import { useCallback, useEffect, useRef, useState } from "react";
import { showToast, Toast } from "@raycast/api";
import { AcpAgent, AgentKind, Content, ConfigOption, TurnEvent, Usage, agentLabel, defaultAgentKind } from "./acp";
import { Conversation, StoredTurn, newId, upsertConversation } from "./store";

export type Turn = {
  prompt: string;
  answer: string;
  tools: Map<string, { title: string; status?: string }>;
  done: boolean;
  error?: string;
  /** Names of attached context items, for display. */
  attachments?: string[];
  /** Live token/cost figures, merged from the agent's usage updates. */
  usage?: Partial<Usage>;
};

type Options = {
  /** Persist the conversation to history. */
  persist?: boolean;
  /** Resume a stored conversation using its ACP session or transcript. */
  conversation?: Conversation;
  /** Start the agent immediately so settings are available before the first prompt. */
  warm?: boolean;
  allowTools?: boolean;
};

const CONTEXT_TURNS = 6;
const CONTEXT_CHARS = 1500;

function transcript(turns: StoredTurn[]): string {
  return turns
    .slice(-CONTEXT_TURNS)
    .map((t) => `User: ${t.prompt.slice(0, CONTEXT_CHARS)}\nAssistant: ${t.answer.slice(0, CONTEXT_CHARS)}`)
    .join("\n\n");
}

/** Keeps one agent process + session alive for the lifetime of a command. */
export function useAgent(options: Options = {}) {
  const agentRef = useRef<AcpAgent | null>(null);
  const starting = useRef<{ controller: AbortController; promise: Promise<AcpAgent> } | null>(null);
  const activeTurn = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  const idRef = useRef(options.conversation?.id ?? newId());
  const restored = useRef<StoredTurn[]>(options.conversation?.turns ?? []);
  const sessionRef = useRef(options.conversation?.session);
  const [turns, setTurns] = useState<Turn[]>(
    () => options.conversation?.turns.map((t) => ({ ...t, tools: new Map(), done: true })) ?? [],
  );
  const turnsRef = useRef(turns);
  const updateTurns = useCallback((update: (previous: Turn[]) => Turn[]) => {
    turnsRef.current = update(turnsRef.current);
    setTurns(turnsRef.current);
  }, []);
  const [busy, setBusy] = useState(false);
  const [agentKind, setAgentKind] = useState<AgentKind>(() => {
    if (options.conversation?.session) return options.conversation.session.kind;
    switch (options.conversation?.agent) {
      case "Claude":
        return "claude";
      case "Codex":
        return "codex";
      case "Custom agent":
        return "custom";
      default:
        return defaultAgentKind();
    }
  });
  const kindRef = useRef<AgentKind>(agentKind);
  const [settings, setSettings] = useState<ConfigOption[]>([]);
  const lastRequest = useRef<{ content: Content; display: string; attachments?: string[] } | null>(null);

  const disconnect = useCallback(() => {
    starting.current?.controller.abort();
    starting.current = null;
    agentRef.current?.dispose();
    agentRef.current = null;
  }, []);

  const getAgent = useCallback(async () => {
    if (agentRef.current && !agentRef.current.closed) return agentRef.current;
    if (agentRef.current) {
      disconnect();
      restored.current = turnsRef.current.filter((t) => t.done && t.answer && !t.error);
    }
    if (!starting.current) {
      const controller = new AbortController();
      const promise = AcpAgent.start(kindRef.current, {
        signal: controller.signal,
        allowTools: options.allowTools,
        resume: sessionRef.current,
      })
        .then((agent) => {
          if (controller.signal.aborted || !mounted.current) {
            agent.dispose();
            throw new Error("Agent startup cancelled");
          }
          agentRef.current = agent;
          if (agent.resumed) restored.current = [];
          else if (sessionRef.current && restored.current.length) {
            showToast({
              style: Toast.Style.Success,
              title: "Reopened from transcript",
              message: "The agent could not resume its original session.",
            });
          }
          setSettings(agent.configOptions);
          return agent;
        })
        .finally(() => {
          if (starting.current?.controller === controller) starting.current = null;
        });
      starting.current = { controller, promise };
    }
    return starting.current.promise;
  }, [disconnect, options.allowTools]);

  const warmAgent = useCallback(() => {
    const promise = getAgent();
    const controller = starting.current?.controller;
    promise.catch((err) => {
      if (!mounted.current || controller?.signal.aborted) return;
      showToast({ style: Toast.Style.Failure, title: `${agentLabel(kindRef.current)} failed`, message: String(err) });
    });
  }, [getAgent]);

  useEffect(() => {
    mounted.current = true;
    if (options.warm) warmAgent();
    return () => {
      mounted.current = false;
      activeTurn.current?.abort();
      activeTurn.current = null;
      disconnect();
    };
  }, [disconnect, options.warm, warmAgent]);

  const persist = useCallback(() => {
    if (!options.persist) return;
    const done = turnsRef.current.filter((t) => t.done && t.answer && !t.error);
    if (!done.length) return;
    return upsertConversation({
      id: idRef.current,
      title: done[0].prompt.slice(0, 80),
      agent: agentLabel(kindRef.current),
      session: sessionRef.current,
      updatedAt: Date.now(),
      turns: done.map((t) => ({ prompt: t.prompt, answer: t.answer })),
    });
  }, [options.persist]);

  const send = useCallback(
    async (content: Content, displayPrompt?: string, attachments?: string[]) => {
      if (activeTurn.current || !mounted.current) return;
      const controller = new AbortController();
      activeTurn.current = controller;
      const current = () => mounted.current && activeTurn.current === controller;
      const display = displayPrompt ?? (typeof content === "string" ? content : "");
      lastRequest.current = { content, display, attachments };
      setBusy(true);
      const index = turnsRef.current.length;
      const turn: Turn = { prompt: display, answer: "", tools: new Map(), done: false, attachments };
      updateTurns((t) => [...t, turn]);
      const update = () => {
        if (current()) updateTurns((t) => t.map((x, i) => (i === index ? { ...turn } : x)));
      };
      let toast: Toast | undefined;
      let promptStarted = false;
      try {
        toast = await showToast({ style: Toast.Style.Animated, title: `${agentLabel(kindRef.current)} is thinking…` });
        controller.signal.throwIfAborted();
        const agent = await getAgent();
        controller.signal.throwIfAborted();
        let payload = content;
        if (restored.current.length) {
          const preface = `Earlier in this conversation:\n\n${transcript(restored.current)}\n\nContinue from there. New message:\n\n`;
          payload = typeof content === "string" ? preface + content : [{ type: "text", text: preface }, ...content];
        }
        promptStarted = true;
        const stop = await agent.prompt(payload, (e: TurnEvent) => {
          if (!current()) return;
          if (e.type === "text") turn.answer += e.text;
          if (e.type === "config") setSettings(e.options);
          if (e.type === "usage") turn.usage = { ...turn.usage, ...e.usage };
          if (e.type === "tool") {
            const prev = turn.tools.get(e.id);
            turn.tools.set(e.id, { title: e.title || prev?.title || "Tool", status: e.status ?? prev?.status });
          }
          update();
        });
        if (!current()) return;
        restored.current = [];
        sessionRef.current = agent.reference;
        turn.done = true;
        update();
        toast.style = Toast.Style.Success;
        toast.title = stop === "end_turn" ? "Done" : `Stopped: ${stop}`;
        try {
          await persist();
        } catch (error) {
          toast.style = Toast.Style.Failure;
          toast.title = "Couldn't save conversation";
          toast.message = String(error);
        }
      } catch (err) {
        if (!current()) return;
        disconnect();
        if (promptStarted) sessionRef.current = undefined;
        turn.done = true;
        turn.error = controller.signal.aborted ? "Stopped" : err instanceof Error ? err.message : String(err);
        update();
        restored.current = turnsRef.current.filter((t, i) => i !== index && t.done && t.answer && !t.error);
        setSettings([]);
        if (toast) {
          toast.style = controller.signal.aborted ? Toast.Style.Success : Toast.Style.Failure;
          toast.title = controller.signal.aborted ? "Stopped" : `${agentLabel(kindRef.current)} failed`;
          if (!controller.signal.aborted) toast.message = err instanceof Error ? err.message : String(err);
        }
      } finally {
        if (current()) {
          activeTurn.current = null;
          setBusy(false);
        }
      }
    },
    [disconnect, getAgent, persist, updateTurns],
  );

  /** Re-send the last request as a new turn. */
  const retry = useCallback(() => {
    const r = lastRequest.current;
    if (r) send(r.content, r.display, r.attachments);
  }, [send]);

  const cancel = useCallback(() => {
    if (!activeTurn.current) return;
    activeTurn.current.abort();
    if (agentRef.current) return agentRef.current.cancel();
    disconnect();
  }, [disconnect]);

  const setSetting = useCallback(async (id: string, value: string) => {
    const agent = agentRef.current;
    if (!agent || agent.closed) return;
    try {
      const options = await agent.setConfig(id, value);
      if (agentRef.current === agent && mounted.current) setSettings(options);
    } catch (err) {
      if (agentRef.current === agent && mounted.current) {
        showToast({ style: Toast.Style.Failure, title: "Couldn't change setting", message: String(err) });
      }
    }
  }, []);

  /** Drop the conversation and agent process; the next send starts a fresh session. */
  const reset = useCallback(() => {
    if (activeTurn.current) return;
    disconnect();
    idRef.current = newId();
    sessionRef.current = undefined;
    restored.current = [];
    lastRequest.current = null;
    updateTurns(() => []);
    setSettings([]);
    warmAgent();
  }, [disconnect, updateTurns, warmAgent]);

  /** Swap to another agent, keeping the visible conversation as context for the new one. */
  const switchAgent = useCallback(
    (kind: AgentKind) => {
      if (kind === kindRef.current || activeTurn.current) return;
      disconnect();
      kindRef.current = kind;
      sessionRef.current = undefined;
      setAgentKind(kind);
      setSettings([]);
      restored.current = turnsRef.current.filter((t) => t.done && t.answer && !t.error);
      warmAgent();
    },
    [disconnect, warmAgent],
  );

  return { turns, busy, send, retry, cancel, settings, setSetting, reset, agentKind, switchAgent };
}
