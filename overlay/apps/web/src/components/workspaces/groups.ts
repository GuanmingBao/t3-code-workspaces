import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import { SCRATCH_PROJECT_TITLE } from "@t3tools/client-runtime/state/project-grouping";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import * as Schema from "effect/Schema";
import { useLocale } from "gt-react";
import {
  readLocalStorageValue,
  useLocalStorage,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";
import type { EnvironmentId, ScopedProjectRef } from "@t3tools/contracts";

export const DEFAULT = "default";
const key = "t3code:workspace-groups:v2";
export const Groups = Schema.Record(
  Schema.String,
  Schema.Array(
    Schema.Struct({
      id: Schema.String,
      name: Schema.String,
      archivedAt: Schema.optionalKey(Schema.String),
      projects: Schema.Array(Schema.String),
    }),
  ),
);
type Book = typeof Groups.Type;
export type Group = Book[string][number];
export type Destination = { environmentId: EnvironmentId; workspaceId: string };
export function useCN() {
  return useLocale().startsWith("zh");
}
export function useGroups() {
  return useLocalStorage<Book, Book>(key, {}, Groups)[0];
}
const Hidden = Schema.Array(Schema.String);
export const useHiddenHosts = () =>
  useLocalStorage<typeof Hidden.Type, typeof Hidden.Type>("t3code:workspace-hidden:v3", [], Hidden);

const Titles = Schema.Record(Schema.String, Schema.String);
const archiveKey = "t3code:workspace-project-archive:v1";
export function revealLocalProject(ref: ScopedProjectRef) {
  const id = scopedProjectKey(ref);
  if (!readLocalStorageValue<typeof Titles.Type, typeof Titles.Type>(archiveKey, {}, Titles)[id])
    return;
  writeLocalStorageValue<typeof Titles.Type, typeof Titles.Type>(
    archiveKey,
    (prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    },
    {},
    Titles,
  );
}
export function useLocalProjectArchive() {
  const [archive, save] = useLocalStorage<typeof Titles.Type, typeof Titles.Type>(
    archiveKey,
    {},
    Titles,
  );
  function setArchived(key: string, archived: boolean) {
    save((prev) => {
      const next = { ...prev };
      if (archived) next[key] = new Date().toISOString();
      else delete next[key];
      return next;
    });
  }
  return { archive, setArchived };
}
export function hasDefaultScratchName(
  project: Pick<EnvironmentProject, "title" | "isScratch" | "hasCustomTitle">,
) {
  return project.isScratch && (!project.hasCustomTitle || project.title === SCRATCH_PROJECT_TITLE);
}

export const useProjectNames = () =>
  useLocalStorage<typeof Titles.Type, typeof Titles.Type>(
    "t3code:workspace-project-names:v1",
    {},
    Titles,
  );

export function groupName(group: Group | undefined, host: string) {
  if (!group || (group.id === DEFAULT && group.name.trim().toLowerCase() === "local")) return host;
  return group.name || host;
}

export function storedGroupName(id: string | null, name: string, host: string) {
  const value = name.trim();
  return id === DEFAULT && (value === host || value.toLowerCase() === "local") ? "" : value;
}

export function nameTaken(groups: readonly Group[], id: string | null, name: string, host: string) {
  const effective = storedGroupName(id, name, host) || (id === DEFAULT ? host : "");
  return groups.some(
    (g) => g.id !== id && groupName(g, host).toLowerCase() === effective.toLowerCase(),
  );
}

export function setGroupArchived(groups: readonly Group[], id: string, archived: boolean) {
  return groups.map((g) => {
    if (g.id !== id) return g;
    if (archived) return { ...g, archivedAt: new Date().toISOString() };
    const { archivedAt: _archivedAt, ...rest } = g;
    return rest;
  });
}

export function removeGroup(groups: readonly Group[], id: string) {
  const group = groups.find((g) => g.id === id);
  if (!group || id === DEFAULT || !groups.some((g) => g.id === DEFAULT)) return groups;
  return groups
    .filter((g) => g.id !== id)
    .map((g) => (g.id === DEFAULT ? { ...g, projects: [...g.projects, ...group.projects] } : g));
}

// Keep hidden and temporarily disconnected projects in their slots. Only append newcomers.
export function reconcile(
  saved: readonly Group[] | undefined,
  ids: readonly string[],
): readonly Group[] {
  const groups = saved?.some((g) => g.id === DEFAULT)
    ? saved
    : [...(saved ?? []), { id: DEFAULT, name: "", projects: [] }];
  const known = new Set(groups.flatMap((g) => g.projects));
  const extra = ids.filter((id) => !known.has(id));
  return !extra.length
    ? groups
    : groups.map((g) => (g.id === DEFAULT ? { ...g, projects: [...g.projects, ...extra] } : g));
}

export function saveGroups(env: string, groups: readonly Group[]) {
  return writeLocalStorageValue<Book, Book>(
    key,
    (book) => ({ ...book, [env]: groups }),
    {},
    Groups,
  );
}

// Only change membership within one host. Paths, repositories and threads never move.
export function transfer(
  groups: readonly Group[],
  project: string,
  to: string,
  anchor?: string,
  after = false,
) {
  if (
    project === anchor ||
    !groups.some((g) => g.id === to && (!anchor || g.projects.includes(anchor)))
  )
    return groups;
  return groups.map((g) => {
    const projects = g.projects.filter((id) => id !== project);
    if (g.id === to) {
      const index = anchor ? projects.indexOf(anchor) + Number(after) : projects.length;
      projects.splice(index, 0, project);
    }
    return { ...g, projects };
  });
}

export function assignNewProject(target: Destination, ref: ScopedProjectRef) {
  if (target.environmentId !== ref.environmentId) return;
  const saved = writeLocalStorageValue<Book, Book>(
    key,
    (book) => {
      const groups = reconcile(book[target.environmentId], []);
      return {
        ...book,
        [target.environmentId]: transfer(groups, ref.projectId, target.workspaceId),
      };
    },
    {},
    Groups,
  );
  if (saved) revealLocalProject(ref);
}
export function updateGroup(
  groups: readonly Group[],
  group: Group,
  selected: ReadonlySet<string>,
  available: ReadonlySet<string>,
) {
  const existing = groups.find((g) => g.id === group.id);
  const kept = group.projects.filter((id) => !available.has(id) || selected.has(id));
  const added = [...selected].filter((id) => !kept.includes(id));
  const released = group.projects.filter((id) => available.has(id) && !selected.has(id));
  const updated = { ...group, projects: [...kept, ...added] };
  const next = groups.map((g) => {
    if (g.id === group.id) return updated;
    const projects = g.projects.filter((id) => !selected.has(id));
    return { ...g, projects: g.id === DEFAULT ? [...projects, ...released] : projects };
  });
  return existing ? next : [updated, ...next];
}
