import { useWorkspaceThread } from "./workspace";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { useEnvironmentIdentities } from "../../state/environments";
import {
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { ThreadId } from "@t3tools/contracts";
import { DEFAULT, groupName, useGroups, useCN } from "./groups";

export function WorkspacePath({
  project,
  threadId,
}: {
  project: EnvironmentProject;
  threadId: ThreadId;
}) {
  const cn = useCN();
  const done =
    useWorkspaceThread(scopeThreadRef(project.environmentId, threadId))?.settledOverride ===
    "settled";
  const env = useEnvironmentIdentities().find((h) => h.environmentId === project.environmentId);
  const groups = useGroups()[project.environmentId];
  const workspace =
    groups?.find((g) => g.projects.includes(project.id)) ?? groups?.find((g) => g.id === DEFAULT);
  const title = done
    ? cn
      ? "已完成"
      : "Completed"
    : groupName(workspace, env?.label ?? project.environmentId);
  return (
    <>
      {env && env.label !== title && (
        <>
          <WorkspaceBreadcrumbItem className="min-w-0 shrink">
            <WorkspaceBreadcrumbText title={env.label}>{env.label}</WorkspaceBreadcrumbText>
          </WorkspaceBreadcrumbItem>
          <WorkspaceBreadcrumbSeparator />
        </>
      )}
      <WorkspaceBreadcrumbItem className="min-w-0 shrink">
        <WorkspaceBreadcrumbText>{title}</WorkspaceBreadcrumbText>
      </WorkspaceBreadcrumbItem>
      <WorkspaceBreadcrumbSeparator />
    </>
  );
}
