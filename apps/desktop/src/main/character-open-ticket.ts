import { randomUUID } from "node:crypto";
import { basename } from "node:path";

export function characterOpenTickets<Project>(
  currentProject: () => Project | undefined,
  pickPath: () => Promise<string | undefined>,
) {
  let pending: { ticket: string; file: string; project: Project } | undefined;
  let selection = 0;
  return {
    async pick() {
      const request = ++selection;
      pending = undefined;
      const project = currentProject();
      if (!project) throw new Error("Open a project first.");
      const file = await pickPath();
      if (!file || request !== selection || project !== currentProject()) return null;
      const ticket = randomUUID();
      pending = { ticket, file, project };
      return { ticket, name: basename(file) };
    },
    take(ticket: unknown) {
      const picked = pending;
      if (!picked || picked.ticket !== ticket || picked.project !== currentProject())
        throw new Error("Choose a character file in the current project.");
      pending = undefined;
      return picked;
    },
  };
}
