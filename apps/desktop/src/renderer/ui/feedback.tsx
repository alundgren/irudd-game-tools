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
import {
  ActionButton,
  useDisabledReason,
  type ActionButtonProps,
  type DisabledProps,
} from "./controls.js";
import type { WindowState } from "../window-state.js";

type MessageTone = "update" | "info" | "warning" | "error";

const messageIcons: Record<MessageTone, string> = {
  update: "↓",
  info: "i",
  warning: "!",
  error: "\u00d7",
};

export function MessageBar({
  tone = "info",
  title,
  message,
  action,
  children,
}: {
  tone?: MessageTone;
  title: string;
  message: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div data-workshop-message-bar data-tone={tone}>
      <span data-workshop-message-icon aria-hidden="true">
        {messageIcons[tone]}
      </span>
      <div data-workshop-message-copy role={tone === "error" ? "alert" : "status"}>
        <strong>{title}</strong>
        <div>{message}</div>
        {children}
      </div>
      {action && <div data-workshop-message-action>{action}</div>}
    </div>
  );
}

export function WorkshopBanner({
  banner,
  dismiss,
}: {
  banner: WindowState["banner"];
  dismiss: () => void;
}) {
  return (
    <div className="banner" data-workshop-banner={banner?.kind ?? ""} hidden={!banner}>
      {banner && (
        <MessageBar
          tone={banner.kind}
          title={banner.kind === "error" ? "Workshop error" : "Workshop notice"}
          message={banner.message}
          action={
            <ActionButton data-agent-hidden onClick={dismiss}>
              Dismiss
            </ActionButton>
          }
        >
          {banner.details.length > 0 && (
            <ul className="problems">
              {banner.details.map((detail, index) => (
                <li key={index}>{detail}</li>
              ))}
            </ul>
          )}
        </MessageBar>
      )}
    </div>
  );
}

export function SelectionMark() {
  return (
    <svg data-workshop-selection-mark viewBox="0 0 16 16" aria-hidden="true">
      <path d="M6 2H2v4m8-4h4v4m0 4v4h-4m-4 0H2v-4" />
    </svg>
  );
}

export function SelectionIdentity({
  name,
  kind,
  count,
}: {
  name: string;
  kind: string;
  count: number;
}) {
  return (
    <span data-workshop-selection-identity>
      <SelectionMark />
      <strong>{name}</strong> <span aria-hidden="true">·</span> <span>{kind}</span>{" "}
      <span data-workshop-selection-count>{count} selected</span>
    </span>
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
  acceptError?: string | undefined;
  onAccept: NonNullable<ActionButtonProps["onClick"]>;
  onAcceptError?: (message: string) => void;
  onAdjust: NonNullable<ActionButtonProps["onClick"]>;
  onDiscard?: NonNullable<ActionButtonProps["onClick"]>;
  discardYoursOnly?: boolean;
  discardAgentHidden?: boolean;
  discardDisabled?: boolean;
  compareHint?: ReactNode;
  menu?: ReactNode;
  conflict?: ReactNode;
};

export function DraftBar({
  title,
  author,
  personPreview,
  actionInsteadOfAdjust,
  summary,
  acceptDisabled,
  acceptError,
  onAccept,
  onAcceptError,
  onAdjust,
  onDiscard,
  discardYoursOnly,
  discardAgentHidden,
  discardDisabled,
  compareHint,
  menu,
  conflict,
}: DraftBarProps) {
  const titleId = useId();
  const acceptErrorId = useId();
  return (
    <section aria-labelledby={titleId} data-workshop-draft-bar data-state="draft">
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
        {acceptError && (
          <div id={acceptErrorId} data-workshop-draft-accept-error>
            <MessageBar tone="error" title="Draft acceptance" message={acceptError} />
          </div>
        )}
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
          reason={
            acceptError ?? "Resolve the draft conflict or wait for the current edit to finish."
          }
          aria-describedby={acceptError ? acceptErrorId : undefined}
          onClick={onAccept}
          onActionError={onAcceptError}
        >
          Accept draft
        </ActionButton>
        {actionInsteadOfAdjust || <ActionButton onClick={onAdjust}>Adjust draft</ActionButton>}
        {onDiscard && (
          <ActionButton
            tier={3}
            tone="danger"
            disabled={discardDisabled ?? false}
            reason="Wait for the draft edit to finish."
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

type PinProps = Omit<ComponentProps<typeof Button>, "children" | "aria-label" | "disabled"> &
  DisabledProps & {
    number: number;
    label: string;
  };

export function Pin({ number, label, reason, reasonTarget, ...props }: PinProps) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  const pin = (
    <Button
      {...props}
      disabled={props.disabled ?? false}
      title={props.title ?? `Pin ${number}: ${label}`}
      {...unavailable.props}
      aria-label={`Pin ${number}: ${label}`}
      aria-describedby={unavailable.describe(props["aria-describedby"])}
      data-workshop-pin
      data-author="agent"
    >
      <span aria-hidden="true">{number}</span>
    </Button>
  );
  if (!unavailable.slot) return pin;
  return (
    <span data-workshop-pin-with-reason>
      {pin}
      {unavailable.slot}
    </span>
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
        title={`Dismiss ${named ? label : "notification"}`}
        aria-label={rich ? undefined : `Dismiss ${named ? label : "notification"}`}
        aria-labelledby={rich ? `${dismissId} ${titleId}` : undefined}
        {...(toast.cancel?.onCancel ? { action: toast.cancel.onCancel } : {})}
      >
        <span aria-hidden="true">{"\u00d7"}</span>
      </ToastClose>
    </Toast>
  );
}
