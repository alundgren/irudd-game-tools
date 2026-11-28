import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";

export function Choice<Value extends string>({
  label,
  value,
  items,
  onChange,
  disabled,
  id,
  yoursOnly,
}: {
  label: string;
  value: Value | null;
  items: readonly { value: Value; label: string; disabled?: boolean }[];
  onChange: (value: Value) => void;
  disabled?: boolean;
  id?: string;
  yoursOnly?: boolean;
}) {
  return (
    <Select<Value>
      value={value}
      items={[...items]}
      disabled={disabled ?? false}
      onValueChange={(next, details) => {
        if (yoursOnly && (details.source === "agent" || !details.event?.isTrusted)) {
          details.cancel();
          return;
        }
        if (next !== null) onChange(next);
      }}
    >
      <SelectTrigger
        id={id}
        aria-label={label}
        {...(yoursOnly ? { "data-agent-hidden": "", "aria-description": "Only you" } : {})}
      >
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent {...(yoursOnly ? { "data-agent-hidden": "" } : {})}>
        {items.map((item) => (
          <SelectItem
            key={item.value}
            value={item.value}
            data-choice={item.value}
            disabled={item.disabled ?? false}
          >
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
