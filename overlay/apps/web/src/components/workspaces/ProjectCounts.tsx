import { Activity, CircleCheck, MessageCircleQuestion } from "lucide-react";
import { Menu, MenuTrigger, MenuPopup, MenuItem, MenuGroup, MenuGroupLabel } from "../ui/menu";
import { useCN } from "./groups";
import { statusLabel, statusTime, type AgentStatus } from "./agentStatus";
import type { Session } from "./workspace";

type Props = {
  onChoose: (id: string) => void;
  counts: Record<AgentStatus, Session[]> | undefined;
  compact?: boolean;
};
const indicators = [
  ["attention", MessageCircleQuestion, "text-amber-600 dark:text-amber-400"],
  ["working", Activity, "text-sky-600 dark:text-sky-400"],
  ["done", CircleCheck, "text-emerald-600 dark:text-emerald-400"],
] as const;

function StatusList({
  items,
  label,
  onChoose,
  limit,
}: Pick<Props, "onChoose"> & { items: Session[]; label: string; limit?: number }) {
  if (!items.length) return null;
  const sorted = items.toSorted(
    (a, b) => Date.parse(b.statusAt ?? b.date) - Date.parse(a.statusAt ?? a.date),
  );
  return (
    <MenuGroup>
      <MenuGroupLabel>{label}</MenuGroupLabel>
      {sorted.slice(0, limit).map((item) => {
        const date = item.statusAt ?? item.date;
        return (
          <MenuItem key={item.id} onClick={() => onChoose(item.id)} title={item.title}>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{item.title}</span>
              <time className="block text-xs text-muted-foreground tabular-nums" dateTime={date}>
                {statusTime(date)}
              </time>
            </span>
          </MenuItem>
        );
      })}
    </MenuGroup>
  );
}

export function ProjectCounts({ counts, compact, onChoose }: Props) {
  const cn = useCN();
  const label = indicators
    .map(([kind]) => statusLabel(kind, cn) + " " + (counts?.[kind].length ?? 0))
    .join(" · ");
  if (compact && !indicators.some(([kind]) => counts?.[kind].length)) return null;
  return (
    <span className="ws-counts" role="group" aria-label={label}>
      {indicators.map(([kind, Icon, color]) => {
        const items = counts?.[kind] ?? [];
        const n = items.length;
        if (compact && !n) return null;
        const name = statusLabel(kind, cn);
        const recent = kind === "done" ? counts?.recent : undefined;
        const hint =
          kind === "done"
            ? cn
              ? "数字仅统计完成待查看的结果。点击查看近期完成记录。"
              : "Counts unread results. Click to see recent completions."
            : name;
        if (!n && !recent?.length)
          return (
            <span key={kind} className="text-muted-foreground/65" title={name}>
              <Icon size={14} />
              {n}
            </span>
          );
        return (
          <Menu key={kind}>
            <MenuTrigger
              className={"ws-needs " + (n ? color : "text-muted-foreground")}
              title={hint}
              aria-label={name + " " + n}
            >
              <Icon size={compact ? 12 : 14} />
              {n}
            </MenuTrigger>
            <MenuPopup align="end" className="w-72">
              <StatusList label={name + " · " + n} items={items} onChoose={onChoose} />
              {recent?.length ? (
                <StatusList
                  label={
                    n
                      ? cn
                        ? "其他近期完成"
                        : "Other recent completions"
                      : statusLabel("recent", cn)
                  }
                  items={recent}
                  limit={10}
                  onChoose={onChoose}
                />
              ) : null}
            </MenuPopup>
          </Menu>
        );
      })}
    </span>
  );
}
