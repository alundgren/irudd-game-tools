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
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { NumberInput, NumberInputControl, NumberInputGroup } from "@ui-sdk/react/number-input";
export function NumberField({
  label,
  draft,
  ...props
}: Omit<ComponentProps<typeof NumberInput>, "children"> & {
  label: string;
  draft?: "draft" | undefined;
}) {
  return (
    <Field data-state={draft}>
      <FieldLabel>{label}</FieldLabel>
      <NumberInput {...props}>
        <NumberInputGroup>
          <NumberInputControl aria-label={label} />
        </NumberInputGroup>
      </NumberInput>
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
      <Popover>
        <PopoverTrigger
          aria-label={`Choose ${label.toLowerCase()}`}
          className="core-colour-trigger"
        >
          <ColorPickerSwatch />
          <span>{value}</span>
        </PopoverTrigger>
        <PopoverContent className="shell-menu core-colour-popover">
          <PopoverTitle>{label}</PopoverTitle>
          <ColorPickerArea aria-label="Saturation and brightness">
            <ColorPickerAreaThumb />
          </ColorPickerArea>
          <ColorPickerSlider channel="hue" aria-label="Hue">
            <ColorPickerSliderThumb />
          </ColorPickerSlider>
          <ColorPickerInput aria-label={`${label} hex`} />
        </PopoverContent>
      </Popover>
    </ColorPicker>
  );
}

export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
