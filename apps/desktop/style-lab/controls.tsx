import { useId, type ReactNode } from "react";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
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
import { ActionButton } from "../src/renderer/ui/controls.js";

type Option = { value: string; label: string };

export function options(labels: readonly string[]) {
  return labels.map((label) => ({ value: label, label }));
}

export function Choice({
  label,
  items,
  value,
  onChange,
  compact = false,
}: {
  label: string;
  items: readonly Option[];
  value: string;
  onChange: (value: string) => void;
  compact?: boolean;
}) {
  return (
    <Select<string>
      value={value}
      onValueChange={(next) => {
        if (next !== null) onChange(next);
      }}
      data-lab="select"
    >
      {!compact && <SelectLabel>{label}</SelectLabel>}
      <SelectTrigger aria-label={compact ? label : undefined}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
            <SelectItemIndicator />
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function Segments({
  label,
  items,
  initial,
}: {
  label: string;
  items: readonly string[];
  initial: string;
}) {
  return (
    <SegmentedControl defaultValue={initial} aria-label={label}>
      <SegmentedControlIndicator />
      {items.map((item) => (
        <SegmentedControlItem key={item} value={item}>
          {item}
        </SegmentedControlItem>
      ))}
    </SegmentedControl>
  );
}

export function PanelTabs({
  label,
  initial,
  pages,
}: {
  label: string;
  initial: string;
  pages: readonly { title: string; content: ReactNode }[];
}) {
  return (
    <Tabs defaultValue={initial} data-lab="panel-tabs">
      <TabsList aria-label={label}>
        {pages.map(({ title }) => (
          <TabsTab key={title} value={title}>
            {title}
          </TabsTab>
        ))}
      </TabsList>
      {pages.map(({ title, content }) => (
        <TabsPanel key={title} value={title}>
          {content}
        </TabsPanel>
      ))}
    </Tabs>
  );
}

export function Chevron() {
  return (
    <span data-lab="chevron" aria-hidden="true">
      ⌄
    </span>
  );
}

export function SplitButton({ onAction }: { onAction: (value: string) => void }) {
  return (
    <div data-lab="split-button">
      <ActionButton onClick={() => onAction("Shuffle body")}>Shuffle body</ActionButton>
      <Menu onAction={onAction}>
        <MenuTrigger data-lab="split-trigger" aria-label="Shuffle scope">
          <Chevron />
        </MenuTrigger>
        <MenuContent>
          <MenuItem value="Shuffle body">Whole body</MenuItem>
          <MenuItem value="Shuffle selected part">Selected part</MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}

export function UnavailableAction({ label, description }: { label: string; description: string }) {
  const reason = useId();
  return (
    <div data-lab="disabled-control">
      <ActionButton disabled data-unavailable aria-describedby={reason}>
        {label}
      </ActionButton>
      <small id={reason} data-lab="disabled-reason">
        {description}
      </small>
    </div>
  );
}
