import { exposedActions } from "@irudd/workshop/actions";
import { artVerbs } from "./art.js";
import { characterVerbs } from "./character.js";
import { verbs as projectVerbs, type Verb } from "./commands.js";
import { reviewVerbs } from "./review.js";
import { sessionVerb } from "./session.js";
import { steeringVerbs } from "./steering.js";

export const verbs: ReadonlyArray<Verb> = [
  ...projectVerbs,
  ...characterVerbs,
  ...steeringVerbs,
  ...reviewVerbs,
  ...artVerbs,
  sessionVerb,
];

export function validateCliBindings(verbs: ReadonlyArray<Verb>): void {
  const bound = verbs
    .flatMap((verb) => [verb.action, ...(verb.subcommands ?? []).map(({ action }) => action)])
    .filter((action) => action !== undefined);
  const exposed = exposedActions("cli");
  if (bound.length !== exposed.length || exposed.some((action) => !bound.includes(action)))
    throw new Error("The CLI handlers do not match the exposed workshop actions.");
}
