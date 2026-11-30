import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { Textarea } from "@ui-sdk/react/textarea";
import type { Proposal } from "@irudd/document";
import type { GameInspection } from "@irudd/character/proposal-export";
import { useWorkshopWindow } from "../workshop-context.js";
import { ActionButton, SwitchField, MenuButton, SegmentedField } from "../ui/controls.js";
import { DraftBar } from "../ui/feedback.js";
import { failure } from "./context.js";

import { activeDraft, latestDraft, personPreviewOpen } from "../window-state.js";

type Review = { current: GameInspection; earlier?: GameInspection };

export function DraftControls() {
  const { state } = useWorkshopWindow();
  const draft = activeDraft(state);
  return <PendingDraft draft={draft} />;
}

function PendingDraft({ draft }: { draft?: Proposal | undefined }) {
  const { editor, session, store, state } = useWorkshopWindow();
  const [review, setReview] = useState<Review>();
  const [preview, setPreview] = useState<{
    version: number;
    details: Awaited<ReturnType<NonNullable<typeof editor>["proposals"]["previewDetails"]>>;
  }>();
  const file = useRef<HTMLInputElement>(null);
  const version =
    state.draftGhost && draft && state.draftGhost.proposalId === draft.id
      ? state.draftGhost.version
      : (draft?.version ?? 0);
  const earlier = !!draft && version < draft.version;
  const details =
    preview?.version === version && preview.details.proposal.id === draft?.id
      ? preview.details
      : undefined;
  const actions = editor?.proposals;
  const acceptError = state.draftAcceptErrors.find(
    ({ proposalId, version }) => proposalId === draft?.id && version === draft.version,
  );
  const waiting = state.inspect?.proposals.find(({ id }) => id === state.waitingDraft?.proposalId);
  const pending = latestDraft(state);
  const yours = personPreviewOpen(state);
  const reviewingOlder =
    earlier || !!state.waitingDraft || draft?.id !== state.draftGhost?.proposalId;
  const awaitingLatest =
    !!state.waitingDraft &&
    (!pending ||
      pending.id !== state.waitingDraft.proposalId ||
      pending.version < state.waitingDraft.version);
  const waitReason = awaitingLatest ? "Wait for the agent's latest draft." : undefined;
  const latest = useRef(pending);
  const [replacement, setReplacement] = useState("");
  useEffect(() => {
    const prior = latest.current;
    latest.current = pending;
    if (prior?.id !== pending?.id) {
      setReplacement("");
      return;
    }
    if (!pending || !prior || pending.author.kind !== "agent" || pending.version <= prior.version)
      return;
    setReplacement(
      `${pending.author.name ?? pending.author.id} revised its draft (v${prior.version} → v${pending.version})`,
    );
  }, [pending]);
  useEffect(() => {
    if (!replacement || waiting) return;
    const timer = setTimeout(() => setReplacement(""), 5200);
    return () => clearTimeout(timer);
  }, [replacement, waiting]);
  const decisionAvailable = (proposal: Proposal) => {
    const current = store.read();
    return (
      !current.waitingDraft &&
      current.draftGhost?.proposalId === proposal.id &&
      current.draftGhost.version === proposal.version &&
      activeDraft(current)?.version === proposal.version
    );
  };
  useEffect(() => {
    let active = true;
    if (draft)
      void actions
        ?.previewDetails(draft.id, version)
        .then((next) => {
          if (active) setPreview({ version, details: next });
        })
        .catch(() => {});
    return () => {
      active = false;
    };
  }, [actions, draft, version, state.inspect?.revision, state.artVersion]);

  function run(event: Event, work: () => void | Promise<unknown>) {
    return session.runEdit(work, { event }, false).catch((error: unknown) => {
      if (session.isTrusted(event)) actions?.showError(error);
    });
  }

  function adjust(draft: Proposal, offline: boolean) {
    store.set({ chatOpen: true, refinement: { id: draft.id, version: draft.version, offline } });
  }

  async function compare(draft: Proposal, event: Event) {
    const owner = session.actionActor(event);
    if (!owner) return;
    if (owner.kind === "agent" && personPreviewOpen(store.read()))
      throw new Error("The person is already previewing a draft.");
    const images = await editor?.compareDraft(draft.id, version, owner);
    if (!images) return;
    if (store.read().documentId === state.documentId && store.read().project === state.project)
      store.set({ draftComparison: images, draftComparisonOwner: owner });
  }

  async function inspect(draft: Proposal, event: Event) {
    const owner = session.actionActor(event);
    if (!owner) return;
    if (owner.kind === "agent" && personPreviewOpen(store.read()))
      throw new Error("The person is already previewing a draft.");
    setReview(undefined);
    store.set({ proposalReviewOwner: owner });
    try {
      setReview(await actions?.inspect(draft.id, version));
    } catch (error) {
      store.set({ proposalReviewOwner: null });
      throw error;
    }
  }

  return (
    draft && (
      <div id="pending-draft" className="collab-draft" data-proposal-id={draft.id}>
        {state.proposalReviewOwner && (
          <ProposalExportReview
            report={review}
            close={() => store.set({ proposalReviewOwner: null })}
          />
        )}
        <DraftBar
          title={
            yours
              ? `Your preview · version ${version} of ${draft.version}`
              : version > 1
                ? `Draft · version ${version}`
                : "Draft"
          }
          personPreview={yours}
          author={draft.author.name ?? draft.author.id}
          summary={
            <>
              {details?.proposal.summary ?? (earlier ? "" : draft.summary)}
              {replacement && !waiting && (
                <div key={replacement} role="status" className="collab-draft-waiting">
                  {replacement}
                </div>
              )}
            </>
          }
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
          acceptReason={
            waitReason ?? (reviewingOlder ? "Show the latest draft to accept it." : undefined)
          }
          acceptError={acceptError?.message}
          onAccept={(event) => {
            if (!session.isTrusted(event.nativeEvent) || !decisionAvailable(draft)) return;
            return actions?.accept(draft.id, draft.version, event.nativeEvent);
          }}
          onAcceptError={(message) => {
            const current = store.read();
            if (current.project !== state.project || current.documentId !== state.documentId)
              return;
            store.set({
              draftAcceptErrors: [
                ...current.draftAcceptErrors.filter(
                  ({ proposalId, version }) => proposalId !== draft.id || version !== draft.version,
                ),
                { proposalId: draft.id, version: draft.version, message },
              ],
            });
          }}
          actionInsteadOfAdjust={
            waiting && (
              <ActionButton
                yoursOnly
                onClick={(event) => {
                  if (!session.isTrusted(event.nativeEvent)) return;
                  if (state.comparingCurrent) {
                    editor?.peekDraft("keyboard", false);
                    store.set({ comparingCurrent: false });
                  }
                  store.closePersonDraftPreview();
                }}
              >
                Show {waiting.author.name ?? waiting.author.id}’s draft
              </ActionButton>
            )
          }
          onAdjust={(event) => {
            void run(event.nativeEvent, () => adjust(draft, false));
          }}
          onDiscard={(event) => {
            if (session.isTrusted(event.nativeEvent) && decisionAvailable(draft))
              void actions?.discard(draft.id, draft.version, event.nativeEvent);
          }}
          discardReason={
            waitReason ?? (reviewingOlder ? "Show the latest draft to discard it." : undefined)
          }
          discardYoursOnly
          compareHint={
            waiting ? (
              <span role="status" className="collab-draft-waiting">
                {state.comparingCurrent
                  ? `Release B to see ${waiting.author.name ?? waiting.author.id}’s new version`
                  : `${waiting.author.name ?? waiting.author.id}’s draft is waiting`}
                {" · Accept and Discard apply to the latest draft"}
              </span>
            ) : state.comparingCurrent ? (
              <span role="status">Showing current</span>
            ) : reviewingOlder ? (
              <span>Previewing v{version} · Accept and Discard apply to the latest draft</span>
            ) : (
              <span>
                <kbd>B</kbd> compare
              </span>
            )
          }
          menu={
            <MenuButton label="Draft options" text="⋯">
              <ActionButton
                tier={3}
                yoursOnly
                onClick={(event) => {
                  if (!session.isTrusted(event.nativeEvent)) return;
                  if (state.draftPreviewOwner?.kind === "human") store.closePersonDraftPreview();
                  else void run(event.nativeEvent, () => editor?.showDraftGhost(draft.id, version));
                }}
              >
                {state.draftPreviewOwner?.kind === "human" ? "Close preview" : "Preview draft"}
              </ActionButton>
              <ActionButton
                tier={3}
                onClick={(event) =>
                  void run(event.nativeEvent, () => compare(draft, event.nativeEvent))
                }
              >
                Compare side by side
              </ActionButton>
              <ActionButton
                tier={3}
                onClick={(event) =>
                  void run(event.nativeEvent, () => inspect(draft, event.nativeEvent))
                }
              >
                Inspect game export
              </ActionButton>
              {draft.version > 1 && <strong>Earlier proposals</strong>}
              {version > Math.max(1, draft.version - 8) && (
                <ActionButton
                  tier={3}
                  onClick={(event) =>
                    void run(event.nativeEvent, () =>
                      editor?.showDraftGhost(
                        draft.id,
                        version - 1,
                        undefined,
                        session.actionActor(event.nativeEvent),
                      ),
                    )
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
                        editor?.showDraftGhost(
                          draft.id,
                          draft.version,
                          undefined,
                          session.actionActor(event.nativeEvent),
                        ),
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
                onClick={(event) => {
                  if (session.isTrusted(event.nativeEvent) && actions) {
                    void actions
                      .keepDraft(draft.id, version, event.nativeEvent)
                      .catch(actions.showError);
                  } else {
                    store.set({ status: "Choose Keep as alternate to save this draft." });
                  }
                }}
              >
                Keep as alternate
              </ActionButton>
              <ActionButton
                tier={3}
                yoursOnly
                onClick={(event) => {
                  if (session.isTrusted(event.nativeEvent)) adjust(draft, true);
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
            </MenuButton>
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
      </div>
    )
  );
}

export function DraftComparison() {
  const { state, store } = useWorkshopWindow();
  const comparison = state.draftComparison;
  const close = () => store.set({ draftComparison: null, draftComparisonOwner: null });
  return (
    <Dialog
      open={!!state.draftComparison}
      modal={state.draftComparisonOwner?.kind !== "agent"}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      {state.draftComparisonOwner?.kind !== "agent" && (
        <DialogBackdrop className="shell-backdrop" />
      )}
      <DialogContent className="shell-comparison">
        <DialogTitle>Compare draft</DialogTitle>
        {comparison && (
          <div>
            <figure>
              <ComparisonPicture bytes={comparison[0]} label="Current character" />
              <figcaption>Current</figcaption>
            </figure>
            <figure>
              <ComparisonPicture bytes={comparison[1]} label="Draft character" />
              <figcaption>Draft</figcaption>
            </figure>
          </div>
        )}
        <ActionButton onClick={close}>Close comparison</ActionButton>
      </DialogContent>
    </Dialog>
  );
}

function ComparisonPicture({ bytes, label }: { bytes: Uint8Array; label: string }) {
  const show = useCallback(
    (image: HTMLImageElement | null) => {
      if (!image) return;
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "image/png" }));
      image.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [bytes],
  );
  return <img ref={show} alt={label} />;
}

export function RefinementComposer() {
  const { state } = useWorkshopWindow();
  const refinement = state.refinement;
  return refinement ? <RefinementForm key={state.documentId} /> : null;
}

function RefinementForm() {
  const { state, store, session, editor } = useWorkshopWindow();
  const [notes, setNotes] = useState("");
  const [includeExport, setIncludeExport] = useState(false);
  const refine = state.refinement;
  const draft = state.inspect?.proposals.find(({ id }) => id === refine?.id);
  if (!refine) return null;
  const busy = !!state.refinementJob?.pending;
  const latest = activeDraft(state);
  const replaced = latest?.id !== refine.id || latest?.version !== refine.version;
  const placeholder = "What should change?";
  return (
    <section data-agent-hidden aria-label="Refinement brief" className="collab-refinement">
      <h3>{draft && !replaced ? `Adjust ${draft.summary}` : "Adjust draft"}</h3>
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
          disabled={replaced || (!notes.trim() && !includeExport)}
          reason={
            replaced
              ? "Open the latest draft first."
              : "Enter adjustment notes or include the export review."
          }
          busyLabel="Preparing refinement…"
          onClick={async (event) => {
            if (!editor || !session.isTrusted(event.nativeEvent) || busy) return;
            const direction =
              notes.trim() ||
              "Inspect the game export and correct one visible defect while preserving unrelated work.";
            store.set({ refinementJob: { pending: true } });
            await (async () => {
              if (includeExport) await editor.proposals.inspect(refine.id, refine.version);
              await editor.proposals.refine(
                refine.id,
                refine.version,
                direction,
                includeExport,
                refine.offline,
              );
              if (store.read().refinement === refine)
                store.set({ refinement: null, artworkOpen: true });
            })().then(
              () => {
                if (
                  store.read().project === state.project &&
                  store.read().documentId === state.documentId
                )
                  store.set({ refinementJob: null });
              },
              (error: unknown) => {
                if (
                  store.read().project === state.project &&
                  store.read().documentId === state.documentId
                )
                  store.set({
                    refinementJob: { pending: false, error: failure(error) },
                    status: failure(error),
                  });
              },
            );
          }}
        >
          {refine.offline ? "Save refinement file" : "Request refinement"}
        </ActionButton>
        <ActionButton onClick={() => store.set({ refinement: null })}>
          Cancel refinement
        </ActionButton>
      </div>
      {replaced && <p>The draft changed. Your notes are still here.</p>}
      {replaced && latest && (
        <ActionButton
          onClick={() =>
            store.set({
              refinement: { id: latest.id, version: latest.version, offline: refine.offline },
            })
          }
        >
          Use latest draft
        </ActionButton>
      )}
      {state.refinementJob?.error && <p role="status">{state.refinementJob.error}</p>}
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
            <SegmentedField<"current" | "earlier">
              label="Reviewed export"
              value={source}
              items={[
                { value: "current", label: "This proposal" },
                {
                  value: "earlier",
                  label: "Earlier export",
                  disabled: !report.earlier,
                  reason: "Open a proposal with an earlier export.",
                },
              ]}
              onValueChange={(value) => {
                if (value) setSource(value);
              }}
            />
            <SegmentedField<"rest" | "motion">
              label="Reviewed pose"
              value={frame}
              items={[
                { value: "rest", label: "At rest" },
                {
                  value: "motion",
                  label: "In motion",
                  disabled: !detail.clip,
                  reason: "Review an export with a motion clip.",
                },
              ]}
              onValueChange={(value) => {
                if (value) setFrame(value);
              }}
            />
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
