import { useReorderMotion } from "./reorderMotion";
import { MenuCheckboxItem } from "../ui/menu";
import { GripVertical } from "lucide-react";
import { useCN } from "./groups";

type Section = {
  id: string;
  name: string;
  online: boolean;
  checked: boolean;
  toggle: (checked: boolean) => void;
};

export function ServerList({
  sections,
  order,
  save,
}: {
  sections: Section[];
  order: string[];
  save: (order: string[]) => void;
}) {
  const cn = useCN();
  const motion = useReorderMotion();
  const ids = sections.map((section) => section.id);
  const canMove = ids.length > 1;
  const move = (start: number, end: number) => {
    if (start < 0 || end < 0 || end >= ids.length || start === end) return;
    const next = [...ids];
    next.splice(end, 0, ...next.splice(start, 1));
    // Only replace visible slots, keeping filtered and temporarily absent servers in place.
    const visible = new Map(ids.map((id, index) => [id, next[index]]));
    save(order.map((id) => visible.get(id) ?? id));
  };

  return sections.map(({ id, name, online, checked, toggle }, index) => (
    <div key={id} className="relative" data-sort="server" data-sort-id={id}>
      <div className="flex items-center">
        <MenuCheckboxItem
          aria-label={name}
          className="min-w-0 flex-1"
          checked={checked}
          closeOnClick={false}
          onCheckedChange={toggle}
          onKeyDown={(e) => {
            if (!e.altKey || !["ArrowUp", "ArrowDown"].includes(e.key)) return;
            e.preventDefault();
            e.stopPropagation();
            motion.keyboard(e.currentTarget, () =>
              move(index, index + (e.key === "ArrowDown" ? 1 : -1)),
            );
          }}
        >
          <span className="flex items-center gap-2">
            <span className="truncate">{name}</span>
            <i
              title={online ? (cn ? "在线" : "Online") : cn ? "离线" : "Offline"}
              className={
                "ml-auto size-1.5 shrink-0 rounded-full " +
                (online ? "bg-success" : "bg-muted-foreground/40")
              }
            />
          </span>
        </MenuCheckboxItem>
        {canMove && (
          <span
            role="img"
            aria-label={(cn ? "调整顺序 " : "Reorder ") + name}
            className="p-2 text-muted-foreground"
            title={cn ? "拖动排序 · ⌥↑ / ⌥↓" : "Drag to reorder · Alt+Up / Alt+Down"}
            onPointerDown={(event) =>
              motion.press(event, {
                finish: (destination) => {
                  if (destination) move(index, ids.indexOf(destination.node.dataset.sortId!));
                },
              })
            }
          >
            <GripVertical size={14} />
          </span>
        )}
      </div>
    </div>
  ));
}
