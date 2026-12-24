import { useDraftNames } from "./agentNames";
import { agentStatus, useWorkspaceSend, type AgentStatus } from "./agentStatus";
import { useCN } from "./groups";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { resolveThreadLastVisitedAt } from "../Sidebar.logic";
import { useUiStateStore } from "../../uiStateStore";
import {
  scopeThreadRef,
  scopedThreadKey,
  scopeProjectRef,
  scopedProjectKey,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ProjectId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { resolveThreadOpenRoute } from "../../lib/sideChatPane";
import { useRouter } from "@tanstack/react-router";
import { DraftId, useComposerDraftStore } from "../../composerDraftStore";
import { create } from "zustand";
import { useQuietThreadShell, useQuietThreadShells } from "../../state/entities";
import { useLocalStorage, writeLocalStorageValue } from "../../hooks/useLocalStorage";

export const projectKey = (env: EnvironmentId, id: ProjectId) =>
  scopedProjectKey(scopeProjectRef(env, id));

export const completedKey = (env: EnvironmentId) => ":completed:" + env;

export interface Session {
  id: ThreadId;
  env: EnvironmentId;
  title: string;
  date: string;
  draft?: DraftId;
  named?: boolean;
  shell?: EnvironmentThreadShell;
  status?: AgentStatus | undefined;
  statusAt?: string | undefined;
}

// Freeze only the placement during optimistic completion. Runs and visits stay live.
function keepPlacement(
  live: EnvironmentThreadShell,
  pending: EnvironmentThreadShell | null | undefined,
) {
  return pending
    ? {
        ...live,
        settledOverride: pending.settledOverride,
        settledAt: pending.settledAt,
        unsettledAt: pending.unsettledAt,
      }
    : live;
}
export const useTabChanges = create<ReadonlyMap<string, EnvironmentThreadShell | null>>(
  () => new Map(),
);

export function useWorkspaceThread(ref: ScopedThreadRef | null) {
  const shell = useQuietThreadShell(ref);
  const pending = useTabChanges((changes) => ref && changes.get(scopedThreadKey(ref)));
  return shell ? keepPlacement(shell, pending) : (pending ?? shell);
}

export function useSessions() {
  const tabs = useTabs();
  const changes = useTabChanges();
  const sending = useWorkspaceSend();
  const cn = useCN();
  const threads = useQuietThreadShells();
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const names = useDraftNames();
  const drafts = useComposerDraftStore((s) => s.draftThreadsByThreadKey);
  const index = new Map<string, Map<string, Session>>();
  function add(key: string, session: Session) {
    let group = index.get(key);
    if (!group) {
      group = new Map();
      index.set(key, group);
    }
    group.set(session.id, session);
  }
  // A draft and the thread it becomes share a thread ID. The server row wins.
  const counts = new Map<string, number>();
  for (const [id, d] of Object.entries(drafts)) {
    if (d.promotedTo || !id) continue;
    const key = projectKey(d.environmentId, d.projectId);
    const n = (counts.get(key) ?? 0) + 1;
    counts.set(key, n);
    const sentAt =
      sending?.key === scopedThreadKey(scopeThreadRef(d.environmentId, d.threadId))
        ? sending.startedAt
        : undefined;
    add(key, {
      env: d.environmentId,
      id: d.threadId,
      draft: DraftId.make(id),
      status: sentAt ? "working" : undefined,
      statusAt: sentAt,
      date: d.createdAt,
      named: !!names[id],
      title: names[id] ?? (cn ? "新 Agent " : "New agent ") + n,
    });
  }
  const subagents: EnvironmentThreadShell[] = [];
  const sideChats = new Map<EnvironmentId, Map<string, Session>>();
  for (const live of threads) {
    if (live.archivedAt != null) continue;
    // Native side chats are panel surfaces. A normal fork can also have a parent.
    // Keep them out of both project and completed rows, including their counters.
    if (live.lineage.sideChat === true) {
      index.get(projectKey(live.environmentId, live.projectId))?.delete(live.id);
      // A parent can move to a different project. T3 keys the panel by environment and thread.
      let children = sideChats.get(live.environmentId);
      if (!children) {
        children = new Map();
        sideChats.set(live.environmentId, children);
      }
      children.set(live.id, {
        env: live.environmentId,
        id: live.id,
        title: live.title || "Side chat",
        date: live.updatedAt,
        shell: live,
      });
      continue;
    }
    const threadKey = scopedThreadKey(scopeThreadRef(live.environmentId, live.id));
    const thread = keepPlacement(live, changes.get(threadKey));
    const lastVisitedAt = resolveThreadLastVisitedAt(thread.lastVisitedAt, visits[threadKey]);
    const t =
      lastVisitedAt !== undefined && lastVisitedAt !== thread.lastVisitedAt
        ? { ...thread, lastVisitedAt }
        : thread;
    if (t.lineage.relationshipToParent === "subagent") subagents.push(t);
    const key = projectKey(t.environmentId, t.projectId);
    const sentAt = sending?.key === threadKey ? sending.startedAt : undefined;
    const status = agentStatus(t, !!sentAt);
    const completed = t.settledOverride === "settled";
    if (completed) index.get(key)?.delete(t.id);
    add(completed ? completedKey(t.environmentId) : key, {
      env: t.environmentId,
      id: t.id,
      title: t.title || "Untitled",
      date: t.updatedAt,
      shell: t,
      status,
      statusAt:
        status === "done" || status === "recent"
          ? (t.latestRun?.completedAt ?? t.updatedAt)
          : status === "working"
            ? (sentAt ??
              (t.latestRun?.completedAt ? undefined : t.latestRun?.startedAt) ??
              t.updatedAt)
            : t.updatedAt,
    });
  }
  // Resolve against the full snapshot before removing any rows. Child approvals
  // already roll up to the parent, and a child may arrive before its parent.
  const subagentOwners = new Map<string, Map<string, ThreadId>>();
  for (const child of subagents) {
    const key = projectKey(child.environmentId, child.projectId);
    const group = index.get(key);
    const completed = index.get(completedKey(child.environmentId));
    const seen = new Set<ThreadId>();
    let owner = child;
    while (owner.lineage.relationshipToParent === "subagent") {
      seen.add(owner.id);
      const id = owner.lineage.parentThreadId;
      if (!id || seen.has(id)) break;
      const parent = group?.get(id)?.shell ?? completed?.get(id)?.shell;
      if (!parent || parent.projectId !== child.projectId) break;
      owner = parent;
    }
    // Keep broken chains reachable. A regular fork is a valid owner in its own right.
    if (owner.lineage.relationshipToParent === "subagent" || tabs[key]?.hidden?.includes(owner.id))
      continue;
    let owners = subagentOwners.get(key);
    if (!owners) subagentOwners.set(key, (owners = new Map()));
    owners.set(child.id, owner.id);
  }
  for (const child of subagents) {
    const key = projectKey(child.environmentId, child.projectId);
    if (!subagentOwners.get(key)?.has(child.id)) continue;
    index.get(key)?.delete(child.id);
    index.get(completedKey(child.environmentId))?.delete(child.id);
  }
  // History keeps the complete index. Project navigation and counts share the visible rows.
  const sessions = new Map(index);
  const stats = new Map<string, Record<AgentStatus, Session[]>>();
  for (const [key, group] of index) {
    const hidden = tabs[key]?.hidden;
    let items = group;
    if (hidden?.length) {
      items = new Map(group);
      for (const id of hidden) items.delete(id);
      sessions.set(key, items);
    }
    const totals: Record<AgentStatus, Session[]> = {
      attention: [],
      working: [],
      done: [],
      recent: [],
    };
    for (const item of items.values()) if (item.status) totals[item.status].push(item);
    stats.set(key, totals);
  }
  return { sessions, allSessions: index, stats, sideChats, subagentOwners, tabs };
}

export function useOpenSession() {
  const router = useRouter();
  return (item: Session, current?: ScopedThreadRef) => {
    if (item.draft)
      return router.navigate({ to: "/draft/$draftId", params: { draftId: item.draft } });
    const target = resolveThreadOpenRoute(
      scopeThreadRef(item.env, item.id),
      item.shell ?? null,
      false,
    );
    if (current?.environmentId === target.environmentId && current.threadId === target.threadId)
      return;
    return router.navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId: target.environmentId, threadId: target.threadId },
    });
  };
}

