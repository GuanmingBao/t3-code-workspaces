import { useState } from "react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { useCN } from "./groups";
import { projectKey } from "./workspace";

type ProjectNameChange = {
  project: EnvironmentProject;
  environment: string;
  title: string;
  writable: boolean;
};

export function ProjectNameSync({
  changes,
  save,
  close,
}: {
  changes: readonly ProjectNameChange[];
  save: (project: EnvironmentProject, title: string) => Promise<boolean>;
  close: () => void;
}) {
  const cn = useCN();
  const [busy, setBusy] = useState(false);
  const ready = changes.filter((change) => change.writable);
  const sync = async () => {
    setBusy(true);
    try {
      let saved = 0;
      for (const { project, title } of ready) {
        if (await save(project, title)) saved++;
      }
      if (saved === changes.length) close();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogPopup className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{cn ? "同步本机项目名称" : "Sync local project names"}</DialogTitle>
          <DialogDescription>
            {cn
              ? "将下列本机别名保存到对应环境，其他设备也会显示新名称。目录和归档状态保持不变。"
              : "Save these names to their environments for all devices. Folders and archive status stay unchanged."}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-2">
          {changes.map(({ project, title, environment, writable }) => (
            <div key={projectKey(project.environmentId, project.id)} className="text-sm">
              <div className="text-xs text-muted-foreground">
                {environment}
                {project.archivedAt && (cn ? " · 已归档" : " · Archived")}
                {!writable && (cn ? " · 离线或只读，暂不处理" : " · Offline or read-only, skipped")}
              </div>
              <div className="wrap-anywhere" title={project.workspaceRoot}>
                <span className="text-muted-foreground">{project.title} → </span>
                {title}
              </div>
            </div>
          ))}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={close}>
            {cn ? "关闭" : "Close"}
          </Button>
          <Button disabled={busy || !ready.length} onClick={() => void sync()}>
            {busy
              ? cn
                ? "正在同步…"
                : "Syncing…"
              : cn
                ? `同步 ${ready.length} 个项目`
                : ready.length === 1
                  ? "Sync 1 project"
                  : `Sync ${ready.length} projects`}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
