import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { revealProgressAfter, withControlAction } from "../action-feedback.js";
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

import { Checkbox, CheckboxIndicator } from "@ui-sdk/react/checkbox";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import {
  Menu,
  MenuContent,
  MenuGroupLabel,
  MenuItem,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/react/menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/react/segmented-control";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Toggle } from "@ui-sdk/react/toggle";
import { ToolbarButton } from "@ui-sdk/react/toolbar";

export const minimumBusyTime = 400;

type ReasonProps = {
  reason?: string | undefined;
  reasonTarget?: string | undefined;
};

export function ReasonSlot({ id, children }: { id: string; children?: ReactNode }) {
  return (
    <small id={id} data-workshop-reason hidden={!children}>
      {children}
    </small>
  );
}

export function useDisabledReason(
  disabled: boolean | undefined,
  { reason, reasonTarget }: ReasonProps,
) {
  const id = useId();
  const shown = disabled && Boolean(reason);
  return {
    props: { "data-unavailable": shown ? "" : undefined },
    describe: (...descriptions: (string | false | undefined)[]) =>
      [...descriptions, shown && (reasonTarget ?? id)].filter(Boolean).join(" ") || undefined,
    slot: shown && !reasonTarget ? <ReasonSlot id={id}>{reason}</ReasonSlot> : null,
  };
}

export type ActionButtonProps = ComponentProps<typeof Button> &
  ReasonProps & {
    yoursOnly?: boolean;
    busyLabel?: string;
    onActionError?: ((message: string) => void) | undefined;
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
  reason,
  reasonTarget,
  disabled,
  busyLabel: workingLabel,
  children,
  onClick,
  onActionError,
  "aria-description": description,
  ...props
}: ActionButtonProps) {
  const busyLabel = workingLabel ?? "Applying\u2026";
  const reservesBusy = Boolean(onClick || workingLabel);
  const unavailable = useDisabledReason(disabled, { reason, reasonTarget });
  const [indicator, setIndicator] = useState(false);
  const delay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [result, setResult] = useState<{ done: true } | { error: string }>();
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const errorId = useId();
  useEffect(
    () => () => {
      clearTimeout(delay.current);
      clearTimeout(reset.current);
    },
    [],
  );

  async function showWhile(work: Promise<unknown>) {
    let shownAt: number | undefined;
    delay.current = setTimeout(() => {
      shownAt = performance.now();
      setIndicator(true);
    }, revealProgressAfter);
    try {
      return await work;
    } finally {
      clearTimeout(delay.current);
      if (shownAt !== undefined) {
        const remaining = minimumBusyTime - (performance.now() - shownAt);
        if (remaining > 0) await new Promise((done) => setTimeout(done, remaining));
        setIndicator(false);
      }
    }
  }
  const error = result && "error" in result ? result.error : undefined;
  const label = (content: ReactNode) => (
    <span data-workshop-label>
      {reservesBusy && (
        <span data-workshop-action-icon aria-hidden="true">
          {indicator ? (
            <span data-workshop-spinner />
          ) : result && "done" in result ? (
            <span data-workshop-done>{"\u2713"}</span>
          ) : null}
        </span>
      )}
      <span
        data-workshop-action-copy
        data-workshop-action-reserve={reservesBusy ? busyLabel : undefined}
      >
        <span data-workshop-action-idle data-busy={indicator || undefined}>
          {content}
        </span>
        {indicator && (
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
    <>
      <Button
        {...props}
        {...unavailable.props}
        disabled={disabled ?? false}
        pendingAnnouncement={props.pendingAnnouncement ?? busyLabel}
        aria-describedby={unavailable.describe(props["aria-describedby"], error && errorId)}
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
          return (
            work &&
            showWhile(work).then(
              (value) => {
                if (value === false || value === undefined || value === null) return;
                setResult({ done: true });
                reset.current = setTimeout(() => setResult(undefined), 900);
              },
              (failure: unknown) => {
                const message = failure instanceof Error ? failure.message : String(failure);
                if (onActionError) onActionError(message);
                else setResult({ error: message });
              },
            )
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
        {(state) => label(typeof children === "function" ? children(state) : children)}
      </Button>
      {unavailable.slot}
    </>
  );
}

type TextFieldProps = Omit<ComponentProps<typeof Input>, "children"> &
  ReasonProps & {
    label: string;
    hint?: ReactNode;
    error?: string;
  };

export function TextField({ label, hint, error, reason, reasonTarget, ...props }: TextFieldProps) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <Field {...(error ? { invalid: true } : {})}>
      <FieldLabel>{label}</FieldLabel>
      <Input
        {...props}
        {...unavailable.props}
        aria-describedby={unavailable.describe(props["aria-describedby"])}
      />
      {hint && <FieldDescription>{hint}</FieldDescription>}
      {error && <FieldError match>{error}</FieldError>}
      {unavailable.slot}
    </Field>
  );
}

type ValueSliderProps = SliderOptions<number> &
  ReasonProps &
  Omit<ComponentProps<typeof Slider<number>>, keyof SliderOptions<number> | "children"> & {
    label: string;
  };

export function ValueSlider({ label, reason, reasonTarget, ...props }: ValueSliderProps) {
  const labelId = useId();
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <Slider<number>
      {...props}
      {...unavailable.props}
      aria-labelledby={labelId}
      aria-describedby={unavailable.describe(props["aria-describedby"])}
    >
      <div data-workshop-slider-label>
        <span id={labelId}>{label}</span>
        <SliderValue aria-label={`${label} value`} />
      </div>
      <SliderControl>
        <SliderTrack>
          <SliderIndicator />
          <SliderThumb
            {...unavailable.props}
            aria-labelledby={labelId}
            ref={(thumb) => {
              thumb
                ?.querySelector("input")
                ?.toggleAttribute(
                  "data-unavailable",
                  unavailable.props["data-unavailable"] !== undefined,
                );
            }}
            aria-describedby={unavailable.describe(props["aria-describedby"])}
          />
        </SliderTrack>
      </SliderControl>
      {unavailable.slot}
    </Slider>
  );
}

