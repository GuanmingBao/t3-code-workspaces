import { CheckIcon, Minus, Undo2Icon, X } from "lucide-react";
import { AuthOrchestrationOperateScope, type EnvironmentId } from "@t3tools/contracts";
import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { useRouter } from "@tanstack/react-router";
import type { useThreadActions } from "../../hooks/useThreadActions";
import { useServerConfigs, readThreadShell } from "../../state/entities";
import { useEnvironmentScopeDenied } from "../../state/session";
import { resolveThreadRouteTarget } from "../../threadRoutes";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { useCN } from "./groups";
import { useTabChanges, type Session } from "./workspace";

type TabTransition = {
  source: HTMLElement;
  advance: () => Promise<unknown> | void;
};

function collapseTab(button: HTMLElement) {
  const tab = button.closest<HTMLElement>('[data-sort="tab"]');
  const strip = tab?.parentElement;
  if (
    !tab?.isConnected ||
    !strip ||
    strip.childElementCount < 2 ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  const width = tab.getBoundingClientRect().width;
  const gap = getComputedStyle(strip).columnGap;
  return tab.animate(
    [
      { width: width + "px", marginInlineEnd: "0px", opacity: 1 },
      { width: "0px", marginInlineEnd: "-" + gap, opacity: 0 },
    ],
    { id: "ws-complete", duration: 155, easing: "cubic-bezier(.2,.8,.25,1)", fill: "forwards" },
  );
}

export function useTabAction(
  env: EnvironmentId,
  { settleThread, unsettleThread }: ReturnType<typeof useThreadActions>,
) {
  const cn = useCN();
  const router = useRouter();
  const supported = useServerConfigs().has(env);
  const denied = useEnvironmentScopeDenied(env, AuthOrchestrationOperateScope);
  const pending = useTabChanges();
  const change = async (item: Session, transition?: TabTransition) => {
    if (!item.shell || item.draft || item.env !== env) return;
    const restore = item.shell.settledOverride === "settled";
    const ref = scopeThreadRef(item.env, item.id);
    const key = scopedThreadKey(ref);
    if (useTabChanges.getState().has(key) || !supported || denied) return;
    useTabChanges.setState(
      (prev) => new Map(prev).set(key, restore ? null : (item.shell ?? null)),
      true,
    );
    let animation: Animation | undefined;
    try {
      const result = await (restore ? unsettleThread(ref) : settleThread(ref));
      if (result._tag === "Failure") {
        if (isAtomCommandInterrupted(result)) return;
        throw squashAtomCommandFailure(result);
      }
      if (restore || readThreadShell(ref)?.settledOverride !== "settled") return;
      if (transition) {
        // A slow reply must never navigate away from a different agent.
        const route = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
        animation = collapseTab(transition.source);
        const navigation =
          route?.kind === "server" && scopedThreadKey(route.threadRef) === key
            ? transition.advance()
            : undefined;
        await Promise.all([navigation, animation?.finished.catch(() => {})]);
      }
      return true;
    } catch (error) {
      toastManager.add({
        type: "error",
        title: restore
          ? cn
            ? "无法恢复 Agent"
            : "Could not restore agent"
          : cn
            ? "无法标记为已完成"
            : "Could not complete agent",
        description: error instanceof Error ? error.message : String(error),
      });
    } finally {
      animation?.cancel();
      useTabChanges.setState((prev) => {
        const next = new Map(prev);
        next.delete(key);
        return next;
      }, true);
    }
  };
  return { change, pending, available: supported && !denied };
}

export function TabAction({
  item,
  action,
  onClose,
}: {
  item: Session;
  action: ReturnType<typeof useTabAction>;
  onClose: (source: HTMLElement) => void;
}) {
  const cn = useCN();
  const restore = item.shell?.settledOverride === "settled";
  if (!item.draft && !item.shell) return null;
  const label = item.draft
    ? cn
      ? "收起草稿"
      : "Hide draft"
    : restore
      ? cn
        ? "恢复到原项目"
        : "Restore to project"
      : cn
        ? "标记为已完成"
        : "Mark completed";
  const Icon = item.draft ? Minus : restore ? Undo2Icon : CheckIcon;
  const pending = action.pending.has(scopedThreadKey(scopeThreadRef(item.env, item.id)));
  const unavailable = !item.draft && !action.available;
  if (restore)
    return (
      <>
        <Button
          size="sm"
          variant="outline"
          aria-label={label + " " + item.title}
          title={
            unavailable ? (cn ? "当前连接不可更改会话状态" : "Session changes unavailable") : label
          }
          disabled={unavailable || pending}
          aria-busy={pending}
          onClick={() => void action.change(item)}
        >
          <Undo2Icon />
          {cn ? "恢复" : "Restore"}
        </Button>
        <Button
          size="sm"
          variant="ghost-muted"
          disabled={pending}
          onClick={(e) => onClose(e.currentTarget)}
          title={cn ? "保持已完成状态并关闭预览" : "Close preview and keep completed"}
        >
          <X />
          {cn ? "关闭预览" : "Close preview"}
        </Button>
      </>
    );
  return (
    <button
      className="ws-close"
      title={
        unavailable
          ? cn
            ? "当前连接不可更改会话状态"
            : "Session changes unavailable"
          : item.draft
            ? cn
              ? "仅在本机收起草稿"
              : "Hide draft on this Mac"
            : cn
              ? "标记为已完成并同步至其他设备"
              : "Mark completed across devices"
      }
      aria-label={label + " " + item.title}
      aria-busy={pending}
      disabled={unavailable || pending}
      onClick={(e) => onClose(e.currentTarget)}
    >
      <Icon size={14} />
    </button>
  );
}
