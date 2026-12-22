import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import {
  resolveThreadListStatus,
  hasUnseenCompletion,
} from "@t3tools/client-runtime/state/thread-status";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import { isLatestRunSettled } from "../../session-logic";
import { useLayoutEffect } from "react";
import { create } from "zustand";

// Only the foreground desktop chat can own a local send. Promotion keeps its route key.
export const useWorkspaceSend = create<{ key: string; startedAt: string } | null>(() => null);
export function useReportWorkspaceSend(key: string, startedAt: string | null) {
  useLayoutEffect(() => {
    if (!startedAt) return;
    const send = { key, startedAt };
    useWorkspaceSend.setState(send, true);
    return () => {
      if (useWorkspaceSend.getState() === send) useWorkspaceSend.setState(null, true);
    };
  }, [key, startedAt]);
}

export type AgentStatus = "attention" | "working" | "done" | "recent";
export function agentStatus(t: EnvironmentThreadShell, sending = false): AgentStatus | undefined {
  if (t.settledOverride === "settled") return;
  const status = resolveThreadListStatus(t);
  if (status === "input" || status === "approval" || status === "request") return "attention";
  if (status === "offline" || status === "connecting" || status === "reconnecting") return;
  if (
    sending ||
    status === "working" ||
    status === "preparing" ||
    t.remoteWorking ||
    (t.runtime?.status === "running" && t.blockedOnThreadWait) ||
    backgroundWorkHoldsCompletion(t.pendingBackgroundTasks ?? [])
  )
    return "working";
  if (status !== "ready" && status !== "waiting") return;
  if (
    t.interactionMode === "plan" &&
    t.hasActionableProposedPlan &&
    isLatestRunSettled(t.latestRun, t.runtime)
  )
    return "attention";
  if (t.latestRun?.status === "completed" && t.latestRun.completedAt)
    return hasUnseenCompletion(t) ? "done" : "recent";
}

export function statusLabel(status: AgentStatus, cn: boolean) {
  switch (status) {
    case "attention":
      return cn ? "待你回答" : "Needs you";
    case "working":
      return cn ? "工作中" : "Working";
    case "done":
      return cn ? "完成待查看" : "Unread completions";
    case "recent":
      return cn ? "最近完成" : "Recently completed";
  }
}

const pad = (n: number) => String(n).padStart(2, "0");
export function statusTime(iso: string) {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  return (
    pad(d.getMonth() + 1) +
    "/" +
    pad(d.getDate()) +
    " " +
    [d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join(":")
  );
}