type SwitchFieldProps = Omit<ComponentProps<typeof Switch>, "children"> &
  ReasonProps & { label: string };

export function SwitchField({ label, reason, reasonTarget, ...props }: SwitchFieldProps) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <>
      <label data-workshop-switch-label>
        <Switch
          {...props}
          {...unavailable.props}
          aria-describedby={unavailable.describe(props["aria-describedby"])}
        >
          <SwitchThumb />
        </Switch>
        {label}
      </label>
      {unavailable.slot}
    </>
  );
}

type ChoiceItemProps<T extends string> = {
  value: T;
  label: string;
  disabled?: boolean;
  reason?: string;
};
export type ChoiceOption<T extends string = string> = T | ChoiceItemProps<T>;

function ChoiceItem<T extends string>({ value, label, disabled, reason }: ChoiceItemProps<T>) {
  const unavailable = useDisabledReason(disabled, { reason });
  return (
    <SelectItem
      value={value}
      disabled={disabled ?? false}
      data-choice={value}
      aria-label={label}
      aria-describedby={unavailable.describe()}
    >
      {label}
      <SelectItemIndicator />
      {unavailable.slot}
    </SelectItem>
  );
}

export function ChoiceField<T extends string>({
  label,
  items,
  value,
  onChange,
  disabled,
  draft,
  placeholder,
  compact,
  yoursOnly,
  id,
  reason,
  reasonTarget,
  defaultOpen,
}: ReasonProps & {
  label: string;
  items: readonly ChoiceOption<T>[];
  value: T | null;
  onChange: (
    value: T,
    details: Parameters<NonNullable<ComponentProps<typeof Select<T>>["onValueChange"]>>[1],
  ) => void;
  disabled?: boolean | undefined;
  draft?: "draft" | undefined;
  placeholder?: string;
  compact?: boolean;
  yoursOnly?: boolean;
  id?: string;
  defaultOpen?: boolean;
}) {
  const unavailable = useDisabledReason(disabled, { reason, reasonTarget });
  const emptyLabel = placeholder ?? (compact ? label : undefined);
  const options = items.map((item) =>
    typeof item === "string" ? { value: item, label: item } : item,
  );
  const content = (
    <>
      <Select<T>
        value={value}
        items={options}
        {...(defaultOpen === undefined ? {} : { defaultOpen })}
        disabled={disabled ?? false}
        onValueChange={(next, details) => {
          if (
            next === null ||
            (yoursOnly && (details.source === "agent" || !details.event?.isTrusted))
          ) {
            details.cancel();
            return;
          }
          onChange(next, details);
        }}
      >
        {!compact && <SelectLabel>{label}</SelectLabel>}
        <SelectTrigger
          {...unavailable.props}
          id={id}
          aria-label={compact ? label : undefined}
          aria-describedby={unavailable.describe()}
          data-state={draft}
          data-workshop-choice-trigger
          {...(yoursOnly ? { "data-agent-hidden": "", "aria-description": "Only you" } : {})}
        >
          <SelectValue {...(emptyLabel ? { placeholder: emptyLabel } : {})} />
          <Chevron />
        </SelectTrigger>
        <SelectContent {...(yoursOnly ? { "data-agent-hidden": "" } : {})}>
          {options.map((item) => (
            <ChoiceItem key={item.value} {...item} />
          ))}
        </SelectContent>
      </Select>
      {unavailable.slot}
    </>
  );
  return compact ? content : <div className="core-choice">{content}</div>;
}

