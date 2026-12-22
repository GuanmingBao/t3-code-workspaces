import { useRef, useState } from "react";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useEnvironmentScopeDenied } from "../../state/session";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { threadEnvironment } from "../../state/threads";
import { useComposerDraftStore } from "../../composerDraftStore";
import {
  Dialog,
  DialogPopup,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
  DialogPanel,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useCN } from "./groups";
import { firstLine, nameDraft } from "./agentNames";
import type { Session } from "./workspace";

export function AgentRename({
  item,
  close,
  preview,
}: {
  item: Session;
  close: () => void;
  preview?: (title: string | null) => void;
}) {
  const committed = useRef(false);
  function finish() {
    committed.current = true;
    close();
  }
  const cn = useCN();
  const [name, setName] = useState(() =>
    item.draft && !item.named
      ? firstLine(useComposerDraftStore.getState().getComposerDraft(item.draft)?.prompt ?? "")
      : item.title,
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const denied = useEnvironmentScopeDenied(item.env, AuthOrchestrationOperateScope);
  const update = useOrchestrationCommand(threadEnvironment.updateMetadata, {
    reportFailure: false,
  });
  const title = name.trim();
  const blocked = !item.draft && denied;
  const save = async () => {
    if (saving || blocked || !title) return;
    if (item.draft) {
      if (!nameDraft(item.draft, title)) {
        setError(
          cn
            ? "未能保存草稿名，请检查本机存储后重试"
            : "Could not save the draft name. Check local storage and retry.",
        );
        return;
      }
      finish();
      return;
    }
    if (title === item.title) {
      finish();
      return;
    }
    const failed = (error: unknown) =>
      setError(error instanceof Error ? error.message : cn ? "改名失败" : "Failed to rename agent");
    preview?.(title);
    setSaving(true);
    try {
      const result = await update({ environmentId: item.env, input: { threadId: item.id, title } });
      if (result._tag !== "Failure") {
        finish();
        return;
      }
      if (!isAtomCommandInterrupted(result)) failed(squashAtomCommandFailure(result));
    } catch (e) {
      failed(e);
    }
    preview?.(null);
    setSaving(false);
  };
  const label = cn ? "Agent 名称" : "Agent name";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) close();
      }}
    >
      <DialogPopup className="sm:max-w-sm" finalFocus={() => !committed.current}>
        <DialogHeader>
          <DialogTitle>{cn ? "重命名 Agent" : "Rename agent"}</DialogTitle>
          <DialogDescription>
            {item.draft
              ? cn
                ? "发送后保留这个名称。"
                : "Keep this name when sending the first message."
              : cn
                ? "此名称会同步到会话所在的服务器。"
                : "This updates the thread name on its server."}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <Input
            aria-label={label}
            placeholder={label}
            value={name}
            autoFocus
            maxLength={180}
            disabled={saving || blocked}
            onChange={(e) => {
              setName(e.target.value);
              setError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void save();
              }
            }}
          />
          {(blocked || error) && (
            <div className="mt-1 text-sm text-destructive-foreground" role="alert">
              {blocked
                ? cn
                  ? "当前连接无改名权限"
                  : "This connection cannot rename agents"
                : error}
            </div>
          )}
        </DialogPanel>
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={close}>
            {cn ? "取消" : "Cancel"}
          </Button>
          <Button disabled={!title || saving || blocked} onClick={() => void save()}>
            {cn ? "保存" : "Save"}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
