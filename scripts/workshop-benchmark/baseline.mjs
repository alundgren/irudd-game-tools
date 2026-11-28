import { join } from "node:path";
import { documentId, shoulderOffset, renderSettings } from "./fixture.mjs";

function content(result) {
  if (!result || result.is_error) return [];
  return typeof result.content === "string"
    ? [{ type: "text", text: result.content }]
    : (result.content ?? []);
}

function manifests(trace) {
  return trace.calls
    .filter(({ name }) => name.endsWith("__inspect_character"))
    .flatMap((call) =>
      content(trace.results.get(call.id)).flatMap((block) => {
        if (block.type !== "text") return [];
        const start = block.text.indexOf("\n\n{");
        if (start < 0) return [];
        try {
          return [JSON.parse(block.text.slice(start + 2))];
        } catch {
          return [];
        }
      }),
    );
}

export default {
  id: "baseline",
  mcp({ root, register, credentialFile, stateDir }) {
    return {
      command: process.execPath,
      args: [
        "--import",
        register,
        join(root, "apps/mcp/src/main.ts"),
        "--credential",
        credentialFile,
      ],
      env: { IRUDD_STATE_DIR: stateDir },
    };
  },
  async prepareView({ page, selected }) {
    await page.reload({ timeout: 30_000 });
    await page.locator("body[data-ready=true]").waitFor({ state: "attached", timeout: 30_000 });
    await page.locator(`#document option[value="${documentId}"]`).waitFor({
      state: "attached",
      timeout: 30_000,
    });
    await page.selectOption("#document", documentId);
    await page.locator("#outliner [data-part]").first().waitFor({ timeout: 30_000 });
    if (selected) {
      await page.locator(`#outliner [data-part="${selected.id}"]`).click();
      await page
        .locator(`#outliner .selected[data-part="${selected.id}"]`)
        .waitFor({ timeout: 30_000 });
    }
  },
  async visual({ task, fixture, trace, head }) {
    if (task.id === "selected-part") return {};
    if (task.id === "tail") {
      const retrieved = new Set(
        trace.calls
          .filter(
            ({ name, id }) =>
              name.endsWith("__review_image") &&
              content(trace.results.get(id)).some(({ type }) => type === "image"),
          )
          .map(({ input }) => input.sha256),
      );
      const sideShown = manifests(trace).some(
        (manifest) =>
          manifest.source?.documentId === documentId &&
          manifest.source.revision === head.revision &&
          manifest.gpu?.software === fixture.renderer.gpu.software &&
          manifest.images?.some(
            (image) =>
              (image.inline === true || retrieved.has(image.sha256)) &&
              /\bside\b/.test(image.name) &&
              image.width === renderSettings.width * renderSettings.pixelRatio &&
              image.height === renderSettings.height * renderSettings.pixelRatio,
          ),
      );
      return { sideShown };
    }
    const answer = trace.answer.toLowerCase();
    const diagnosis =
      /left upper arm|p-left-upper-arm|left arm/.test(answer) &&
      /\b(outward|outwards|outside|offset|shifted|translated|displaced|moved|separated)\b/.test(
        answer,
      ) &&
      /\b(body|torso|shoulder)\b/.test(answer);
    return {
      diagnosis,
      pinned: false,
      knownOffset: shoulderOffset,
      reason: "Today's MCP tools cannot place a marker in the live workshop.",
    };
  },
};