export const Tabs = Schema.Record(
  Schema.String,
  Schema.Struct({
    active: Schema.String,
    ids: Schema.Array(Schema.String),
    hidden: Schema.optional(Schema.Array(Schema.String)),
  }),
);
type Book = typeof Tabs.Type;
const tabKey = "t3code:workspace-tabs:v1";
export const useTabs = () => useLocalStorage<Book, Book>(tabKey, {}, Tabs)[0];

// The saved order only knows about tabs opened on this device. The project
// snapshot also contains sessions started elsewhere or before tabs existed.
export function projectTabIds(
  ids: readonly string[],
  hidden: readonly string[],
  group: ReadonlyMap<string, Session> | undefined,
  current: ThreadId,
) {
  const excluded = new Set(hidden);
  const result = new Set(ids.filter((id) => !excluded.has(id)));
  result.add(current);
  for (const item of group?.values() ?? []) {
    if (item.shell && !excluded.has(item.id)) result.add(item.id);
  }
  return [...result];
}

export function editTabs(
  key: string,
  change: (ids: readonly string[], active: string, hidden: readonly string[]) => Book[string],
) {
  writeLocalStorageValue<Book, Book>(
    tabKey,
    (book) => ({
      ...book,
      [key]: change(book[key]?.ids ?? [], book[key]?.active ?? "", book[key]?.hidden ?? []),
    }),
    {},
    Tabs,
  );
}

export function moveTab(ids: readonly string[], id: string, to: string) {
  if (id === to || !ids.includes(id) || !ids.includes(to)) return ids;
  const next = ids.filter((x) => x !== id);
  next.splice(ids.indexOf(to), 0, id);
  return next;
}
