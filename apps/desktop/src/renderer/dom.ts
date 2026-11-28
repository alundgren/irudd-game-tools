export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: {
    readonly className?: string;
    readonly text?: string;
    readonly title?: string;
  } = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.className) node.className = props.className;
  if (props.text !== undefined) node.textContent = props.text;
  if (props.title) node.title = props.title;
  for (const child of children) if (child) node.append(child);
  return node;
}

export function numberInput(value: number, onCommit: (value: number) => void): HTMLInputElement {
  const input = el("input");
  input.type = "number";
  input.step = "0.01";
  input.value = String(Number(value.toFixed(4)));
  input.onchange = () => {
    const next = Number(input.value);
    if (Number.isFinite(next)) onCommit(next);
  };
  return input;
}

export function required<T>(value: T | null | undefined): T {
  if (value == null) throw new Error("The fitting room is missing required data.");
  return value;
}
