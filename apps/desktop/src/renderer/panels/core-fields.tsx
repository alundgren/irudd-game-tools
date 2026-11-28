import type { ComponentProps } from "react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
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
}: {
  label: string;
  items: readonly Choice<T>[];
  value: T;
  onChange: (
    value: T,
    details: Parameters<NonNullable<ComponentProps<typeof Select<T>>["onValueChange"]>>[1],
  ) => void;
  disabled?: boolean | undefined;
}) {
  return (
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
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent />
    </Select>
  );
}

export function NumberField({
  label,
  ...props
}: Omit<ComponentProps<typeof NumberInput>, "children"> & { label: string }) {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <NumberInput {...props}>
        <NumberInputGroup>
          <NumberInputControl aria-label={label} />
        </NumberInputGroup>
      </NumberInput>
    </Field>
  );
}

export const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
