import { useRef, useState } from "react";
import * as Schema from "effect/Schema";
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
import { DEFAULT, Groups, useCN, type Group } from "./groups";
import { Tabs } from "./workspace";
import { workspaceKey } from "./workspaceOrder";

type Host = { id: string; name: string; groups: readonly Group[] };
const keys = {
  groups: "t3code:workspace-groups:v2",
  tabs: "t3code:workspace-tabs:v1",
  workspaces: "t3code:workspace-order:v1",
  servers: "t3code:workspace-server-order:v1",
  fold: "t3code:workspace-fold:v1",
  hidden: "t3code:workspace-hidden:v3",
};
const undoKey = "t3code:workspace-rollback:v1";
const strings = Schema.Array(Schema.String);
const Layout = Schema.Struct({
  version: Schema.Literal(1),
  groups: Groups,
  tabs: Tabs,
  workspaces: strings,
  servers: strings,
  fold: Schema.Record(Schema.String, Schema.Boolean),
  hidden: strings,
});
type Layout = typeof Layout.Type;
type Field = keyof typeof keys;
const fields = Object.keys(keys) as Field[];
const maxSize = 2 * 1024 * 1024;
export function decodeLayout(raw: string): Layout {
  if (raw.length > maxSize) throw new Error("size");
  const layout = Schema.decodeSync(Schema.fromJsonString(Layout))(raw);
  for (const [env, groups] of Object.entries(layout.groups)) {
    const projects = groups.flatMap((g) => g.projects);
    if (
      !env ||
      env.includes(":") ||
      Object.hasOwn(Object.prototype, env) ||
      !groups.some((g) => g.id === DEFAULT) ||
      groups.some((g) => !g.id || g.name.length > 60) ||
      new Set(groups.map((g) => g.id)).size !== groups.length ||
      new Set(projects).size !== projects.length
    )
      throw new Error("membership");
  }
  return layout;
}
function current(hosts: readonly Host[]): Layout {
  const get = (key: Field, fallback: string) =>
    JSON.parse(localStorage.getItem(keys[key]) ?? fallback);
  return decodeLayout(
    JSON.stringify({
      version: 1,
      groups: { ...get("groups", "{}"), ...Object.fromEntries(hosts.map((h) => [h.id, h.groups])) },
      tabs: get("tabs", "{}"),
      workspaces: get("workspaces", "[]"),
      servers: get("servers", "[]"),
      fold: get("fold", "{}"),
      hidden: get("hidden", "[]"),
    }),
  );
}

// Match stable environment ids only. Never take project names, prompts or connection settings.
export function mergeLayout(base: Layout, source: Layout, hosts: readonly Host[]): Layout {
  const ids = new Set(hosts.filter((h) => Object.hasOwn(source.groups, h.id)).map((h) => h.id));
  if (!ids.size) throw new Error("no matching environments");
  const groups = { ...base.groups },
    tabs = { ...base.tabs },
    fold = { ...base.fold };
  const workspaceIds = new Set<string>();
  for (const env of ids) {
    const incoming = source.groups[env]!;
    const known = new Set(incoming.flatMap((g) => g.projects));
    const extras = (base.groups[env] ?? []).flatMap((g) => g.projects).filter((p) => !known.has(p));
    groups[env] = incoming.map((g) =>
      g.id === DEFAULT ? { ...g, projects: [...g.projects, ...extras] } : g,
    );
    for (const g of groups[env]) {
      const wk = workspaceKey(env, g.id);
      workspaceIds.add(wk);
      fold[wk] = source.fold[wk] ?? false;
      for (const project of g.projects) {
        const key = env + ":" + project,
          entry = source.tabs[key];
        if (!entry) continue;
        const hidden = new Set(entry.hidden);
        tabs[key] = {
          ...entry,
          ids: [...new Set([...entry.ids, ...(base.tabs[key]?.ids ?? [])])].filter(
            (id) => !hidden.has(id),
          ),
        };
      }
    }
  }
  const order = (from: readonly string[], prev: readonly string[], allowed: Set<string>) => {
    const ordered = [...new Set([...from.filter((k) => allowed.has(k)), ...allowed])];
    let position = 0;
    const result = prev.flatMap((k) =>
      !allowed.has(k) ? [k] : position < ordered.length ? [ordered[position++]!] : [],
    );
    return [...new Set([...result, ...ordered.slice(position)])];
  };
  return {
    version: 1,
    groups,
    tabs,
    fold,
    servers: order(source.servers, base.servers, ids),
    workspaces: order(source.workspaces, base.workspaces, workspaceIds),
    hidden: [
      ...new Set([
        ...base.hidden.filter((k) => !ids.has(k)),
        ...source.hidden.filter((k) => ids.has(k)),
      ]),
    ],
  };
}

