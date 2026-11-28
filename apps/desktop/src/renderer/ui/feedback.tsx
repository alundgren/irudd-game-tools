import { useId, type ComponentProps, type ReactNode } from "react";
import { Button } from "@ui-sdk/react/button";
import {
  Toast,
  ToastAction,
  ToastClose,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  type ToastRegionProps,
} from "@ui-sdk/react/toast";

type DraftBarProps = {
  title: string;
  author: string;
  summary: ReactNode;
  actions: ReactNode;
  conflict?: ReactNode;
  reveal?: boolean;
};

export function DraftBar({ title, author, summary, actions, conflict, reveal }: DraftBarProps) {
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
          {title} <span data-author="agent">{author}</span>
        </h2>
        <div>{summary}</div>
        {conflict && <div data-workshop-conflict>{conflict}</div>}
      </div>
      <div data-workshop-draft-actions>{actions}</div>
    </section>
  );
}

export type PresenceState = "ready" | "looking" | "pointing" | "drafting" | "waiting" | "offline";

type PresenceChipProps = { name: string } & (
  | { author: "person"; state?: never; pulse?: never }
  | { author: "agent"; state: PresenceState; pulse?: boolean }
);

export function PresenceChip({ name, author, state, pulse }: PresenceChipProps) {
  return (
    <span
      data-workshop-presence
      data-author={author}
      data-state={state}
      data-pulse={pulse && state !== "offline" ? "" : undefined}
    >
      <span data-workshop-avatar aria-hidden="true" />
      <strong>{name}</strong>
      {state && (
        <span data-workshop-presence-state>{state === "waiting" ? "waiting for you" : state}</span>
      )}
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
      {() => (
        <Toast>
          <div data-workshop-toast-copy>
            <ToastTitle />
            <ToastDescription />
          </div>
          <ToastAction />
          <ToastClose aria-label="Dismiss notification" />
        </Toast>
      )}
    </ToastRegion>
  );
}
