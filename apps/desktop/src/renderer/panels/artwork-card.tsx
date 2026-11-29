import { useEffect, useRef, useState } from "react";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import type { ArtRequestView, ArtSubmissionView } from "@irudd/workshop/wire";
import { artKindsShown, extensionOf, undelivered } from "../art-files.js";
import { downloadArtworkJson, type ArtworkController } from "../art.js";
import { ActionButton, TextField, ChoiceField } from "../ui/controls.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { failure } from "./context.js";

export function ArtCard({
  request,
  controller,
  onAgain,
}: {
  request: ArtRequestView;
  controller: ArtworkController;
  onAgain: (event: Event) => void;
}) {
  const { state, editor, session } = useWorkshopWindow();
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<File>();
  const input = useRef<HTMLInputElement>(null);
  const picking = useRef(false);
  const picture = request.brief.kind === "turnaround" || request.brief.kind === "depth";
  const head =
    state.documentId === request.brief.documentId
      ? (state.inspect?.revision ?? request.head)
      : request.head;
  const stale = head > request.brief.revision;

  useEffect(() => {
    const picker = input.current;
    const cancel = () => {
      picking.current = false;
    };
    picker?.addEventListener("cancel", cancel);
    return () => picker?.removeEventListener("cancel", cancel);
  }, []);

  function perform(work: () => Promise<unknown>) {
    setNote("");
    return session.perform("Updating artwork request\u2026", work).catch((error: unknown) => {
      setNote(failure(error));
      return false;
    });
  }

  const label = request.brief.refinement
    ? "Refinement"
    : (artKindsShown.find(({ kind }) => kind === request.brief.kind)?.label ?? request.brief.kind);
  return (
    <article className={`art-request art-${request.state}`} data-art-id={request.artId}>
      <strong>
        {label}
        {request.brief.intent === "build" ? " · build" : ""} · {request.agent}
      </strong>
      <span className="muted">
        {request.state} · revision {request.brief.revision}
        {stale && " · character has changed"}
        {!request.apply.available && " · replies recorded only"}
      </span>
      <p>{request.brief.direction}</p>
      <details className="muted">
        <summary>Brief details</summary>
        <p>
          {[
            request.artId,
            request.messageId,
            request.brief.documentId,
            request.brief.refinement?.proposal,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {request.attachments.map(({ digest, role }) => (
          <p key={role + digest}>{digest}</p>
        ))}
      </details>
      {request.closed && <p>{request.closed.detail}</p>}
      {!!request.attachments.length && (
        <div className="art-figures">
          {request.attachments.map((item) => (
            <ArtImage
              key={`${item.role}:${item.digest}`}
              controller={controller}
              artId={request.artId}
              file={item}
              name={`${item.label ?? item.role.charAt(0).toUpperCase() + item.role.slice(1)} · ${item.width}×${item.height}`}
            />
          ))}
        </div>
      )}
      {!!request.submissions.length && (
        <ol className="art-replies">
          {request.submissions.map((item) => (
            <Reply key={item.submissionId} {...{ item, controller }} artId={request.artId} />
          ))}
        </ol>
      )}
      {!request.submissions.length && request.state === "open" && (
        <p>
          {request.pairingId === "file:offline"
            ? "Save this brief and import the completed artwork here."
            : undelivered(request)
              ? "Brief saved. Send it to the conversation when the agent is ready."
              : "Waiting for the agent’s reply."}
        </p>
      )}
      <div className="row-actions">
        <ActionButton
          tier={3}
          yoursOnly
          onClick={(event) => {
            return session.isTrusted(event.nativeEvent)
              ? perform(() => controller.saveBrief(request))
              : undefined;
          }}
        >
          Save brief
        </ActionButton>
        {undelivered(request) && (
          <ActionButton
            tier={3}
            yoursOnly
            onClick={(event) => {
              return session.isTrusted(event.nativeEvent)
                ? perform(() => controller.resend(request))
                : undefined;
            }}
          >
            Send to conversation
          </ActionButton>
        )}
        {request.state !== "cancelled" && (
          <>
            <ActionButton
              tier={3}
              yoursOnly
              onClick={(event) => {
                if (!session.isTrusted(event.nativeEvent) || !input.current) return;
                picking.current = true;
                input.current.click();
              }}
            >
              Import file…
            </ActionButton>
            <ActionButton
              tier={3}
              tone="danger"
              yoursOnly
              onClick={(event) => {
                return session.isTrusted(event.nativeEvent)
                  ? perform(() => controller.cancel(request))
                  : undefined;
              }}
            >
              Cancel request
            </ActionButton>
          </>
        )}
        {stale &&
          state.documentId === request.brief.documentId &&
          request.state !== "cancelled" && (
            <ActionButton tier={3} onClick={(event) => onAgain(event.nativeEvent)}>
              Prepare updated brief
            </ActionButton>
          )}
      </div>
      <input
        ref={input}
        type="file"
        accept={picture ? "image/png,image/jpeg,image/webp" : "application/json,.json"}
        hidden
        data-agent-hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file && picking.current) setPicked(file);
          picking.current = false;
        }}
      />
      {picked && (
        <ImportArtwork
          file={picked}
          request={request}
          close={() => setPicked(undefined)}
          submit={async (attribution, map, coverage) => {
            await controller.importFile(request, picked, attribution, map, coverage);
            setPicked(undefined);
            editor?.say(`Imported ${picked.name}.`);
          }}
        />
      )}
      {note && <p role="status">{note}</p>}
    </article>
  );
}

