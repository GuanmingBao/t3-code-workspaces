import { syncDocumentElectronPlatformClasses } from "../../lib/windowControlsOverlay";
import { DraftId, partializeComposerDraftStoreState } from "../../composerDraftStore";
import { AgentRename } from "./AgentRename";
import { draftName, nameDraft } from "./agentNames";
import { useEnvironmentsWithScope } from "../../state/session";
import { useArchivedThreadSnapshots } from "../../lib/archivedThreadsState";
import { useProjectGroupUpdate } from "../../hooks/useProjectGroupUpdate";
import css from "../../index.css?inline";
import { it, expect, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { EnvironmentId, ProjectId, ThreadId, ProviderInstanceId, RunId } from "@t3tools/contracts";
import { useThreadRouteTarget } from "../../hooks/useThreadRouteTarget";
import { selectActiveRightPanelSurface, useRightPanelStore } from "../../rightPanelStore";
import {
  scopeProjectRef,
  scopeThreadRef,
  scopedThreadKey,
} from "@t3tools/client-runtime/environment";
import { render } from "../../../test/render";

import { makeThreadFixture } from "../../test-fixtures";
import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { RegistryContext } from "@effect/atom-react";
import * as Cause from "effect/Cause";
import { threadEnvironment } from "../../state/threads";
import { draftSendState } from "../chat/chatViewSend";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import {
  useProjects,
  useQuietThreadShells,
  useQuietThreadShell,
  useServerConfigs,
  readThreadShell,
  readEnvironmentServerConfigLoaded,
} from "../../state/entities";
import {
  useConnectedEnvironmentIds,
  useEnvironmentIdentities,
  useEnvironmentProviders,
} from "../../state/environments";
import { useNewThreadHandler } from "../../hooks/useHandleNewThread";
import { SidebarProvider } from "../ui/sidebar";
import { WorkspaceNav } from "./WorkspaceNav";
import { ChatHeader } from "../chat/ChatHeader";
import { AgentTabs } from "./AgentTabs";
import { reconcile, assignNewProject, DEFAULT } from "./groups";
import { statusTime, useReportWorkspaceSend } from "./agentStatus";
import { editTabs, projectKey, useTabChanges } from "./workspace";
vi.mock("../../lib/archivedThreadsState", { spy: true });
vi.mock("../../hooks/useProjectGroupUpdate", { spy: true });
vi.mock("../../state/use-orchestration-command", { spy: true });
vi.mock("../../env", () => ({ isElectron: true }));
vi.mock("../../state/session", { spy: true });
vi.mock("../../state/entities", { spy: true });
vi.mock("../../state/environments", { spy: true });
vi.mock("../../hooks/useThreadRouteTarget", { spy: true });
vi.mock("../../hooks/useHandleNewThread", { spy: true });

import { useComposerDraftStore } from "../../composerDraftStore";
import { applyLayout, decodeLayout, mergeLayout } from "./LayoutTransfer";
import { WorkspaceEditor } from "./WorkspaceEditor";
import { saveGroups, removeGroup } from "./groups";
for (const scenario of [
  "subagents",
  "legacySubagent",
  "sideChats",
  "legacySideChat",
  "rename",
  "draft",
  "hide",
  "middleDraft",
  "middleSettle",
  "legacySettle",
  "rejectSettle",
  "archive",
  "lookup",
  "staleEdit",
  "matchMany",
  "attention",
  "liveCounts",
  "localSend",
  "default",
  "path",
  "sort",
  "editor",
  "breadcrumb",
  "readd",
  "quota",
  "parent",
  "transfer",
  "narrow",
  "shortcuts",
  "scroll",
])
  it("workspace recovery / " + scenario, async ({ onTestFinished }) => {
    for (const key of Object.keys(localStorage))
      if (key.startsWith("t3code:workspace-")) localStorage.removeItem(key);
    const initial = useComposerDraftStore.getState();
    onTestFinished(() => {
      useComposerDraftStore.setState(initial, true);
    });
    onTestFinished(syncDocumentElectronPlatformClasses("MacIntel"));
    await page.viewport(1100, 610);
    const a = EnvironmentId.make("alpha"),
      b = EnvironmentId.make("beta");
    const p = ProjectId.make("repo");
    const makeProject = (environmentId: EnvironmentId) => ({
      id: p,
      environmentId,
      title: "demo-catalog",
      workspaceRoot: "/projects/repo",
      repositoryIdentity: null,
      defaultModelSelection: null,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      scripts: [],
    });
    const positions = [a, a, b];
    const threads = positions.map((environmentId, i) =>
      makeThreadFixture({
        environmentId,
        id: ThreadId.make("t" + i),
        projectId: p,
        title: ["Refactor loader", "Review metrics", "Remote session"][i]!,
        providerInstanceId: ProviderInstanceId.make(i === 1 ? "claudeAgent" : "codex"),
      }),
    );
    const projects = [
      makeProject(a),
      makeProject(b),
      {
        ...makeProject(a),
        id: ProjectId.make("review"),
        title: "metrics",
        workspaceRoot: "/projects/metrics",
      },
      {
        ...makeProject(a),
        id: ProjectId.make("runner"),
        title: "runner",
        workspaceRoot: "/projects/runner",
      },
    ];
    vi.mocked(useProjects).mockReturnValue(projects);
    const archived = makeThreadFixture({
      environmentId: a,
      projectId: p,
      id: ThreadId.make("previous"),
      title: "Old notebook",
      archivedAt: "2026-01-02T12:00:00.000Z",
    });
    const refresh = vi.fn();
    vi.mocked(useArchivedThreadSnapshots).mockReturnValue({
      snapshots: [
        {
          environmentId: a,
          snapshot: {
            schemaVersion: 1,
            snapshotSequence: 42,
            projects: [],
            threads: [archived.source],
          },
        },
      ],
      refresh,
      isLoading: false,
      error: null,
    });
    const updateProjectGroup = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    const canOrganizeProjectGroup = vi.fn().mockReturnValue(false);
    vi.mocked(useProjectGroupUpdate).mockReturnValue({
      updateProjectGroup,
      canOrganizeProjectGroup,
    });
    const identities = [
      { environmentId: a, label: "example-cedar" },
      { environmentId: b, label: "example-birch" },
      { environmentId: EnvironmentId.make("gamma"), label: "example-maple" },
    ];
    vi.mocked(useEnvironmentIdentities).mockReturnValue(identities);
    vi.mocked(useConnectedEnvironmentIds).mockReturnValue([a, b]);
    vi.mocked(useEnvironmentsWithScope).mockReturnValue(new Set([a, b]));
    vi.mocked(useQuietThreadShells).mockReturnValue(threads);
    let shells = threads;
    const command = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    const settle = vi.fn().mockResolvedValue(AsyncResult.success(undefined));
    vi.mocked(useOrchestrationCommand).mockImplementation((op) =>
      op === threadEnvironment.settle ? settle : command,
    );
    vi.mocked(useServerConfigs).mockReturnValue(
      new Map([[a, { environment: { capabilities: {} } } as unknown as EnvironmentServerConfig]]),
    );
    vi.mocked(readEnvironmentServerConfigLoaded).mockReturnValue(true);
    vi.mocked(readThreadShell).mockImplementation(
      (ref) =>
        shells.find((t) => t.id === ref.threadId && t.environmentId === ref.environmentId) ?? null,
    );
    vi.mocked(useQuietThreadShell).mockImplementation((ref) => (ref ? readThreadShell(ref) : null));
    const start = vi.fn().mockResolvedValue(null);
    vi.mocked(useNewThreadHandler).mockReturnValue(start);
    function Dispatch({ busy }: { busy: boolean }) {
      useReportWorkspaceSend(
        scopedThreadKey(scopeThreadRef(a, threads[0]!.id)),
        busy ? threads[0]!.updatedAt : null,
      );
      return null;
    }
    const show = (i: number, busy = false) => (
      <SidebarProvider>
        <style>{css}</style>
        {scenario === "localSend" && <Dispatch busy={busy} />}
        <div
          style={{
            width: 265,
            flexShrink: 0,
            display: "flex",
            flexDirection: "column",
            background: "var(--sidebar)",
            height: 610,
          }}
        >
          <WorkspaceNav onHistory={() => {}} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col overflow-x-hidden">
          <div className="flex h-11 px-4">
            <ChatHeader
              activeThreadEnvironmentId={positions[i]!}
              activeThreadId={threads[i]!.id}
              activeThreadTitle={threads[i]!.title}
              isServerThread
              activeProject={projects.find(
                (pr) => pr.environmentId === positions[i] && pr.id === p,
              )!}
              parentThreadLink={
                scenario === "parent"
                  ? { threadId: ThreadId.make("parent-id"), title: "Parent task" }
                  : null
              }
              onOpenThread={() => {}}
              rightPanelOpen={false}
              projectPathOnly
            />
          </div>
          <AgentTabs
            project={scopeProjectRef(positions[i]!, p)}
            id={threads[i]!.id}
            title={threads[i]!.title}
          />
        </div>
      </SidebarProvider>
    );
    // An older layout saved only the one tab visited on this device.
    const shown = vi.mocked(useThreadRouteTarget).mockReturnValue(null);
    onTestFinished(() => {
      shown.mockRestore();
    });
    editTabs(projectKey(a, p), () => ({ active: "t0", ids: ["t0"] }));
    vi.mocked(useEnvironmentProviders).mockReturnValue(new Map());

    const key = projectKey(a, p);
    const draft = DraftId.make("unsent-special");
    const store = () => useComposerDraftStore.getState();
    if (scenario === "draft" || scenario === "hide" || scenario === "middleDraft") {
      store().setLogicalProjectDraftThreadId("probe", scopeProjectRef(a, p), draft, {
        threadId: ThreadId.make("unsent"),
      });
      nameDraft(draft, "Saved research");
      expect(store().getDraftSession(draft)).toBeTruthy();
      if (scenario === "draft") {
        store().setLogicalProjectDraftThreadId(
          "probe",
          scopeProjectRef(a, p),
          DraftId.make("later"),
          { threadId: ThreadId.make("later") },
        );
        expect(store().getDraftSession(draft)).toBeTruthy();
        expect(
          partializeComposerDraftStoreState(store()).draftThreadsByThreadKey[draft],
        ).toBeTruthy();
        expect(draftName(draft)).toBe("Saved research");
        return;
      }
      store().setPrompt(draft, "unsent note");
      editTabs(key, () => ({ active: "t0", ids: ["t0", "unsent"] }));
    }
    if (scenario === "legacySettle") {
      editTabs(key, () => ({ active: "t0", ids: ["t0"], hidden: ["t1", "unloaded"] }));
    }
    if (scenario === "liveCounts") {
      vi.mocked(useQuietThreadShells).mockReturnValue(
        threads.map((t, i) => (i === 1 ? { ...t, remoteWorking: true } : t)),
      );
    }
    if (scenario === "attention") {
      // Older layouts may retain a hidden tab as the last selection.
      editTabs(key, () => ({ active: "t1", ids: ["t0", "t1"], hidden: ["t1"] }));
      vi.mocked(useQuietThreadShells).mockReturnValue(
        threads.map((t, i) => (i === 1 ? { ...t, hasPendingApprovals: true } : t)),
      );
    }
    if (scenario === "default") {
      const groups = [
        { id: DEFAULT, name: "", projects: [], archivedAt: archived.updatedAt },
        { id: "study", name: "Research", projects: ["review"] },
      ];
      const merged = removeGroup(reconcile(groups, ["repo", "review"]), "study");
      expect(merged[0]!.projects).toEqual(["repo", "review"]);
      expect(merged[0]!.archivedAt).toBeTruthy();
      saveGroups(a, groups);
    }
    if (scenario === "matchMany") {
      vi.mocked(useQuietThreadShells).mockReturnValue(
        threads.map((t, i) =>
          i < 2 ? { ...t, title: i === 0 ? "Agent review one" : "Agent review two" } : t,
        ),
      );
    }
    if (scenario === "lookup")
      vi.mocked(useQuietThreadShells).mockReturnValue(
        threads.map((t, i) => (i === 1 ? { ...t, title: "catalog" } : t)),
      );
    if (scenario === "archive" || scenario === "path") {
      canOrganizeProjectGroup.mockReturnValue(true);
      if (scenario === "archive")
        localStorage.setItem(
          "t3code:workspace-project-archive:v1",
          JSON.stringify({ [key]: archived.updatedAt }),
        );
      vi.mocked(useProjects).mockReturnValue(
        projects.map((pr, i) => (i === 0 ? { ...pr, archivedAt: archived.updatedAt } : pr)),
      );
    }
    if (scenario === "sort") {
      saveGroups(a, [{ id: DEFAULT, name: "", projects: ["repo", "review", "runner"] }]);
      vi.mocked(useProjects).mockReturnValue(
        projects.map((pr, i) => (i === 3 ? { ...pr, title: "catalog-2" } : pr)),
      );
    }

    if (scenario === "editor") {
      const onSave = vi.fn();
      const form = (moved: boolean) => (
        <WorkspaceEditor
          host="test-host"
          id="study"
          deleting={false}
          groups={[
            { id: DEFAULT, name: "", projects: moved ? ["repo"] : [] },
            { id: "study", name: "Research", projects: moved ? [] : ["repo"] },
          ]}
          projects={[projects[0]!]}
          onSave={onSave}
          onClose={() => {}}
        />
      );
      await using screen = await render(form(false));
      await screen.rerender(form(true));
      await userEvent.fill(
        page.getByRole("textbox", { name: "Workspace name" }),
        "Research renamed",
      );
      await userEvent.keyboard("{Enter}");
      expect(onSave.mock.calls[0]![0][1].projects).toEqual([]);
      return;
    }
    if (scenario === "breadcrumb")
      saveGroups(a, [{ id: DEFAULT, name: "My Custom Team", projects: ["review"] }]);
    if (scenario === "readd") {
      localStorage.setItem(
        "t3code:workspace-project-archive:v1",
        JSON.stringify({ [key]: archived.updatedAt }),
      );
      saveGroups(a, [
        { id: DEFAULT, name: "", projects: ["repo"] },
        { id: "study", name: "Research", projects: ["review"] },
      ]);
      assignNewProject({ environmentId: a, workspaceId: "study" }, scopeProjectRef(a, p));
      expect(
        JSON.parse(localStorage.getItem("t3code:workspace-groups:v2")!).alpha[1].projects,
      ).toContain("repo");
    }
    if (scenario === "quota") {
      const err = vi.spyOn(console, "error").mockImplementation(() => {});
      const base = Storage.prototype.setItem;
      const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
        this: Storage,
        k,
        v,
      ) {
        if (k === "t3code:workspace-draft-names:v1")
          throw new DOMException("full", "QuotaExceededError");
        return base.call(this, k, v);
      });
      onTestFinished(() => {
        spy.mockRestore();
        err.mockRestore();
      });
      const close = vi.fn();
      await using screen = await render(
        <AgentRename
          item={{ env: a, draft, id: ThreadId.make("unsent"), title: "New agent", date: "" }}
          close={close}
        />,
      );
      await userEvent.fill(page.getByRole("textbox", { name: "Agent name" }), "Research name");
      await userEvent.keyboard("{Enter}");
      expect(close).not.toHaveBeenCalled();
      expect(page.getByRole("alert").element().textContent).toContain("Could not save");
      expect(err).toHaveBeenCalled();
      expect(draftName(draft)).toBeUndefined();
      return;
    }
    const many = [
      ...threads,
      ...Array.from({ length: 18 }, (_, i) => ({
        ...threads[0]!,
        id: ThreadId.make("more" + i),
        title: "Study number " + i,
      })),
    ];
    if (scenario === "scroll") vi.mocked(useQuietThreadShells).mockReturnValue(many);
    if (scenario === "subagents" || scenario === "legacySubagent") {
      const child = (id: string, parent: string) =>
        makeThreadFixture({
          id: ThreadId.make(id),
          environmentId: a,
          projectId: p,
          title: id,
          lineage: {
            rootThreadId: threads[1]!.id,
            parentThreadId: ThreadId.make(parent),
            relationshipToParent: "subagent",
          },
        });
      positions.push(a);
      threads[1] = { ...threads[1]!, pendingSubagentRequest: "approval" };
      threads.push(
        { ...child("Nested", "Worker"), hasPendingApprovals: true },
        { ...child("Worker", "t1"), pendingSubagentRequest: "approval" },
        { ...child("Finished", "t1"), settledOverride: "settled" },
        child("Missing parent", "t2"),
      );
      editTabs(key, () => ({
        ids: ["Nested", "t0", "Worker", "t1", "not-loaded"],
        active: "Nested",
        hidden: ["Finished"],
      }));
    }
    if (scenario === "sideChats" || scenario === "legacySideChat") {
      const initialPanels = useRightPanelStore.getState();
      onTestFinished(() => {
        useRightPanelStore.setState(initialPanels, true);
      });
      const child = (name: string, parent: number, sideChat: boolean, env = a) =>
        makeThreadFixture({
          id: ThreadId.make(name),
          environmentId: env,
          projectId: p,
          title: name,
          lineage: {
            rootThreadId: threads[parent]!.id,
            parentThreadId: threads[parent]!.id,
            relationshipToParent: "fork",
            ...(sideChat ? { sideChat: true } : {}),
          },
        });
      threads.push(
        { ...child("Side question", 1, true), hasPendingApprovals: true },
        { ...child("Settled side", 1, true), settledOverride: "settled" },
        child("Regular branch", 1, false),
        { ...child("First side", 0, true), projectId: ProjectId.make("review") },
        child("Other environment", 1, true, b),
      );
      editTabs(key, () => ({
        ids: ["Side question", "t0", "t1", "not-loaded"],
        active: "Side question",
        hidden: ["Settled side"],
      }));
    }
    const registry = scenario === "legacySettle" ? AtomRegistry.make() : null;
    onTestFinished(() => registry?.dispose());
    const current = (i: number) =>
      registry ? <RegistryContext value={registry}>{show(i)}</RegistryContext> : show(i);
    await using screen = await render(
      current(
        scenario === "legacySideChat" || scenario === "legacySubagent" || scenario === "attention"
          ? 2
          : 0,
      ),
    );
    const nav = vi.spyOn(screen.router!, "navigate").mockResolvedValue(undefined);
    const row = (name: string) => screen.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog");
    const search = screen.container.querySelector(".ws-search input")!;

    if (scenario === "middleSettle" || scenario === "rejectSettle" || scenario === "legacySettle") {
      const saved = () => JSON.parse(localStorage.getItem("t3code:workspace-tabs:v1")!)[key];
      const accepted = () => {
        shells = threads.map((t, i) =>
          i === 1 ? { ...t, settledOverride: "settled" as const, settledAt: t.updatedAt } : t,
        );
        vi.mocked(useQuietThreadShells).mockReturnValue(shells);
        return AsyncResult.success(undefined);
      };
      const target = { environmentId: a, input: { threadId: threads[1]!.id } };
      if (scenario === "legacySettle") {
        await userEvent.click(row("Search history"));
        const button = dialog.getByRole("button", { name: "Complete and sync Review metrics" });
        await expect.element(button).toBeVisible();
        expect(settle).not.toHaveBeenCalled();
        settle.mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Try again"))));
        await userEvent.click(button);
        await expect.element(button).toBeEnabled();
        expect(settle).toHaveBeenCalledExactlyOnceWith(target);
        expect(saved().hidden).toEqual(["t1", "unloaded"]);
        const queued = Atom.make<ReadonlySet<ThreadId>>(new Set([threads[1]!.id]));
        const sync = vi.spyOn(threadEnvironment, "pendingSyncAtom").mockReturnValue(queued);
        onTestFinished(() => {
          sync.mockRestore();
        });
        settle.mockClear().mockImplementationOnce(accepted);
        await userEvent.click(button);
        await expect.element(button).not.toBeInTheDocument();
        await expect.element(dialog.getByText("Pending sync")).toBeVisible();
        registry!.set(queued, new Set());
        await expect.element(dialog.getByText("Pending sync")).not.toBeInTheDocument();
        expect(saved().hidden).toEqual(["unloaded"]);
        await userEvent.keyboard("{Escape}");
      } else {
        if (scenario === "rejectSettle") {
          settle.mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Still running"))));
        } else {
          settle.mockImplementationOnce(accepted);
        }
        await row("Review metrics").click({ button: "middle" });
        if (scenario === "rejectSettle") {
          await expect.element(row("Mark completed Review metrics")).toBeEnabled();
          expect(row("Completed").element().textContent).toContain("0");
          expect(settle).toHaveBeenCalledExactlyOnceWith(target);
          expect(saved().hidden ?? []).not.toContain("t1");
          settle.mockClear().mockImplementationOnce(accepted);
          await userEvent.click(row("Mark completed Review metrics"));
        }
        await expect.element(row("Review metrics")).not.toBeInTheDocument();
        expect(saved().hidden ?? []).not.toContain("t1");
      }
      expect(settle).toHaveBeenCalledExactlyOnceWith(target);
      expect(command).not.toHaveBeenCalled();
      expect(nav).not.toHaveBeenCalled();
      expect(start).not.toHaveBeenCalled();
      expect(row("Completed").element().textContent).toContain("1");
      shells = threads;
      vi.mocked(useQuietThreadShells).mockReturnValue(shells);
      await screen.rerender(current(0));
      await expect.element(row("Review metrics")).toBeVisible();
    }
    if (scenario === "localSend") {
      await screen.rerender(show(0, true));
      await expect.element(row("Working 1").first()).toBeVisible();
      expect(screen.container.querySelector(".ws-bar .ws-dot")?.getAttribute("aria-label")).toBe(
        "Working",
      );
      await screen.rerender(show(0));
      expect(row("Working 1").query()).toBeNull();
      await screen.rerender(show(0, true));
      vi.mocked(useQuietThreadShells).mockReturnValue(
        threads.map((t, i) => (i === 0 ? { ...t, remoteWorking: true } : t)),
      );
      await screen.rerender(show(0, true));
      await screen.rerender(show(0));
      await expect.element(row("Working 1").first()).toBeVisible();
      expect(row("Working 2").query()).toBeNull();
    }
    if (scenario === "liveCounts") {
      await userEvent.click(row("Working 1").first());
      await expect.element(page.getByRole("menuitem", { name: /Review metrics/ })).toBeVisible();
      await userEvent.keyboard("{Escape}");
      const hideReview = async () => {
        editTabs(key, () => ({ active: "t0", ids: ["t0"], hidden: ["t1"] }));
        await screen.rerender(show(0));
      };
      await hideReview();
      const counts = () =>
        screen.container.querySelector(".ws-bar .ws-counts")?.getAttribute("aria-label");
      const empty = "Needs you 0 · Working 0 · Unread completions 0";
      expect(counts()).toBe(empty);
      expect(screen.container.querySelector(".ws-tree .ws-counts")).toBeNull();
      await userEvent.fill(search, "Review metrics");
      expect(screen.container.querySelector(".ws-tree .ws-match")).toBeNull();
      await userEvent.fill(search, "");
      const previous = "2026-12-21T05:35:07.000Z",
        finished = "2026-12-21T05:35:22.222Z";
      const run = {
        runId: RunId.make("result"),
        status: "completed" as const,
        requestedAt: previous,
        startedAt: previous,
        completedAt: finished,
        assistantMessageId: null,
      };
      const results = threads.map((t, i) => ({
        ...t,
        title: "Review metrics",
        latestRun: { ...run, completedAt: i === 0 ? previous : finished },
        lastVisitedAt: i === 0 ? previous : null,
      }));
      const hidden = { ...results[1]!, lastVisitedAt: previous };
      const prior = useTabChanges.getState();
      onTestFinished(() => {
        useTabChanges.setState(prior, true);
      });
      useTabChanges.setState(
        new Map([
          [scopedThreadKey(scopeThreadRef(a, hidden.id)), { ...threads[1]!, remoteWorking: true }],
        ]),
        true,
      );
      vi.mocked(useQuietThreadShells).mockReturnValue([results[0]!, hidden, results[2]!]);
      await screen.rerender(show(0));
      expect(counts()).toBe(empty);
      expect(screen.container.querySelector(".ws-tree .ws-counts")).toBeNull();
      expect(row("Completed").element().textContent).toContain("0");
      await userEvent.click(row("Unread completions 0"));
      const menu = page.getByRole("menu");
      await expect.element(menu.getByRole("menuitem")).toBeVisible();
      expect(menu.getByRole("menuitem").elements()).toHaveLength(1);
      expect(menu.getByRole("menuitem").element().textContent).toContain(statusTime(previous));
      await userEvent.keyboard("{Escape}");
      await userEvent.click(row("Search history"));
      await userEvent.fill(dialog.getByRole("searchbox"), "demo-catalog " + statusTime(finished));
      await userEvent.click(dialog.getByText(/Hidden.*Unread completions/));
      expect(nav).toHaveBeenCalledWith(
        expect.objectContaining({ params: { threadId: "t1", environmentId: a } }),
      );
      await screen.rerender(show(1));
      await userEvent.click(row("Unread completions 1").first());
      const result = menu.getByRole("menuitem").first();
      await expect.element(result).toBeVisible();
      expect(result.element().textContent).toContain(statusTime(finished));
      expect(menu.getByRole("menuitem").elements()).toHaveLength(2);
      await userEvent.click(result);
      useTabChanges.setState(prior, true);
      vi.mocked(useQuietThreadShells).mockReturnValue([
        results[0]!,
        { ...hidden, lastVisitedAt: finished },
        results[2]!,
      ]);
      await screen.rerender(show(1));
      const saved = JSON.parse(localStorage.getItem("t3code:workspace-tabs:v1")!)[key];
      expect(saved.hidden ?? []).not.toContain("t1");
      expect(saved.ids).toContain("t1");
      expect(row("Unread completions 1").query()).toBeNull();
      await userEvent.click(row("Unread completions 0"));
      await expect.element(page.getByRole("menuitem").first()).toBeVisible();
      expect(page.getByRole("menuitem").first().element().textContent).toContain(
        statusTime(finished),
      );
      await userEvent.keyboard("{Escape}");
      await screen.rerender(show(0));
      await hideReview();
      await userEvent.click(row("Unread completions 0"));
      await expect.element(menu.getByRole("menuitem")).toBeVisible();
      expect(menu.getByRole("menuitem").elements()).toHaveLength(1);
      expect(menu.getByRole("menuitem").element().textContent).toContain(statusTime(previous));
      await userEvent.keyboard("{Escape}");
    }
    if (scenario === "subagents") {
      expect(
        screen.container.querySelector(".ws-bar .ws-counts")?.getAttribute("aria-label"),
      ).toContain("Needs you 1");
      expect(
        Array.from(screen.container.querySelectorAll(".ws-open"), (n) => n.textContent),
      ).toEqual(["Refactor loader", "Review metrics", "Missing parent"]);
      const saved = JSON.parse(localStorage.getItem("t3code:workspace-tabs:v1")!)[key];
      expect(saved.ids).toEqual(["t0", "t1", "not-loaded", "Missing parent"]);
      expect(saved.hidden).not.toContain("Finished");
      expect(row("Completed").element().textContent).toContain("0");
      // Following a direct link to the nested thread keeps its owner selected and clickable.
      await screen.rerender(show(3));
      const owner = screen.getByRole("button", { name: /^Review metrics/ });
      expect(owner.element().getAttribute("aria-current")).toBe("page");
      expect(screen.getByRole("button", { name: /^Nested/ }).query()).toBeNull();
      await userEvent.click(owner);
    }
    if (scenario === "legacySubagent") await userEvent.click(row("demo-catalog").first());
    if (scenario === "subagents" || scenario === "legacySubagent") {
      expect(nav).toHaveBeenCalledExactlyOnceWith({
        to: "/$environmentId/$threadId",
        params: { environmentId: a, threadId: "t1" },
      });
      return;
    }
    if (scenario === "sideChats" || scenario === "legacySideChat") {
      const panel = (env: typeof a, parent: string) =>
        selectActiveRightPanelSurface(
          useRightPanelStore.getState().byThreadKey,
          scopeThreadRef(env, ThreadId.make(parent)),
        )?.id;
      if (scenario === "sideChats") {
        const labels = () =>
          Array.from(screen.container.querySelectorAll(".ws-open"), (node) => node.textContent);
        expect(labels()).toEqual(["Refactor loader", "Review metrics", "Regular branch"]);
        const saved = JSON.parse(localStorage.getItem("t3code:workspace-tabs:v1")!)[key];
        expect(saved.ids).not.toContain("Side question");
        expect(saved.ids).toContain("not-loaded");
        expect(saved.hidden).not.toContain("Settled side");
        expect(
          screen.container.querySelector(".ws-bar .ws-counts")?.getAttribute("aria-label"),
        ).toContain("Needs you 0");
        expect(row("Completed").element().textContent).toContain("0");
        await userEvent.fill(search, "Side question");
        expect(screen.container.querySelector(".ws-tree .ws-match")).toBeNull();
        await userEvent.fill(search, "");
        await row("Refactor loader").click({ button: "right" });
        await userEvent.click(page.getByRole("menuitem", { name: "First side" }));
        expect(panel(a, "t0")).toBe("thread:First side");
        expect(nav).not.toHaveBeenCalled();
        await row("Review metrics").click({ button: "right" });
        expect(page.getByRole("menuitem", { name: "Other environment" }).query()).toBeNull();
        expect(page.getByRole("menuitem", { name: "First side" }).query()).toBeNull();
        await expect.element(page.getByRole("menuitem", { name: "Settled side" })).toBeVisible();
        await userEvent.click(page.getByRole("menuitem", { name: /Side question/ }));
        expect(labels()).toEqual(["Refactor loader", "Review metrics", "Regular branch"]);
      } else {
        await userEvent.click(row("demo-catalog").first());
      }
      expect(nav).toHaveBeenCalledExactlyOnceWith({
        to: "/$environmentId/$threadId",
        params: { environmentId: a, threadId: "t1" },
      });
      expect(panel(a, "t1")).toBe("thread:Side question");
      expect(panel(b, "t1")).toBeUndefined();
      expect(command).not.toHaveBeenCalled();
    }
    if (scenario === "narrow") {
      await page.viewport(715, 610);
      await expect.element(row("New agent in this project")).not.toBeInTheDocument();
      await page.viewport(1100, 610);
      await expect.element(row("New agent in this project")).toBeVisible();
    }
    if (scenario === "transfer") {
      await userEvent.click(row("Filter environment"));
      await userEvent.click(page.getByRole("menuitem", { name: "Back up or transfer layout…" }));
      await expect.element(dialog.getByRole("button", { name: "Export layout" })).toBeVisible();
      await userEvent.keyboard("{Escape}");
    }
    if (scenario === "shortcuts") {
      const fire = (key: string, code: string, shiftKey: boolean) =>
        window.dispatchEvent(
          new KeyboardEvent("keydown", {
            key,
            code,
            shiftKey,
            metaKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      fire("]", "BracketRight", true);
      expect(nav).toHaveBeenCalledWith(
        expect.objectContaining({ params: { threadId: "t1", environmentId: a } }),
      );
      nav.mockClear();
      fire("2", "Digit2", false);
      expect(nav).toHaveBeenCalledWith(
        expect.objectContaining({ params: { threadId: "t1", environmentId: a } }),
      );
      nav.mockClear();
      await userEvent.click(row("Search history"));
      fire("2", "Digit2", false);
      expect(nav).not.toHaveBeenCalled();
    }
    if (scenario === "scroll") {
      const strip = screen.container.querySelector(".ws-scroll")! as HTMLElement;
      strip.scrollLeft = strip.scrollWidth;
      const prior = strip.scrollLeft;
      expect(strip.scrollLeft).toBeGreaterThan(150);
      vi.mocked(useQuietThreadShells).mockReturnValue(
        many.map((t, i) =>
          i === 12 ? { ...t, title: "An updated title from another window" } : t,
        ),
      );
      await screen.rerender(show(0));
      expect(strip.scrollLeft).toBe(prior);
    }
    if (scenario === "parent") {
      const header = screen.container.querySelector('nav[aria-label="Thread breadcrumb"]')!;
      expect(header.textContent).toContain("Parent task");
      expect(header.querySelector('[aria-label*="Open parent thread"]')).toBeTruthy();
    }
    if (scenario === "breadcrumb") {
      expect(
        screen.container.querySelector('section[aria-label="My Custom Team"]')!.textContent,
      ).toContain("demo-catalog");
      const header = screen.container.querySelector('nav[aria-label="Thread breadcrumb"]')!;
      expect(header.textContent).toContain("example-cedar");
      expect(header.textContent).toContain("My Custom Team");
    }
    if (scenario === "readd") {
      expect(
        screen.container.querySelector('section[aria-label="Research"]')!.textContent,
      ).toContain("demo-catalog");
      expect(
        screen.container.querySelector('section[aria-label="Research"]')!.textContent,
      ).toContain("metrics");
    }
    if (scenario === "matchMany") {
      await userEvent.fill(search, "Agent review");
      await expect.element(row("Open agent Agent review one · example-cedar")).toBeVisible();
      await userEvent.click(row("Open agent Agent review two · example-cedar"));
      expect(nav).toHaveBeenCalledWith(
        expect.objectContaining({ params: { threadId: "t1", environmentId: a } }),
      );
    }
    if (scenario === "staleEdit") {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      onTestFinished(() => {
        confirm.mockRestore();
      });
      await row("runner").click({ button: "right" });
      await userEvent.click(page.getByRole("menuitem", { name: "Rename", exact: true }));
      await userEvent.fill(screen.getByRole("textbox", { name: "Project name" }), "My change");
      vi.mocked(useProjects).mockReturnValue(
        projects.map((pr, i) => (i === 3 ? { ...pr, title: "Remote change" } : pr)),
      );
      await screen.rerender(show(0));
      await userEvent.keyboard("{Enter}");
      expect(confirm).toHaveBeenCalledWith(expect.stringContaining("Remote change"));
      expect(updateProjectGroup).not.toHaveBeenCalled();
      await expect.element(row("Remote change")).toBeVisible();
    }
    if (scenario === "rename") {
      await row("runner").click({ button: "right" });
      await userEvent.click(page.getByRole("menuitem", { name: "Rename", exact: true }));
      await expect.element(screen.getByRole("textbox", { name: "Project name" })).toBeVisible();
      vi.mocked(useProjects).mockReturnValue(
        projects.map((pr, i) => (i === 3 ? { ...pr, title: "runner remote" } : pr)),
      );
      await screen.rerender(show(0));
      await userEvent.keyboard("{Tab}");
      expect(updateProjectGroup).not.toHaveBeenCalled();
      await expect.element(row("runner remote")).toBeVisible();
    }
    if (scenario === "hide" || scenario === "middleDraft") {
      if (scenario === "middleDraft") {
        const send = draftSendState(scopedThreadKey(scopeThreadRef(a, ThreadId.make("unsent"))));
        send.sendInFlight.current = true;
        try {
          await row("Saved research").click({ button: "middle" });
          await expect.element(row("Saved research")).toBeVisible();
        } finally {
          send.sendInFlight.current = false;
        }
        await row("Saved research").click({ button: "middle" });
      } else {
        await userEvent.hover(row("Saved research"));
        await userEvent.click(row("Hide draft Saved research"));
      }
      expect(settle).not.toHaveBeenCalled();
      expect(command).not.toHaveBeenCalled();
      expect(row("Saved research").query()).toBeNull();
      expect(store().getDraftSession(draft)).toBeTruthy();
      expect(store().draftsByThreadKey[draft]!.prompt).toBe("unsent note");
      await userEvent.click(row("Search history"));
      await userEvent.fill(dialog.getByRole("searchbox"), "Saved research");
      await userEvent.click(dialog.getByText("Saved research"));
      expect(nav).toHaveBeenCalledWith(expect.objectContaining({ params: { draftId: draft } }));
      await userEvent.fill(search, "Saved research");
      expect(screen.container.querySelector(".ws-tree .ws-match")).toBeNull();
      expect(row("demo-catalog").query()).toBeNull();
    }
    if (scenario === "archive" || scenario === "path") {
      await userEvent.click(row("Search history"));
      await userEvent.click(dialog.getByRole("button", { name: "Projects", exact: true }));
      const restore = dialog.getByRole("button", { name: "Restore demo-catalog", exact: true });
      await expect.element(restore).toBeVisible();
      if (scenario === "path") {
        await userEvent.fill(dialog.getByRole("searchbox"), "/projects/repo");
        await expect.element(restore).toBeVisible();
        await userEvent.fill(dialog.getByRole("searchbox"), "demo-catalog");
        await expect.element(restore).toBeVisible();
      } else {
        await userEvent.click(restore);
        expect(updateProjectGroup).toHaveBeenCalledWith(
          expect.anything(),
          { archived: false },
          expect.anything(),
        );
        vi.mocked(useProjects).mockReturnValue(projects);
        await screen.rerender(show(0));
        await expect.element(restore).not.toBeInTheDocument();
        expect(updateProjectGroup).toHaveBeenCalledTimes(1);
      }
      await userEvent.keyboard("{Escape}");
    }
    if (scenario === "lookup" || scenario === "attention") {
      if (scenario === "lookup") await userEvent.fill(search, "catalog");
      else {
        expect(row("Needs you 1").query()).toBeNull();
        await userEvent.click(row("demo-catalog").first());
        expect(nav).toHaveBeenCalledWith(
          expect.objectContaining({ params: { threadId: "t0", environmentId: a } }),
        );
        await screen.rerender(show(0));
        expect(row("Needs you 1").query()).toBeNull();
        expect(screen.container.querySelector('.ws-bar [data-sort-id="t1"]')).toBeNull();
        await screen.rerender(show(1));
        await expect.element(row("Needs you 1").first()).toBeVisible();
      }
      if (scenario === "lookup") {
        await userEvent.click(row("Open agent catalog · example-cedar"));
      } else {
        await userEvent.click(row("Needs you 1").first());
        await userEvent.click(page.getByRole("menuitem", { name: /Review metrics/ }));
      }
      expect(nav).toHaveBeenCalledWith(
        expect.objectContaining({ params: { threadId: "t1", environmentId: a } }),
      );
    }
    if (scenario === "default") {
      expect(screen.container.querySelector(".ws-restore")?.textContent).toContain(
        "Default archived",
      );
      expect(row("runner").query()).toBeNull();
      await expect.element(row("metrics")).toBeVisible();
      await userEvent.fill(search, "runner");
      expect(row("runner").query()).toBeNull();
    }
    if (scenario === "sort") {
      await userEvent.fill(search, "catalog");
      expect(row("metrics").query()).toBeNull();
      const drag = row("Reorder demo-catalog").first().element() as HTMLElement;
      drag.focus();
      await userEvent.keyboard("{Alt>}{ArrowDown}{/Alt}");
      await vi.waitFor(() =>
        expect(
          JSON.parse(localStorage.getItem("t3code:workspace-groups:v2")!).alpha[0].projects,
        ).toEqual(["runner", "review", "repo"]),
      );
    }
  });

it("transfers only matching hosts and rolls back a failed write", ({ onTestFinished }) => {
  const base = decodeLayout(
    JSON.stringify({
      version: 1,
      groups: {
        alpha: [{ id: DEFAULT, name: "", projects: ["p", "other"] }],
        beta: [{ id: DEFAULT, name: "Keep", projects: [] }],
      },
      tabs: {},
      workspaces: [],
      servers: ["alpha", "beta"],
      fold: {},
      hidden: [],
    }),
  );
  const source = decodeLayout(
    JSON.stringify({
      ...base,
      groups: {
        alpha: [{ id: DEFAULT, name: "New", projects: ["p"] }],
        unknown: [{ id: DEFAULT, name: "Foreign", projects: [] }],
      },
      tabs: { "alpha:p": { ids: ["two", "one"], active: "two" } },
    }),
  );
  const merged = mergeLayout(base, source, [
    { id: "alpha", name: "Host", groups: base.groups.alpha! },
  ]);
  expect(merged.groups.alpha![0]).toMatchObject({ name: "New", projects: ["p", "other"] });
  expect(merged.groups.beta).toEqual(base.groups.beta);
  expect(merged.groups.unknown).toBeUndefined();
  expect(merged.tabs["alpha:p"]!.ids).toEqual(["two", "one"]);
  expect(() => decodeLayout(JSON.stringify({ ...source, version: 5 }))).toThrow();
  expect(() =>
    decodeLayout(
      JSON.stringify({
        ...source,
        groups: { alpha: [{ id: DEFAULT, name: "", projects: ["p", "p"] }] },
      }),
    ),
  ).toThrow();
  const raw = () =>
    JSON.stringify(
      Object.fromEntries(
        Object.keys(localStorage)
          .sort()
          .map((k) => [k, localStorage.getItem(k)]),
      ),
    );
  const before = raw();
  const original = Storage.prototype.setItem;
  const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (
    this: Storage,
    k,
    v,
  ) {
    if (k === "t3code:workspace-tabs:v1") throw new DOMException("quota");
    original.call(this, k, v);
  });
  onTestFinished(() => {
    spy.mockRestore();
  });
  expect(() => applyLayout(base, merged)).toThrow();
  expect(raw()).toEqual(before);
  spy.mockRestore();
  applyLayout(base, merged);
  expect(decodeLayout(localStorage.getItem("t3code:workspace-rollback:v1")!)).toEqual(base);
  expect(JSON.parse(localStorage.getItem("t3code:workspace-groups:v2")!)).toEqual(merged.groups);
});
