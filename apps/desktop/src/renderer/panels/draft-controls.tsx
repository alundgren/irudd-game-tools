import { useEffect, useRef, useState } from "react";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Textarea } from "@ui-sdk/react/textarea";
import type { Proposal } from "@irudd/document";
import type { GameInspection } from "@irudd/character/proposal-export";
import { useWorkshopWindow } from "../workshop-context.js";
import { ShellMenu } from "../shell-menu.js";
import { ActionButton, SwitchField } from "../ui/controls.js";
import { DraftBar } from "../ui/feedback.js";
import { failure } from "./context.js";

import { activeDraft } from "../window-state.js";

type Review = { current: GameInspection; earlier?: GameInspection };

export function DraftControls() {
  const { state } = useWorkshopWindow();
  const draft = activeDraft(state);
  return draft ? <PendingDraft key={draft.id + ":" + draft.version} draft={draft} /> : null;
}

function PendingDraft({ draft }: { draft: Proposal }) {
  const { editor, session, store, state } = useWorkshopWindow();
  const [comparison, setComparison] = useState<readonly [string, string]>();
  const [review, setReview] = useState<Review>();
  const [preview, setPreview] = useState<{
    version: number;
    details: Awaited<ReturnType<NonNullable<typeof editor>["proposals"]["previewDetails"]>>;
  }>();
  const file = useRef<HTMLInputElement>(null);
  const version =
    state.draftGhost?.proposalId === draft.id ? state.draftGhost.version : draft.version;
  const earlier = version < draft.version;
  const details = preview?.version === version ? preview.details : undefined;
  const actions = editor?.proposals;
  useEffect(() => {
    let active = true;
    void actions
      ?.previewDetails(draft.id, version)
      .then((next) => {
        if (active) setPreview({ version, details: next });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [actions, draft.id, version, state.inspect?.revision, state.artVersion]);
  useEffect(() => () => comparison?.forEach((url) => URL.revokeObjectURL(url)), [comparison]);

  function run(event: Event, work: () => void | Promise<unknown>) {
    return session
      .runEdit(work, { event }, false)
      .catch((error: unknown) => actions?.showError(error));
  }

  function adjust(offline: boolean) {
    store.set({ chatOpen: true, refinement: { id: draft.id, version: draft.version, offline } });
  }

  async function compare() {
    const images = await editor?.compareDraft(draft.id, version);
    if (!images) return;
    const url = (bytes: Uint8Array) =>
      URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
    setComparison([url(images[0]), url(images[1])]);
  }

  async function inspect() {
    setReview(undefined);
    store.set({ proposalReviewOpen: true });
    try {
      setReview(await actions?.inspect(draft.id, version));
    } catch (error) {
      store.set({ proposalReviewOpen: false });
      throw error;
    }
  }

  return (
    <div id="pending-draft" className="collab-draft" data-proposal-id={draft.id}>
      {state.proposalReviewOpen && (
        <ProposalExportReview
          report={review}
          close={() => store.set({ proposalReviewOpen: false })}
        />
      )}
      <DraftBar
        title={earlier ? `Draft · version ${version}` : "Draft"}
        author={draft.author.name ?? draft.author.id}
        summary={draft.summary}
        conflict={
          <>
            {details?.stale && <div>{details.stale}</div>}
            {!!details?.protected.length && (
              <div>Changes protected parts: {details.protected.join(", ")}</div>
            )}
            {!!details?.hidden.length && (
              <div>Hidden in this outfit: {details.hidden.join(", ")}</div>
            )}
          </>
        }
        reveal
        acceptDisabled={earlier}
        onAccept={(event) => {
          if (session.isTrusted(event.nativeEvent))
            void actions?.accept(draft.id, draft.version, event.nativeEvent);
        }}
        onAdjust={(event) => {
          void run(event.nativeEvent, () => adjust(false));
        }}
        menu={
          <ShellMenu label="Draft options" text="⋯">
            <ActionButton
              tier={3}
              onClick={(event) =>
                void run(event.nativeEvent, () => editor?.showDraftGhost(draft.id, version))
              }
            >
              Preview draft
            </ActionButton>
            <ActionButton tier={3} onClick={(event) => void run(event.nativeEvent, compare)}>
              Compare side by side
            </ActionButton>
            <span className="muted">
              Hold <kbd>B</kbd> to compare in the viewport
            </span>
            <ActionButton tier={3} onClick={(event) => void run(event.nativeEvent, inspect)}>
              Inspect game export
            </ActionButton>
            {draft.version > 1 && <strong>Earlier proposals</strong>}
            {version > Math.max(1, draft.version - 8) && (
              <ActionButton
                tier={3}
                onClick={(event) =>
                  void run(event.nativeEvent, () => editor?.showDraftGhost(draft.id, version - 1))
                }
              >
                Show previous proposal
              </ActionButton>
            )}
            {earlier && (
              <>
                <ActionButton
                  tier={3}
                  onClick={(event) =>
                    void run(event.nativeEvent, () =>
                      editor?.showDraftGhost(draft.id, draft.version),
                    )
                  }
                >
                  Show latest proposal
                </ActionButton>
                <ActionButton
                  tier={3}
                  onClick={(event) => {
                    if (!actions) return;
                    void session
                      .runEdit(
                        async (commit) => {
                          const choice = await actions.read(draft.id, version);
                          return commit(
                            {
                              type: "proposal.refine",
                              proposal: draft.id,
                              version: draft.version,
                              summary: choice.proposal.summary,
                              content: { kind: "replace", document: choice.preview },
                            },
                            "Restore earlier proposal",
                          );
                        },
                        { event: event.nativeEvent },
                      )
                      .catch(actions.showError);
                  }}
                >
                  Restore this proposal
                </ActionButton>
              </>
            )}
            <ActionButton
              tier={3}
              yoursOnly
              onClick={(event) => {
                if (session.isTrusted(event.nativeEvent) && actions)
                  void actions
                    .keepDraft(draft.id, version, event.nativeEvent)
                    .catch(actions.showError);
              }}
            >
              Keep as alternate
            </ActionButton>
            <ActionButton
              tier={3}
              yoursOnly
              onClick={(event) => {
                if (session.isTrusted(event.nativeEvent)) adjust(true);
              }}
            >
              Export refinement
            </ActionButton>
            <ActionButton
              tier={3}
              yoursOnly
              onClick={(event) => {
                if (session.isTrusted(event.nativeEvent)) file.current?.click();
              }}
            >
              Import refinement
            </ActionButton>
            <ActionButton
              tier={3}
              tone="danger"
              yoursOnly
              onClick={(event) => {
                if (session.isTrusted(event.nativeEvent))
                  void actions?.discard(draft.id, event.nativeEvent);
              }}
            >
              Discard draft
            </ActionButton>
          </ShellMenu>
        }
      />
      <input
        ref={file}
        type="file"
        accept=".json"
        hidden
        data-agent-hidden
        onChange={(event) => {
          const input = event.currentTarget;
          const picked = input.files?.[0];
          input.value = "";
          if (picked && actions && session.isTrusted(event.nativeEvent))
            void actions
              .importRefinement(draft.id, draft.version, picked, event.nativeEvent)
              .catch(actions.showError);
        }}
      />
      <Dialog
        open={!!comparison}
        onOpenChange={(open) => {
          if (!open) setComparison(undefined);
        }}
      >
        <DialogBackdrop className="shell-backdrop" />
        <DialogContent className="shell-comparison">
          <DialogTitle>Compare draft</DialogTitle>
          {comparison && (
            <div>
              <figure>
                <img src={comparison[0]} alt="Current character" />
                <figcaption>Current</figcaption>
              </figure>
              <figure>
                <img src={comparison[1]} alt="Draft character" />
                <figcaption>Draft</figcaption>
              </figure>
            </div>
          )}
          <ActionButton onClick={() => setComparison(undefined)}>Close comparison</ActionButton>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function RefinementComposer() {
  const { state } = useWorkshopWindow();
  const refinement = state.refinement;
  return refinement ? (
    <RefinementForm key={`${refinement.id}:${refinement.version}:${refinement.offline}`} />
  ) : null;
}

function RefinementForm() {
  const { state, store, session, editor } = useWorkshopWindow();
  const [notes, setNotes] = useState("");
  const [includeExport, setIncludeExport] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refine = state.refinement;
  const draft = state.inspect?.proposals.find(({ id }) => id === refine?.id);
  if (!refine || !draft) return null;
  const placeholder = "What should change?";
  return (
    <section data-agent-hidden aria-label="Refinement brief" className="collab-refinement">
      <h3>
        Adjust {draft.summary} · v{refine.version}
      </h3>
      <Textarea
        aria-label="Refinement notes"
        rows={3}
        value={notes}
        placeholder={placeholder}
        onValueChange={(value) => setNotes(value)}
        maxLength={4000}
      />
      <SwitchField
        label="Include export differences"
        checked={includeExport}
        onCheckedChange={(on) => setIncludeExport(on)}
      />
      <div className="row-actions">
        <ActionButton
          yoursOnly
          disabled={busy || (!notes.trim() && !includeExport)}
          onClick={(event) => {
            if (!editor || !session.isTrusted(event.nativeEvent)) return;
            const direction =
              notes.trim() ||
              "Inspect the game export and correct one visible defect while preserving unrelated work.";
            setBusy(true);
            setError("");
            void (async () => {
              if (includeExport) await editor.proposals.inspect(refine.id, refine.version);
              await editor.proposals.refine(
                refine.id,
                refine.version,
                direction,
                includeExport,
                refine.offline,
              );
              if (store.read().refinement === refine) store.set({ refinement: null });
            })()
              .catch((error: unknown) => setError(failure(error)))
              .finally(() => setBusy(false));
          }}
        >
          {refine.offline ? "Save refinement file" : "Request refinement"}
        </ActionButton>
        <ActionButton onClick={() => store.set({ refinement: null })}>
          Cancel refinement
        </ActionButton>
      </div>
      {error && <p role="status">{error}</p>}
    </section>
  );
}

function ProposalExportReview({
  report,
  close,
}: {
  report: Review | undefined;
  close: () => void;
}) {
  const [source, setSource] = useState<"current" | "earlier">("current");
  const [frame, setFrame] = useState<"rest" | "motion">("rest");
  const showing = source === "earlier" ? report?.earlier : report?.current;
  const detail = showing?.detail;
  const atRest = frame === "rest";
  return (
    <section className="collab-proposal-review" aria-label="Proposal export review">
      <header className="shell-drawer-heading">
        <h2>Proposal export review</h2>
        <ActionButton onClick={close}>Close export review</ActionButton>
      </header>
      {!showing || !detail || !report ? (
        <p role="status">Rendering and reloading the game mesh…</p>
      ) : (
        <>
          <div className="row-actions">
            <SegmentedControl<"current" | "earlier">
              aria-label="Reviewed export"
              value={source}
              onValueChange={(value) => {
                if (value) setSource(value);
              }}
            >
              <SegmentedControlIndicator />
              <SegmentedControlItem value="current">This proposal</SegmentedControlItem>
              <SegmentedControlItem value="earlier" disabled={!report.earlier}>
                Earlier export
              </SegmentedControlItem>
            </SegmentedControl>
            <SegmentedControl<"rest" | "motion">
              aria-label="Reviewed pose"
              value={frame}
              onValueChange={(value) => {
                if (value) setFrame(value);
              }}
            >
              <SegmentedControlIndicator />
              <SegmentedControlItem value="rest">At rest</SegmentedControlItem>
              <SegmentedControlItem value="motion" disabled={!detail.clip}>
                In motion
              </SegmentedControlItem>
            </SegmentedControl>
          </div>
          <p>
            {detail.triangles.toLocaleString()} triangles · {detail.restHeightMetres.toFixed(2)} m
            {detail.clip ? ` · ${detail.clip}` : ""}
          </p>
          <p>
            {report.current.detail.matchedPreviousFrame
              ? "Matched earlier camera."
              : "Reframed to fit the proposal."}
          </p>
          <div className="collab-review-images">
            {showing.views
              .filter(({ name }) => name.startsWith("Rest /") === (atRest || !detail.clip))
              .map(({ name, jpeg }) => (
                <img key={name} src={`data:image/jpeg;base64,${jpeg}`} alt={name} />
              ))}
          </div>
          <details>
            <summary>Garment coverage by view</summary>
            {detail.detailCoverage
              ?.filter((view) => (view.frame === "Rest" ? atRest : !atRest))
              .map((view) => (
                <p key={`${view.frame}-${view.view}`}>
                  {view.frame} · {view.view} · {view.exposedSkinPixels} exposed skin pixels inside{" "}
                  {view.interiorClothingPixels} full-detail clothing pixels. Layer changes:{" "}
                  {view.layers
                    ?.map(
                      (layer) => `${layer.fullPiece} to ${layer.gamePiece} (${layer.pixels} px)`,
                    )
                    .join(", ") || "none"}
                  . Enclosed skin in full detail:{" "}
                  {view.fullSkinPatches
                    ?.map((p) => `${p.pixels} px inside ${p.borderingPieces.join(", ")}`)
                    .join(", ") || "none"}
                  . Enclosed skin in game:{" "}
                  {view.gameSkinPatches
                    ?.map((p) => `${p.pixels} px inside ${p.borderingPieces.join(", ")}`)
                    .join(", ") || "none"}
                  .
                </p>
              ))}
            {detail.coverage?.changes.map((change, index) => (
              <p key={index}>
                {change.view} · {change.garment} to bare {change.body} · {change.pixels} pixels.
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
