import { useId, type ComponentProps, type ReactNode } from "react";
import { Button } from "@ui-sdk/react/button";
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  type ToastData,
  type ToastRegionProps,
} from "@ui-sdk/react/toast";
import { ActionButton, type ActionButtonProps } from "./controls.js";
import type { WindowState } from "../window-state.js";

export function WorkshopBanner({
  banner,
  dismiss,
}: {
  banner: WindowState["banner"];
  dismiss: () => void;
}) {
  return (
    <div
      className={`banner${banner?.kind === "error" ? " error" : ""}`}
      data-workshop-banner={banner?.kind ?? ""}
      hidden={!banner}
    >
      {banner && (
        <>
          <div role={banner.kind === "error" ? "alert" : "status"}>
            {banner.message}
            {banner.details.length > 0 && (
              <ul className="problems">
                {banner.details.map((detail, index) => (
                  <li key={index}>{detail}</li>
                ))}
              </ul>
            )}
          </div>
          <ActionButton data-agent-hidden onClick={dismiss}>
            Dismiss
          </ActionButton>
        </>
      )}
    </div>
  );
}

export function WorkshopStatus({
  status,
  revisionStatus,
}: Pick<WindowState, "status" | "revisionStatus">) {
  return (
    <>
      <span id="status" role="status">
        {status}
      </span>
      <span data-workshop-revision aria-label="Character revision" hidden>
        {revisionStatus}
      </span>
    </>
  );
}

export type DraftBarProps = {
  title: string;
  personPreview?: boolean;
  actionInsteadOfAdjust?: ReactNode;
  author: string;
  summary: ReactNode;
  acceptDisabled?: boolean;
  onAccept: NonNullable<ActionButtonProps["onClick"]>;
  onAdjust: NonNullable<ActionButtonProps["onClick"]>;
  onDiscard?: NonNullable<ActionButtonProps["onClick"]>;
  discardYoursOnly?: boolean;
  discardAgentHidden?: boolean;
  discardDisabled?: boolean;
  compareHint?: ReactNode;
  menu?: ReactNode;
  conflict?: ReactNode;
  reveal?: boolean;
};

export function DraftBar({
  title,
  author,
  personPreview,
  actionInsteadOfAdjust,
  summary,
  acceptDisabled,
  onAccept,
  onAdjust,
  onDiscard,
  discardYoursOnly,
  discardAgentHidden,
  discardDisabled,
  compareHint,
  menu,
  conflict,
  reveal,
}: DraftBarProps) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      data-workshop-draft-bar
      data-state="draft"
      data-workshop-motion={reveal ? "ink" : undefined}
    >
      <div data-workshop-draft-copy>
        <h2 id={titleId}>
          {title}{" "}
          {personPreview ? (
            <span data-author="person" aria-hidden="true" className="collab-person-marker">
              ●
            </span>
          ) : (
            <span data-author="agent">
              <span data-workshop-diamond aria-hidden="true" /> from {author}
            </span>
          )}
        </h2>
        <div>{summary}</div>
        {conflict && <div data-workshop-conflict>{conflict}</div>}
        {compareHint && <small className="collab-compare-hint">{compareHint}</small>}
      </div>
      <div data-workshop-draft-actions>
        <ActionButton
          tier={1}
          tone="primary"
          busyLabel={"Applying draft\u2026"}
          size="compact"
          yoursOnly
          disabled={acceptDisabled ?? false}
          onClick={onAccept}
        >
          Accept draft
        </ActionButton>
        {actionInsteadOfAdjust || <ActionButton onClick={onAdjust}>Adjust draft</ActionButton>}
        {onDiscard && (
          <ActionButton
            tier={3}
            tone="danger"
            disabled={discardDisabled ?? false}
            yoursOnly={discardYoursOnly ?? false}
            {...(discardAgentHidden ? { "data-agent-hidden": "" } : {})}
            onClick={onDiscard}
          >
            Discard draft
          </ActionButton>
        )}
        {menu}
      </div>
    </section>
  );
}

export type PresenceState = "ready" | "looking" | "pointing" | "drafting" | "waiting" | "offline";

type PresenceChipProps = { name: string } & (
  | { author: "person"; state?: never }
  | { author: "agent"; state: PresenceState }
);

export function PresenceChip({ name, author, state }: PresenceChipProps) {
  const working = state === "looking" || state === "pointing" || state === "drafting";
  return (
    <span data-workshop-presence data-author={author} data-state={state}>
      <span data-workshop-avatar aria-hidden="true">
        <span>{Array.from(name.trim())[0]?.toLocaleUpperCase()}</span>
      </span>
      <strong>{name}</strong>
      {state && (
        <span data-workshop-presence-state>{state === "waiting" ? "waiting for you" : state}</span>
      )}
      {working && <span data-workshop-pulse aria-hidden="true" />}
    </span>
  );
}

type PinProps = Omit<ComponentProps<typeof Button>, "children" | "aria-label"> & {
  number: number;
  label: string;
  reveal?: boolean;
};

export function Pin({ number, label, reveal, ...props }: PinProps) {
  return (
    <Button
      {...props}
      aria-label={`Pin ${number}: ${label}`}
      data-workshop-pin
      data-author="agent"
      data-workshop-motion={reveal ? "ink" : undefined}
    >
      <span aria-hidden="true">{number}</span>
    </Button>
  );
}

export function WorkshopToasts(props: Omit<ToastRegionProps, "children">) {
  return (
    <ToastRegion {...props} data-workshop-toasts>
      {(toast) => <WorkshopToast toast={toast} />}
    </ToastRegion>
  );
}

const toastIcons = {
  default: "i",
  info: "i",
  success: "✓",
  warning: "!",
  error: "×",
  loading: "…",
};

function WorkshopToast({ toast }: { toast: ToastData<ReactNode> }) {
  const titleId = useId();
  const dismissId = useId();
  const { title, data, description } = toast;
  const person =
    typeof data === "object" && data !== null && "author" in data && data.author === "person";
  const label = title ?? description;
  const named = typeof label === "string" || typeof label === "number";
  const rich = !named && Boolean(label);
  return (
    <Toast data-author={person ? "person" : undefined}>
      <span data-workshop-toast-stamp aria-hidden="true">
        {toastIcons[toast.type]}
      </span>
      <div data-workshop-toast-copy>
        {rich && (
          <span id={dismissId} data-workshop-sr-only>
            Dismiss
          </span>
        )}
        <ToastTitle>{rich && title != null ? <span id={titleId}>{title}</span> : title}</ToastTitle>
        <ToastDescription>
          {rich && title == null ? <span id={titleId}>{description}</span> : description}
        </ToastDescription>
      </div>
      <ToastAction />
      <ToastClose
        aria-label={rich ? undefined : `Dismiss ${named ? label : "notification"}`}
        aria-labelledby={rich ? `${dismissId} ${titleId}` : undefined}
        {...(toast.cancel?.onCancel ? { action: toast.cancel.onCancel } : {})}
      >
        <span aria-hidden="true">{"\u00d7"}</span>
      </ToastClose>
    </Toast>
  );
}
