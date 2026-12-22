import { useRef, useEffect, type PointerEvent as ReactPointerEvent } from "react";
import { SidebarPointerSensor } from "../Sidebar.pointer";
import { flushSync } from "react-dom";

const easing = "cubic-bezier(.2,.8,.25,1)";

function slots(root: HTMLElement, selector: string) {
  return Array.from(root.querySelectorAll<HTMLElement>(selector));
}

function measure(root: HTMLElement, selector: string) {
  return slots(root, selector).map((slot) => {
    const face = slot.firstElementChild as HTMLElement;
    return { face, key: slot.dataset.sortId!, rect: face.getBoundingClientRect() };
  });
}

// Keep the hit boxes fixed while the contents slide past one another.
function lift(source: HTMLElement) {
  const list = source.parentElement!;
  const siblings = slots(list, ":scope > [data-sort-id]");
  const from = siblings.indexOf(source);
  const horizontal = source.dataset.sort === "tab";
  const rects = siblings.map((slot) => slot.getBoundingClientRect());
  const home = rects[from]!;
  const gap =
    rects.length < 2
      ? 0
      : horizontal
        ? rects[1]!.left - rects[0]!.right
        : rects[1]!.top - rects[0]!.bottom;
  const stride = (horizontal ? home.width : home.height) + gap;
  let current = from;
  for (const slot of siblings) slot.dataset.sorting = slot === source ? "lifted" : "peer";
  source.ownerDocument.documentElement.dataset.wsSorting = source.dataset.sort;

  function preview(target: HTMLElement | null, after?: boolean) {
    const index = target ? siblings.indexOf(target) : -1;
    let to = index;
    if (index < 0 || index === from) to = from;
    else if (after !== undefined) to = index + Number(after) - Number(index > from);
    if (to === current) return;
    current = to;
    const end = rects[to]!;
    const distance = horizontal
      ? to > from
        ? end.right - home.right
        : end.left - home.left
      : to > from
        ? end.bottom - home.bottom
        : end.top - home.top;
    siblings.forEach((slot, i) => {
      const shift =
        i === from ? distance : i > from && i <= to ? -stride : i < from && i >= to ? stride : 0;
      slot.style.setProperty("--ws-shift", horizontal ? shift + "px 0" : "0 " + shift + "px");
    });
  }
  function clear() {
    delete source.ownerDocument.documentElement.dataset.wsSorting;
    source.style.removeProperty("--ws-pointer-shift");
    for (const slot of siblings) {
      delete slot.dataset.sorting;
      slot.style.removeProperty("--ws-shift");
    }
  }
  return { preview, clear };
}

function settle(source: HTMLElement, change: (() => void) | null, clear?: () => void) {
  const kind = source.dataset.sort;
  const root = kind === "project" ? source.closest<HTMLElement>(".ws-tree") : source.parentElement;
  if (
    !root ||
    source.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    clear?.();
    if (change) flushSync(change);
    return;
  }
  const selector = '[data-sort="' + kind + '"]';
  const previous = measure(root, selector);
  const before = new Map(previous.map(({ key, rect }) => [key, rect]));
  for (const { face } of previous) {
    for (const animation of face.getAnimations()) {
      if (animation.id === "ws-settle") animation.cancel();
    }
  }
  clear?.();
  // Persist the new order immediately and continue from the visible, possibly mid-transition positions.
  if (change) flushSync(change);
  const after = measure(root, selector);
  for (const { key, face, rect } of after) {
    const old = before.get(key);
    if (!old) continue;
    const moved = key === source.dataset.sortId;
    const dx = old.left - rect.left;
    const dy = old.top - rect.top;
    if ((!moved || !clear) && Math.abs(dx) + Math.abs(dy) < 0.5) continue;
    if (kind === "workspace" && moved && clear && rect.height > old.height) {
      face.animate(
        [
          { clipPath: "inset(0 0 " + (rect.height - old.height) + "px 0)" },
          { clipPath: "inset(0)" },
        ],
        { duration: 155, easing, id: "ws-settle" },
      );
      continue;
    }
    face.animate(
      moved && clear
        ? [{ transform: "scale(.99)" }, { transform: "scale(1)" }]
        : [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0,0)" }],
      { duration: moved ? 185 : 155, easing, id: "ws-settle" },
    );
  }
}

