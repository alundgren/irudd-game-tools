import type { ReactNode } from "react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { EditButton, type EditPreview } from "../edit-button.js";
import type { CharacterDocument } from "@irudd/document";
import type { PreparedEdit } from "../action-feedback.js";
import {
  ActionButton,
  SwitchField,
  TextField,
  ValueSlider,
  ChoiceField,
  disabledWith,
  type ChoiceOption,
} from "../ui/controls.js";
import { NumberField, randomSeed } from "./core-fields.js";
import { ColorField } from "./core-fields.js";
import type { ActionSource, WindowSession } from "../window-session.js";

export const seed = randomSeed;
export type Edit = (
  summary: string,
  make: () => readonly object[] | Promise<readonly object[]>,
  select?: () => string | null,
  event?: Event,
) => void;

type Value = string | number | boolean;
export type FormValues = Map<string, Value>;
const draftValues = new WeakMap<FormValues, FormValues>();

export function makeFields(
  values: FormValues,
  refresh: () => void,
  invoke: (event: Event, run: () => void, prepared?: PreparedEdit) => void,
  path: string,
  session: WindowSession,
  creature = false,
  editPreview?: {
    prepare: (run: () => void) => PreparedEdit | undefined;
    editor: EditPreview | null;
    character: CharacterDocument | undefined;
    version: number;
  },
) {
  const rows: ReactNode[] = [];
  const dirty = new Set<string>();
  const track = (name: string, initial: Value, normalize = (value: Value) => value) => {
    const value = readValue(name);
    if (value !== undefined && normalize(value) !== normalize(initial)) dirty.add(name);
  };
  const readValue = (name: string) =>
    draftValues.get(values)?.get(path + name) ?? values.get(path + name);
  const draft = (name: string) =>
    draftValues.get(values)?.has(path + name) ? ("draft" as const) : undefined;
  const save = (name: string, value: Value, source: ActionSource) => {
    if (source.source !== "agent") {
      values.set(path + name, value);
      return;
    }
    if (!session.isAgentExecuting()) return;
    let overlay = draftValues.get(values);
    if (!overlay) {
      overlay = new Map();
      draftValues.set(values, overlay);
      session.resetFieldAfterAct(() => {
        draftValues.delete(values);
        refresh();
      });
    }
    overlay.set(path + name, value);
  };
  function choose<T extends string>(
    name: string,
    options: readonly ChoiceOption<T>[],
    initial: T,
    changed?: (next: T, source: ActionSource) => void,
  ) {
    track(name, initial);
    const display = creature
      ? options.map((option) =>
          typeof option === "string"
            ? { value: option, label: option.charAt(0).toUpperCase() + option.slice(1) }
            : option,
        )
      : options;
    const read = () => {
      const value = readValue(name);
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
        items={display}
        value={read()}
        draft={draft(name)}
        onChange={(value, source) => {
          save(name, value, source);
          changed?.(value, source);
          refresh();
        }}
      />,
    );
    return read;
  }
  function numeric(
    name: string,
    initial: number,
    min: number,
    max: number,
    step = 0.01,
    description?: string,
    gesture?: {
      key?: string;
      preview: (value: number) => void;
      commit: (value: number, event: Event) => void;
    },
  ) {
    if (!gesture || draft(name)) track(name, initial);
    const read = () => {
      const value = readValue(name);
      return typeof value === "number" ? value : initial;
    };
    const change = (value: number | null, source: ActionSource) => {
      if (value === null) return;
      save(name, value, source);
      if (source.source !== "agent" && source.event && session.isTrusted(source.event))
        gesture?.preview(value);
      refresh();
    };
    const unit =
      /tilt|arch|gape angle|turn|sweep|splay|rise|lift|sway|elbow bend|arm drop|arm reach|droop|reach forward|fan angle|marking angle/i.test(
        name,
      ) && name !== "Ride height"
        ? "°"
        : /^(length|body length|thickness|ride height|neck length|tail length|limb length|wing length|wing chord|fin chord|growth height)$/i.test(
              name,
            )
          ? " m"
          : "";
    rows.push(
      creature ? (
        <ValueSlider
          key={gesture?.key ?? name}
          label={name}
          data-state={draft(name)}
          title={description}
          value={read()}
          min={min}
          max={max}
          step={step}
          format={(value) => value.toFixed(step >= 1 && !unit ? 0 : 2) + unit}
          onValueChange={change}
          onValueCommit={(value, source) => {
            if (
              gesture &&
              source.source !== "agent" &&
              source.event &&
              session.isTrusted(source.event)
            )
              gesture.commit(value, source.event);
          }}
        />
      ) : (
        <NumberField
          key={name}
          label={name}
          draft={draft(name)}
          value={read()}
          min={min}
          max={max}
          step={step}
          onValueChange={change}
        />
      ),
    );
    return read;
  }
  function text(name: string, initial: string, maxLength = 120) {
    track(name, initial);
    const read = () => {
      const value = readValue(name);
      return typeof value === "string" ? value : initial;
    };
    rows.push(
      <TextField
        key={name}
        label={name}
        data-state={draft(name)}
        value={read()}
        maxLength={maxLength}
        onValueChange={(value, source) => {
          save(name, value, source);
          refresh();
        }}
      />,
    );
    return read;
  }
  function color(name: string, initial: string) {
    track(name, initial, (value) =>
      typeof value === "string" ? value.trim().toLowerCase() : value,
    );
    const read = () => {
      const value = readValue(name);
      return typeof value === "string" ? value : initial;
    };
    rows.push(
      <ColorField
        key={name}
        label={name}
        value={read()}
        draft={draft(name)}
        onChange={(value, source) => {
          save(name, value, source);
          refresh();
        }}
      />,
    );
    return () => {
      const value = read().trim().toLowerCase();
      if (!/^#[0-9a-f]{6}$/i.test(value)) throw new Error(`${name} needs a six-digit hex colour.`);
      return value;
    };
  }
  function check(name: string, initial: boolean) {
    track(name, initial);
    const read = () => {
      const value = readValue(name);
      return typeof value === "boolean" ? value : initial;
    };
    rows.push(
      <SwitchField
        key={name}
        label={name}
        data-state={draft(name)}
        aria-label={name}
        checked={read()}
        onCheckedChange={(checked, source) => {
          save(name, checked, source);
          refresh();
        }}
      />,
    );
    return read;
  }
  type Availability =
    | { enabled?: undefined; reason?: never }
    | { enabled: boolean; reason: string };

  function action(
    name: string,
    run: () => void,
    { enabled, reason, person = false }: Availability & { person?: boolean } = {},
  ) {
    rows.push(
      <ActionButton
        key={name}
        {...disabledWith(enabled === false ? reason : undefined)}
        yoursOnly={person}
        {...(/^(Remove|Clear)/.test(name) ? { tone: "danger" as const } : {})}
        onClick={(event) => invoke(event.nativeEvent, run)}
      >
        {name}
      </ActionButton>,
    );
  }
  function commit(
    name: string,
    run: () => void,
    { enabled, reason, related = [] }: Availability & { related?: Fields[] } = {},
  ) {
    const modified = dirty.size > 0 || related.some((fields) => fields.modified());
    rows.push(
      <EditButton
        key={name}
        {...disabledWith(
          enabled === false ? reason : modified ? undefined : "Change an edit value first.",
        )}
        editor={editPreview?.editor}
        character={editPreview?.character}
        previewVersion={editPreview?.version}
        prepare={editPreview && (() => editPreview.prepare(run))}
        run={(event, prepared) => invoke(event, run, prepared)}
      >
        {name}
      </EditButton>,
    );
  }
  return {
    rows,
    choose,
    numeric,
    text,
    color,
    check,
    action,
    commit,
    modified: () => dirty.size > 0,
  };
}

export type Fields = ReturnType<typeof makeFields>;

export function CoreSection({
  title,
  children,
  defaultOpen,
  open,
  onOpenChange,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Collapsible
      {...(open === undefined ? { defaultOpen: defaultOpen ?? false } : { open })}
      onOpenChange={(value) => onOpenChange?.(value)}
      className="core-section"
      data-inspector-subsection={title}
    >
      <CollapsibleTrigger>{title}</CollapsibleTrigger>
      <CollapsiblePanel>
        <div className="core-fields">{children}</div>
      </CollapsiblePanel>
    </Collapsible>
  );
}
