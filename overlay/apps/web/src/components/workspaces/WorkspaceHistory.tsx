import { statusLabel, statusTime } from "./agentStatus";
import { useComposerDraftStore } from "../../composerDraftStore";
import { firstLine } from "./agentNames";
import { useState } from "react";
import { ArchiveRestore, Bot, CircleCheck, Folder, History, Layers } from "lucide-react";
import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { useAtomValue } from "@effect/atom-react";
import { threadEnvironment } from "../../state/threads";
import { useTabAction } from "./TabAction";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import { presentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useArchivedThreadSnapshots } from "../../lib/archivedThreadsState";
import { useThreadActions } from "../../hooks/useThreadActions";
import { useProjectGroupUpdate } from "../../hooks/useProjectGroupUpdate";
import { useOlderSettledShelf, useOlderSettledShelfGrowth } from "../../state/olderSettledShelf";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import {
  useLocalProjectArchive,
  groupName,
  saveGroups,
  setGroupArchived,
  useCN,
  type Group,
} from "./groups";
import {
  completedKey,
  editTabs,
  projectKey,
  useOpenSession,
  useTabs,
  type Session,
} from "./workspace";

type Host = {
  id: EnvironmentId;
  name: string;
  online: boolean;
  items: readonly EnvironmentProject[];
  groups: readonly Group[];
};
type Mode = "all" | "completed";
type Props = {
  hosts: readonly Host[];
  sessions: Map<string, Map<string, Session>>;
  aliases: Readonly<Record<string, string>>;
  active: boolean;
  showCompleted: boolean;
  mode: Mode | null;
  onMode: (mode: Mode | null) => void;
  onNativeHistory: () => void;
};
type Kind = "workspace" | "project" | "agent" | "completed";
type Row = {
  key: string;
  kind: Kind;
  name: string;
  context: string;
  date: string;
  detail?: string;
  hiddenAgent?: Session;
  completedAgent?: Session;
  restoreGroup?: boolean;
  directory?: string | undefined;
  restore?: (() => Promise<void> | void) | undefined;
  open?: () => void;
};

function CompleteHiddenAgent({
  item,
  actions,
}: {
  item: Session;
  actions: ReturnType<typeof useThreadActions>;
}) {
  const cn = useCN();
  const action = useTabAction(item.env, actions);
  const pending = action.pending.has(scopedThreadKey(scopeThreadRef(item.env, item.id)));
  const label = cn ? "完成并同步" : "Complete and sync";
  const complete = async () => {
    if (!item.shell || !(await action.change(item))) return;
    // A later undo or restore on another device must bring the tab back here.
    editTabs(projectKey(item.env, item.shell.projectId), (ids, active, hidden) => ({
      ids,
      active,
      hidden: hidden.filter((id) => id !== item.id),
    }));
  };
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={!action.available || pending}
      aria-busy={pending}
      aria-label={label + " " + item.title}
      title={
        action.available ? label : cn ? "当前连接不可更改会话状态" : "Session changes unavailable"
      }
      onClick={() => void complete()}
    >
      <CircleCheck />
      {label}
    </Button>
  );
}

function CompletionLabel({ item }: { item: Session }) {
  const cn = useCN();
  const queued = useAtomValue(threadEnvironment.pendingSyncAtom(item.env), (ids) =>
    ids.has(item.id),
  );
  return (
    <span className="text-xs text-muted-foreground">
      {queued ? (cn ? "待同步" : "Pending sync") : cn ? "已完成" : "Completed"}
    </span>
  );
}

const pageSize = 40;
export function WorkspaceHistory(props: Props) {
  const cn = useCN();
  const { hosts, sessions, mode, onMode } = props;
  const held: EnvironmentThreadShell[] = [];
  for (const h of hosts) {
    sessions.get(completedKey(h.id))?.forEach((item) => {
      if (item.shell) held.push(item.shell);
    });
  }
  const [limit, setLimit] = useState(pageSize);
  const shelf = useOlderSettledShelf({
    scopes: hosts.map((h) => ({ environmentId: h.id, projectIds: null })),
    expanded: !!mode,
    visibleCount: limit,
  });
  const listed = mode ? held.filter(shelf.isListed) : [];
  useOlderSettledShelfGrowth(shelf, listed);
  const count = held.length + shelf.unloadedCount(held);
  const label = cn ? "已完成" : "Completed";
  return (
    <>
      {props.showCompleted && (
        <div className="ws-collections">
          <button
            className="ws-collection"
            aria-current={props.active ? "page" : undefined}
            aria-label={label}
            title={cn ? "仅显示手动标记为已完成的 Agent" : "Agents marked complete manually"}
            onClick={() => onMode("completed")}
          >
            <CircleCheck size={15} />
            <span className="flex-1 truncate">{label}</span>
            <span className="text-xs tabular-nums">{count}</span>
          </button>
        </div>
      )}
      {mode && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) {
              setLimit(pageSize);
              onMode(null);
            }
          }}
        >
          <DialogPopup className="sm:max-w-2xl">
            <HistoryPanel
              {...props}
              initial={mode}
              listed={listed}
              shelf={shelf}
              more={count > listed.length}
              loadMore={() => setLimit((n) => Math.max(n, listed.length) + pageSize)}
            />
          </DialogPopup>
        </Dialog>
      )}
    </>
  );
}

