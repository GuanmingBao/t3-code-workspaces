import { statusTime } from "./agentStatus";
import { useWorkspaceOrder, workspaceKey } from "./workspaceOrder";
import { LayoutTransfer } from "./LayoutTransfer";
import { ProjectNameSync } from "./ProjectNameSync";
import { ProjectCounts } from "./ProjectCounts";
import { useReorderMotion } from "./reorderMotion";
import {
  lazy,
  Suspense,
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import {
  CornerDownRight,
  FileDown,
  Trash2,
  Archive,
  ChevronDown,
  ChevronRight,
  Ellipsis,
  FolderPlus,
  GripVertical,
  History,
  Layers,
  Plus,
  Search,
  Server,
  X,
  FolderInput,
  Pencil,
} from "lucide-react";
import * as Schema from "effect/Schema";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProjectIconOverride,
} from "@t3tools/contracts";
import { useEnvironmentsWithScope } from "../../state/session";
import { refreshProjectFaviconUrl } from "../../state/assets";
import { defaultProjectIcon, hasDefaultProjectIcon } from "../settings/ProjectSettingsPanel.logic";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useProjects } from "../../state/entities";
import { useConnectedEnvironmentIds, useEnvironmentIdentities } from "../../state/environments";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useShownThreadRouteTarget } from "../../hooks/useShownThreadRouteTarget";
import { useComposerDraftStore } from "../../composerDraftStore";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { openCommandPalette } from "../../commandPaletteBus";
import { SidebarContent } from "../ui/sidebar";
import { toastManager } from "../ui/toast";
import { Button } from "../ui/button";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuTrigger,
  MenuSeparator,
} from "../ui/menu";
import { ProjectFavicon } from "../ProjectFavicon";
import { WorkspaceEditor } from "./WorkspaceEditor";
import { WorkspaceHistory } from "./WorkspaceHistory";
import { useProjectGroupUpdate } from "../../hooks/useProjectGroupUpdate";
import {
  completedKey,
  projectKey,
  useSessions,
  useWorkspaceThread,
  useOpenSession,
  type Session,
} from "./workspace";
import { ServerList } from "./ServerList";
import { SessionDot } from "./SessionDot";
import { firstLine } from "./agentNames";
import { WorkspaceName } from "./WorkspaceName";
import {
  useGroups,
  reconcile,
  saveGroups,
  setGroupArchived,
  transfer,
  DEFAULT,
  useHiddenHosts,
  hasDefaultScratchName,
  useProjectNames,
  useLocalProjectArchive,
  groupName,
  nameTaken,
  storedGroupName,
  useCN,
} from "./groups";
import "./workspace.css";

const ProjectIconPickerDialog = lazy(() =>
  import("../settings/ProjectIconPickerDialog").then((module) => ({
    default: module.ProjectIconPickerDialog,
  })),
);
const WorkspaceFold = Schema.Record(Schema.String, Schema.Boolean);
const ServerOrder = Schema.Array(Schema.String);
type Drop = { env: string; workspace: string; anchor?: string; after?: boolean };

function rowMenu(event: MouseEvent<HTMLElement>) {
  if (event.target instanceof HTMLInputElement) return;
  const trigger = event.currentTarget.querySelector<HTMLButtonElement>("[data-workspace-actions]");
  if (!trigger) return;
  event.preventDefault();
  event.stopPropagation();
  trigger.click();
}

function useSelection() {
  const { shownTarget: target } = useShownThreadRouteTarget();
  const draft = useComposerDraftStore((s) =>
    target?.kind === "draft" ? s.getDraftSession(target.draftId) : null,
  );
  const thread = useWorkspaceThread(target?.kind === "server" ? target.threadRef : null);
  const item = draft ?? thread;
  const selected =
    thread?.settledOverride === "settled"
      ? completedKey(thread.environmentId)
      : item
        ? projectKey(item.environmentId, item.projectId)
        : null;
  const agent = target?.kind === "server" ? target.threadRef.threadId : target?.draftId;
  return { selected, agent, project: thread?.settledOverride === "settled" ? null : item };
}