export function SegmentedField<T extends string>({
  label,
  items,
  reason,
  reasonTarget,
  ...props
}: Omit<ComponentProps<typeof SegmentedControl<T>>, "children"> &
  ReasonProps & {
    label: string;
    items: readonly ChoiceOption<T>[];
  }) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <>
      <SegmentedControl<T>
        {...props}
        {...unavailable.props}
        aria-label={label}
        aria-describedby={unavailable.describe(props["aria-describedby"])}
      >
        <SegmentedControlIndicator />
        {items.map((entry) => {
          const item = typeof entry === "string" ? { value: entry, label: entry } : entry;
          return (
            <SegmentedControlItem
              key={item.value}
              value={item.value}
              disabled={item.disabled ?? false}
              {...unavailable.props}
              aria-describedby={unavailable.describe()}
            >
              {item.label}
            </SegmentedControlItem>
          );
        })}
      </SegmentedControl>
      {unavailable.slot}
    </>
  );
}

export function PanelTabs<T extends string>({
  label,
  pages,
  ...props
}: Omit<ComponentProps<typeof Tabs<T>>, "children"> & {
  label: string;
  pages: readonly {
    value: T;
    title: ReactNode;
    content: ReactNode;
    disabled?: boolean;
    reason?: string;
  }[];
}) {
  const id = useId();
  const tabs = pages.map((page, index) => ({
    ...page,
    reasonId: page.disabled && page.reason ? `${id}-${index}` : undefined,
  }));
  return (
    <Tabs<T> {...props} data-workshop-panel-tabs>
      <TabsList aria-label={label}>
        {tabs.map(({ value, title, disabled, reasonId }) => (
          <TabsTab
            key={value}
            value={value}
            disabled={disabled ?? false}
            data-unavailable={reasonId ? "" : undefined}
            aria-describedby={reasonId}
          >
            {title}
          </TabsTab>
        ))}
      </TabsList>
      {pages.map(({ value, content }) => (
        <TabsPanel key={value} value={value}>
          {content}
        </TabsPanel>
      ))}
      {tabs.map(({ value, reason, reasonId }) =>
        reasonId ? (
          <ReasonSlot key={value} id={reasonId}>
            {reason}
          </ReasonSlot>
        ) : null,
      )}
    </Tabs>
  );
}

