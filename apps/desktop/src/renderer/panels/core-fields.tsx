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
import {
  Select,
  SelectContent,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";

export type Choice<T extends string = string> = T | { value: T; label: string; disabled?: boolean };

export function ChoiceField<T extends string>({
  label,
  items,
  value,
  onChange,
  disabled,
  draft,
  placeholder,
}: {
  label: string;
  items: readonly Choice<T>[];
  value: T;
  onChange: (
    value: T,
    details: Parameters<NonNullable<ComponentProps<typeof Select<T>>["onValueChange"]>>[1],
  ) => void;
  disabled?: boolean | undefined;
  draft?: "draft" | undefined;
  placeholder?: string;
}) {
  return (
    <div className="core-choice">
      <Select<T>
        value={value}
        disabled={disabled ?? false}
        items={[...items]}
        onValueChange={(next, details) => {
          if (next !== null) onChange(next, details);
          else details.cancel();
        }}
      >
        <SelectLabel>{label}</SelectLabel>
        <SelectTrigger data-state={draft}>
          <SelectValue {...(placeholder ? { placeholder } : {})} />
        </SelectTrigger>
        <SelectContent />
      </Select>
    </div>
  );
}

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