export function WorkspaceNav({ onHistory, footer }: { onHistory: () => void; footer?: ReactNode }) {
  const cn = useCN();
  const motion = useReorderMotion();
  useEffect(() => {
    const failed = () =>
      toastManager.add({
        type: "error",
        title: cn
          ? "本机更改未保存，请检查存储空间后重试"
          : "Local changes were not saved. Check storage and retry.",
      });
    window.addEventListener("t3code:workspace-save-error", failed);
    return () => window.removeEventListener("t3code:workspace-save-error", failed);
  }, [cn]);
  const environments = useEnvironmentIdentities();
  const connected = useConnectedEnvironmentIds();
  const { archive, setArchived } = useLocalProjectArchive();
  const projects = useProjects();
  const { updateProjectGroup, canOrganizeProjectGroup } = useProjectGroupUpdate();
  const editable = useEnvironmentsWithScope(projects, AuthOrchestrationOperateScope);
  const [iconKey, setIconKey] = useState<string | null>(null);
  const iconProject = iconKey
    ? projects.find((p) => projectKey(p.environmentId, p.id) === iconKey)
    : null;
  const [history, setHistory] = useState<"all" | "completed" | null>(null);
  const { sessions, allSessions, stats, sideChats, subagentOwners, tabs } = useSessions();
  const open = useOpenSession();
  const start = useNewThreadHandler();
  const { selected, agent, project } = useSelection();
  const activeRow = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useHiddenHosts();
  const [savedOrder, saveOrder] = useLocalStorage<typeof ServerOrder.Type, typeof ServerOrder.Type>(
    "t3code:workspace-server-order:v1",
    [],
    ServerOrder,
  );
  const [aliases, setAliases] = useProjectNames();
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [reviewNames, setReviewNames] = useState(false);
  const book = useGroups();
  const [query, setQuery] = useState("");
  const [fold, setFold] = useLocalStorage("t3code:workspace-fold:v1", {}, WorkspaceFold);
  const [editor, setEditor] = useState<{
    env: EnvironmentId;
    id: string | null;
    deleting?: boolean;
  } | null>(null);
  const [over, setOver] = useState<Drop | null>(null);
  const [searchFold, setSearchFold] = useState<Record<string, boolean>>({});
  const q = query.trim().toLowerCase();
  const names = new Map<EnvironmentId, string>(environments.map((e) => [e.environmentId, e.label]));
  for (const p of projects)
    if (!names.has(p.environmentId)) names.set(p.environmentId, p.environmentId);
  const changes = projects.flatMap((project) => {
    const title = aliases[projectKey(project.environmentId, project.id)];
    if (!title) return [];
    return [
      {
        project,
        title,
        environment: names.get(project.environmentId) ?? project.environmentId,
        writable: connected.includes(project.environmentId) && editable.has(project.environmentId),
      },
    ];
  });
  // An alias belongs to a single checkout, even when native settings group repositories.
  const renameProject = useStableCallback(
    async (project: (typeof projects)[number], title: string) => {
      const { environmentId, id } = project;
      const key = projectKey(environmentId, id);
      const previous = aliases[key];
      const result = await updateProjectGroup(
        [{ environmentId, id, environmentLabel: names.get(environmentId) ?? environmentId }],
        { title },
        cn ? "无法重命名项目" : "Failed to rename project",
      );
      if (result._tag !== "Success") return false;
      if (previous !== undefined) {
        setAliases((current) => {
          if (current[key] !== previous) return current;
          const next = { ...current };
          delete next[key];
          return next;
        });
      }
      return true;
    },
  );
  async function changeIcon(p: (typeof projects)[number], icon: ProjectIconOverride | null) {
    const { environmentId, id, workspaceRoot } = p;
    if (!connected.includes(environmentId) || !editable.has(environmentId)) return;
    const result = await updateProjectGroup(
      [{ environmentId, id, environmentLabel: names.get(environmentId) ?? environmentId }],
      { projectIcon: icon, faviconPath: null },
      cn ? "无法更新项目图标" : "Failed to update project icon",
    );
    if (result._tag === "Success" && !icon) {
      refreshProjectFaviconUrl({ environmentId, cwd: workspaceRoot, faviconPath: null });
    }
  }
  const order = [...new Set([...savedOrder, ...names.keys()])];
  const rank = new Map(order.map((id, index) => [id, index]));
  const hosts = [...names]
    .sort(([a], [b]) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0))
    .map(([id, name]) => {
      const items = projects
        .filter((p) => p.environmentId === id)
        .toSorted((a, b) => a.title.localeCompare(b.title));
      const groups = reconcile(
        book[id],
        items.map((p) => p.id),
      );
      return { id, name, items, groups, online: connected.includes(id) };
    });
  const sorting = useWorkspaceOrder(
    hosts.flatMap((h) => h.groups.map((g) => workspaceKey(h.id, g.id))),
  );
  const editing = hosts.find((h) => h.id === editor?.env);
  const displayed = hosts.filter((h) => !hidden.includes(h.id));
  const all = displayed.length === hosts.length;
  const single = displayed.length === 1 ? displayed[0] : undefined;
  const summary = all
    ? cn
      ? "全部环境"
      : "All environments"
    : (single?.name ??
      (cn ? "已选 " + displayed.length + " 个环境" : displayed.length + " environments"));
  const latest = (env: EnvironmentId, key: string, rows: Session[]) => {
    const active = tabs[key]?.active ?? "";
    // Older builds remembered a side chat as the active project tab. Reopen it
    // on its own parent, not on whichever conversation happens to be newest.
    const side = sideChats.get(env)?.get(active);
    const parent = side?.shell?.lineage.parentThreadId;
    if (parent && sessions.get(key)?.has(parent)) return side;
    return (
      sessions.get(key)?.get(subagentOwners.get(key)?.get(active) ?? active) ??
      rows.find((s) => s.shell && !s.shell.settledAt && !s.shell.snoozedUntil) ??
      rows[0]
    );
  };
  const add = (environmentId: EnvironmentId, workspaceId: string) => {
    const host = hosts.find((h) => h.id === environmentId);
    if (!host?.online) return;
    saveGroups(environmentId, host.groups);
    setFold((prev) => ({ ...prev, ["workspace:" + environmentId + ":" + workspaceId]: false }));
    setQuery("");
    openCommandPalette({ open: "add-project", workspace: { environmentId, workspaceId } });
  };
  function pressProject(event: PointerEvent<HTMLElement>, env: EnvironmentId, project: string) {
    const tree = event.currentTarget.closest<HTMLElement>(".ws-tree")!;
    const host = hosts.find((h) => h.id === env);
    if (!host || event.currentTarget.querySelector("input")) return;
    let last: Drop | null = null;
    function highlight(next: Drop | null) {
      if (
        last?.workspace === next?.workspace &&
        last?.anchor === next?.anchor &&
        last?.after === next?.after
      )
        return;
      last = next;
      setOver(next);
    }
    motion.press(event, {
      locate: ({ x, y }) => {
        const node = tree.ownerDocument
          .elementFromPoint(x, y)
          ?.closest<HTMLElement>("[data-drop-workspace]");
        if (!node || !tree.contains(node) || node.dataset.dropEnv !== env) {
          highlight(null);
          return null;
        }
        const workspace = node.dataset.dropWorkspace!;
        const anchor = node.dataset.dropProject;
        if (!anchor) {
          highlight({ env, workspace });
          return { node };
        }
        const r = node.getBoundingClientRect();
        const after = y > r.top + r.height / 2;
        highlight(node.dataset.sorting ? null : { env, workspace, anchor, after });
        return { node, after };
      },
      finish: (destination) => {
        highlight(null);
        if (!destination) return;
        const { dropWorkspace, dropProject } = destination.node.dataset;
        saveGroups(
          env,
          transfer(host.groups, project, dropWorkspace!, dropProject, destination.after),
        );
      },
    });
  }
  const newLabel = cn ? "新建工作区" : "New workspace";
  const historyLabel = cn ? "搜索历史记录" : "Search history";
  const header = (
    <div className="ws-head">
      <div className="flex items-center gap-1">
        <Menu>
          <MenuTrigger className="ws-pick" aria-label={cn ? "筛选环境" : "Filter environment"}>
            {single && !all ? <Server size={15} /> : <Layers size={15} />}
            <span className="truncate">{summary}</span>
            <ChevronDown size={13} className="text-sidebar-muted-foreground" />
          </MenuTrigger>
          <MenuPopup align="start" className="min-w-52">
            <MenuCheckboxItem
              checked={all}
              closeOnClick={false}
              onCheckedChange={(checked) => setHidden(checked ? [] : hosts.map((h) => h.id))}
            >
              {cn ? "全部环境" : "All environments"}
            </MenuCheckboxItem>
            <MenuSeparator />
            <ServerList
              order={order}
              save={saveOrder}
              sections={hosts.map((h) => ({
                ...h,
                checked: !hidden.includes(h.id),
                toggle: (checked) =>
                  setHidden((prev) =>
                    checked ? prev.filter((id) => id !== h.id) : [...prev, h.id],
                  ),
              }))}
            />
            <MenuSeparator />
            <MenuItem onClick={() => setLayoutOpen(true)}>
              <FileDown />
              {cn ? "备份与迁移布局…" : "Back up or transfer layout…"}
            </MenuItem>
            {changes.length > 0 && (
              <>
                <MenuSeparator />
                <MenuItem onClick={() => setReviewNames(true)}>
                  {cn ? "同步本机项目名称…" : "Sync local project names…"}
                </MenuItem>
              </>
            )}
          </MenuPopup>
        </Menu>
        {single ? (
          <Button
            variant="ghost-muted"
            size="icon-xs"
            aria-label={newLabel}
            title={newLabel}
            onClick={() => setEditor({ env: single.id, id: null })}
          >
            <Plus />
          </Button>
        ) : (
          <Menu>
            <MenuTrigger
              className="ws-icon"
              aria-label={newLabel}
              title={newLabel}
              disabled={!displayed.length}
            >
              <Plus size={16} />
            </MenuTrigger>
            <MenuPopup align="end">
              {displayed.map((h) => (
                <MenuItem key={h.id} onClick={() => setEditor({ env: h.id, id: null })}>
                  <Server />
                  {h.name}
                </MenuItem>
              ))}
            </MenuPopup>
          </Menu>
        )}
        <Button
          variant="ghost-muted"
          size="icon-xs"
          title={historyLabel}
          aria-label={historyLabel}
          onClick={() => setHistory("all")}
        >
          <History />
        </Button>
      </div>
      <div className="ws-search">
        <Search size={15} />
        <input
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSearchFold({});
          }}
          placeholder={cn ? "搜索项目和 Agent" : "Search projects and agents"}
          onKeyDown={(e) => {
            if (e.key === "Escape") setQuery("");
          }}
        />
        {query && (
          <button aria-label={cn ? "清空" : "Clear"} onClick={() => setQuery("")}>
            <X size={13} />
          </button>
        )}
      </div>
    </div>
  );
  const duplicatedNames = new Set<string>();
  const seenNames = new Set<string>();
  for (const h of displayed) {
    for (const group of h.groups) {
      if (group.archivedAt) continue;
      const name = groupName(group, h.name).toLowerCase();
      if (seenNames.has(name)) duplicatedNames.add(name);
      seenNames.add(name);
    }
  }
  const sections = displayed.flatMap(({ id, name, online, items, groups }) => {
    const byId = new Map<string, (typeof items)[number]>(
      items.filter((p) => !p.archivedAt && !archive[projectKey(id, p.id)]).map((p) => [p.id, p]),
    );
    return groups.flatMap((g) => {
      if (g.archivedAt) return [];
      const title = groupName(g, name);
      const wk = workspaceKey(id, g.id);
      const expanded = sorting.lifted !== wk && (q ? !searchFold[wk] : !fold[wk]);
      const managing = () => setEditor({ env: id, id: g.id });
      const folders =
        !expanded && !q
          ? []
          : g.projects.flatMap((pid) => {
              const p = byId.get(pid);
              if (!p) return [];
              const key = projectKey(id, p.id);
              const member = { environmentId: id, id: p.id, environmentLabel: name };
              const nativeArchive = online && !p.isScratch && canOrganizeProjectGroup([member]);
              const active = selected === key;
              const rows = [...(sessions.get(key)?.values() ?? [])].sort((a, b) =>
                b.date.localeCompare(a.date),
              );
              const original = hasDefaultScratchName(p) ? (cn ? "无项目" : "No project") : p.title;
              const displayName = aliases[key] ?? original;
              const match =
                !q ||
                [name, title, original, displayName, p.workspaceRoot].some((t) =>
                  t?.toLowerCase().includes(q),
                );
              const hits = q
                ? rows
                    .flatMap((item) => {
                      const snippet = item.draft
                        ? firstLine(
                            useComposerDraftStore.getState().getComposerDraft(item.draft)?.prompt ??
                              "",
                          )
                        : "";
                      const label = item.named || !snippet ? item.title : snippet;
                      const text = (item.title + " " + snippet).toLowerCase();
                      if (!text.includes(q)) return [];
                      return [{ item, label, exact: label.toLowerCase() === q }];
                    })
                    .sort((a, b) => Number(b.exact) - Number(a.exact))
                : [];
              const next = hits[0]?.item ?? (match ? latest(id, key, rows) : undefined);
              if (!match && !next) return [];
              const fresh = () => void start(scopeProjectRef(id, p.id), { freshTab: true });
              const draggingOver = over?.env === id && over.anchor === pid;
              return [
                <div
                  key={key}
                  data-sort="project"
                  data-sort-id={key}
                  data-insert={draggingOver ? (over.after ? "after" : "before") : undefined}
                  data-drop-env={id}
                  data-drop-workspace={g.id}
                  data-drop-project={pid}
                  onPointerDown={(event) => pressProject(event, id, pid)}
                >
                  <div
                    ref={active ? activeRow : null}
                    className="ws-row"
                    data-active={active}
                    onContextMenu={rowMenu}
                  >
                    <button
                      className="ws-handle"
                      title={
                        cn
                          ? "拖动预览顺序，松开保存 · ⌥↑ / ⌥↓"
                          : "Drag to reorder or use Alt+Up / Alt+Down"
                      }
                      aria-label={(cn ? "调整顺序 " : "Reorder ") + displayName}
                      onKeyDown={(e) => {
                        if (!e.altKey || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
                        e.preventDefault();
                        const down = e.key === "ArrowDown";
                        const container = e.currentTarget.closest(".ws-group");
                        const visible = new Set(
                          Array.from(
                            container?.querySelectorAll<HTMLElement>("[data-drop-project]") ?? [],
                            (node) => node.dataset.dropProject,
                          ),
                        );
                        const ids = g.projects.filter((x) => visible.has(x));
                        const neighbor = ids[ids.indexOf(pid) + (down ? 1 : -1)];
                        if (!neighbor) return;
                        const ordered = g.projects.map((x) =>
                          x === pid ? neighbor : x === neighbor ? pid : x,
                        );
                        motion.keyboard(e.currentTarget, () =>
                          saveGroups(
                            id,
                            groups.map((entry) =>
                              entry.id === g.id ? { ...g, projects: ordered } : entry,
                            ),
                          ),
                        );
                      }}
                    >
                      <GripVertical size={13} />
                    </button>
                    <WorkspaceName
                      kind="project"
                      name={displayName}
                      onArchive={
                        nativeArchive
                          ? () =>
                              void updateProjectGroup(
                                [member],
                                { archived: true },
                                cn ? "无法归档项目" : "Could not archive project",
                              )
                          : () => setArchived(key, true)
                      }
                      localArchive={!nativeArchive}
                      iconActions={{
                        disabled: !online || !editable.has(id),
                        choose: () => setIconKey(key),
                        reset: hasDefaultProjectIcon(p)
                          ? null
                          : () => void changeIcon(p, defaultProjectIcon(p).projectIcon),
                      }}
                      status={
                        <ProjectCounts
                          compact
                          counts={stats.get(key)}
                          onChoose={(target) => {
                            const item = sessions.get(key)?.get(target);
                            if (item) void open(item);
                          }}
                        />
                      }
                      title={p.workspaceRoot}
                      icon={<ProjectFavicon project={p} defer className="size-4 shrink-0" />}
                      onActivate={() => {
                        if (next) void open(next);
                        else if (online) fresh();
                      }}
                      onRename={(value) => {
                        void renameProject(p, value).then((saved) => {
                          if (saved) setQuery((current) => (current === query ? "" : current));
                        });
                      }}
                    />
                    <Button
                      size="icon-micro"
                      variant="ghost-muted"
                      disabled={!online}
                      aria-label={(cn ? "新建 Agent · " : "New agent in ") + displayName}
                      title={cn ? "新建 Agent" : "New agent"}
                      onClick={fresh}
                    >
                      <Plus />
                    </Button>
                  </div>
                  {hits.map(({ item, label }) => (
                    <button
                      type="button"
                      key={item.id}
                      className="ws-match"
                      title={name + " / " + displayName + " / " + label}
                      aria-label={(cn ? "打开 Agent " : "Open agent ") + label + " · " + name}
                      onClick={() => void open(item)}
                    >
                      <CornerDownRight className="shrink-0 text-muted-foreground" size={13} />
                      <span className="min-w-0">
                        <span className="block truncate">{label}</span>
                        {item.shell && (
                          <span className="block truncate text-xs text-muted-foreground tabular-nums">
                            {statusTime(item.statusAt ?? item.date)}
                          </span>
                        )}
                      </span>
                      <SessionDot item={item} />
                      {item.draft && (
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {cn ? "草稿" : "Draft"}
                        </span>
                      )}
                    </button>
                  ))}
                </div>,
              ];
            });
      if (q && !folders.length && !title.toLowerCase().includes(q)) return [];
      return [
        <section
          key={wk}
          data-sort="workspace"
          data-sort-id={wk}
          data-environment={name}
          className="ws-group"
          aria-label={title}
          data-over={over?.env === id && over.workspace === g.id && !over.anchor}
        >
          <div className="ws-group-face">
            <div
              className="ws-group-header"
              onContextMenu={rowMenu}
              data-drop-env={id}
              data-drop-workspace={g.id}
              {...sorting.header(wk)}
            >
              <WorkspaceName
                kind="workspace"
                name={title}
                title={
                  (title === name ? title : title + " · " + name) +
                  (cn ? " · 拖动排序或 ⌥↑ / ⌥↓" : " · Drag to reorder or Alt+Up/Down")
                }
                status={
                  duplicatedNames.has(title.toLowerCase()) ? (
                    <span
                      className="ms-auto max-w-[72%] truncate text-[11px] font-normal text-muted-foreground"
                      title={name}
                    >
                      {name}
                    </span>
                  ) : null
                }
                expanded={expanded}
                icon={<ChevronRight size={13} />}
                onActivate={() => {
                  const update = (prev: Readonly<Record<string, boolean>>) => ({
                    ...prev,
                    [wk]: !prev[wk],
                  });
                  if (q) setSearchFold(update);
                  else setFold(update);
                }}
                duplicate={(value) => nameTaken(groups, g.id, value, name)}
                onRename={(value) => {
                  saveGroups(
                    id,
                    groups.map((item) =>
                      item.id === g.id
                        ? { ...item, name: storedGroupName(g.id, value, name) }
                        : item,
                    ),
                  );
                  setQuery("");
                }}
              />
              <Menu>
                <MenuTrigger
                  data-workspace-actions=""
                  className="ws-icon"
                  aria-label={(cn ? "管理 " : "Manage ") + title}
                >
                  <Ellipsis size={15} />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem onClick={managing}>
                    <Pencil />
                    {cn ? "管理工作区" : "Manage workspace"}
                  </MenuItem>
                  <MenuItem
                    onClick={() => {
                      saveGroups(id, setGroupArchived(groups, g.id, true));
                      setQuery("");
                    }}
                  >
                    <Archive />
                    {cn ? "归档工作区" : "Archive workspace"}
                  </MenuItem>
                  {g.id !== DEFAULT && (
                    <>
                      <MenuSeparator />
                      <MenuItem
                        variant="destructive"
                        onClick={() => setEditor({ env: id, id: g.id, deleting: true })}
                      >
                        <Trash2 />
                        {cn ? "删除工作区" : "Delete workspace"}
                      </MenuItem>
                    </>
                  )}
                </MenuPopup>
              </Menu>
              <Menu>
                <MenuTrigger
                  className="ws-icon"
                  title={cn ? "添加项目" : "Add project"}
                  aria-label={(cn ? "添加项目到 " : "Add project to ") + title}
                >
                  <Plus size={15} />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem disabled={!online} onClick={() => add(id, g.id)}>
                    <FolderPlus />
                    {cn ? "打开新项目…" : "Open new project…"}
                  </MenuItem>
                  <MenuItem onClick={managing}>
                    <FolderInput />
                    {cn ? "从已有项目选择…" : "Choose existing projects…"}
                  </MenuItem>
                </MenuPopup>
              </Menu>
            </div>
            {expanded &&
              (folders.length ? (
                folders
              ) : (
                <button
                  className="ws-empty"
                  data-drop-env={id}
                  data-drop-workspace={g.id}
                  onClick={() => (online ? add(id, g.id) : managing)}
                >
                  <FolderPlus size={14} />
                  {cn ? "添加项目" : "Add project"}
                </button>
              ))}
          </div>
        </section>,
      ];
    });
  });
  sections.sort((a, b) => sorting.rank(a.key) - sorting.rank(b.key));
  // Follow navigation once, including a new agent in the same project. A manual
  // collapse or scrolling away to browse other projects must stick until then.
  const unfold = useStableCallback((wk: string) => {
    if (fold[wk]) setFold((prev) => ({ ...prev, [wk]: false }));
  });
  const host = project && displayed.find((h) => h.id === project.environmentId);
  const activeGroup =
    !q &&
    host &&
    project &&
    selected &&
    !archive[selected] &&
    host.items.some((p) => p.id === project.projectId && !p.archivedAt)
      ? host.groups.find((g) => !g.archivedAt && g.projects.includes(project.projectId))
      : undefined;
  const destination = activeGroup && host ? workspaceKey(host.id, activeGroup.id) : undefined;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Navigation can land in a collapsed workspace via history or completion.
  useLayoutEffect(() => {
    if (destination) unfold(destination);
  }, [destination, selected, agent, unfold]);
  const expanded = destination && !fold[destination];
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Reveal the selected DOM row within the sidebar only, below its fixed header.
  useLayoutEffect(() => {
    if (!expanded) return;
    const row = activeRow.current;
    const viewport = row?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
    if (!row || !viewport || viewport.scrollHeight <= viewport.clientHeight) return;
    const rect = row.getBoundingClientRect();
    const view = viewport.getBoundingClientRect();
    const margin = Math.min(16, Math.max(0, (view.height - rect.height) / 2));
    if (rect.top < view.top + margin) viewport.scrollTop += rect.top - view.top - margin;
    else if (rect.bottom > view.bottom - margin)
      viewport.scrollTop += rect.bottom - view.bottom + margin;
  }, [destination, expanded, selected, agent]);
  return (
    <>
      <SidebarContent fixedHeader={header}>
        {displayed.map((h) => {
          const archived = h.groups.find((g) => g.id === DEFAULT && g.archivedAt);
          if (!archived) return null;
          const count = h.items.filter(
            (p) =>
              archived.projects.includes(p.id) && !p.archivedAt && !archive[projectKey(h.id, p.id)],
          ).length;
          if (!count) return null;
          return (
            <button
              key={h.id}
              type="button"
              className="ws-restore"
              onClick={() => setHistory("all")}
            >
              <Archive size={13} />
              <span className="truncate">
                {h.name} ·{" "}
                {cn ? "默认组已归档，查看隐藏项目" : "Default archived · View hidden projects"} (
                {count})
              </span>
            </button>
          );
        })}
        <div className="ws-tree" {...sorting.tree}>
          {sections.length ? (
            sections
          ) : (
            <div className="p-3 text-sm text-muted-foreground">
              {hosts.length && !displayed.length ? (
                <Button size="sm" variant="outline" onClick={() => setHidden([])}>
                  {cn ? "显示全部环境" : "Show all environments"}
                </Button>
              ) : q ? (
                cn ? (
                  "未找到匹配项"
                ) : (
                  "No results"
                )
              ) : cn ? (
                displayed.length ? (
                  "工作区已归档，可从历史记录恢复"
                ) : (
                  "暂无环境"
                )
              ) : displayed.length ? (
                "Restore archived workspaces from history"
              ) : (
                "No environments"
              )}
            </div>
          )}
        </div>
      </SidebarContent>
      {footer}
      <WorkspaceHistory
        hosts={displayed}
        sessions={allSessions}
        aliases={aliases}
        active={displayed.some((h) => selected === completedKey(h.id))}
        showCompleted={displayed.length > 0}
        mode={history}
        onMode={setHistory}
        onNativeHistory={onHistory}
      />
      {layoutOpen && <LayoutTransfer hosts={hosts} close={() => setLayoutOpen(false)} />}
      {reviewNames && (
        <ProjectNameSync
          changes={changes}
          save={renameProject}
          close={() => setReviewNames(false)}
        />
      )}
      {iconProject && iconKey && (
        <Suspense fallback={null}>
          <ProjectIconPickerDialog
            open
            current={iconProject.projectIcon ?? null}
            projectName={aliases[iconKey] ?? iconProject.title}
            onOpenChange={(open) => {
              if (!open) setIconKey(null);
            }}
            onSelect={(icon) => void changeIcon(iconProject, icon)}
          />
        </Suspense>
      )}
      {editor && editing && (
        <WorkspaceEditor
          host={editing.name}
          groups={editing.groups}
          id={editor.id}
          projects={editing.items.filter(
            (p) =>
              !p.archivedAt &&
              !archive[projectKey(editing.id, p.id)] &&
              !editing.groups.some((g) => g.archivedAt && g.projects.includes(p.id)),
          )}
          deleting={!!editor.deleting}
          onSave={(next) => {
            if (!saveGroups(editing.id, next)) return;
            if (editor.deleting) {
              setFold((prev) => {
                const updated = { ...prev, ["workspace:" + editing.id + ":" + DEFAULT]: false };
                delete updated["workspace:" + editing.id + ":" + editor.id];
                return updated;
              });
            }
            setEditor(null);
            setQuery("");
          }}
          onClose={() => setEditor(null)}
        />
      )}
    </>
  );
}
