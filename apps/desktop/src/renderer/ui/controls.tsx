import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { scheduleProgress, withControlAction } from "../action-feedback.js";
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
import { Toggle, ToggleGroup } from "@ui-sdk/react/toggle";
import { ToolbarButton } from "@ui-sdk/react/toolbar";

export const minimumBusyTime = 400;

type ReasonProps = {
  reason?: string | undefined;
  reasonTarget?: string | undefined;
};

export type DisabledProps = (
  | { disabled?: false | undefined; reason?: string | undefined }
  | { disabled: boolean; reason: string }
) &
  Pick<ReasonProps, "reasonTarget">;

export function disabledWith(reason: string | undefined): DisabledProps {
  if (reason !== undefined && !reason.trim()) throw new Error("A disabled reason cannot be empty.");
  return reason === undefined ? {} : { disabled: true, reason };
}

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
  if (disabled && !reason?.trim()) throw new Error("A disabled control needs a reason.");
  const shown = disabled === true;
  return {
    props: { "data-unavailable": shown ? "" : undefined, ...(shown ? { title: reason } : {}) },
    describe: (...descriptions: (string | false | undefined)[]) =>
      [...descriptions, shown && (reasonTarget ?? id)].filter(Boolean).join(" ") || undefined,
    slot: shown && !reasonTarget ? <ReasonSlot id={id}>{reason}</ReasonSlot> : null,
  };
}