function Reply({
  item,
  controller,
  artId,
}: {
  item: ArtSubmissionView;
  controller: ArtworkController;
  artId: string;
}) {
  const { editor, session } = useWorkshopWindow();
  const proposal = item.proposal;
  const map =
    item.reply.kind === "trace" || item.reply.kind === "turnaround"
      ? item.reply.traceMap
      : undefined;
  return (
    <li className={`art-reply art-${item.state}`}>
      <strong>{item.reply.summary}</strong>
      <span className="muted">
        {item.via === "agent" ? "" : "Imported by "}
        {item.by.name ?? item.by.id} · {item.state}
        {item.duplicateOf && " · same artwork as an earlier reply"}
        {proposal &&
          ` · ${proposal.status}${proposal.acceptedRevision ? ` in revision ${proposal.acceptedRevision}` : ""}`}
        {item.source.stale &&
          ` · drafted on revision ${item.source.baseRevision}; the head was ${item.source.headAtSubmit}`}
      </span>
      <details className="muted">
        <summary>Reply details</summary>
        <p>
          {[item.submissionId, item.translator, item.duplicateOf, proposal?.id]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {item.files.map(({ digest }) => (
          <p key={digest}>{digest}</p>
        ))}
      </details>
      {item.diagnostics.map((diagnostic, index) => (
        <p key={index} className="muted">
          {diagnostic.message}
        </p>
      ))}
      {!!item.files.length && (
        <div className="art-figures">
          {item.files.map((file) => (
            <ArtImage
              key={file.digest}
              controller={controller}
              artId={artId}
              file={file}
              name={`Reply ${item.seq} · ${file.width}×${file.height}`}
            />
          ))}
        </div>
      )}
      {map && (
        <ActionButton
          tier={3}
          yoursOnly
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent))
              downloadArtworkJson(item.submissionId + "-trace-map.json", map);
          }}
        >
          Save trace map
        </ActionButton>
      )}
      {proposal?.status === "draft" && (
        <ActionButton
          tier={3}
          onClick={(event) =>
            void session.runEdit(
              () =>
                editor?.showDraftGhost(
                  proposal.id,
                  proposal.version,
                  undefined,
                  session.actionActor(event.nativeEvent),
                ),
              { event: event.nativeEvent },
              false,
            )
          }
        >
          Preview {item.reply.summary}
        </ActionButton>
      )}
    </li>
  );
}

