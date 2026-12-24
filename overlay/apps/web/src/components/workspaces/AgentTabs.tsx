import { AgentTabStrip } from "./AgentTabStrip";
import { AgentRename } from "./AgentRename";
import { draftSendState } from "../chat/chatViewSend";
import { ProjectCounts } from "./ProjectCounts";
import { useReorderMotion } from "./reorderMotion";
import { useCN } from "./groups";
import { useAtomValue } from "@effect/atom-react";
import { primaryServerKeybindingsAtom } from "../../state/server";
import { threadShortcutContext, resolveAdjacentThreadId } from "../Sidebar.logic";
import {
  resolveShortcutCommand,
  threadTraversalDirectionFromCommand,
  threadJumpIndexFromCommand,
} from "../../keybindings";
import { blockConfirmationShortcut, isInsideKeybindingCapture } from "../../shortcuts/dispatcher";
import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { useLayoutEffect, useState, useEffect } from "react";
import { useRouter } from "@tanstack/react-router";
import { Bot, Copy, MessagesSquare, Pencil, PenLine, Plus } from "lucide-react";
import {
  scopedProjectKey,
  scopedThreadKey,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import { ProviderDriverKind, type ScopedProjectRef, type ThreadId } from "@t3tools/contracts";
import { useEnvironmentProviders } from "../../state/environments";
import { useServerConfigs } from "../../state/entities";
import { deriveProviderEntriesByEnvironment } from "../../providerInstances";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { useStableCallback } from "../../hooks/useStableCallback";
import { useThreadActions } from "../../hooks/useThreadActions";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { useCopyToClipboard } from "../../hooks/useCopyToClipboard";
import {
  Menu,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuShortcut,
} from "../ui/menu";
import { toastManager } from "../ui/toast";
import { useSidebarMobile } from "../ui/sidebar";
import { TabAction, useTabAction } from "./TabAction";
import {
  completedKey,
  editTabs,
  moveTab,
  projectTabIds,
  useSessions,
  useWorkspaceThread,
  useOpenSession,
  type Session,
} from "./workspace";
import { SessionDot, SessionName } from "./SessionDot";
import "./workspace.css";

// Keep the return target across route remounts without retaining any conversation content.
const lastProject = new WeakMap<ReturnType<typeof useRouter>, { key: string; id: ThreadId }>();
// Keep the anchor within the visible portion of a horizontally scrolled tab.
function tabMenuAnchor(tab: HTMLElement) {
  const strip = tab.parentElement!;
  return {
    contextElement: tab,
    getBoundingClientRect() {
      const rect = tab.getBoundingClientRect();
      const clip = strip.getBoundingClientRect();
      const left = Math.max(rect.left, clip.left);
      const right = Math.min(rect.right, clip.right);
      return new DOMRect(left, rect.top, Math.max(0, right - left), rect.height);
    },
  };
}

// Before the environment connects, only the shell's instance id is available.
function offlineDriver(id: string) {
  if (/^(?:agy|antigravity)(?:[-_]\d+)?$/i.test(id)) return ProviderDriverKind.make("antigravity");
  if (/^codex(?:[-_]\d+)?$/i.test(id)) return ProviderDriverKind.make("codex");
  if (/^claude(?:agent)?(?:[-_]\d+)?$/i.test(id)) return ProviderDriverKind.make("claudeAgent");
  return null;
}

function currentInstance(item: Session) {
  const shell = item.shell;
  return (
    shell?.runtime?.providerInstanceId ??
    shell?.modelSelection.instanceId ??
    shell?.providerInstanceId
  );
}

function useAgentIcon(env: ScopedProjectRef["environmentId"]) {
  const providers = useEnvironmentProviders().get(env) ?? [];
  const settings = useServerConfigs().get(env)?.settings;
  const entries = deriveProviderEntriesByEnvironment([
    settings ? [env, providers, settings] : [env, providers],
  ]).get(env);
  return (item: Session) => {
    if (item.draft) return <PenLine size={13} />;
    const id = currentInstance(item);
    if (!id) return <Bot size={15} />;
    const entry = entries?.get(id);
    const config = settings?.providerInstances?.[id];
    const driver = entry?.driverKind ?? config?.driver ?? offlineDriver(id);
    if (!driver) return <Bot size={15} />;
    return (
      <span aria-hidden="true" className="inline-flex shrink-0" data-agent-driver={driver}>
        <ProviderInstanceIcon
          driverKind={driver}
          displayName={entry?.displayName ?? config?.displayName ?? id}
          acpRegistryAgentId={entry?.acpRegistryAgentId}
          acpRegistryIconUrl={entry?.acpRegistryIconUrl}
          size="compact"
        />
      </span>
    );
  };
}

export function AgentTabs(props: { project: ScopedProjectRef; id: ThreadId; title: string }) {
  const { isMobile } = useSidebarMobile();
  return isMobile ? null : <ProjectTabs {...props} />;
}

function ProjectTabs({
  project,
  id: routeId,
  title,
}: {
  project: ScopedProjectRef;
  id: ThreadId;
  title: string;
}) {
  const cn = useCN();
  const [menu, setMenu] = useState<{
    item: Session;
    anchor: ReturnType<typeof tabMenuAnchor>;
  } | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Dismiss the floating menu if scrolling, closing or resizing hides its tab.
  useLayoutEffect(() => {
    if (!menu) return;
    const tab = menu.anchor.contextElement;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || entry.intersectionRect.width === 0) {
          setMenu((current) => (current === menu ? null : current));
        }
      },
      { root: tab.parentElement },
    );
    observer.observe(tab);
    return () => observer.disconnect();
  }, [menu]);
  const { copyToClipboard } = useCopyToClipboard({
    onCopy: () =>
      toastManager.add({ type: "success", title: cn ? "已复制 Agent ID" : "Agent ID copied" }),
    onError: (error) =>
      toastManager.add({
        type: "error",
        title: cn ? "无法复制 Agent ID" : "Could not copy agent ID",
        description: error.message,
      }),
  });
  const [renaming, setRenaming] = useState<Session | null>(null);
  const [preview, setPreview] = useState<{ item: Session; title: string } | null>(null);
  const router = useRouter();
  const motion = useReorderMotion();
  const { sessions, stats, sideChats, subagentOwners, tabs: book } = useSessions();
  // A direct link can display a child while its parent owns the project tab.
  const owners = subagentOwners.get(scopedProjectKey(project));
  const id = owners?.get(routeId) ?? routeId;
  const threadActions = useThreadActions();
  const action = useTabAction(project.environmentId, threadActions);
  const agentIcon = useAgentIcon(project.environmentId);
  const completed = completedKey(project.environmentId);
  const currentShell = useWorkspaceThread(scopeThreadRef(project.environmentId, id));
  const viewingCompleted =
    sessions.get(completed)?.has(id) || currentShell?.settledOverride === "settled";
  const key = viewingCompleted ? completed : scopedProjectKey(project);
  const saved = book[key];
  const environmentSides = sideChats.get(project.environmentId);
  const attached =
    menu && !menu.item.draft
      ? [...(environmentSides?.values() ?? [])].filter(
          (child) => child.shell?.lineage.parentThreadId === menu.item.id,
        )
      : [];
  const group = sessions.get(key);
  // Bridge the gap between Save and the server title reaching the shell.
  const original = preview && group?.get(preview.item.id);
  if (
    preview &&
    (!original || original.env !== preview.item.env || original.title !== preview.item.title)
  )
    setPreview(null);
  const open = useOpenSession();
  const start = useNewThreadHandler();
  const order = viewingCompleted
    ? [id]
    : projectTabIds(saved?.ids ?? [], saved?.hidden ?? [], group, id);
  const visible = order.flatMap((slot): Session[] => {
    const s = group?.get(slot);
    if (s) return [preview && original === s ? { ...s, title: preview.title } : s];
    return slot === id
      ? [
          {
            id,
            env: project.environmentId,
            title,
            date: "",
            ...(currentShell?.id === id ? { shell: currentShell } : {}),
          },
        ]
      : [];
  });
  const bindings = useAtomValue(primaryServerKeybindingsAtom);
  const handleTabKey = useStableCallback((e: KeyboardEvent, capture: boolean) => {
    if (
      viewingCompleted ||
      visible.length < 2 ||
      e.isComposing ||
      e.repeat ||
      e.defaultPrevented ||
      isInsideKeybindingCapture(e.target) ||
      isCommandPaletteOpen() ||
      isModelPickerOpen()
    )
      return;
    // Native history owns these shortcuts while its thread list is mounted.
    if (
      !document.querySelector(".ws-tree") ||
      document.querySelector('[role="dialog"],[role="menu"]')
    )
      return;
    const command = resolveShortcutCommand(e, bindings, {
      platform: navigator.platform,
      matchCommand: (candidate) =>
        capture
          ? threadTraversalDirectionFromCommand(candidate) !== null
          : threadJumpIndexFromCommand(candidate) !== null,
      readContext: () => threadShortcutContext(scopeThreadRef(project.environmentId, routeId)),
    });
    const direction = threadTraversalDirectionFromCommand(command);
    const index = threadJumpIndexFromCommand(command ?? "");
    const target = direction
      ? resolveAdjacentThreadId({
          threadIds: visible.map((s) => s.id),
          currentThreadId: id,
          direction,
        })
      : index !== null
        ? visible[index]?.id
        : null;
    const item = visible.find((s) => s.id === target);
    if (!item || blockConfirmationShortcut(e)) return;
    e.preventDefault();
    e.stopPropagation();
    if (item.id !== routeId) void open(item);
  });
  useEffect(() => {
    const capture = (e: KeyboardEvent) => handleTabKey(e, true);
    const bubble = (e: KeyboardEvent) => handleTabKey(e, false);
    window.addEventListener("keydown", capture, true);
    window.addEventListener("keydown", bubble);
    return () => {
      window.removeEventListener("keydown", capture, true);
      window.removeEventListener("keydown", bubble);
    };
  }, [handleTabKey]);
  const isChild = (slot: string) => environmentSides?.has(slot) || owners?.has(slot);
  const rememberSelection = useStableCallback(() =>
    editTabs(key, (prev, _, hidden) => ({
      active: id,
      // Only drop confirmed child slots. Unloaded older threads must keep their order.
      ids: projectTabIds(prev, hidden, group, id).filter((slot) => !isChild(slot)),
      hidden: hidden.filter((slot) => slot !== id && !isChild(slot)),
    })),
  );
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Record external route changes from links and native history in the persisted tab order.
  useLayoutEffect(() => {
    if (viewingCompleted) return;
    lastProject.set(router, { key, id });
    rememberSelection();
  }, [key, id, router, viewingCompleted, rememberSelection]);
  const fresh = () => void start(project, { freshTab: true });
  const isPending = (item: Session) =>
    action.pending.has(scopedThreadKey(scopeThreadRef(item.env, item.id)));
  const neighborOf = (i: number) =>
    visible.slice(i + 1).find((tab) => !isPending(tab)) ??
    visible.slice(0, i).findLast((tab) => !isPending(tab));
  // Other tabs may have closed or moved while the server was responding.
  const advance = useStableCallback(() => {
    const neighbor = neighborOf(visible.findIndex((tab) => tab.id === id));
    return neighbor ? open(neighbor) : start(project, { freshTab: true });
  });
  const close = (item: Session, i: number, source: HTMLElement) => {
    if (viewingCompleted) {
      const previous = lastProject.get(router);
      const original = scopedProjectKey(project);
      const target =
        (previous && sessions.get(previous.key)?.get(previous.id)) ??
        sessions.get(original)?.get(book[original]?.active ?? "");
      if (target) void open(target);
      else void router.navigate({ to: "/", hash: "workspace", replace: true });
      return;
    }
    if (!item.draft) {
      void action.change(item, { source, advance });
      return;
    }
    // The initial send can outlive its route. Do not hide the server thread it is creating.
    const send = draftSendState(scopedThreadKey(scopeThreadRef(item.env, item.id)));
    if (
      item.status === "working" ||
      send.sendInFlight.current ||
      send.uncertainSubmissions.current.size
    )
      return;
    const neighbor = neighborOf(i);
    if (item.id === id && !neighbor) return;
    editTabs(key, (prev, active, hidden) => ({
      active: active === item.id ? (neighbor?.id ?? "") : active,
      ids: projectTabIds(prev, hidden, group, id).filter((x) => x !== item.id),
      hidden: hidden.includes(item.id) ? hidden : [...hidden, item.id],
    }));
    if (item.id === id && neighbor) void open(neighbor);
  };
  return (
    <nav
      className="ws-bar"
      aria-label={
        viewingCompleted
          ? cn
            ? "已完成的 Agent"
            : "Completed agents"
          : cn
            ? "项目 Agent"
            : "Project agents"
      }
    >
      <AgentTabStrip
        active={scopedThreadKey(scopeThreadRef(project.environmentId, id))}
        layout={visible.map((item) => item.id + "\0" + item.title).join("\0")}
      >
        {visible.map((item, i) => {
          const active = item.id === id;
          const canClose = !item.draft || (visible.length > 1 && item.status !== "working");
          const middleHint = viewingCompleted
            ? cn
              ? "中键关闭预览"
              : "Middle-click to close preview"
            : item.draft
              ? canClose
                ? cn
                  ? "中键仅在本机收起草稿"
                  : "Middle-click to hide draft on this Mac"
                : ""
              : item.shell && action.available
                ? cn
                  ? "中键标为已完成并同步"
                  : "Middle-click to mark completed across devices"
                : "";
          const tooltip = [currentInstance(item), item.title, item.shell?.branch, middleHint]
            .filter(Boolean)
            .join(" · ");
          return (
            <div
              key={item.id}
              data-sort="tab"
              inert={isPending(item)}
              data-sort-id={item.id}
              onPointerDown={(event) => {
                if (viewingCompleted || visible.length < 2 || event.pointerType === "touch") return;
                motion.press(event, {
                  finish: (destination) => {
                    const to = destination?.node.dataset.sortId;
                    if (!to || to === item.id) return;
                    editTabs(key, (prev, active, hidden) => ({
                      active,
                      hidden,
                      ids: moveTab(projectTabIds(prev, hidden, group, id), item.id, to),
                    }));
                  },
                });
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMenu({ item, anchor: tabMenuAnchor(e.currentTarget) });
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  if (canClose) close(item, i, e.currentTarget);
                }
              }}
            >
              <div
                className="ws-tab group/tab"
                data-active={active}
                data-menu-open={menu?.item.env === item.env && menu.item.id === item.id}
              >
                <button
                  className="ws-open"
                  aria-current={active ? "page" : undefined}
                  title={
                    tooltip +
                    (cn ? " · 右键打开菜单 · F2 改名" : " · Right-click for actions · F2 to rename")
                  }
                  onKeyDown={(e) => {
                    if (e.key === "F2") {
                      e.preventDefault();
                      e.stopPropagation();
                      setRenaming(item);
                    }
                  }}
                  onBlur={(e) => {
                    delete e.currentTarget.dataset.quietFocus;
                  }}
                  onClick={(e) => {
                    if (e.detail > 0) e.currentTarget.dataset.quietFocus = "";
                    if (item.id !== routeId) void open(item);
                  }}
                >
                  {agentIcon(item)}
                  <SessionName item={item} />
                  <SessionDot item={item} />
                </button>
                {canClose && !viewingCompleted && (
                  <TabAction
                    item={item}
                    action={action}
                    onClose={(source) => close(item, i, source)}
                  />
                )}
              </div>
            </div>
          );
        })}
      </AgentTabStrip>
      {!viewingCompleted && (
        <button
          title={cn ? "在此项目中新建 Agent" : "New agent in this project"}
          aria-label={cn ? "在此项目中新建 Agent" : "New agent in this project"}
          className="ws-icon"
          onClick={fresh}
        >
          <Plus size={16} />
        </button>
      )}
      {viewingCompleted && visible[0] ? (
        <div className="ms-auto flex shrink-0 items-center gap-1">
          <TabAction
            item={visible[0]}
            action={action}
            onClose={(source) => close(visible[0]!, 0, source)}
          />
        </div>
      ) : (
        <ProjectCounts
          counts={stats.get(key)}
          onChoose={(id) => {
            const item = group?.get(id);
            if (item) void open(item);
          }}
        />
      )}
      {menu && (
        <Menu
          open
          onOpenChange={(open) => {
            if (!open) setMenu(null);
          }}
        >
          <MenuPopup
            aria-label={(cn ? "管理 Agent " : "Agent actions for ") + menu.item.title}
            anchor={menu.anchor}
            side="bottom"
            align="end"
            sideOffset={4}
            collisionAvoidance={{ side: "flip", align: "shift", fallbackAxisSide: "none" }}
          >
            <MenuItem onClick={() => setRenaming(menu.item)}>
              <Pencil />
              {cn ? "重命名" : "Rename"}
              <MenuShortcut aria-hidden="true">F2</MenuShortcut>
            </MenuItem>
            <MenuItem onClick={() => copyToClipboard(menu.item.id, undefined)}>
              <Copy />
              {cn ? "复制 Agent ID" : "Copy agent ID"}
            </MenuItem>
            {attached.length > 0 && (
              <>
                <MenuSeparator />
                <MenuGroup>
                  <MenuGroupLabel>
                    {cn ? "在右侧打开 Side Chat" : "Open side chat in panel"}
                  </MenuGroupLabel>
                  {attached.map((child) => (
                    <MenuItem
                      key={child.id}
                      onClick={() => void open(child, scopeThreadRef(project.environmentId, id))}
                    >
                      <MessagesSquare />
                      <span className="max-w-64 truncate" title={child.title}>
                        {child.title}
                      </span>
                      <SessionDot item={child} />
                    </MenuItem>
                  ))}
                </MenuGroup>
              </>
            )}
          </MenuPopup>
        </Menu>
      )}
      {renaming && (
        <AgentRename
          item={renaming}
          close={() => setRenaming(null)}
          preview={(title) => setPreview(title ? { item: renaming, title } : null)}
        />
      )}
    </nav>
  );
}