// Finish every write before telling React or replacing the previous preview.
export function applyLayout(before: Layout, next: Layout) {
  const originals = new Map<string, string | null>();
  const write = (k: string, value: unknown) => {
    const previous = localStorage.getItem(k);
    localStorage.setItem(k, JSON.stringify(value));
    originals.set(k, previous);
  };
  try {
    write(undoKey, before);
    for (const field of fields) write(keys[field], next[field]);
  } catch (error) {
    for (const [key, value] of [...originals].reverse()) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
    throw error;
  }
  for (const field of fields)
    window.dispatchEvent(
      new StorageEvent("storage", { key: keys[field], newValue: JSON.stringify(next[field]) }),
    );
}
export function LayoutTransfer({ hosts, close }: { hosts: readonly Host[]; close: () => void }) {
  const cn = useCN();
  const upload = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<Layout | null>(null);
  const [rollback, setRollback] = useState(false);
  const [error, setError] = useState("");
  const [undo] = useState(() => {
    try {
      return localStorage.getItem(undoKey);
    } catch {
      return null;
    }
  });
  const matched = hosts.filter((h) => preview && Object.hasOwn(preview.groups, h.id));
  const load = async (file: File | string) => {
    setPreview(null);
    setRollback(typeof file === "string");
    setError("");
    try {
      if (typeof file !== "string" && file.size > maxSize) throw new Error("size");
      setPreview(decodeLayout(typeof file === "string" ? file : await file.text()));
    } catch {
      setError(
        cn
          ? "无法读取布局。请选择本应用导出的 2 MB 以内的文件。"
          : "Choose a valid layout file under 2 MB.",
      );
    }
  };
  const download = () => {
    try {
      const blob = new Blob([JSON.stringify(current(hosts))], { type: "application/json" });
      if (blob.size > maxSize) throw new Error("size");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "t3-layout-" + new Date().toISOString().slice(0, 10) + ".json";
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      setError(
        cn
          ? "无法导出，请检查本机存储和文件大小。"
          : "Could not export. Check local storage and file size.",
      );
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{cn ? "备份与迁移布局" : "Back up or transfer layout"}</DialogTitle>
          <DialogDescription>
            {cn
              ? "导出分组、排序、筛选及标签 ID。在另一台设备上导入，可同步同一环境的布局。不含对话内容、凭据或项目别名。"
              : "Transfer groups, order, filters and tab IDs to another device. No messages, credentials or project aliases are included."}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={download}>
              {cn ? "导出布局" : "Export layout"}
            </Button>
            <Button variant="outline" onClick={() => upload.current?.click()}>
              {cn ? "选择布局文件" : "Choose layout file"}
            </Button>
            <input
              type="file"
              className="hidden"
              accept=".json"
              ref={upload}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void load(file);
              }}
            />
            {undo && (
              <Button variant="outline" onClick={() => void load(undo)}>
                {cn ? "预览上次导入前的布局" : "Preview previous layout"}
              </Button>
            )}
          </div>
          {preview && (
            <div className="space-y-2 text-sm">
              <p>
                {cn
                  ? "只替换下列同 ID 环境的布局。额外项目保留在默认组，未匹配的环境跳过。导入前自动保存一份本机副本。"
                  : "Replace layouts for matching environments below. Extra projects stay in the default group. Unmatched environments are skipped. A local rollback copy will be saved."}
              </p>
              {matched.length === 0 && <p>{cn ? "没有匹配的环境" : "No matching environments"}</p>}
              {matched.map((h) => (
                <div key={h.id}>
                  <strong>
                    {h.name}
                    {preview.hidden.includes(h.id) ? (cn ? " · 将隐藏" : " · Will hide") : ""}
                  </strong>
                  <div className="text-muted-foreground">
                    {preview.groups[h.id]!.map(
                      (g) =>
                        (g.name || h.name) +
                        " (" +
                        g.projects.length +
                        ")" +
                        (g.archivedAt ? (cn ? " · 已归档" : " · Archived") : ""),
                    ).join(" / ")}
                  </div>
                </div>
              ))}
            </div>
          )}
          {error && (
            <div role="alert" className="text-sm text-destructive-foreground">
              {error}
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            {cn ? "关闭" : "Close"}
          </Button>
          {preview && (
            <Button
              disabled={!matched.length}
              onClick={() => {
                try {
                  const before = current(hosts);
                  const next = mergeLayout(before, preview, hosts);
                  // Restore the prior ordering exactly if the host set has not changed.
                  const sameHosts =
                    Object.keys(before.groups).length === Object.keys(preview.groups).length &&
                    Object.keys(before.groups).every((id) => Object.hasOwn(preview.groups, id));
                  applyLayout(before, rollback && sameHosts ? preview : next);
                  close();
                } catch {
                  setError(
                    cn
                      ? "无法应用布局，请检查本机存储后重试。"
                      : "Cannot apply layout. Check storage and try again.",
                  );
                }
              }}
            >
              {cn ? "应用布局" : "Apply layout"}
            </Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