function ArtImage({
  controller,
  artId,
  file,
  name,
}: {
  controller: ArtworkController;
  artId: string;
  file: { digest: string; mediaType: string };
  name: string;
}) {
  const [picture, setPicture] = useState("");
  const [error, setError] = useState("");
  const { session } = useWorkshopWindow();
  useEffect(() => {
    let active = true;
    let url = "";
    void controller
      .readPicture(artId, file.digest)
      .then(({ bytes, mediaType }) => {
        if (!active) return;
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mediaType }));
        setPicture(url);
      })
      .catch((error: unknown) => {
        if (active) setError(failure(error));
      });
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [artId, controller, file.digest]);
  return (
    <figure className="art-figure">
      {picture && <img className="art-thumb" src={picture} alt={name} />}
      <figcaption>
        {name}
        {error ? ` · ${error}` : ""}
      </figcaption>
      {picture && (
        <a
          data-agent-hidden
          href={picture}
          download={`${name}.${extensionOf(file.mediaType)}`}
          onClick={(event) => {
            if (!session.isTrusted(event.nativeEvent)) event.preventDefault();
          }}
        >
          Save
        </a>
      )}
    </figure>
  );
}

type Credit = { source?: string; author?: string; license?: string; credit?: string };

function ImportArtwork({
  file,
  request,
  close,
  submit,
}: {
  file: File;
  request: ArtRequestView;
  close: () => void;
  submit: (credit: Credit, map?: File, coverage?: "open" | "closed") => Promise<void>;
}) {
  const [credit, setCredit] = useState<Credit>({});
  const [map, setMap] = useState<File>();
  const mapInput = useRef<HTMLInputElement>(null);
  const [coverage, setCoverage] = useState<"closed" | "open">("closed");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { session } = useWorkshopWindow();
  const fields = [
    ["author", "Artist or studio", 200],
    ["source", "Source", 500],
    ["license", "License", 120],
    ["credit", "Credit", 300],
  ] as const;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogBackdrop className="shell-backdrop" data-agent-hidden />
      <DialogContent className="shell-confirm collab-fields" data-agent-hidden>
        <DialogTitle>Import {file.name}</DialogTitle>
        {fields.map(([key, label, maxLength]) => (
          <TextField
            key={key}
            label={label}
            maxLength={maxLength}
            value={credit[key] ?? ""}
            onValueChange={(value) => setCredit({ ...credit, [key]: value })}
          />
        ))}
        {request.brief.paintAction && (
          <div className="row-actions">
            <ActionButton
              yoursOnly
              onClick={(event) => {
                if (session.isTrusted(event.nativeEvent)) mapInput.current?.click();
              }}
            >
              Choose trace map
            </ActionButton>
            {map && <span>{map.name}</span>}
            <input
              ref={mapInput}
              type="file"
              aria-label="Trace map (optional)"
              accept=".json"
              hidden
              data-agent-hidden
              onChange={(event) => {
                if (session.isTrusted(event.nativeEvent)) setMap(event.currentTarget.files?.[0]);
              }}
            />
          </div>
        )}
        {request.brief.paintAction === "wear" && (
          <ChoiceField
            compact
            label="Garment coverage"
            value={coverage}
            onChange={setCoverage}
            items={[
              { value: "closed", label: "Continuous shell" },
              { value: "open", label: "Open garment" },
            ]}
          />
        )}
        <div className="row-actions">
          <ActionButton
            yoursOnly
            busyLabel="Importing artwork…"
            onClick={async (event) => {
              if (!session.isTrusted(event.nativeEvent) || busy) return;
              setBusy(true);
              const used = Object.fromEntries(
                Object.entries(credit).flatMap(([key, value]) =>
                  value?.trim() ? [[key, value.trim()]] : [],
                ),
              );
              await submit(used, map, request.brief.paintAction === "wear" ? coverage : undefined)
                .catch((error: unknown) => setError(failure(error)))
                .finally(() => setBusy(false));
            }}
          >
            Import artwork
          </ActionButton>
          <ActionButton
            onClick={close}
            disabled={busy}
            reason="Wait for the artwork import to finish."
          >
            Cancel
          </ActionButton>
        </div>
        {error && <p role="status">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
