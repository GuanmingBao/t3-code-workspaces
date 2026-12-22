import { statusLabel } from "./agentStatus";
import { useCN } from "./groups";
import { firstLine } from "./agentNames";
import { truncate } from "@t3tools/shared/String";
import { useMessages } from "gt-react";
import { resolveThreadStatusPill } from "../Sidebar.logic";
import { useComposerDraftStore } from "../../composerDraftStore";
import type { Session } from "./workspace";

export function SessionDot({ item }: { item: Session }) {
  const m = useMessages();
  const cn = useCN();
  if (item.status === "working" || item.status === "done") {
    const label = statusLabel(item.status, cn);
    return (
      <i
        title={label}
        aria-label={label}
        className={
          "ws-dot " +
          (item.status === "working"
            ? "bg-sky-500 dark:bg-sky-300/80"
            : "bg-emerald-500 dark:bg-emerald-300/90")
        }
      />
    );
  }
  const state = item.shell ? resolveThreadStatusPill({ thread: item.shell }) : null;
  if (!state) return null;
  const label = m(state.label);
  return <i title={label} aria-label={label} className={"ws-dot " + state.dotClass} />;
}

export function SessionName({ item }: { item: Session }) {
  const snippet = useComposerDraftStore((state) =>
    item.draft && !item.named
      ? truncate(firstLine(state.getComposerDraft(item.draft)?.prompt ?? ""))
      : undefined,
  );
  return <span className="ws-agent-title">{snippet || item.title}</span>;
}
