import { artTools } from "./art.js";
import type { HostConnection } from "./connection.js";
import { reviewTools } from "./review.js";
import { sessionTools } from "./session.js";
import { documentTools } from "./tools.js";

export function actionBindings(host: HostConnection) {
  return [...documentTools(host), ...reviewTools(host), ...artTools(host), ...sessionTools(host)];
}