export type ActionButtonProps = Omit<ComponentProps<typeof Button>, "disabled"> &
  DisabledProps & {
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
  const delay = useRef<(() => void) | undefined>(undefined);
  const [result, setResult] = useState<{ done: true } | { error: string }>();
  const reset = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const errorId = useId();
  useEffect(
    () => () => {
      delay.current?.();
      clearTimeout(reset.current);
    },
    [],
  );

  async function showWhile(work: Promise<unknown>) {
    let shownAt: number | undefined;
    const cancelDelay = scheduleProgress(() => {
      shownAt = performance.now();
      setIndicator(true);
    });
    delay.current = cancelDelay;
    try {
      return await work;
    } finally {
      cancelDelay();
      if (delay.current === cancelDelay) delay.current = undefined;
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
      <span
        data-workshop-action-copy
        data-workshop-action-reserve={reservesBusy ? busyLabel : undefined}
      >
        <span data-workshop-action-idle data-busy={indicator || undefined}>
          {content}
          {result && "done" in result && (
            <span data-workshop-done aria-hidden="true">
              ✓
            </span>
          )}
        </span>
        {indicator && (
          <span data-workshop-action-busy aria-hidden="true">
            <span data-workshop-spinner />
            <span>{busyLabel}</span>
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

type TextFieldProps = Omit<ComponentProps<typeof Input>, "children" | "disabled"> &
  DisabledProps & {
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

type ValueSliderProps = Omit<SliderOptions<number>, "disabled"> &
  DisabledProps &
  Omit<ComponentProps<typeof Slider<number>>, keyof SliderOptions<number> | "children"> & {
    label: string;
  };

export function ValueSlider({ label, reason, reasonTarget, ...props }: ValueSliderProps) {
  const labelId = useId();
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <Slider<number>
      {...props}
      disabled={props.disabled ?? false}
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

type SwitchFieldProps = Omit<ComponentProps<typeof Switch>, "children" | "disabled"> &
  DisabledProps & { label: string };

export function SwitchField({ label, reason, reasonTarget, ...props }: SwitchFieldProps) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <>
      <label data-workshop-switch-label>
        <Switch
          {...props}
          disabled={props.disabled ?? false}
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

type ChoiceItemProps<T extends string> = DisabledProps & {
  value: T;
  label: string;
};
export type ChoiceOption<T extends string = string> = T | ChoiceItemProps<T>;

function ChoiceItem<T extends string>({
  value,
  label,
  disabled,
  reason,
  reasonTarget,
}: ChoiceItemProps<T>) {
  const unavailable = useDisabledReason(disabled, { reason, reasonTarget });
  return (
    <SelectItem
      value={value}
      {...unavailable.props}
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
}: DisabledProps & {
  label: string;
  items: readonly ChoiceOption<T>[];
  value: T | null;
  onChange: (
    value: T,
    details: Parameters<NonNullable<ComponentProps<typeof Select<T>>["onValueChange"]>>[1],
  ) => void;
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
        items={options.map(({ value, label, disabled }) => ({
          value,
          label,
          disabled: disabled ?? false,
        }))}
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
}: Omit<ComponentProps<typeof SegmentedControl<T>>, "children" | "disabled"> &
  DisabledProps & {
    label: string;
    items: readonly ChoiceOption<T>[];
  }) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <>
      <SegmentedControl<T>
        {...props}
        disabled={props.disabled ?? false}
        {...unavailable.props}
        aria-label={label}
        aria-describedby={unavailable.describe(props["aria-describedby"])}
      >
        <SegmentedControlIndicator />
        {items.map((entry) => {
          const item = typeof entry === "string" ? { value: entry, label: entry } : entry;
          return props.disabled && reason ? (
            <SegmentItem
              key={item.value}
              value={item.value}
              label={item.label}
              disabled
              reason={reason}
              reasonTarget={unavailable.describe()}
            />
          ) : (
            <SegmentItem key={item.value} {...item} />
          );
        })}
      </SegmentedControl>
      {unavailable.slot}
    </>
  );
}

function SegmentItem<T extends string>({
  value,
  label,
  disabled,
  reason,
  reasonTarget,
}: ChoiceItemProps<T>) {
  const unavailable = useDisabledReason(disabled, { reason, reasonTarget });
  return (
    <>
      <SegmentedControlItem
        value={value}
        disabled={disabled ?? false}
        {...unavailable.props}
        aria-describedby={unavailable.describe()}
      >
        {label}
      </SegmentedControlItem>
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
  pages: readonly (DisabledProps & {
    value: T;
    title: ReactNode;
    content: ReactNode;
  })[];
}) {
  const id = useId();
  const tabs = pages.map((page, index) => ({
    ...page,
    reasonId: page.disabled && page.reason ? `${id}-${index}` : undefined,
  }));
  return (
    <Tabs<T> {...props} data-workshop-panel-tabs>
      <TabsList aria-label={label}>
        {tabs.map(({ value, title, disabled, reasonId, reason }) => (
          <TabsTab
            key={value}
            value={value}
            disabled={disabled ?? false}
            data-unavailable={reasonId ? "" : undefined}
            aria-describedby={reasonId}
            title={reasonId ? reason : undefined}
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
  return (
    <svg data-workshop-chevron data-workshop-affordance viewBox="0 0 12 12" aria-hidden="true">
      <path d="m2.5 4.25 3.5 3.5 3.5-3.5" />
    </svg>
  );
}

export function MenuButton({
  label,
  text,
  affordance = "chevron",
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
  trigger,
  menu,
  contentClassName,
  popupTitle,
  scrollBody = false,
  keepMounted = false,
  align,
  closeOnAction = true,
}: DisabledProps & {
  label: string;
  text?: ReactNode;
  affordance?: "chevron" | "ellipsis";
  children: ReactNode;
  hiddenFromAgent?: boolean;
  id?: string;
  className?: string;
  hint?: string;
  inToolbar?: boolean;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: Omit<ComponentProps<typeof PopoverTrigger>, "children" | "disabled" | "controller"> & {
    [data: `data-${string}`]: string | boolean | undefined;
  };
  menu?: {
    onAction?: NonNullable<ComponentProps<typeof Menu>["onAction"]>;
    onPointerLeave?: NonNullable<ComponentProps<typeof MenuContent>["onPointerLeave"]>;
  };
  contentClassName?: string;
  popupTitle?: ReactNode;
  scrollBody?: boolean;
  keepMounted?: boolean;
  align?: NonNullable<ComponentProps<typeof PopoverContent>["align"]>;
  closeOnAction?: boolean;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = controlledOpen ?? internalOpen;
  function setOpen(next: boolean) {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  }
  const unavailable = useDisabledReason(disabled, { reason, reasonTarget });
  const triggerProps = {
    ...trigger,
    ...(inToolbar ? { render: <ToolbarButton /> } : {}),
    ...unavailable.props,
    "data-workshop-menu-trigger": "",
    disabled: disabled ?? false,
    "aria-describedby": unavailable.describe(trigger?.["aria-describedby"]),
    "aria-label": label,
    title: disabled ? reason : (hint ?? label),
    id: id ?? trigger?.id,
    className: className ?? "shell-menu-trigger",
    ...(hiddenFromAgent ? { "data-agent-hidden": "" } : {}),
  };
  const triggerContent = (
    <>
      {affordance === "ellipsis" ? (
        <span data-workshop-affordance aria-hidden="true">
          ⋯
        </span>
      ) : (
        <>
          {text ?? label}
          <Chevron />
        </>
      )}
    </>
  );
  const contentProps = {
    "aria-label": typeof popupTitle === "string" ? popupTitle : label,
    keepMounted,
    ...(align ? { align } : {}),
    ...(hiddenFromAgent ? { "data-agent-hidden": "" } : {}),
  };
  return (
    <>
      {menu ? (
        <Menu
          modal={false}
          open={open}
          onOpenChange={setOpen}
          {...(menu.onAction ? { onAction: menu.onAction } : {})}
        >
          <MenuTrigger {...triggerProps}>{triggerContent}</MenuTrigger>
          <MenuContent
            {...contentProps}
            className={contentClassName ?? "shell-menu"}
            {...(menu.onPointerLeave ? { onPointerLeave: menu.onPointerLeave } : {})}
          >
            {children}
          </MenuContent>
        </Menu>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger {...triggerProps}>{triggerContent}</PopoverTrigger>
          <PopoverContent
            {...contentProps}
            className={contentClassName ?? "shell-menu shell-control-menu"}
            onClick={(event) => {
              if (!closeOnAction || !(event.target instanceof Element) || event.defaultPrevented)
                return;
              const item = event.target.closest(
                '[data-slot="button"][data-tier], [data-workshop-menu-item]',
              );
              if (
                item?.closest('[data-slot="popover-content"]') === event.currentTarget &&
                !item.matches(':disabled, [aria-disabled="true"]')
              )
                setOpen(false);
            }}
          >
            <PopoverTitle data-workshop-sr-only={popupTitle ? undefined : true}>
              {popupTitle ?? label}
            </PopoverTitle>
            {scrollBody ? <div data-workshop-popover-body>{children}</div> : children}
          </PopoverContent>
        </Popover>
      )}
      {unavailable.slot}
    </>
  );
}

type OptionChoice = { value: string; label: string };
type ActionVariant = OptionChoice & DisabledProps & { onSelect: () => void };
type OptionChoiceGroup = {
  label: string;
  value: string;
  draft?: boolean;
  items: readonly OptionChoice[];
  onChange: NonNullable<ComponentProps<typeof MenuRadioGroup>["onValueChange"]>;
};
export type ActionOptionsProps = {
  label: string;
  text?: string;
  draft?: boolean;
  reason?: string;
  defaultOpen?: boolean;
} & (
  | { variants: readonly ActionVariant[]; groups?: never }
  | { variants?: never; groups: readonly OptionChoiceGroup[] }
);

export function ActionOptions({
  text,
  draft,
  label,
  reason,
  defaultOpen,
  variants,
  groups,
}: ActionOptionsProps) {
  const disabled = Boolean(
    reason ||
    (variants?.every((item) => item.disabled) ?? groups?.every(({ items }) => !items.length)),
  );
  const triggerReason =
    reason ??
    (disabled ? variants?.find((item) => item.disabled)?.reason : undefined) ??
    (disabled ? "No options available." : undefined);
  const unavailable = useDisabledReason(disabled, { reason: triggerReason });
  return (
    <>
      <Menu
        {...(defaultOpen === undefined ? {} : { defaultOpen })}
        onAction={(value) => variants?.find((item) => item.value === value)?.onSelect()}
      >
        <MenuTrigger
          {...unavailable.props}
          data-workshop-menu-trigger
          data-workshop-options-trigger
          data-state={draft ? "draft" : undefined}
          aria-label={label}
          aria-describedby={unavailable.describe()}
          title={disabled ? triggerReason : label}
          disabled={disabled}
        >
          <span>{text ?? label}</span>
          <Chevron />
        </MenuTrigger>
        <MenuContent {...(groups ? { "data-workshop-action-options": "" } : {})}>
          {variants?.map((variant) => (
            <ActionOptionItem key={variant.value} {...variant} />
          ))}
          {groups?.map((group, index) => (
            <ActionRadioOptions key={group.label} group={group} separated={index > 0} />
          ))}
        </MenuContent>
      </Menu>
      {unavailable.slot}
    </>
  );
}

function ActionOptionItem({ value, label, disabled, reason, reasonTarget }: ActionVariant) {
  const unavailable = useDisabledReason(disabled, { reason, reasonTarget });
  return (
    <MenuItem
      value={value}
      disabled={disabled ?? false}
      {...unavailable.props}
      aria-describedby={unavailable.describe()}
    >
      {label}
      {unavailable.slot}
    </MenuItem>
  );
}

function ActionRadioOptions({
  group,
  separated,
}: {
  group: OptionChoiceGroup;
  separated: boolean;
}) {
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
          {group.draft && <span data-workshop-option-draft>Draft</span>}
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
}: Omit<ComponentProps<typeof Checkbox>, "children" | "disabled"> &
  DisabledProps & { label: string }) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <>
      <label data-workshop-checkbox-label>
        <Checkbox
          {...props}
          disabled={props.disabled ?? false}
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

type ToggleProps = Omit<ComponentProps<typeof Toggle>, "disabled"> & DisabledProps;

export function ToggleButton({ reason, reasonTarget, children, ...props }: ToggleProps) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  return (
    <>
      <Toggle
        {...props}
        disabled={props.disabled ?? false}
        {...unavailable.props}
        data-workshop-toggle
        data-size="hud"
        aria-describedby={unavailable.describe(props["aria-describedby"])}
      >
        {children}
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
        disabled={props.disabled ?? false}
        {...unavailable.props}
        data-workshop-chip
        aria-describedby={unavailable.describe(props["aria-describedby"])}
      />
      {unavailable.slot}
    </>
  );
}

type ChoiceCardProps<T extends string> = DisabledProps & {
  value: T;
  label: string;
  title: string;
  description: string;
  shortcut?: string;
  icon?: ReactNode;
};

function ChoiceCard<T extends string>({
  value,
  label,
  title,
  description,
  shortcut,
  icon,
  disabled,
  reason,
  reasonTarget,
}: ChoiceCardProps<T>) {
  const unavailable = useDisabledReason(disabled, { reason, reasonTarget });
  const descriptionId = useId();
  return (
    <div data-workshop-choice-card-item>
      <Toggle
        value={value}
        disabled={disabled ?? false}
        data-workshop-choice-card
        aria-label={label}
        aria-keyshortcuts={shortcut}
        title={shortcut ? `${title} (${shortcut})` : title}
        {...unavailable.props}
        aria-describedby={unavailable.describe(descriptionId)}
      >
        {icon && (
          <span data-workshop-choice-card-icon aria-hidden="true">
            {icon}
          </span>
        )}
        <span data-workshop-choice-card-copy>
          <strong>{title}</strong>
          <small id={descriptionId}>{description}</small>
        </span>
      </Toggle>
      {unavailable.slot}
    </div>
  );
}

export function ChoiceCardGroup<T extends string>({
  label,
  items,
  onValueChange,
  ...props
}: Omit<ComponentProps<typeof ToggleGroup<T>>, "children" | "multiple"> & {
  label: string;
  items: readonly ChoiceCardProps<T>[];
}) {
  return (
    <ToggleGroup<T>
      {...props}
      aria-label={label}
      onValueChange={(value, details) => {
        if (!value.length && details.source === "agent") return;
        onValueChange?.(value, details);
      }}
    >
      {items.map((item) => (
        <ChoiceCard key={item.value} {...item} />
      ))}
    </ToggleGroup>
  );
}

export function DisclosureTrigger({
  children,
  chevron = "start",
  ...props
}: ComponentProps<typeof CollapsibleTrigger> & { chevron?: "start" | "end" }) {
  return (
    <CollapsibleTrigger {...props} data-workshop-disclosure-chevron={chevron}>
      {(state) => (
        <>
          {chevron === "start" && <Chevron />}
          <span data-workshop-disclosure-copy>
            {typeof children === "function" ? children(state) : children}
          </span>
          {chevron === "end" && <Chevron />}
        </>
      )}
    </CollapsibleTrigger>
  );
}

export function Disclosure({
  label,
  summary,
  children,
  reason,
  reasonTarget,
  ...props
}: Omit<ComponentProps<typeof Collapsible>, "disabled"> &
  DisabledProps & {
    label: string;
    summary: string;
  }) {
  const unavailable = useDisabledReason(props.disabled, { reason, reasonTarget });
  const summaryId = useId();
  return (
    <Collapsible
      {...props}
      disabled={props.disabled ?? false}
      data-workshop-disclosure
      aria-describedby={unavailable.describe()}
    >
      <DisclosureTrigger
        {...unavailable.props}
        aria-label={label}
        aria-describedby={unavailable.describe(summaryId)}
      >
        <strong>{label}</strong>
        <span id={summaryId}>{summary}</span>
      </DisclosureTrigger>
      {unavailable.slot}
      <CollapsiblePanel>{children}</CollapsiblePanel>
    </Collapsible>
  );
}

export function StaticTag({ children }: { children: ReactNode }) {
  return <span data-workshop-static-tag>{children}</span>;
}
