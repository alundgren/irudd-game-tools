import type { ReactNode } from "react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { ActionButton, SwitchField, TextField } from "../ui/controls.js";
import { ChoiceField, NumberField, randomSeed, type Choice } from "./core-fields.js";

export const seed = randomSeed;
export type Edit = (
  summary: string,
  make: () => readonly object[] | Promise<readonly object[]>,
  select?: () => string | null,
  event?: Event,
) => void;

type Value = string | number | boolean;
export type FormValues = Map<string, Value>;

export function makeFields(
  values: FormValues,
  refresh: () => void,
  invoke: (event: Event, run: () => void) => void,
  path: string,
) {
  const rows: ReactNode[] = [];
  const save = (name: string, value: Value) => {
    values.set(path + name, value);
  };
  function choose<T extends string>(
    name: string,
    options: readonly Choice<T>[],
    initial: T,
    changed?: (next: T) => void,
  ) {
    const read = () => {
      const value = values.get(path + name);
      return (
        options
          .map((item) => (typeof item === "string" ? item : item.value))
          .find((item) => item === value) ?? initial
      );
    };
    rows.push(
      <ChoiceField
        key={name}
        label={name}
        items={options}
        value={read()}
        onChange={(value) => {
          save(name, value);
          changed?.(value);
          refresh();
        }}
      />,
    );
    return read;
  }
  function numeric(name: string, initial: number, min: number, max: number, step = 0.01) {
    const read = () => {
      const value = values.get(path + name);
      return typeof value === "number" ? value : initial;
    };
    rows.push(
      <NumberField
        key={name}
        label={name}
        value={read()}
        min={min}
        max={max}
        step={step}
        onValueChange={(value) => {
          if (value === null) return;
          save(name, value);
          refresh();
        }}
      />,
    );
    return read;
  }
  function text(name: string, initial: string, maxLength = 120) {
    const read = () => {
      const value = values.get(path + name);
      return typeof value === "string" ? value : initial;
    };
    rows.push(
      <TextField
        key={name}
        label={name}
        value={read()}
        maxLength={maxLength}
        onValueChange={(value) => {
          save(name, value);
          refresh();
        }}
      />,
    );
    return read;
  }
  function color(name: string, initial: string) {
    const read = text(name, initial, 7);
    return () => {
      const value = read();
      if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${name} needs a six-digit hex colour.`);
      return value;
    };
  }
  function check(name: string, initial: boolean) {
    const read = () => {
      const value = values.get(path + name);
      return typeof value === "boolean" ? value : initial;
    };
    rows.push(
      <SwitchField
        key={name}
        label={name}
        aria-label={name}
        checked={read()}
        onCheckedChange={(checked) => {
          save(name, checked);
          refresh();
        }}
      />,
    );
    return read;
  }
  function action(name: string, run: () => void, enabled = true, person = false) {
    rows.push(
      <ActionButton
        key={name}
        disabled={!enabled}
        yoursOnly={person}
        {...(/^(Remove|Clear)/.test(name) ? { tone: "danger" as const } : {})}
        onClick={(event) => invoke(event.nativeEvent, run)}
      >
        {name}
      </ActionButton>,
    );
  }
  return { rows, choose, numeric, text, color, check, action };
}

export type Fields = ReturnType<typeof makeFields>;

export function CoreSection({
  title,
  children,
  defaultOpen,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <Collapsible defaultOpen={defaultOpen ?? false} className="core-section">
      <CollapsibleTrigger>{title}</CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="core-fields">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
