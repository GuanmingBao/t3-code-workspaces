import { syncDocumentElectronPlatformClasses } from "../../lib/windowControlsOverlay";
import { DraftId } from "../../composerDraftStore";
import { AgentRename } from "./AgentRename";
import { draftName, nameDraft } from "./agentNames";
import { useEnvironmentsWithScope } from "../../state/session";
import { useArchivedThreadSnapshots } from "../../lib/archivedThreadsState";
import { useProjectGroupUpdate } from "../../hooks/useProjectGroupUpdate";
import css from "../../index.css?inline";
import { it, expect, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import {
  ProviderDriverKind,
  type ServerProvider,
  RunId,
  EnvironmentId,
  ProjectId,
  ThreadId,
  ProviderInstanceId,
} from "@t3tools/contracts";
import { useThreadRouteTarget } from "../../hooks/useThreadRouteTarget";
import { scopeThreadRef, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { act, render } from "../../../test/render";
import { reorderWorkspaces } from "./workspaceOrder";
import { makeThreadFixture } from "../../test-fixtures";
import type { EnvironmentServerConfig } from "@t3tools/client-runtime/connection";
import { AsyncResult } from "effect/reactivity";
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
import { reconcile, transfer, assignNewProject, DEFAULT } from "./groups";
import { editTabs, projectKey, moveTab } from "./workspace";
vi.mock("../../lib/archivedThreadsState", { spy: true });
vi.mock("../../hooks/useProjectGroupUpdate", { spy: true });
vi.mock("../../state/use-orchestration-command", { spy: true });
vi.mock("../../state/session", { spy: true });
vi.mock("../../state/entities", { spy: true });
vi.mock("../../state/environments", { spy: true });
vi.mock("../../hooks/useThreadRouteTarget", { spy: true });
vi.mock("../../hooks/useHandleNewThread", { spy: true });
it("keeps tabs and ordering scoped to the host across filtering, renaming and workspace deletion", async ({
  onTestFinished,
}) => {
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
  vi.mocked(useProjectGroupUpdate).mockReturnValue({ updateProjectGroup, canOrganizeProjectGroup });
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
  vi.mocked(useOrchestrationCommand).mockReturnValue(command);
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
  const show = (i: number) => (
    <SidebarProvider>
      <style>{css}</style>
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
            activeProject={projects.find((pr) => pr.environmentId === positions[i] && pr.id === p)!}
            parentThreadLink={null}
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
  await using screen = await render(show(0));
  expect(screen.container.querySelectorAll(".ws-open")).toHaveLength(2);
  expect(screen.container.querySelector('.ws-open[aria-current="page"]')?.textContent).toBe(
    "Refactor loader",
  );
  // A custom instance can have any id. Its driver belongs to this environment
  // and can arrive after the cached shell, without a change of route.
  const instanceId = ProviderInstanceId.make("studio-01");
  const custom = (id: typeof instanceId) =>
    threads.map((t) => ({
      ...t,
      providerInstanceId: id,
      modelSelection: { ...t.modelSelection, instanceId: id },
    }));
  const driver = () =>
    screen.container
      .querySelector('.ws-open[aria-current="page"] [data-agent-driver]')
      ?.getAttribute("data-agent-driver");
  const provider = (kind: string) =>
    ({
      driver: ProviderDriverKind.make(kind),
      instanceId,
      models: [],
    }) as unknown as ServerProvider;
  vi.mocked(useQuietThreadShells).mockReturnValue(custom(ProviderInstanceId.make("Agy-01")));
  await screen.rerender(show(0));
  expect(driver()).toBe("antigravity");
  // A title just wider than the tab used to push the checkmark off the edge,
  // making the strip alternate between showing and hiding the scroll arrows.
  const long = { ...threads[0]!, title: "检查这份报告包含 External Data 吗" };
  vi.mocked(useQuietThreadShells).mockReturnValue([long]);
  await screen.rerender(show(0));
  const onlyTab = screen.container.querySelector(".ws-tab")!;
  const mark = onlyTab.querySelector(".ws-close")!;
  const singleStrip = screen.container.querySelector(".ws-scroll")!;
  expect(mark.getBoundingClientRect().right).toBeLessThanOrEqual(
    onlyTab.getBoundingClientRect().right,
  );
  expect(singleStrip.scrollWidth).toBe(singleStrip.clientWidth);
  expect(screen.container.querySelector(".ws-arrows")).toBeNull();
  vi.mocked(useQuietThreadShells).mockReturnValue(custom(instanceId));
  await screen.rerender(show(0));
  expect(driver()).toBeUndefined();
  vi.mocked(useEnvironmentProviders).mockReturnValue(
    new Map([
      [a, [provider("antigravity")]],
      [b, [provider("codex")]],
    ]),
  );
  await screen.rerender(show(0));
  expect(driver()).toBe("antigravity");
  expect(
    screen.container.querySelector('.ws-open [data-agent-driver="antigravity"] svg'),
  ).not.toBeNull();
  await screen.rerender(show(2));
  expect(driver()).toBe("codex");
  vi.mocked(useQuietThreadShells).mockReturnValue(threads);
  vi.mocked(useEnvironmentProviders).mockReturnValue(new Map());
  await screen.rerender(show(1));
  expect(driver()).toBe("claudeAgent");
  const labels = () =>
    Array.from(
      screen.container.querySelectorAll(".ws-open > .ws-agent-title"),
      (el) => el.textContent,
    );
  expect(labels()).toEqual(["Refactor loader", "Review metrics"]);
  await screen.rerender(show(2));
  expect(labels()).toEqual(["Remote session"]);
  await screen.rerender(show(1));
  expect(labels()).toEqual(["Refactor loader", "Review metrics"]);
  expect(screen.container.querySelector(".ws-tree")?.textContent).not.toContain("Refactor loader");
  expect(screen.container.querySelector(".ws-row .ws-name[aria-expanded]")).toBeNull();
  await screen.rerender(<div />);
  await screen.rerender(show(1));
  expect(labels()).toEqual(["Refactor loader", "Review metrics"]);
  // A legacy layout may still have locally hidden server tabs.
  await act(async () => {
    editTabs(projectKey(a, p), () => ({ active: "t1", ids: ["t1"], hidden: ["t0"] }));
  });
  expect(labels()).toEqual(["Review metrics"]);
  await screen.rerender(<div />);
  await screen.rerender(show(1));
  expect(labels()).toEqual(["Review metrics"]);
  expect(screen.container.querySelector(".ws-arrows")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Search history" }));
  await expect.element(page.getByRole("dialog").getByText("Refactor loader")).toBeVisible();
  await userEvent.keyboard("{Escape}");
  expect(screen.container.querySelector(".ws-tree")?.textContent).not.toContain("Refactor loader");
  await userEvent.click(screen.getByRole("button", { name: "New agent in this project" }));
  expect(start).toHaveBeenCalledWith(scopeProjectRef(a, p), { freshTab: true });
  expect(moveTab(["t0", "t1", "t2"], "t0", "t2")).toEqual(["t1", "t2", "t0"]);
  await screen.rerender(show(0));
  expect(labels()).toEqual(["Review metrics", "Refactor loader"]);

  const tab = (name: string) => screen.getByRole("button", { name, exact: true });
  const cursor = (el: Element) => getComputedStyle(el).cursor;
  const search = screen.container.querySelector(".ws-search input")!;
  expect(cursor(search)).toBe("text");
  expect(cursor(tab("Refactor loader").element())).toBe("default");
  expect(cursor(tab("Filter environment").element())).toBe("default");
  expect(cursor(tab("New agent in this project").element())).toBe("default");
  await userEvent.dragAndDrop(tab("Refactor loader"), tab("Review metrics"));
  expect(labels()).toEqual(["Refactor loader", "Review metrics"]);
  await userEvent.dragAndDrop(tab("Refactor loader"), tab("Review metrics"));
  expect(labels()).toEqual(["Review metrics", "Refactor loader"]);
  expect(screen.container.querySelector("[data-sorting]")).toBeNull();
  expect(screen.container.querySelector(".ws-machine")).toBeNull();
  const workspaceLabels = () =>
    Array.from(screen.container.querySelectorAll(".ws-group"), (e) => e.getAttribute("aria-label"));
  expect(workspaceLabels()).toEqual(["example-cedar", "example-birch", "example-maple"]);
  expect(
    screen.container.querySelector("nav ol")?.textContent?.match(/example-cedar/g),
  ).toHaveLength(1);
  vi.mocked(useEnvironmentIdentities).mockReturnValue(
    identities.map((h) => (h.environmentId === a ? { ...h, label: "example-renamed" } : h)),
  );
  await screen.rerender(show(0));
  expect(workspaceLabels()).toEqual(["example-renamed", "example-birch", "example-maple"]);
  vi.mocked(useEnvironmentIdentities).mockReturnValue(identities);
  await screen.rerender(show(0));
  const completedButton = tab("Completed").element();
  const footerBottom = () => completedButton.getBoundingClientRect().bottom;
  const pane = completedButton.parentElement!.parentElement!;
  const bottom = footerBottom();
  expect(pane.getBoundingClientRect().bottom - bottom).toBeLessThan(16);
  const viewport = pane.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')!;
  expect(viewport.contains(completedButton)).toBe(false);
  vi.mocked(useProjects).mockReturnValue([
    ...projects,
    ...Array.from({ length: 24 }, (_, i) => ({
      ...makeProject(a),
      id: ProjectId.make("extra" + i),
      title: "Z Extra " + i,
    })),
  ]);
  await screen.rerender(show(0));
  viewport.scrollTop = viewport.scrollHeight;
  expect(viewport.scrollTop).toBeGreaterThan(0);
  expect(footerBottom()).toBe(bottom);
  const follow = async (i: number) => {
    const t = threads[i]!;
    shown.mockReturnValue({ kind: "server", threadRef: scopeThreadRef(t.environmentId, t.id) });
    await screen.rerender(show(i));
    const active = screen.container.querySelector<HTMLElement>('.ws-row[data-active="true"]')!;
    const bounds = viewport.getBoundingClientRect();
    expect(active.getBoundingClientRect().top).toBeGreaterThanOrEqual(bounds.top - 1);
    expect(active.getBoundingClientRect().bottom).toBeLessThanOrEqual(bounds.bottom + 1);
  };
  await follow(0);
  viewport.scrollTop = viewport.scrollHeight;
  const manual = viewport.scrollTop;
  await screen.rerender(show(0));
  expect(viewport.scrollTop).toBe(manual);
  await follow(1);
  expect(viewport.scrollTop).toBeLessThan(manual);
  await follow(2);
  expect(viewport.scrollTop).toBeGreaterThan(0);
  await follow(0);
  shown.mockReturnValue(null);
  viewport.scrollTop = 0;
  vi.mocked(useProjects).mockReturnValue(projects);
  await screen.rerender(show(0));
  const server = (name: string) => page.getByRole("img", { name: "Reorder " + name });
  const newWorkspace = () => screen.getByRole("button", { name: "New workspace", exact: true });
  const serverNames = () =>
    Array.from(
      new Set(
        Array.from(screen.container.querySelectorAll(".ws-group"), (el) =>
          el.getAttribute("data-environment"),
        ),
      ),
    );
  await userEvent.click(tab("Filter environment"));
  const host = (name: string) => page.getByRole("menuitemcheckbox", { name });
  expect(cursor(host("example-maple").element())).toBe("default");
  expect(cursor(server("example-maple").element())).toBe("default");
  await userEvent.dragAndDrop(server("example-maple"), server("example-birch"));
  expect(serverNames()).toEqual(["example-cedar", "example-maple", "example-birch"]);
  await userEvent.dragAndDrop(server("example-cedar"), server("example-birch"));
  expect(serverNames()).toEqual(["example-maple", "example-birch", "example-cedar"]);
  expect(host("example-maple").query()).not.toBeNull();
  await userEvent.click(host("example-maple"));
  await userEvent.keyboard("{Escape}");
  expect(serverNames()).toEqual(["example-birch", "example-cedar"]);
  await screen.rerender(<div />);
  await screen.rerender(show(0));
  expect(serverNames()).toEqual(["example-birch", "example-cedar"]);
  await userEvent.click(newWorkspace());
  await userEvent.click(page.getByRole("menuitem", { name: "example-birch", exact: true }));
  await expect.element(page.getByRole("dialog")).toBeVisible();
  expect(page.getByRole("dialog").element().textContent).toContain("example-birch ·");
  await expect.element(page.getByRole("checkbox", { name: "demo-catalog" })).toBeVisible();
  expect(page.getByRole("checkbox", { name: "metrics" }).query()).toBeNull();
  await userEvent.fill(page.getByRole("textbox", { name: "Workspace name" }), "Remote work");
  await userEvent.click(page.getByRole("button", { name: "Create", exact: true }));
  await expect
    .element(screen.getByRole("button", { name: "Remote work", exact: true }))
    .toBeVisible();
  expect(
    screen.container
      .querySelector('section[aria-label="Remote work"]')
      ?.getAttribute("data-environment"),
  ).toBe("example-birch");
  expect(serverNames()).toEqual(["example-birch", "example-cedar"]);
  await userEvent.click(screen.getByRole("button", { name: "Filter environment" }));
  await userEvent.click(host("example-cedar"));
  await userEvent.click(host("example-cedar"));
  await userEvent.click(host("example-birch"));
  await userEvent.keyboard("{Escape}");
  expect(serverNames()).toHaveLength(1);
  await userEvent.click(newWorkspace());
  await userEvent.fill(page.getByRole("textbox", { name: "Workspace name" }), "Research");
  for (const name of ["demo-catalog", "metrics"]) {
    await userEvent.click(page.getByRole("checkbox", { name }));
  }
  await userEvent.click(page.getByRole("button", { name: "Create", exact: true }));
  const order = () =>
    Array.from(
      screen.container.querySelectorAll(
        'section[aria-label="Research"] .ws-row .ws-name span.truncate',
      ),
      (el) => el.textContent,
    );
  await expect.poll(order).toEqual(["demo-catalog", "metrics"]);
  await userEvent.dragAndDrop(
    screen.getByRole("button", { name: "Reorder metrics" }),
    screen.getByRole("button", { name: "Reorder demo-catalog" }),
    { targetPosition: { x: 8, y: 3 } },
  );
  await expect.poll(order).toEqual(["metrics", "demo-catalog"]);
  await screen.rerender(<div />);
  await screen.rerender(show(0));
  expect(order()).toEqual(["metrics", "demo-catalog"]);
  expect(serverNames()).toHaveLength(1);
  expect(screen.container.querySelector("h2")).toBeNull();
  expect(screen.container.querySelector("nav ol")?.textContent).toContain("Research");
  await userEvent.click(screen.getByRole("button", { name: "Add project to Research" }));
  await userEvent.click(page.getByRole("menuitem", { name: "Choose existing projects…" }));
  await userEvent.click(page.getByRole("checkbox", { name: "runner" }));
  await userEvent.click(page.getByRole("button", { name: "Save", exact: true }));
  await expect.poll(order).toEqual(["metrics", "demo-catalog", "runner"]);
  await userEvent.dragAndDrop(
    screen.getByRole("button", { name: "Reorder runner" }),
    screen.getByRole("button", { name: "example-cedar", exact: true }),
  );
  await expect.poll(order).toEqual(["metrics", "demo-catalog"]);

  await userEvent.click(screen.getByRole("button", { name: "Filter environment" }));
  await userEvent.click(host("All environments"));
  expect(serverNames()).toEqual(["example-maple", "example-birch", "example-cedar"]);
  await userEvent.click(host("All environments"));
  expect(serverNames()).toHaveLength(0);
  await userEvent.click(host("example-cedar"));
  await userEvent.keyboard("{Escape}");
  const row = (name: string) => screen.getByRole("button", { name, exact: true });
  const expanded = () => row("Research").element().getAttribute("aria-expanded");
  await userEvent.click(row("Research"));
  expect(expanded()).toBe("false");
  await userEvent.click(row("Toggle Research"));
  expect(expanded()).toBe("true");
  await row("Toggle Research").dblClick();
  expect(expanded()).toBe("true");
  await row("Research").dblClick();
  expect(expanded()).toBe("true");
  expect(screen.getByRole("textbox", { name: "Workspace name" }).query()).toBeNull();
  await userEvent.hover(row("metrics"));
  expect(cursor(row("metrics").element())).toBe("default");
  expect(cursor(row("Reorder metrics").element())).toBe("default");
  const projectRow = row("metrics").element().closest(".ws-row")!;
  const hover = getComputedStyle(projectRow).backgroundColor;
  const header = row("Research").element().closest(".ws-group-header")!;
  const projectBounds = projectRow.getBoundingClientRect();
  const workspaceBounds = header.getBoundingClientRect();
  expect(workspaceBounds.height).toBeGreaterThan(projectBounds.height);
  expect(parseFloat(getComputedStyle(header).fontSize)).toBeGreaterThan(
    parseFloat(getComputedStyle(projectRow).fontSize),
  );
  expect(projectBounds.left).toBeGreaterThan(workspaceBounds.left);
  expect(projectBounds.right).toBeCloseTo(workspaceBounds.right);
  expect(getComputedStyle(header).backgroundColor).not.toBe(hover);
  await userEvent.hover(row("Research"));
  expect(getComputedStyle(header).backgroundColor).toBe(hover);
  expect(cursor(row("Research").element())).toBe("default");
  expect(cursor(row("Toggle Research").element())).toBe("default");
  const labelWidth = (name: string) =>
    row(name).element().querySelector(".ws-label")!.getBoundingClientRect().width;
  const previousWorkspaceWidth = labelWidth("Research");
  await userEvent.click(row("Rename workspace Research"));
  const workspaceInput = screen
    .getByRole("textbox", { name: "Workspace name" })
    .element() as HTMLInputElement;
  expect(workspaceInput.selectionStart).toBe(workspaceInput.selectionEnd);
  await userEvent.fill(screen.getByRole("textbox", { name: "Workspace name" }), "example-cedar");
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("alert")).toBeVisible();
  await userEvent.fill(screen.getByRole("textbox", { name: "Workspace name" }), "Studies");
  await userEvent.keyboard("{Enter}");
  await expect.element(row("Studies")).toBeVisible();
  expect(labelWidth("Studies")).toBeLessThan(previousWorkspaceWidth);
  expect(document.activeElement).toBe(row("Studies").element());
  expect(getComputedStyle(row("Studies").element()).outlineStyle).toBe("none");
  expect(row("Studies").element().getAttribute("aria-expanded")).toBe("true");
  const navigate = vi.spyOn(screen.router!, "navigate").mockResolvedValue(undefined);
  const copy = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
  onTestFinished(() => {
    copy.mockRestore();
  });
  const reviewTab = row("Review metrics").element().closest<HTMLElement>('[data-sort="tab"]')!;
  const agentMenu = page.getByRole("menu", { name: "Agent actions for Review metrics" });
  const checkMenuPosition = async () => {
    const tabBounds = reviewTab.getBoundingClientRect();
    await expect
      .poll(() => Math.abs(agentMenu.element().getBoundingClientRect().right - tabBounds.right))
      .toBeLessThan(1);
    expect(
      Math.abs(agentMenu.element().getBoundingClientRect().top - tabBounds.bottom - 4),
    ).toBeLessThan(1);
  };
  await row("Review metrics").click({ button: "right", position: { x: 6, y: 5 } });
  await expect.element(agentMenu).toBeVisible();
  await checkMenuPosition();
  expect(agentMenu.getByRole("menuitem").all()).toHaveLength(2);
  expect(page.getByRole("textbox", { name: "Agent name" }).query()).toBeNull();
  await userEvent.click(agentMenu.getByRole("menuitem", { name: "Copy agent ID" }));
  expect(copy).toHaveBeenCalledExactlyOnceWith(threads[1]!.id);
  expect(navigate).not.toHaveBeenCalled();
  await expect.element(agentMenu).not.toBeInTheDocument();
  await row("Review metrics").click({ button: "right", position: { x: 80, y: 18 } });
  await expect.element(agentMenu).toBeVisible();
  await checkMenuPosition();
  await userEvent.keyboard("{Escape}");
  await expect.element(agentMenu).not.toBeInTheDocument();
  const strip = reviewTab.parentElement!;
  strip.style.maxWidth = "100px";
  strip.scrollLeft = 0;
  await row("Review metrics").click({ button: "right", position: { x: 20, y: 15 } });
  await expect.element(agentMenu).toBeVisible();
  await expect
    .poll(() =>
      Math.abs(
        agentMenu.element().getBoundingClientRect().right - strip.getBoundingClientRect().right,
      ),
    )
    .toBeLessThan(1);
  strip.scrollLeft = 90;
  await checkMenuPosition();
  strip.scrollLeft = strip.scrollWidth;
  await expect.element(agentMenu).not.toBeInTheDocument();
  strip.style.maxWidth = "";
  strip.scrollLeft = 0;
  expect(copy).toHaveBeenCalledTimes(1);
  const inactiveTab = row("Review metrics").element() as HTMLButtonElement;
  const oldWidth = reviewTab.getBoundingClientRect().width;
  inactiveTab.focus();
  await userEvent.keyboard("{F2}");
  await expect
    .element(page.getByRole("textbox", { name: "Agent name" }))
    .toHaveValue("Review metrics");
  await userEvent.keyboard("{Escape}");
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  await row("Review metrics").click({ button: "right" });
  await userEvent.click(agentMenu.getByRole("menuitem", { name: "Rename", exact: true }));
  await userEvent.fill(page.getByRole("textbox", { name: "Agent name" }), "第一轮排查");
  await userEvent.keyboard("{Enter}");
  expect(command).toHaveBeenCalledWith({
    environmentId: a,
    input: { threadId: threads[1]!.id, title: "第一轮排查" },
  });
  expect(navigate).not.toHaveBeenCalled();
  await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  expect(labels()).toEqual(["第一轮排查", "Refactor loader"]);
  expect(reviewTab.getBoundingClientRect().width).toBeLessThan(oldWidth);
  expect(reviewTab.querySelector(":focus-visible")).toBeNull();
  // The server catches up after the dialog closes. Later edits from other clients must win.
  vi.mocked(useQuietThreadShells).mockReturnValue(
    threads.map((t, i) => (i === 1 ? { ...t, title: "第一轮排查" } : t)),
  );
  await screen.rerender(show(0));
  vi.mocked(useQuietThreadShells).mockReturnValue(threads);
  await screen.rerender(show(0));
  expect(labels()).toEqual(["Review metrics", "Refactor loader"]);
  command.mockClear();
  await userEvent.click(row("demo-catalog"));
  expect(navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: a, threadId: threads[0]!.id },
  });
  navigate.mockClear();
  start.mockClear();
  await row("metrics").dblClick();
  expect(start).toHaveBeenCalledExactlyOnceWith(scopeProjectRef(a, ProjectId.make("review")), {
    freshTab: true,
  });
  expect(screen.getByRole("textbox", { name: "Project name" }).query()).toBeNull();
  await userEvent.hover(row("metrics"));
  await row("metrics").click({ button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Rename", exact: true }));
  await userEvent.fill(screen.getByRole("textbox", { name: "Project name" }), "Cancelled");
  await userEvent.keyboard("{Escape}");
  await expect.element(row("metrics")).toBeVisible();
  const previousProjectWidth = labelWidth("demo-catalog");
  await row("demo-catalog").dblClick();
  expect(navigate).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("textbox", { name: "Project name" }).query()).toBeNull();
  await userEvent.keyboard("{F2}");
  await userEvent.fill(screen.getByRole("textbox", { name: "Project name" }), "Loader");
  await userEvent.keyboard("{Enter}");
  expect(updateProjectGroup).toHaveBeenCalledExactlyOnceWith(
    [{ environmentId: a, id: p, environmentLabel: "example-cedar" }],
    { title: "Loader" },
    "Failed to rename project",
  );
  expect(localStorage.getItem("t3code:workspace-project-names:v1")).toBeNull();
  updateProjectGroup.mockClear();
  // A server update, including a change from another device, drives every label.
  projects[0] = { ...projects[0]!, title: "Loader" };
  vi.mocked(useProjects).mockReturnValue([...projects]);
  await screen.rerender(show(0));
  await expect.element(row("Loader")).toBeVisible();
  expect(labelWidth("Loader")).toBeLessThan(previousProjectWidth);
  expect(document.activeElement).toBe(row("Loader").element());
  expect(getComputedStyle(row("Loader").element()).outlineStyle).toBe("none");
  await userEvent.keyboard("{Tab}{Shift>}{Tab}{/Shift}");
  expect(document.activeElement).toBe(row("Loader").element());
  expect(getComputedStyle(row("Loader").element()).outlineStyle).toBe("solid");
  expect(screen.container.querySelector("nav ol")?.textContent).toContain("Loader");
  expect(start).toHaveBeenCalledTimes(1);
  await row("Studies").click({ button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Archive workspace" }));

  expect(row("Studies").query()).toBeNull();
  expect(labels()).toEqual(["Review metrics", "Refactor loader"]);
  await screen.rerender(<div />);
  await screen.rerender(show(0));
  await userEvent.click(row("Search history"));
  const dialog = page.getByRole("dialog");
  await expect.element(dialog.getByText("Loader", { exact: true })).toBeVisible();
  await userEvent.fill(dialog.getByRole("searchbox"), "loader review");
  await expect.element(dialog.getByText("Review metrics")).toBeVisible();
  expect(dialog.getByText("Refactor loader").query()).toBeNull();
  await userEvent.fill(dialog.getByRole("searchbox"), "");
  await userEvent.click(dialog.getByRole("button", { name: "Workspaces", exact: true }));
  await userEvent.click(page.getByRole("button", { name: "Restore Studies" }));
  await userEvent.keyboard("{Escape}");
  await expect.element(row("Studies")).toBeVisible();
  expect(
    Array.from(
      screen.container.querySelectorAll(
        'section[aria-label="Studies"] .ws-row .ws-name span.truncate',
      ),
      (el) => el.textContent,
    ),
  ).toEqual(["metrics", "Loader"]);
  await userEvent.click(row("Manage Studies"));
  await userEvent.click(page.getByRole("menuitem", { name: "Delete workspace" }));
  await userEvent.click(page.getByRole("button", { name: "Delete", exact: true }));
  await expect.element(row("Loader")).toBeVisible();
  expect(screen.container.querySelector("nav ol")?.textContent).toContain("example-cedar");
  await screen.rerender(<div />);
  await screen.rerender(show(0));
  expect(
    Array.from(
      screen.container.querySelectorAll(
        'section[aria-label="example-cedar"] .ws-row .ws-name span.truncate',
      ),
      (el) => el.textContent,
    ),
  ).toEqual(["runner", "metrics", "Loader"]);
  expect(labels()).toEqual(["Review metrics", "Refactor loader"]);
  await userEvent.keyboard("{Alt>}");
  await row("example-cedar").dblClick();
  await userEvent.keyboard("{/Alt}");
  await userEvent.fill(screen.getByRole("textbox", { name: "Workspace name" }), "Home");
  await userEvent.keyboard("{Enter}");
  await expect.element(row("Home")).toBeVisible();
  await userEvent.click(row("Manage Home"));
  await expect.element(page.getByRole("menuitem", { name: "Manage workspace" })).toBeVisible();
  expect(page.getByRole("menuitem", { name: "Delete workspace" }).query()).toBeNull();
  expect(page.getByRole("menuitem", { name: "New workspace" }).query()).toBeNull();
  await userEvent.keyboard("{Escape}");
  await userEvent.click(row("Filter environment"));
  await userEvent.click(host("example-birch"));
  await userEvent.keyboard("{Escape}");
  await expect.element(row("demo-catalog")).toBeVisible();
  await expect.element(row("Loader")).toBeVisible();
  await screen.rerender(show(2));
  expect(labels()).toEqual(["Remote session"]);
  expect(screen.container.querySelector("nav ol")?.textContent).not.toContain("Loader");
  await screen.rerender(show(1));
  await userEvent.click(row("Mark completed Refactor loader"));
  expect(command).toHaveBeenCalledWith({ environmentId: a, input: { threadId: threads[0]!.id } });
  shells = threads.map((t, i) =>
    i === 0 ? { ...t, settledOverride: "settled" as const, settledAt: t.updatedAt } : t,
  );
  vi.mocked(useQuietThreadShells).mockReturnValue(shells);
  await screen.rerender(show(1));
  expect(labels()).toEqual(["Review metrics"]);
  const done = row("Completed");
  expect(done.element().textContent).toContain("1");
  const counts = () =>
    screen.container.querySelector(".ws-bar .ws-counts")?.getAttribute("aria-label");
  expect(counts()).toBe("Needs you 0 · Working 0 · Unread completions 0");
  const active = threads[1]!;
  const completed = {
    runId: RunId.make("finished"),
    status: "completed" as const,
    requestedAt: active.updatedAt,
    startedAt: active.updatedAt,
    completedAt: active.updatedAt,
    assistantMessageId: null,
  };
  const earlier = new Date(Date.parse(active.updatedAt) - 1000).toISOString();
  const withResults = [
    ...shells,
    { ...active, id: ThreadId.make("answer"), hasPendingUserInput: true, remoteWorking: true },
    { ...active, id: ThreadId.make("approval"), hasPendingApprovals: true },
    { ...active, id: ThreadId.make("work"), remoteWorking: true },
    {
      ...active,
      id: ThreadId.make("plan"),
      interactionMode: "plan",
      hasActionableProposedPlan: true,
      latestRun: completed,
    },
    { ...active, id: ThreadId.make("success"), latestRun: completed, lastVisitedAt: earlier },
    {
      ...active,
      id: ThreadId.make("read"),
      latestRun: completed,
      lastVisitedAt: completed.completedAt,
    },
    { ...active, id: ThreadId.make("never-waited"), latestRun: completed, lastVisitedAt: null },
    {
      ...active,
      id: ThreadId.make("failed"),
      lastVisitedAt: earlier,
      latestRun: { ...completed, status: "failed" as const },
    },
    { ...threads[2]!, id: ThreadId.make("other"), hasPendingUserInput: true },
  ] as const;
  vi.mocked(useQuietThreadShells).mockReturnValue(withResults);
  await screen.rerender(show(1));
  // Sessions synchronized after mount also appear, excluding the settled thread and other host.
  expect(screen.container.querySelectorAll(".ws-open")).toHaveLength(9);
  expect(screen.container.querySelector(".ws-bar [aria-haspopup=menu]:not(.ws-needs)")).toBeNull();
  const scrollingTabs = screen.container.querySelector<HTMLElement>(".ws-scroll")!;
  const left = screen.getByRole("button", { name: "Scroll tabs left" });
  const right = screen.getByRole("button", { name: "Scroll tabs right" });
  await expect.element(right).toBeEnabled();
  expect(scrollingTabs.scrollWidth).toBeGreaterThan(scrollingTabs.clientWidth);
  expect(scrollingTabs.scrollHeight).toBe(scrollingTabs.clientHeight);
  expect(right.element().getBoundingClientRect().right).toBeLessThanOrEqual(window.innerWidth);
  scrollingTabs.scrollLeft = 0;
  await expect.element(left).toBeDisabled();
  await userEvent.click(right);
  await expect.poll(() => scrollingTabs.scrollLeft).toBeGreaterThan(0);
  await expect.element(left).toBeEnabled();
  scrollingTabs.scrollLeft = scrollingTabs.scrollWidth;
  await expect.element(right).toBeDisabled();
  const end = scrollingTabs.scrollLeft;
  const wheel = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: -80 });
  scrollingTabs.dispatchEvent(wheel);
  expect(wheel.defaultPrevented).toBe(true);
  expect(scrollingTabs.scrollLeft).toBeLessThan(end);
  const swipe = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: 50 });
  scrollingTabs.dispatchEvent(swipe);
  expect(swipe.defaultPrevented).toBe(false);
  scrollingTabs.scrollLeft = 0;
  expect(counts()).toBe("Needs you 3 · Working 1 · Unread completions 1");
  expect(
    row("Loader")
      .element()
      .closest(".ws-row")
      ?.querySelector(".ws-counts")
      ?.getAttribute("aria-label"),
  ).toBe(counts());
  expect(
    row("demo-catalog")
      .element()
      .closest(".ws-row")
      ?.querySelector(".ws-counts")
      ?.getAttribute("aria-label"),
  ).toBe("Needs you 1 · Working 0 · Unread completions 0");
  vi.mocked(useQuietThreadShells).mockReturnValue(
    withResults.map((t) =>
      t.id === "success" ? { ...t, lastVisitedAt: completed.completedAt } : t,
    ),
  );
  await screen.rerender(show(1));
  expect(counts()).toBe("Needs you 3 · Working 1 · Unread completions 0");
  expect(done.element().textContent).toContain("1");
  vi.mocked(useQuietThreadShells).mockReturnValue(shells);
  await screen.rerender(show(1));
  await userEvent.click(done);
  await expect.element(page.getByRole("dialog")).toBeVisible();
  expect(page.getByRole("dialog").element().textContent).not.toContain("Remote session");
  navigate.mockClear();
  await userEvent.click(page.getByRole("dialog").getByText("Refactor loader"));
  expect(navigate).toHaveBeenCalledWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: a, threadId: threads[0]!.id },
  });
  await screen.rerender(show(0));
  expect(labels()).toEqual(["Refactor loader"]);
  expect(screen.container.querySelector("nav ol")?.textContent).toContain("Completed");
  command.mockClear();
  navigate.mockClear();
  start.mockClear();
  await row("Refactor loader").click({ button: "middle" });
  expect(command).not.toHaveBeenCalled();
  expect(navigate).toHaveBeenCalledWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: a, threadId: threads[1]!.id },
  });
  navigate.mockClear();
  await userEvent.click(row("Close preview"));
  expect(command).not.toHaveBeenCalled();
  expect(start).not.toHaveBeenCalled();
  expect(navigate).toHaveBeenCalledWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: a, threadId: threads[1]!.id },
  });
  await screen.rerender(show(1));
  expect(done.element().textContent).toContain("1");
  await userEvent.click(done);
  await userEvent.click(page.getByRole("dialog").getByText("Refactor loader"));
  await screen.rerender(show(0));
  await userEvent.click(row("Restore to project Refactor loader"));
  expect(command).toHaveBeenCalledWith({
    environmentId: a,
    input: { threadId: threads[0]!.id, reason: "user" },
  });
  shells = threads;
  vi.mocked(useQuietThreadShells).mockReturnValue(shells);
  await screen.rerender(show(0));
  expect(labels()).toEqual(["Review metrics", "Refactor loader"]);
  expect(done.element().textContent).toContain("0");
  await row("Loader").click({ button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Archive project on this Mac" }));
  expect(updateProjectGroup).not.toHaveBeenCalled();
  expect(row("Loader").query()).toBeNull();
  await screen.rerender(<div />);
  await screen.rerender(show(0));
  expect(row("Loader").query()).toBeNull();
  await userEvent.click(row("Search history"));
  await userEvent.click(dialog.getByRole("button", { name: "Restore Loader" }));
  await userEvent.keyboard("{Escape}");
  await expect.element(row("Loader")).toBeVisible();
  await row("Home").click({ button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Archive workspace" }));
  expect(row("Home").query()).toBeNull();
  await userEvent.click(row("Search history"));
  await userEvent.click(dialog.getByRole("button", { name: "Restore Home", exact: true }));
  await userEvent.keyboard("{Escape}");
  await expect.element(row("Home")).toBeVisible();
  await row("Loader").click({ button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Set project icon" }));
  await userEvent.click(dialog.getByText("Emoji", { exact: true }));
  await userEvent.fill(dialog.getByRole("textbox", { name: "Custom emoji" }), "🧪");
  await userEvent.click(dialog.getByRole("button", { name: "Save icon" }));
  const projectIcon = { kind: "emoji", emoji: "🧪" } as const;
  expect(updateProjectGroup).toHaveBeenCalledExactlyOnceWith(
    [{ environmentId: a, id: p, environmentLabel: "example-cedar" }],
    { projectIcon, faviconPath: null },
    "Failed to update project icon",
  );
  vi.mocked(useProjects).mockReturnValue(
    projects.map((pr, i) => (i === 0 ? { ...pr, projectIcon } : pr)),
  );
  await screen.rerender(show(0));
  expect(row("Loader").element().textContent).toContain("🧪");
  expect(row("demo-catalog").element().textContent).not.toContain("🧪");
  await row("Loader").click({ button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Reset project icon" }));
  expect(updateProjectGroup).toHaveBeenLastCalledWith(
    [{ environmentId: a, id: p, environmentLabel: "example-cedar" }],
    { projectIcon: null, faviconPath: null },
    "Failed to update project icon",
  );
  vi.mocked(useProjects).mockReturnValue(projects);
  canOrganizeProjectGroup.mockReturnValue(true);
  await screen.rerender(show(0));
  await userEvent.hover(row("Loader"));
  await userEvent.click(row("Manage project Loader"));
  await userEvent.click(page.getByRole("menuitem", { name: "Rename", exact: true }));
  await expect.element(screen.getByRole("textbox", { name: "Project name" })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await userEvent.hover(row("Loader"));
  await row("Loader").click({ button: "right" });
  await userEvent.click(page.getByRole("menuitem", { name: "Archive project" }));
  expect(updateProjectGroup).toHaveBeenCalledWith(
    [{ environmentId: a, id: p, environmentLabel: "example-cedar" }],
    { archived: true },
    "Could not archive project",
  );
  vi.mocked(useProjects).mockReturnValue(
    projects.map((pr, i) => (i === 0 ? { ...pr, archivedAt: archived.updatedAt } : pr)),
  );
  await screen.rerender(show(0));
  expect(row("Loader").query()).toBeNull();
  await expect.element(row("demo-catalog")).toBeVisible();
  await userEvent.click(row("Search history"));
  await userEvent.click(dialog.getByRole("button", { name: "Projects", exact: true }));
  await userEvent.click(dialog.getByRole("button", { name: "Restore Loader" }));
  expect(updateProjectGroup).toHaveBeenCalledWith(
    [{ environmentId: a, id: p, environmentLabel: "example-cedar" }],
    { archived: false },
    "Could not restore project",
  );
  vi.mocked(useProjects).mockReturnValue(projects);
  await screen.rerender(show(0));
  await userEvent.click(dialog.getByRole("button", { name: "Agent", exact: true }));
  await userEvent.fill(dialog.getByRole("searchbox"), "notebook cedar");
  await userEvent.click(dialog.getByRole("button", { name: "Restore Old notebook" }));
  expect(command).toHaveBeenCalledWith({ environmentId: a, input: { threadId: archived.id } });
  expect(refresh).toHaveBeenCalled();
  await userEvent.keyboard("{Escape}");
  await expect.element(row("Loader")).toBeVisible();
  const before = localStorage.getItem("t3code:workspace-groups:v2");
  expect(workspaceLabels()).toEqual(["Remote work", "example-birch", "Home"]);
  const originalFold = localStorage.getItem("t3code:workspace-fold:v1");
  const homeHeader = row("Home").element().closest(".ws-group-header")!;
  const tree = homeHeader.closest(".ws-tree")!;
  const originalHeight = tree.getBoundingClientRect().height;
  const point = (node: Element) => {
    const bounds = node.getBoundingClientRect();
    return { clientX: bounds.left + 12, clientY: bounds.top + 10 };
  };
  const pointer = (event: string, node: Element, buttons = 1) =>
    new PointerEvent(event, {
      bubbles: true,
      cancelable: true,
      buttons,
      pointerId: 42,
      pointerType: "mouse",
      isPrimary: true,
      ...point(node),
    });
  const fromTitle = homeHeader.querySelector(".ws-name .truncate")!;
  const destination = row("Remote work").element();
  const targetY = destination.getBoundingClientRect().top;
  await act(() => {
    fromTitle.dispatchEvent(pointer("pointerdown", fromTitle));
    document.dispatchEvent(pointer("pointermove", destination));
  });
  expect(homeHeader.querySelector(".ws-name")?.getAttribute("aria-expanded")).toBe("false");
  expect(tree.getBoundingClientRect().height).toBe(originalHeight);
  expect(row("Loader").query()).toBeNull();
  expect(localStorage.getItem("t3code:workspace-fold:v1")).toBe(originalFold);
  expect(getComputedStyle(homeHeader.parentElement!).visibility).toBe("visible");
  const currentSearch = screen.container.querySelector(".ws-search input")!;
  expect(cursor(currentSearch)).toBe("default");
  expect(cursor(fromTitle)).toBe("default");
  expect(fromTitle.getBoundingClientRect().top).toBeCloseTo(targetY);
  await act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "Escape" }));
  });
  expect(workspaceLabels()).toEqual(["Remote work", "example-birch", "Home"]);
  expect(cursor(currentSearch)).toBe("text");
  expect(row("Home").element().getAttribute("aria-expanded")).toBe("true");
  await userEvent.dragAndDrop(row("Home"), row("example-birch"));
  expect(workspaceLabels()).toEqual(["Remote work", "Home", "example-birch"]);
  expect(row("Home").element().getAttribute("aria-expanded")).toBe("true");
  await expect.element(row("Loader")).toBeVisible();
  await screen.rerender(<div />);
  await screen.rerender(show(0));
  expect(workspaceLabels()).toEqual(["Remote work", "Home", "example-birch"]);
  await userEvent.click(row("Toggle Home"));
  await userEvent.dragAndDrop(row("Home"), row("example-birch"));
  expect(workspaceLabels()).toEqual(["Remote work", "example-birch", "Home"]);
  expect(row("Home").element().getAttribute("aria-expanded")).toBe("false");
  expect(screen.container.querySelector("[data-sorting]")).toBeNull();
  await userEvent.click(row("Toggle Home"));
  await expect.element(row("Loader")).toBeVisible();
  await userEvent.dragAndDrop(row("example-birch"), row("Home"));
  expect(workspaceLabels()).toEqual(["Remote work", "Home", "example-birch"]);
  expect(row("example-birch").element().getAttribute("aria-expanded")).toBe("true");
  expect(localStorage.getItem("t3code:workspace-groups:v2")).toBe(before);
  await userEvent.click(row("Home"));
  await userEvent.keyboard("{F2}");
  await userEvent.fill(screen.getByRole("textbox", { name: "Workspace name" }), "example-cedar");
  await userEvent.keyboard("{Enter}");
  const renamedRow = row("example-cedar").element();
  const title = renamedRow.querySelector(".truncate")!;
  const above = row("Remote work").element();
  await act(() => {
    title.dispatchEvent(pointer("pointerdown", title));
    document.dispatchEvent(pointer("pointermove", above));
    document.dispatchEvent(pointer("pointermove", above, 0));
  });
  expect(workspaceLabels()).toEqual(["example-cedar", "Remote work", "example-birch"]);
  expect(renamedRow.getAttribute("aria-expanded")).toBe("false");
  expect(document.documentElement.hasAttribute("data-ws-sorting")).toBe(false);
  const savedGroups = localStorage.getItem("t3code:workspace-groups:v2");
  assignNewProject({ environmentId: a, workspaceId: DEFAULT }, scopeProjectRef(b, p));
  expect(localStorage.getItem("t3code:workspace-groups:v2")).toBe(savedGroups);

  // Old aliases require explicit review. Archived projects retain their state,
  // and a failed write must not discard the unsynced name.
  await screen.rerender(<div />);
  const aliasKey = "t3code:workspace-project-names:v1";
  const legacy = { [projectKey(a, p)]: "demo-notes", [projectKey(b, p)]: "unpublished" };
  localStorage.setItem(aliasKey, JSON.stringify(legacy));
  vi.mocked(useProjects).mockReturnValue([
    { ...projects[0]!, archivedAt: archived.updatedAt },
    projects[1]!,
  ]);
  updateProjectGroup
    .mockClear()
    .mockResolvedValueOnce(AsyncResult.success(undefined))
    .mockResolvedValueOnce({ _tag: "Failure" });
  await screen.rerender(show(0));
  await userEvent.click(row("Filter environment"));
  await userEvent.click(page.getByRole("menuitem", { name: "Sync local project names…" }));
  expect(updateProjectGroup).not.toHaveBeenCalled();
  await userEvent.click(dialog.getByRole("button", { name: "Sync 2 projects" }));
  expect(updateProjectGroup).toHaveBeenNthCalledWith(
    1,
    [{ environmentId: a, id: p, environmentLabel: "example-cedar" }],
    { title: "demo-notes" },
    "Failed to rename project",
  );
  expect(updateProjectGroup).toHaveBeenNthCalledWith(
    2,
    [{ environmentId: b, id: p, environmentLabel: "example-birch" }],
    { title: "unpublished" },
    "Failed to rename project",
  );
  expect(JSON.parse(localStorage.getItem(aliasKey)!)).toEqual({
    [projectKey(b, p)]: "unpublished",
  });
  await userEvent.click(dialog.getByRole("button", { name: "Sync 1 project" }));
  expect(localStorage.getItem(aliasKey)).toBe("{}");
  localStorage.removeItem(aliasKey);
});
it("keeps offline slots when inserting above or below a row and appends new projects", () => {
  expect(reorderWorkspaces(["a", "hidden", "b", "c"], ["a", "b", "c"], "c", "a")).toEqual([
    "c",
    "hidden",
    "a",
    "b",
  ]);
  const first = reconcile(undefined, ["a", "b", "c"]);
  const moved = transfer(first, "a", DEFAULT, "c", true);
  expect(reconcile(moved, ["a", "c", "d"])[0]?.projects).toEqual(["b", "c", "a", "d"]);
  expect(transfer(moved, "c", DEFAULT, "b")[0]?.projects).toEqual(["c", "b", "a"]);
});

it("stores a manual agent name before sending without creating a server thread", async () => {
  const draft = DraftId.make("new-agent-title");
  const command = vi.fn();
  vi.mocked(useOrchestrationCommand).mockReturnValue(command);
  const close = vi.fn();
  await using _screen = await render(
    <AgentRename
      item={{
        draft,
        env: EnvironmentId.make("alpha"),
        id: ThreadId.make("draft-title"),
        title: "New agent",
        date: "",
      }}
      close={close}
    />,
  );
  await userEvent.fill(page.getByRole("textbox", { name: "Agent name" }), "  接口调试  ");
  await userEvent.keyboard("{Enter}");
  expect(close).toHaveBeenCalledOnce();
  expect(draftName(draft)).toBe("接口调试");
  expect(command).not.toHaveBeenCalled();
  nameDraft(draft, null);
  expect(draftName(draft)).toBeUndefined();
});