function HistoryPanel({
  hosts,
  aliases,
  sessions,
  initial,
  onMode,
  onNativeHistory,
  shelf,
  listed,
  more,
  loadMore,
}: Props & {
  initial: Mode;
  listed: EnvironmentThreadShell[];
  shelf: ReturnType<typeof useOlderSettledShelf>;
  more: boolean;
  loadMore: () => void;
}) {
  const cn = useCN();
  const [kind, setKind] = useState<Kind | "all">(initial);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [busy, setBusy] = useState<string | null>(null);
  const { updateProjectGroup, canOrganizeProjectGroup } = useProjectGroupUpdate();
  const threadActions = useThreadActions();
  const { archive, setArchived } = useLocalProjectArchive();
  const { snapshots, isLoading, error, refresh } = useArchivedThreadSnapshots(
    kind === "completed" ? [] : hosts.filter((h) => h.online).map((h) => h.id),
  );
  const openSession = useOpenSession();
  const tabs = useTabs();
  const rows: Row[] = [];
  const labels = {
    all: cn ? "全部" : "All",
    workspace: cn ? "工作区" : "Workspaces",
    project: cn ? "项目" : "Projects",
    agent: "Agent",
    completed: cn ? "已完成" : "Completed",
  };
  const icons = { workspace: Layers, project: Folder, agent: Bot, completed: CircleCheck };
  const open = (item: Session) => {
    void openSession(item);
    onMode(null);
  };
  for (const h of hosts) {
    const snapshot = snapshots.find((s) => s.environmentId === h.id)?.snapshot;
    const membership = new Map<string, Group>();
    for (const group of h.groups) {
      for (const pid of group.projects) membership.set(pid, group);
      if (!group.archivedAt) continue;
      rows.push({
        key: h.id + "-w-" + group.id,
        kind: "workspace",
        name: groupName(group, h.name),
        context: h.name,
        date: group.archivedAt,
        restore: () => {
          saveGroups(h.id, setGroupArchived(h.groups, group.id, false));
        },
      });
    }
    const projects = new Map(h.items.map((p) => [p.id, p]));
    const title = (id: ProjectId) =>
      aliases[projectKey(h.id, id)] ??
      projects.get(id)?.title ??
      snapshot?.projects.find((p) => p.id === id)?.title ??
      id;
    const path = (group: Group | undefined) => {
      const workspace = groupName(group, h.name);
      return workspace === h.name ? h.name : h.name + " / " + workspace;
    };
    const directory = (id: ProjectId) =>
      projects.get(id)?.workspaceRoot ?? snapshot?.projects.find((p) => p.id === id)?.workspaceRoot;
    const context = (id: ProjectId) => path(membership.get(id)) + " / " + title(id);
    for (const p of h.items) {
      const group = membership.get(p.id);
      const key = projectKey(h.id, p.id);
      const local = archive[key];
      sessions.get(key)?.forEach((item) => {
        if (!item.draft) return;
        const preview = firstLine(
          useComposerDraftStore.getState().getComposerDraft(item.draft)?.prompt ?? "",
        );
        rows.push({
          key: h.id + "-d-" + item.draft,
          kind: "agent",
          name: item.named || !preview ? item.title : preview,
          context: context(p.id) + (cn ? " · 本机草稿" : " · Local draft"),
          directory: p.workspaceRoot,
          date: item.date,
          open: () => open(item),
        });
      });
      if (!local && !p.archivedAt && !group?.archivedAt) {
        // Older layouts could hide a server thread only on this Mac.
        for (const id of tabs[key]?.hidden ?? []) {
          const item = sessions.get(key)?.get(id);
          if (!item?.shell) continue;
          rows.push({
            key: h.id + "-s-" + item.id,
            kind: "agent",
            name: item.title,
            directory: p.workspaceRoot,
            context: context(p.id),
            hiddenAgent: item,
            detail: [
              cn ? "已收起（仅本机）" : "Hidden on this Mac",
              item.status && statusLabel(item.status, cn),
              statusTime(item.statusAt ?? item.date),
            ]
              .filter(Boolean)
              .join(" · "),
            date: item.statusAt ?? item.date,
            open: () => open(item),
          });
        }
        continue;
      }
      const member = { id: p.id, environmentId: h.id, environmentLabel: h.name };
      rows.push({
        key: "p-" + key,
        kind: "project",
        name: title(p.id),
        directory: p.workspaceRoot,
        context: [
          path(group),
          local && (cn ? "本机归档" : "Archived locally"),
          p.archivedAt && (cn ? "服务器归档" : "Archived on server"),
          group?.archivedAt && (cn ? "工作区已归档" : "Workspace archived"),
        ]
          .filter(Boolean)
          .join(" · "),
        date: p.archivedAt ?? local ?? group?.archivedAt ?? "",
        restoreGroup: !local && !p.archivedAt && !!group?.archivedAt,
        restore:
          local && !p.archivedAt
            ? () => setArchived(key, false)
            : !p.archivedAt && group?.archivedAt
              ? () => {
                  saveGroups(h.id, setGroupArchived(h.groups, group.id, false));
                }
              : p.archivedAt && h.online && canOrganizeProjectGroup([member])
                ? async () => {
                    const result = await updateProjectGroup(
                      [member],
                      { archived: false },
                      cn ? "无法恢复项目" : "Could not restore project",
                    );
                    if (result._tag === "Success" && local) setArchived(key, false);
                  }
                : undefined,
      });
      sessions.get(key)?.forEach((item) => {
        if (!item.shell) return;
        rows.push({
          key: h.id + "-s-" + item.id,
          kind: "agent",
          name: item.title,
          directory: p.workspaceRoot,
          context: context(p.id),
          date: item.date,
          open: () => open(item),
        });
      });
    }
    for (const raw of snapshot?.threads ?? []) {
      if (raw.lineage.sideChat === true) continue;
      const t = presentThreadShell(h.id, raw);
      rows.push({
        key: h.id + "-a-" + t.id,
        kind: "agent",
        name: t.title,
        directory: directory(t.projectId),
        context: context(t.projectId),
        date: t.archivedAt ?? t.updatedAt,
        restore: async () => {
          const result = await threadActions.unarchiveThread(scopeThreadRef(h.id, t.id));
          if (result._tag === "Failure") {
            if (!isAtomCommandInterrupted(result)) throw squashAtomCommandFailure(result);
          } else refresh();
        },
      });
    }
    for (const t of listed) {
      if (t.environmentId !== h.id) continue;
      const item = sessions.get(completedKey(h.id))?.get(t.id);
      if (item)
        rows.push({
          key: h.id + "-c-" + t.id,
          kind: "completed",
          completedAgent: item,
          name: item.title,
          directory: directory(t.projectId),
          context: context(t.projectId),
          date: t.settledAt ?? t.updatedAt,
          open: () => open(item),
        });
    }
  }
  const words = query.toLowerCase().trim().split(/\s+/);
  const matches = rows
    .filter((row) => {
      if (kind !== "all" && kind !== row.kind && !(kind === "agent" && row.kind === "completed"))
        return false;
      const text = [row.name, row.context, row.directory, row.detail].join(" ").toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => b.date.localeCompare(a.date));
  const action = async (row: Row) => {
    if (busy) return;
    setBusy(row.key);
    try {
      await row.restore?.();
    } catch (e) {
      toastManager.add({
        type: "error",
        title: cn ? "无法恢复" : "Could not restore",
        description: e instanceof Error ? e.message : String(e),
      });
    } finally {
      setBusy(null);
    }
  };
  const includeDone = kind !== "workspace" && kind !== "project";
  const canLoad = includeDone && (more || shelf.loading || shelf.failed);
  return (
    <>
      <DialogHeader>
        <DialogTitle>{cn ? "历史记录" : "History"}</DialogTitle>
        <DialogDescription className="truncate">
          {hosts.map((h) => h.name).join(" · ") ||
            (cn ? "请先选择环境" : "Select an environment first")}
        </DialogDescription>
      </DialogHeader>
      <DialogPanel className="space-y-3">
        <Input
          autoFocus
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setLimit(pageSize);
          }}
          placeholder={
            kind === "completed"
              ? cn
                ? "搜索已完成的 Agent"
                : "Search completed agents"
              : cn
                ? "按名称或目录搜索归档、草稿与已收起的 Agent"
                : "Search archives, drafts and hidden agents by name or path"
          }
        />
        <div className="flex flex-wrap gap-1">
          {(["all", "workspace", "project", "agent", "completed"] as const).map((k) => (
            <Button
              key={k}
              size="sm"
              aria-pressed={kind === k}
              variant={kind === k ? "secondary" : "ghost-muted"}
              onClick={() => {
                setKind(k);
                setLimit(pageSize);
              }}
            >
              {labels[k]}
            </Button>
          ))}
        </div>
        <div className="h-[min(43vh,24rem)] overflow-y-auto" key={kind + query}>
          {matches.slice(0, limit).map((row) => {
            const Icon = icons[row.kind];
            const restoreLabel = row.restoreGroup
              ? cn
                ? "恢复工作区"
                : "Restore workspace"
              : cn
                ? "恢复"
                : "Restore";
            const body = (
              <>
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{row.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {row.context}
                  </span>
                  {row.detail && (
                    <span className="block text-xs text-muted-foreground tabular-nums">
                      {row.detail}
                    </span>
                  )}
                  {row.directory &&
                    (row.kind === "project" ||
                      (query.trim() &&
                        words.some((word) => row.directory?.toLowerCase().includes(word)))) && (
                      <span
                        title={row.directory}
                        className="block truncate text-xs text-muted-foreground"
                      >
                        {row.directory}
                      </span>
                    )}
                </span>
              </>
            );
            return (
              <div
                key={row.key}
                className="flex items-center gap-2 rounded-md pe-2 hover:bg-accent"
              >
                {row.open ? (
                  <button
                    className="flex min-w-0 flex-1 items-center gap-3 p-2 text-left"
                    onClick={row.open}
                  >
                    {body}
                  </button>
                ) : (
                  <div className="flex min-w-0 flex-1 items-center gap-3 p-2">{body}</div>
                )}
                {row.hiddenAgent ? (
                  <CompleteHiddenAgent item={row.hiddenAgent} actions={threadActions} />
                ) : row.completedAgent ? (
                  <CompletionLabel item={row.completedAgent} />
                ) : row.restore ? (
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={restoreLabel + " " + row.name}
                    disabled={!!busy}
                    onClick={() => void action(row)}
                  >
                    <ArchiveRestore />
                    {restoreLabel}
                  </Button>
                ) : (
                  <span className="text-xs text-muted-foreground">{labels[row.kind]}</span>
                )}
              </div>
            );
          })}
          {!matches.length && !isLoading && !shelf.loading && !canLoad && (
            <div className="p-6 text-center text-sm text-muted-foreground">
              {cn ? "未找到匹配的记录" : "No matching records"}
            </div>
          )}
          {(matches.length > limit || canLoad) && (
            <Button
              variant="ghost-muted"
              size="sm"
              disabled={shelf.loading}
              onClick={() => {
                if (shelf.failed) shelf.retry();
                else {
                  setLimit((n) => n + pageSize);
                  if (matches.length <= limit) loadMore();
                }
              }}
            >
              {shelf.failed
                ? cn
                  ? "重试"
                  : "Retry"
                : shelf.loading
                  ? cn
                    ? "加载中…"
                    : "Loading…"
                  : matches.length <= limit && query.trim()
                    ? cn
                      ? "搜索更早的已完成记录"
                      : "Search older completions"
                    : cn
                      ? "加载更多"
                      : "Load more"}
            </Button>
          )}
          {kind !== "completed" &&
            (isLoading ? (
              <p className="p-2 text-xs text-muted-foreground">
                {cn ? "正在加载归档…" : "Loading archives…"}
              </p>
            ) : error ? (
              <Button size="sm" variant="ghost-muted" onClick={refresh}>
                {cn ? "重新加载归档" : "Retry archives"}
              </Button>
            ) : null)}
        </div>
        <div className="flex items-center justify-between gap-2 border-t pt-2">
          <span className="text-xs text-muted-foreground">
            {kind === "completed"
              ? cn
                ? "这里只显示手动标记为已完成的 Agent"
                : "Only agents marked complete manually appear here"
              : cn
                ? "归档内容在原位置恢复"
                : "Restores items to their original location"}
          </span>
          <Button
            variant="ghost-muted"
            size="sm"
            onClick={() => {
              onMode(null);
              onNativeHistory();
            }}
          >
            <History />
            {cn ? "全部会话记录" : "All session history"}
          </Button>
        </div>
      </DialogPanel>
    </>
  );
}
