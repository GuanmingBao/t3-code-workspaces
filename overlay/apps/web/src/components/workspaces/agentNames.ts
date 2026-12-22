import * as Schema from "effect/Schema";
import type { DraftId } from "../../composerDraftStore";
import {
  getLocalStorageItem,
  useLocalStorage,
  writeLocalStorageValue,
} from "../../hooks/useLocalStorage";

const namesKey = "t3code:workspace-draft-names:v1";
const Names = Schema.Record(Schema.String, Schema.String);

export const useDraftNames = () =>
  useLocalStorage<typeof Names.Type, typeof Names.Type>(namesKey, {}, Names)[0];

export function savedDraftNames() {
  try {
    return getLocalStorageItem(namesKey, Names) ?? {};
  } catch {
    return {};
  }
}
export function draftName(id: DraftId | null) {
  return id ? savedDraftNames()[id] : undefined;
}

export function nameDraft(id: DraftId, title: string | null) {
  return writeLocalStorageValue<typeof Names.Type, typeof Names.Type>(
    namesKey,
    (prev) => {
      const next = { ...prev };
      if (title) next[id] = title;
      else delete next[id];
      return next;
    },
    {},
    Names,
  );
}

export function firstLine(prompt: string) {
  return (
    prompt
      .trimStart()
      .split(/[\r\n\u2028\u2029]/u, 1)[0]
      ?.trim() ?? ""
  );
}
