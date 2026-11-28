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
} from "@ui-sdk/react/slider";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";

type ActionButtonProps = ComponentProps<typeof Button> & {
  tier?: 1 | 2 | 3;
  tone?: "primary" | "danger";
  size?: "compact" | "hud";
};

export function ActionButton({ tier = 2, tone, size, ...props }: ActionButtonProps) {
  return <Button {...props} data-tier={tier} data-tone={tone} data-size={size} />;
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

type ValueSliderProps = Omit<
  ComponentProps<typeof Slider>,
  "children" | "value" | "defaultValue"
> & {
  label: string;
  value?: number;
  defaultValue?: number;
};

export function ValueSlider({ label, ...props }: ValueSliderProps) {
  const labelId = useId();
  return (
    <Slider {...props} aria-labelledby={labelId}>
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