export function Chevron() {
  return <span data-workshop-chevron aria-hidden="true" />;
}

export function MenuButton({
  label,
  text,
  children,
  hiddenFromAgent,
  id,
  className,
  hint,
  inToolbar,
  disabled,
  reason,
  reasonTarget,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
}: ReasonProps & {
  label: string;
  text?: ReactNode;
  children: ReactNode;
  hiddenFromAgent?: boolean;
  id?: string;
  className?: string;
  hint?: string;
  inToolbar?: boolean;
  disabled?: boolean;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = controlledOpen ?? internalOpen;
  function setOpen(next: boolean) {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  }
  const unavailable = useDisabledReason(disabled, { reason, reasonTarget });
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          {...(inToolbar ? { render: <ToolbarButton /> } : {})}
          {...unavailable.props}
          data-workshop-menu-trigger
          disabled={disabled ?? false}
          aria-describedby={unavailable.describe()}
          aria-label={label}
          title={hint ?? label}
          id={id}
          className={className ?? "shell-menu-trigger"}
          {...(hiddenFromAgent ? { "data-agent-hidden": "" } : {})}
        >
          {text ?? label}
          <Chevron />
        </PopoverTrigger>
        <PopoverContent
          className="shell-menu shell-control-menu"
          aria-label={label}
          onClick={(event) => {
            if (!(event.target instanceof Element) || event.defaultPrevented) return;
            const item = event.target.closest(
              '[data-slot="button"][data-tier], [data-workshop-menu-item]',
            );
            if (
              item?.closest('[data-slot="popover-content"]') === event.currentTarget &&
              !item.matches(':disabled, [aria-disabled="true"]')
            )
              setOpen(false);
          }}
          {...(hiddenFromAgent ? { "data-agent-hidden": "" } : {})}
        >
          <PopoverTitle data-workshop-sr-only>{label}</PopoverTitle>
          {children}
        </PopoverContent>
      </Popover>
      {unavailable.slot}
    </>
  );
}

type SplitChoice = { value: string; label: string };
type SplitVariant = SplitChoice & { disabled?: boolean; onSelect: () => void };
type SplitChoiceGroup = {
  label: string;
  value: string;
  draft?: boolean;
  items: readonly SplitChoice[];
  onChange: NonNullable<ComponentProps<typeof MenuRadioGroup>["onValueChange"]>;
};
export type SplitButtonOptions = {
  label: string;
  reason?: string;
  defaultOpen?: boolean;
} & (
  | { variants: readonly SplitVariant[]; groups?: never }
  | { variants?: never; groups: readonly SplitChoiceGroup[] }
);

export function SplitButton({
  action,
  label,
  reason,
  defaultOpen,
  variants,
  groups,
}: { action: ActionButtonProps } & SplitButtonOptions) {
  const sharedReasonId = useId();
  const actionReason = action.disabled ? action.reason : undefined;
  const actionReasonId = action.reasonTarget ?? sharedReasonId;
  const triggerReason = reason ?? actionReason;
  const disabled = Boolean(
    action.disabled ||
    (variants?.every((item) => item.disabled) ?? groups?.every(({ items }) => !items.length)),
  );
  const unavailable = useDisabledReason(disabled, {
    reason: triggerReason,
    reasonTarget: triggerReason === actionReason ? actionReasonId : undefined,
  });
  return (
    <>
      <div data-workshop-split-button>
        <ActionButton {...action} reasonTarget={actionReasonId} />
        <Menu
          {...(defaultOpen === undefined ? {} : { defaultOpen })}
          onAction={(value) => variants?.find((item) => item.value === value)?.onSelect()}
        >
          <MenuTrigger
            {...unavailable.props}
            data-workshop-menu-trigger
            aria-label={label}
            aria-describedby={unavailable.describe()}
            title={label}
            disabled={disabled}
          >
            <Chevron />
          </MenuTrigger>
          <MenuContent {...(groups ? { "data-workshop-split-options": "" } : {})}>
            {variants?.map(({ value, label, disabled }) => (
              <MenuItem key={value} value={value} disabled={disabled ?? false}>
                {label}
              </MenuItem>
            ))}
            {groups?.map((group, index) => (
              <SplitRadioOptions key={group.label} group={group} separated={index > 0} />
            ))}
          </MenuContent>
        </Menu>
      </div>
      {actionReason && !action.reasonTarget && (
        <ReasonSlot id={actionReasonId}>{actionReason}</ReasonSlot>
      )}
      {unavailable.slot}
    </>
  );
}

