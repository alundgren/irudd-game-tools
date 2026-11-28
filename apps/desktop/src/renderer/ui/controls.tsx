import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { withControlAction } from "../action-feedback.js";
import { Button } from "@ui-sdk/react/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
  SliderValue,
  type SliderOptions,
} from "@ui-sdk/react/slider";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";

export type ActionButtonProps = ComponentProps<typeof Button> & {
  yoursOnly?: boolean;
  busyLabel?: string;
} & (
    | { tier: 1; tone?: "primary" | "danger"; size?: "compact" }
    | { tier?: 2; tone?: "danger"; size?: "hud" }
    | { tier: 3; tone?: "danger"; size?: never }
  );

export function ActionButton({
  tier = 2,
  tone,
  size,
  yoursOnly,
  busyLabel: workingLabel,
  children,
  onClick,
  "aria-description": description,
  ...props
}: ActionButtonProps) {
  const busyLabel = workingLabel ?? "Applying\u2026";
  const iconSlot = !!workingLabel || (tier === 1 && children != null);
  const [result, setResult] = useState<{ done: true } | { error: string }>();
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const errorId = useId();
  useEffect(() => () => clearTimeout(reset.current), []);
  const error = result && "error" in result ? result.error : undefined;
  const label = (content: ReactNode, pending: boolean) => (
    <span data-workshop-label>
      {yoursOnly && <span data-workshop-lock aria-hidden="true" />}
      {(iconSlot || pending || (result && "done" in result)) && (
        <span data-workshop-action-icon aria-hidden="true">
          {pending ? (
            <span data-workshop-spinner />
          ) : result && "done" in result ? (
            <span data-workshop-done>{"\u2713"}</span>
          ) : null}
        </span>
      )}
      <span
        data-workshop-action-copy
        data-workshop-action-reserve={iconSlot ? busyLabel : undefined}
      >
        <span data-workshop-action-idle data-busy={pending || undefined}>
          {content}
        </span>
        {pending && (
          <span data-workshop-action-busy aria-hidden="true">
            {busyLabel}
          </span>
        )}
      </span>
      {error && (
        <span id={errorId} data-workshop-action-error role="alert">
          {error}
        </span>
      )}
    </span>
  );
  return (
    <Button
      {...props}
      pendingAnnouncement={props.pendingAnnouncement ?? busyLabel}
      aria-describedby={
        [props["aria-describedby"], error && errorId].filter(Boolean).join(" ") || undefined
      }
      onClick={(event, details) => {
        if (!onClick) return;
        if (details.source === "agent") return onClick(event, details);
        clearTimeout(reset.current);
        setResult(undefined);
        let work: Promise<unknown> | undefined;
        try {
          const value = withControlAction(
            event.nativeEvent,
            (pending) => {
              work = pending;
            },
            () => onClick(event, details),
          );
          if (
            !work &&
            value &&
            typeof value === "object" &&
            "then" in value &&
            typeof value.then === "function"
          )
            work = Promise.resolve(value);
        } catch (failure) {
          work = Promise.reject(failure);
        }
        return work?.then(
          (value) => {
            if (value === false || value === undefined || value === null) return;
            setResult({ done: true });
            reset.current = setTimeout(() => setResult(undefined), 900);
          },
          (failure: unknown) => {
            setResult({ error: failure instanceof Error ? failure.message : String(failure) });
          },
        );
      }}
      {...(yoursOnly ? { "data-agent-hidden": "" } : {})}
      aria-description={
        yoursOnly ? [description, "Only you"].filter(Boolean).join(". ") : description
      }
      data-tier={tier}
      data-tone={tone}
      data-size={size}
    >
      {(state) => label(typeof children === "function" ? children(state) : children, state.pending)}
    </Button>
  );
}

type TextFieldProps = Omit<ComponentProps<typeof Input>, "children"> & {
  label: string;
  hint?: ReactNode;
  error?: string;
};

export function TextField({ label, hint, error, ...props }: TextFieldProps) {
  return (
    <Field {...(error ? { invalid: true } : {})}>
      <FieldLabel>{label}</FieldLabel>
      <Input {...props} />
      {hint && <FieldDescription>{hint}</FieldDescription>}
      {error && <FieldError match>{error}</FieldError>}
    </Field>
  );
}

type ValueSliderProps = SliderOptions<number> &
  Omit<ComponentProps<typeof Slider<number>>, keyof SliderOptions<number> | "children"> & {
    label: string;
  };

export function ValueSlider({ label, ...props }: ValueSliderProps) {
  const labelId = useId();
  return (
    <Slider<number> {...props} aria-labelledby={labelId}>
      <div data-workshop-slider-label>
        <span id={labelId}>{label}</span>
        <SliderValue aria-label={`${label} value`} />
      </div>
      <SliderControl>
        <SliderTrack>
          <SliderIndicator />
          <SliderThumb aria-labelledby={labelId} />
        </SliderTrack>
      </SliderControl>
    </Slider>
  );
}

type SwitchFieldProps = Omit<ComponentProps<typeof Switch>, "children"> & { label: string };

export function SwitchField({ label, ...props }: SwitchFieldProps) {
  return (
    <label data-workshop-switch-label>
      <Switch {...props}>
        <SwitchThumb />
      </Switch>
      {label}
    </label>
  );
}