type Point = { x: number; y: number };
type Destination = { node: HTMLElement; after?: boolean };
type SortOptions = {
  prepare?: () => void;
  locate?: (point: Point) => Destination | null;
  finish: (destination: Destination | null) => void;
};

export function useReorderMotion() {
  const sensor = useRef<SidebarPointerSensor | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Release document listeners if a list unmounts during a drag.
  useEffect(() => () => sensor.current?.cancel(), []);

  // Native HTML drags let the OS replace the cursor. Move the actual row with pointer events instead.
  function press(event: ReactPointerEvent<HTMLElement>, options: SortOptions) {
    const handle = event.currentTarget;
    const target = event.target;
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.altKey ||
      !(target instanceof Element) ||
      !handle.contains(target) ||
      target.closest("input,.ws-icon,.ws-rename,.ws-close,[data-slot=menu-trigger]")
    )
      return;
    const source = handle.closest<HTMLElement>("[data-sort-id]")!;
    const list = source.parentElement!;
    const kind = source.dataset.sort!;
    const horizontal = kind === "tab";
    const doc = source.ownerDocument;
    const win = doc.defaultView!;
    const viewport =
      horizontal || kind === "server"
        ? list
        : (source.closest<HTMLElement>('[data-slot="scroll-area-viewport"]') ??
          source.closest<HTMLElement>(".ws-tree")!);
    const bounds = source.getBoundingClientRect();
    const dx = event.clientX - bounds.left;
    const dy = event.clientY - bounds.top;
    let point = { x: event.clientX, y: event.clientY };
    let frame = 0;
    let lifted: ReturnType<typeof lift> | undefined;
    let destination: Destination | null = null;

    function locate({ x, y }: Point): Destination | null {
      const node = doc.elementFromPoint(x, y)?.closest<HTMLElement>("[data-sort-id]");
      return node?.parentElement === list && node.dataset.sort === kind ? { node } : null;
    }
    function position() {
      if (!lifted || !source.isConnected) return;
      const rect = source.getBoundingClientRect();
      const view = viewport.getBoundingClientRect();
      const left = Math.max(view.left, Math.min(point.x - dx, view.right - rect.width));
      const top = Math.max(view.top - dy, Math.min(point.y - dy, view.bottom - rect.height));
      source.style.setProperty(
        "--ws-pointer-shift",
        horizontal ? left - rect.left + "px 0" : "0 " + (top - rect.top) + "px",
      );
      destination = (options.locate ?? locate)(point);
      lifted.preview(destination?.node ?? null, destination?.after);
    }
    function scroll() {
      frame = 0;
      if (!source.isConnected) return;
      const view = viewport.getBoundingClientRect();
      const offset = horizontal ? point.x - view.left : point.y - view.top;
      const size = horizontal ? view.width : view.height;
      const edge = Math.min(28, size / 4);
      const delta = offset < edge ? offset - edge : offset > size - edge ? offset - size + edge : 0;
      if (!delta) return;
      const axis = horizontal ? "scrollLeft" : "scrollTop";
      const before = viewport[axis];
      viewport[axis] += Math.sign(delta) * Math.min(14, Math.ceil(Math.abs(delta) / 3));
      if (before === viewport[axis]) return;
      position();
      frame = win.requestAnimationFrame(scroll);
    }
    function finish(commit: boolean) {
      if (!lifted) return;
      if (!source.isConnected) return lifted.clear();
      settle(source, () => options.finish(commit ? destination : null), lifted.clear);
    }
    sensor.current?.cancel();
    sensor.current = new SidebarPointerSensor({
      active: source.dataset.sortId!,
      event: event.nativeEvent,
      options: {
        distance: 5,
        commitReleasePosition: true,
        onAttach: () => {},
        onFinish: () => {
          win.cancelAnimationFrame(frame);
          sensor.current = null;
        },
      },
      onPending: () => {},
      onAbort: () => {},
      onStart: () => {
        if (options.prepare) settle(source, options.prepare);
        lifted = lift(source);
      },
      onMove: (next) => {
        point = next;
        position();
        if (!frame) frame = win.requestAnimationFrame(scroll);
      },
      onCancel: () => finish(false),
      onEnd: () => finish(true),
    });
  }
  function keyboard(element: HTMLElement, change: () => void) {
    settle(element.closest<HTMLElement>("[data-sort-id]")!, change);
  }
  return { press, keyboard };
}