function SplitRadioOptions({ group, separated }: { group: SplitChoiceGroup; separated: boolean }) {
  return (
    <>
      {separated && <MenuSeparator />}
      <MenuRadioGroup
        name={group.label}
        aria-label={group.label}
        value={group.value}
        onValueChange={group.onChange}
      >
        <MenuGroupLabel>
          {group.label}
          {group.draft && <span data-workshop-split-draft>Draft</span>}
        </MenuGroupLabel>
        {group.items.map(({ value, label }) => (
          <MenuRadioItem
            key={value}
            value={value}
            closeOnSelect
            data-state={group.draft && value === group.value ? "draft" : undefined}
          >
            <MenuItemIndicator />
            {label}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </>
  );
}

export function CheckboxField({
  label,
  reason,
  reasonTarget,
  ...props
}: Omit<ComponentProps<typeof Checkbox>, "children"> & ReasonProps & { label: string }) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <>
      <label data-workshop-checkbox-label>
        <Checkbox
          {...props}
          {...unavailable.props}
          aria-describedby={unavailable.describe(props["aria-describedby"])}
        >
          <CheckboxIndicator />
        </Checkbox>
        {label}
      </label>
      {unavailable.slot}
    </>
  );
}

type ToggleProps = ComponentProps<typeof Toggle> & ReasonProps;

export function ToggleButton({ reason, reasonTarget, children, ...props }: ToggleProps) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <>
      <Toggle
        {...props}
        {...unavailable.props}
        data-workshop-toggle
        data-size="hud"
        aria-describedby={unavailable.describe(props["aria-describedby"])}
      >
        {(state) => (
          <>
            <span data-workshop-toggle-glyph aria-hidden="true" />
            {typeof children === "function" ? children(state) : children}
          </>
        )}
      </Toggle>
      {unavailable.slot}
    </>
  );
}

export function Chip({ reason, reasonTarget, ...props }: ToggleProps) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <>
      <Toggle
        {...props}
        {...unavailable.props}
        data-workshop-chip
        aria-describedby={unavailable.describe(props["aria-describedby"])}
      />
      {unavailable.slot}
    </>
  );
}

export function Disclosure({
  label,
  summary,
  children,
  reason,
  reasonTarget,
  ...props
}: ComponentProps<typeof Collapsible> &
  ReasonProps & {
    label: string;
    summary: string;
  }) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  const summaryId = useId();
  return (
    <Collapsible {...props} data-workshop-disclosure aria-describedby={unavailable.describe()}>
      <CollapsibleTrigger
        {...unavailable.props}
        aria-label={label}
        aria-describedby={unavailable.describe(summaryId)}
      >
        <Chevron />
        <strong>{label}</strong>
        <span id={summaryId}>{summary}</span>
      </CollapsibleTrigger>
      {unavailable.slot}
      <CollapsiblePanel>{children}</CollapsiblePanel>
    </Collapsible>
  );
}

export function StaticTag({ children }: { children: ReactNode }) {
  return <span data-workshop-static-tag>{children}</span>;
}
