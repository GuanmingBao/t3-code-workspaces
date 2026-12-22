import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { observeResize } from "../../lib/observeResize";
import { useCN } from "./groups";

function revealActive(view: HTMLElement) {
  if (view.scrollWidth <= view.clientWidth || view.querySelector("[data-sorting]")) return;
  // The next tab is still sliding into place. Remeasure once the old tab is removed.
  if (view.getAnimations({ subtree: true }).some((a) => a.id === "ws-complete")) return;
  const tab = view.querySelector('[data-sort="tab"]:has([aria-current="page"])');
  if (!tab) return;
  const bounds = view.getBoundingClientRect();
  const rect = tab.getBoundingClientRect();
  if (rect.left < bounds.left) view.scrollLeft += rect.left - bounds.left;
  else if (rect.right > bounds.right)
    view.scrollLeft += Math.min(rect.left - bounds.left, rect.right - bounds.right);
}

// Let Chromium handle trackpad inertia. Translate only vertical wheel movement.
function wheel(event: WheelEvent) {
  const view = event.currentTarget;
  if (
    !(view instanceof HTMLElement) ||
    event.ctrlKey ||
    event.metaKey ||
    Math.abs(event.deltaX) >= Math.abs(event.deltaY) ||
    view.scrollWidth <= view.clientWidth
  )
    return;
  let delta = event.deltaY;
  if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
  if (event.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= view.clientWidth;
  event.preventDefault();
  view.scrollLeft += delta;
}

export function AgentTabStrip({
  children,
  active,
  layout,
}: {
  children: ReactNode;
  active: string;
  layout: string;
}) {
  const cn = useCN();
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const view = viewport.current;
    if (view) revealActive(view);
  }, [active]);
  const [edges, setEdges] = useState({ left: false, right: false });
  const overflow = edges.left || edges.right;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Track the real scroll bounds as titles and panel widths change.
  useLayoutEffect(() => {
    const view = viewport.current;
    const strip = view?.parentElement;
    if (!view || !strip) return;
    function update() {
      if (!view || !strip) return;
      // Compare against the full strip so showing arrows cannot keep itself necessary.
      const wide = view.scrollWidth > strip.clientWidth + 1;
      const left = wide && view.scrollLeft > 1;
      const right = wide && view.scrollLeft + view.clientWidth < view.scrollWidth - 1;
      setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    }
    update();
    const stop = observeResize([strip, view, ...view.querySelectorAll(".ws-tab")], update);
    view.addEventListener("scroll", update, { passive: true });
    view.addEventListener("wheel", wheel, { passive: false });
    return () => {
      stop();
      view.removeEventListener("scroll", update);
      view.removeEventListener("wheel", wheel);
    };
  }, [layout]);

  const slide = (direction: number) => {
    const view = viewport.current;
    if (!view) return;
    view.scrollBy({
      left: direction * view.clientWidth * 0.8,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  };
  return (
    <div className="ws-strip">
      <div className="ws-scroll" ref={viewport} data-left={edges.left} data-right={edges.right}>
        {children}
      </div>
      {overflow && (
        <div className="ws-arrows">
          <button
            className="ws-icon"
            disabled={!edges.left}
            aria-label={cn ? "向左滚动标签" : "Scroll tabs left"}
            onClick={() => slide(-1)}
          >
            <ChevronLeft size={15} />
          </button>
          <button
            className="ws-icon"
            disabled={!edges.right}
            aria-label={cn ? "向右滚动标签" : "Scroll tabs right"}
            onClick={() => slide(1)}
          >
            <ChevronRight size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
