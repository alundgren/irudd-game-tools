import { useId, type ComponentProps, type ReactNode } from "react";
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

export type ActionButtonProps = ComponentProps<typeof Button> & { yoursOnly?: boolean } & (
    | { tier: 1; tone?: "primary" | "danger"; size?: "compact" }
    | { tier?: 2; tone?: "danger"; size?: "hud" }
    | { tier: 3; tone?: "danger"; size?: never }
  );

export function ActionButton({
  tier = 2,
  tone,
  size,
  yoursOnly,
  children,
  "aria-description": description,
  ...props
}: ActionButtonProps) {
  const label = (content: ReactNode) => (
    <span data-workshop-label>
      {yoursOnly && <span data-workshop-lock aria-hidden="true" />}
      {content}
    </span>
  );
  return (
    <Button
      {...props}
      {...(yoursOnly ? { "data-agent-hidden": "" } : {})}
      aria-description={
        yoursOnly ? [description, "Only you"].filter(Boolean).join(". ") : description
      }
      data-tier={tier}
      data-tone={tone}
      data-size={size}
    >
      {typeof children === "function" ? (state) => label(children(state)) : label(children)}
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
