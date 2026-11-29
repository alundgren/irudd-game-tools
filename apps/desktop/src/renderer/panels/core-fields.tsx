import type { ComponentProps } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import {
  ColorPicker,
  ColorPickerArea,
  ColorPickerAreaThumb,
  ColorPickerInput,
  ColorPickerSlider,
  ColorPickerSliderThumb,
  ColorPickerSwatch,
} from "@ui-sdk/react/color-picker";
import { MenuButton, useDisabledReason, type DisabledProps } from "../ui/controls.js";
import { NumberInput, NumberInputControl, NumberInputGroup } from "@ui-sdk/react/number-input";
export function NumberField({
  label,
  draft,
  disabled,
  reason,
  reasonTarget,
  ...props
}: Omit<ComponentProps<typeof NumberInput>, "children" | "disabled"> &
  DisabledProps & {
    label: string;
    draft?: "draft" | undefined;
  }) {
  const unavailable = useDisabledReason(disabled, { reason, reasonTarget });
  return (
    <Field data-state={draft}>
      <FieldLabel>{label}</FieldLabel>
      <NumberInput {...props} disabled={disabled ?? false}>
        <NumberInputGroup>
          <NumberInputControl
            {...unavailable.props}
            aria-label={label}
            aria-describedby={unavailable.describe(props["aria-describedby"])}
          />
        </NumberInputGroup>
      </NumberInput>
      {unavailable.slot}
    </Field>
  );
}

export function ColorField({
  label,
  value,
  draft,
  onChange,
}: {
  label: string;
  value: string;
  draft?: "draft" | undefined;
  onChange: NonNullable<ComponentProps<typeof ColorPicker>["onValueChange"]>;
}) {
  return (
    <ColorPicker
      aria-label={label}
      value={value}
      onValueChange={onChange}
      className="core-colour"
      data-state={draft}
    >
      <span>{label}</span>
      <MenuButton
        label={`Choose ${label.toLowerCase()}`}
        className="core-colour-trigger"
        contentClassName="shell-menu core-colour-popover"
        popupTitle={label}
        text={
          <>
            <ColorPickerSwatch />
            <span>{value}</span>
          </>
        }
      >
        <ColorPickerArea aria-label="Saturation and brightness">
          <ColorPickerAreaThumb />
        </ColorPickerArea>
        <ColorPickerSlider channel="hue" aria-label="Hue">
          <ColorPickerSliderThumb />
        </ColorPickerSlider>
        <ColorPickerInput aria-label={`${label} hex`} />
      </MenuButton>
    </ColorPicker>
  );
}

export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
