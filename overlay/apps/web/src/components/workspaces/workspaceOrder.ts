import * as Schema from "effect/Schema";
import { useState, type PointerEvent as ReactPointerEvent, type KeyboardEvent } from "react";
import { useLocalStorage } from "../../hooks/useLocalStorage";
import { useReorderMotion } from "./reorderMotion";

const Order = Schema.Array(Schema.String);
const selector = ':scope > [data-sort="workspace"]';

export const workspaceKey = (env: string, id: string) => "workspace:" + env + ":" + id;

// Keep filtered, archived and disconnected workspaces in their slots.
export function reorderWorkspaces(
  order: readonly string[],
  visible: readonly string[],
  from: string,
  to: string,
) {
  const next = [...visible];
  const a = next.indexOf(from),
    b = next.indexOf(to);
  if (a < 0 || b < 0 || a === b) return order;
  next.splice(a, 1);
  next.splice(b, 0, from);
  const shown = new Set(visible);
  let slot = 0;
  return order.map((key) => (shown.has(key) ? next[slot++]! : key));
}

function workspaceOrder(saved: readonly string[], keys: readonly string[]) {
  if (!saved.length) return keys;
  const ordered = [...saved];
  const known = new Set(ordered);
  // New groups enter next to their original neighbors without resetting a manual order.
  for (let i = keys.length - 1; i >= 0; i--) {
    const key = keys[i]!;
    if (known.has(key)) continue;
    const next = keys[i + 1];
    ordered.splice(next === undefined ? ordered.length : ordered.indexOf(next), 0, key);
    known.add(key);
  }
  return ordered;
}

export function useWorkspaceOrder(keys: readonly string[]) {
  const [saved, save] = useLocalStorage<typeof Order.Type, typeof Order.Type>(
    "t3code:workspace-order:v1",
    [],
    Order,
  );
  const order = workspaceOrder(saved, keys);
  const ranks = new Map(order.map((key, i) => [key, i]));
  const motion = useReorderMotion();
  const [lifted, setLifted] = useState<{ key: string; height: number } | null>(null);
  const slots = (tree: HTMLElement) => Array.from(tree.querySelectorAll<HTMLElement>(selector));
  const ids = (tree: HTMLElement) => slots(tree).map((slot) => slot.dataset.sortId!);

  function press(event: ReactPointerEvent<HTMLElement>, key: string) {
    const header = event.currentTarget;
    const tree = header.closest<HTMLElement>(".ws-tree")!;
    const rows = slots(tree);
    if (rows.length < 2 || header.querySelector("input")) return;
    const viewport = tree.closest<HTMLElement>('[data-slot="scroll-area-viewport"]') ?? tree;
    motion.press(event, {
      prepare: () => setLifted({ key, height: tree.getBoundingClientRect().height }),
      locate: ({ x, y }) => {
        const rect = viewport.getBoundingClientRect();
        if (x < rect.left - 24 || x > rect.right + 24) return null;
        const node = rows.find((row) => y < row.getBoundingClientRect().bottom) ?? rows.at(-1);
        return node ? { node } : null;
      },
      finish: (destination) => {
        if (destination) {
          const next = reorderWorkspaces(order, ids(tree), key, destination.node.dataset.sortId!);
          if (next !== order) save(next);
        }
        setLifted(null);
      },
    });
  }
  return {
    lifted: lifted?.key,
    rank: (key: string | null) => ranks.get(key ?? "") ?? order.length,
    tree: { style: lifted ? { minHeight: lifted.height } : undefined },
    header: (key: string) => ({
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => press(event, key),
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        if (
          !e.altKey ||
          !["ArrowUp", "ArrowDown"].includes(e.key) ||
          e.target instanceof HTMLInputElement
        )
          return;
        e.preventDefault();
        const visible = ids(e.currentTarget.closest<HTMLElement>(".ws-tree")!);
        const to = visible[visible.indexOf(key) + (e.key === "ArrowDown" ? 1 : -1)];
        if (to)
          motion.keyboard(e.currentTarget, () => save(reorderWorkspaces(order, visible, key, to)));
      },
    }),
  };
}
