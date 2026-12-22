import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Pencil, Archive, Ellipsis, Palette, RotateCcw } from "lucide-react";
import { Button } from "../ui/button";
import { Menu, MenuTrigger, MenuPopup, MenuItem } from "../ui/menu";
import { Input } from "../ui/input";
import { useCN } from "./groups";

export function WorkspaceName({
  name,
  kind,
  icon,
  status,
  title,
  expanded,
  onActivate,
  onArchive,
  localArchive,
  iconActions,
  onRename,
  duplicate,
}: {
  name: string;
  kind: "workspace" | "project";
  icon: ReactNode;
  status?: ReactNode;
  title: string;
  expanded?: boolean;
  onActivate: () => void;
  localArchive?: boolean;
  iconActions?: { disabled: boolean; choose: () => void; reset: (() => void) | null };
  onArchive?: (() => void) | undefined;
  onRename: (value: string) => void;
  duplicate?: (value: string) => boolean;
}) {
  const cn = useCN();
  const [draft, setDraft] = useState<string | null>(null);
  const label = useRef<HTMLButtonElement>(null);
  const returnToName = useRef(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Return focus before the desktop controller picks a neighbouring control for a removed input.
  useLayoutEffect(() => {
    if (draft !== null || !returnToName.current) return;
    returnToName.current = false;
    const button = label.current;
    if (!button || button.ownerDocument.activeElement !== button.ownerDocument.body) return;
    button.dataset.quietFocus = "";
    button.focus({ preventScroll: true });
  }, [draft]);
  const [original, setOriginal] = useState(name);
  const edit = () => {
    setOriginal(name);
    setDraft(name);
  };
  const renameLabel =
    kind === "workspace"
      ? cn
        ? "重命名工作区 "
        : "Rename workspace "
      : cn
        ? "重命名项目 "
        : "Rename project ";
  const shortcut = cn ? "按 F2 或按住 ⌥ 双击改名" : "F2 or Option + double-click to rename";
  if (draft !== null) {
    const value = draft.trim();
    const changed = value !== original.trim() && value !== name;
    const remoteChange = changed && name !== original;
    const conflict = changed && duplicate?.(value);
    const finish = () => {
      if (
        value &&
        changed &&
        !conflict &&
        (!remoteChange ||
          window.confirm(
            cn
              ? "名称已更新为「" + name + "」。仍要改成「" + value + "」吗？"
              : "The name changed to “" + name + "”. Replace it with “" + value + "”?",
          ))
      )
        onRename(value);
      setDraft(null);
    };
    return (
      <div className="ws-name">
        {kind === "workspace" ? (
          <span
            className="ws-disclosure grid h-full w-5 shrink-0 place-items-center"
            data-expanded={expanded}
          >
            {icon}
          </span>
        ) : (
          icon
        )}
        <Input
          size="compact"
          autoFocus
          className="w-auto min-w-0 max-w-full [&_input]:w-auto [&_input]:[field-sizing:content]"
          aria-label={
            kind === "workspace"
              ? cn
                ? "工作区名称"
                : "Workspace name"
              : cn
                ? "项目名称"
                : "Project name"
          }
          maxLength={kind === "workspace" ? 60 : 120}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-invalid={!!conflict || !value}
          onBlur={finish}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Escape") {
              e.preventDefault();
              returnToName.current = true;
              setDraft(null);
            }
            if (e.key === "Enter") {
              e.preventDefault();
              if (value && !conflict) {
                returnToName.current = true;
                e.currentTarget.blur();
              }
            }
          }}
        />
        {conflict && (
          <span
            role="alert"
            className="absolute top-full left-0 z-10 rounded bg-popover p-1 text-xs text-destructive-foreground shadow"
          >
            {cn ? "此环境已有同名工作区" : "Name already used in this environment"}
          </span>
        )}
      </div>
    );
  }
  return (
    <>
      {kind === "workspace" && (
        <button
          className="ws-disclosure grid h-full w-5 shrink-0 place-items-center"
          aria-label={(cn ? "展开或折叠 " : "Toggle ") + name}
          aria-expanded={expanded}
          onClick={onActivate}
        >
          {icon}
        </button>
      )}
      <button
        ref={label}
        className="ws-name"
        onBlur={(e) => {
          delete e.currentTarget.dataset.quietFocus;
        }}
        aria-label={status ? name : undefined}
        aria-expanded={expanded}
        title={title + " · " + shortcut}
        onClick={(e) => {
          if (e.detail > 0) e.currentTarget.dataset.quietFocus = "";
          if (e.altKey && e.detail > 0) {
            if (e.detail === 2) edit();
            return;
          }
          if (kind === "workspace" || e.detail <= 1) onActivate();
        }}
        onKeyDown={(e) => {
          if (e.key === "F2") {
            e.preventDefault();
            e.stopPropagation();
            edit();
          }
        }}
      >
        {kind === "project" && icon}
        <span className="ws-label truncate">{name}</span>
        {kind === "workspace" && status}
      </button>
      {kind === "project" && status}
      <span className="ws-rename inline-flex shrink-0">
        {onArchive ? (
          <Menu>
            <MenuTrigger
              data-workspace-actions=""
              className="ws-icon"
              aria-label={(cn ? "管理项目 " : "Manage project ") + name}
            >
              <Ellipsis size={15} />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem onClick={edit}>
                <Pencil />
                {cn ? "重命名" : "Rename"}
              </MenuItem>
              {iconActions && (
                <MenuItem disabled={iconActions.disabled} onClick={iconActions.choose}>
                  <Palette />
                  {cn ? "设置项目图标" : "Set project icon"}
                </MenuItem>
              )}
              {iconActions?.reset && (
                <MenuItem disabled={iconActions.disabled} onClick={iconActions.reset}>
                  <RotateCcw />
                  {cn ? "恢复默认图标" : "Reset project icon"}
                </MenuItem>
              )}
              <MenuItem onClick={onArchive}>
                <Archive />
                {localArchive
                  ? cn
                    ? "归档项目（仅本机）"
                    : "Archive project on this Mac"
                  : cn
                    ? "归档项目"
                    : "Archive project"}
              </MenuItem>
            </MenuPopup>
          </Menu>
        ) : (
          <Button
            size={kind === "workspace" ? "icon-xs" : "icon-micro"}
            variant="ghost-muted"
            title={(cn ? "改名" : "Rename") + " · " + shortcut}
            aria-label={renameLabel + name}
            onClick={edit}
          >
            <Pencil />
          </Button>
        )}
      </span>
    </>
  );
}
