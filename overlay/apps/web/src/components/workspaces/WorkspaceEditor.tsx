import { randomUUID } from "../../lib/utils";
import { useState } from "react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import {
  Dialog,
  DialogPopup,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
  DialogPanel,
} from "../ui/dialog";
import { Checkbox } from "../ui/checkbox";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ProjectFavicon } from "../ProjectFavicon";
import { projectKey } from "./workspace";
import {
  DEFAULT,
  groupName,
  nameTaken,
  storedGroupName,
  removeGroup,
  hasDefaultScratchName,
  useProjectNames,
  updateGroup,
  useCN,
  type Group,
} from "./groups";

export function WorkspaceEditor({
  host,
  groups,
  id,
  projects,
  deleting,
  onSave,
  onClose,
}: {
  host: string;
  groups: readonly Group[];
  id: string | null;
  deleting: boolean;
  projects: readonly EnvironmentProject[];
  onSave: (next: readonly Group[]) => void;
  onClose: () => void;
}) {
  const cn = useCN();
  const [newId] = useState(() => randomUUID());
  const group: Group = groups.find((g) => g.id === id) ?? { id: newId, name: "", projects: [] };
  const [name, setName] = useState(storedGroupName(id, group.name, host));
  const [initial] = useState(group);
  const [initialGroups] = useState(groups);
  const [changes, setChanges] = useState(new Map<string, boolean>());
  const selected = new Set(group.projects);
  for (const [pid, checked] of changes) {
    if (checked) selected.add(pid);
    else selected.delete(pid);
  }
  const renamed = name !== storedGroupName(id, initial.name, host);
  const movedElsewhere = [...changes.keys()].some((pid) => {
    const owner = groups.find((g) => g.projects.includes(pid));
    const previousOwner = initialGroups.find((g) => g.projects.includes(pid));
    return owner?.id !== previousOwner?.id || owner?.archivedAt !== previousOwner?.archivedAt;
  });
  const stale =
    movedElsewhere ||
    (!!id && (group.id !== id || !!group.archivedAt || (renamed && group.name !== initial.name)));
  const defaultHidden = groups.some((g) => g.id === DEFAULT && g.archivedAt);
  const returnsToDefault = deleting || group.projects.some((pid) => changes.get(pid) === false);
  const [search, setSearch] = useState("");
  const [aliases] = useProjectNames();
  const displayName = (p: EnvironmentProject) =>
    aliases[projectKey(p.environmentId, p.id)] ??
    (hasDefaultScratchName(p) ? (cn ? "无项目" : "No project") : p.title);
  const duplicate = (renamed || !id) && nameTaken(groups, id, name, host);
  const visible = projects.filter((p) =>
    [displayName(p), p.title, p.workspaceRoot]
      .join(" ")
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const destination = groupName(
    groups.find((g) => g.id === DEFAULT),
    host,
  );
  const save = () => {
    if (stale) return;
    if (deleting && id) {
      onSave(removeGroup(groups, id));
      return;
    }
    if (duplicate || (!name.trim() && id !== DEFAULT)) return;
    onSave(
      updateGroup(
        groups,
        { ...group, name: renamed ? storedGroupName(id, name, host) : group.name },
        selected,
        new Set(projects.map((p) => p.id)),
      ),
    );
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {deleting
              ? cn
                ? "删除工作区「" + groupName(group, host) + "」？"
                : "Delete “" + groupName(group, host) + "”?"
              : id
                ? cn
                  ? "管理工作区"
                  : "Manage workspace"
                : cn
                  ? "新建工作区"
                  : "New workspace"}
          </DialogTitle>
          <DialogDescription>
            {host} ·{" "}
            {deleting
              ? cn
                ? "所有项目和 Agent 将移入「" + destination + "」，保留标签页、会话记录和文件。"
                : "All projects and agents move to “" +
                  destination +
                  "”. Tabs, history and files are kept."
              : cn
                ? "勾选项目将其移入此工作区，不改变磁盘目录。"
                : "Checked projects move into this workspace. Files stay in place."}
          </DialogDescription>
        </DialogHeader>
        {!deleting && (
          <DialogPanel className="space-y-3">
            <Input
              aria-label={cn ? "工作区名称" : "Workspace name"}
              placeholder={id === DEFAULT ? host : cn ? "工作区名称" : "Workspace name"}
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.nativeEvent.isComposing) save();
              }}
            />
            {duplicate && (
              <div role="alert" className="text-xs text-destructive-foreground">
                {cn ? "此环境已有同名工作区" : "Name already used in this environment"}
              </div>
            )}
            {projects.length > 6 && (
              <Input
                size="sm"
                type="search"
                placeholder={cn ? "搜索项目" : "Search projects"}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
            <div className="max-h-60 overflow-y-auto">
              {visible.map((p) => {
                const owner = groups.find((g) => g.projects.includes(p.id));
                return (
                  <label
                    key={p.id}
                    className="flex items-center gap-2.5 py-1.5 px-2 rounded-(--control-radius) hover:bg-accent text-sm"
                  >
                    <Checkbox
                      aria-label={displayName(p)}
                      checked={selected.has(p.id)}
                      disabled={id === DEFAULT && owner?.id === DEFAULT}
                      onCheckedChange={(checked) =>
                        setChanges((prev) => {
                          const next = new Map(prev);
                          if (group.projects.includes(p.id) === checked) next.delete(p.id);
                          else next.set(p.id, checked);
                          return next;
                        })
                      }
                    />
                    <ProjectFavicon project={p} defer className="size-4 shrink-0" />
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">{displayName(p)}</span>
                      <span
                        className="truncate text-xs text-muted-foreground"
                        title={p.workspaceRoot}
                      >
                        {p.workspaceRoot}
                      </span>
                    </span>
                    {owner && owner.id !== id && (
                      <span className="max-w-28 truncate text-xs text-muted-foreground">
                        {groupName(owner, host)}
                      </span>
                    )}
                  </label>
                );
              })}
              {!visible.length && (
                <div className="py-2 text-sm text-muted-foreground">
                  {projects.length
                    ? cn
                      ? "未找到项目"
                      : "No matching projects"
                    : cn
                      ? "建好工作区后，点旁边的 ＋ 添加项目。"
                      : "Use + to add a project after creating the workspace."}
                </div>
              )}
            </div>
          </DialogPanel>
        )}
        {stale && (
          <p role="alert" className="px-5 text-sm text-destructive-foreground">
            {cn
              ? "工作区已在其他窗口更改，请关闭后重新打开。"
              : "Workspace changed in another window. Close and reopen to review."}
          </p>
        )}
        {defaultHidden && returnsToDefault && (
          <p role="alert" className="px-5 text-sm text-amber-600">
            {cn
              ? "默认工作区已归档。移入的项目会隐藏，可从历史记录恢复工作区。"
              : "The default workspace is archived. Moved projects will be hidden until you restore it in History."}
          </p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {cn ? "取消" : "Cancel"}
          </Button>
          <Button
            variant={deleting ? "destructive" : "default"}
            disabled={stale || (!deleting && (duplicate || (!name.trim() && id !== DEFAULT)))}
            onClick={save}
          >
            {deleting
              ? cn
                ? "确认删除"
                : "Delete"
              : id
                ? cn
                  ? "保存"
                  : "Save"
                : cn
                  ? "创建"
                  : "Create"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
