import { type ComposerSendSnapshot, deriveComposerSendTitle } from "../ChatView.logic";
import { firstLine } from "../workspaces/agentNames";

export function agentLaunchTitle(
  snapshot: ComposerSendSnapshot,
  desktop: boolean,
  manual?: string,
) {
  if (!desktop) {
    const title = deriveComposerSendTitle(snapshot);
    return { title, generation: { titleSeed: title } };
  }
  // A titleSeed requests a generated replacement. Supply the final launch title directly.
  const title =
    manual ||
    deriveComposerSendTitle({
      ...snapshot,
      messageText: firstLine(snapshot.draftText || snapshot.messageText),
    });
  return { title, generation: {} };
}
