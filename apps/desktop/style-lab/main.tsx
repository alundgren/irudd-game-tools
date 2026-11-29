import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Toggle } from "@ui-sdk/react/toggle";
import { ActionButton } from "../src/renderer/ui/controls.js";
import "../src/renderer/ui/workshop.css";
import "./layout.css";
import { Choice } from "./controls.js";
import { current, layerValue, layers, painted, type Combination, type Layer } from "./registry.js";
import { isScreen, ScreenFixture, screens, type Screen } from "./screens.js";

const layerNames: Layer[] = ["palette", "style", "type"];
const capture = new URLSearchParams(location.hash.slice(1)).has("capture");

function readOpen(): boolean {
  try {
    return localStorage.getItem("style-lab-switcher") !== "closed";
  } catch {
    return true;
  }
}

function writeOpen(open: boolean) {
  try {
    localStorage.setItem("style-lab-switcher", open ? "open" : "closed");
  } catch {}
}

type LabState = { screen: Screen; left: Combination; right: Combination; compare: boolean };

function readHash(): LabState {
  const hash = new URLSearchParams(location.hash.slice(1));
  const screen = hash.get("screen");
  return {
    screen: isScreen(screen) ? screen : "A",
    left: {
      palette: layerValue("palette", hash.get("palette"), current),
      style: layerValue("style", hash.get("style"), current),
      type: layerValue("type", hash.get("type"), current),
    },
    right: {
      palette: layerValue("palette", hash.get("right-palette"), painted),
      style: layerValue("style", hash.get("right-style"), painted),
      type: layerValue("type", hash.get("right-type"), painted),
    },
    compare: hash.get("compare") === "1",
  };
}

function writeHash({ screen, left, right, compare }: LabState) {
  const hash = new URLSearchParams({ screen, ...left });
  if (capture) hash.set("capture", "1");
  if (compare) hash.set("compare", "1");
  for (const layer of layerNames) hash.set(`right-${layer}`, right[layer]);
  history.replaceState(null, "", `#${hash}`);
}

function randomize(combination: Combination): Combination {
  const choices = layerNames.filter((layer) => layers[layer].length > 1);
  const next = { ...combination };
  for (const layer of choices) {
    const choice = layers[layer][Math.floor(Math.random() * layers[layer].length)];
    if (choice) next[layer] = choice;
  }
  const first = choices[0];
  if (first && choices.every((layer) => next[layer] === combination[layer])) {
    const alternative = layers[first].find((id) => id !== combination[first]);
    if (alternative) next[first] = alternative;
  }
  return next;
}

function LayerChoices({
  value,
  onChange,
  prefix,
}: {
  value: Combination;
  onChange: (value: Combination) => void;
  prefix: string;
}) {
  const labels = { palette: "Palette", style: "Component style", type: "Type" };
  return (
    <div data-lab="layer-choices">
      {layerNames.map((layer) => (
        <Choice
          key={layer}
          label={`${prefix}${labels[layer]}`}
          value={value[layer]}
          items={layers[layer].map((id) => ({ label: id, value: id }))}
          onChange={(id) => onChange({ ...value, [layer]: id })}
        />
      ))}
    </div>
  );
}

function Preview({
  combination,
  screen,
  onNavigate,
  side,
}: {
  combination: Combination;
  screen: Screen;
  onNavigate: (screen: Screen) => void;
  side?: "Left" | "Right";
}) {
  return (
    <section
      data-workshop-theme
      data-lab-scene
      data-palette={combination.palette}
      data-style={combination.style}
      data-type={combination.type}
      data-screen={screen}
      aria-label={side ? `${side} preview` : "Screen preview"}
    >
      <div data-lab="scene-heading">
        <span data-lab="screen-letter">{screen}</span>
        <h1>{screens[screen]}</h1>
        {side && (
          <small>
            {combination.palette} / {combination.style} / {combination.type}
          </small>
        )}
      </div>
      <ScreenFixture screen={screen} onNavigate={onNavigate} capture={capture} />
    </section>
  );
}

function App() {
  const [state, setState] = useState(readHash);
  const [open, setOpen] = useState(readOpen);
  const { screen, left, right, compare } = state;
  const navigate = (screen: Screen) => setState((previous) => ({ ...previous, screen }));
  const configure = (side: "left" | "right", combination: Combination) =>
    setState((previous) => ({ ...previous, [side]: combination }));

  useEffect(() => writeHash(state), [state]);
  useEffect(() => writeOpen(open), [open]);
  useEffect(() => {
    document.body.dataset["ready"] = "true";
    const read = () => setState(readHash());
    const shortcuts = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setState((previous) => ({ ...previous, screen: "G" }));
        return;
      }
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.repeat)
        return;
      if (
        event.target instanceof Element &&
        event.target.closest(
          "input, textarea, select, [contenteditable], [role=combobox], [role=menu], [role=listbox]",
        )
      )
        return;
      if (event.code === "KeyS" && !event.shiftKey) {
        event.preventDefault();
        setOpen((previous) => !previous);
        return;
      }
      if (!/^Digit[1-9]$/.test(event.code)) return;
      const layer = event.shiftKey ? "style" : "palette";
      const id = layers[layer][Number(event.code.slice(-1)) - 1];
      if (!id) return;
      event.preventDefault();
      setState((previous) => ({ ...previous, left: { ...previous.left, [layer]: id } }));
    };
    window.addEventListener("hashchange", read);
    window.addEventListener("keydown", shortcuts);
    return () => {
      window.removeEventListener("hashchange", read);
      window.removeEventListener("keydown", shortcuts);
    };
  }, []);

  return (
    <>
      {!capture && (
        <header data-lab-chrome data-workshop-theme data-palette="current" data-type="workshop">
          <strong>Workshop Style Lab</strong>
          <Choice
            compact
            label="Screen"
            items={Object.entries(screens).map(([value, label]) => ({
              value,
              label: `${value} · ${label}`,
            }))}
            value={screen}
            onChange={(value) => {
              if (isScreen(value)) navigate(value);
            }}
          />
        </header>
      )}
      <main
        data-lab-previews
        data-compare={compare || undefined}
        data-capture={capture || undefined}
      >
        <Preview
          key={screen}
          combination={left}
          screen={screen}
          onNavigate={navigate}
          {...(compare ? { side: "Left" } : {})}
        />
        {compare && (
          <Preview
            key={`right-${screen}`}
            combination={right}
            screen={screen}
            onNavigate={navigate}
            side="Right"
          />
        )}
      </main>
      {!capture && (
        <aside
          data-lab-switcher
          data-open={open || undefined}
          data-workshop-theme
          data-palette="current"
          data-type="workshop"
          aria-label="Style switcher"
        >
          {open ? (
            <>
              <div data-lab="switcher-header">
                <strong>Style switcher</strong>
                <ActionButton aria-expanded="true" onClick={() => setOpen(false)}>
                  Hide <kbd>S</kbd>
                </ActionButton>
              </div>
              <div data-lab="switcher-body">
                <LayerChoices
                  prefix={compare ? "Left " : ""}
                  value={left}
                  onChange={(value) => configure("left", value)}
                />
                {compare && (
                  <LayerChoices
                    prefix="Right "
                    value={right}
                    onChange={(value) => configure("right", value)}
                  />
                )}
                <div data-lab="switcher-actions">
                  <ActionButton
                    onClick={() =>
                      setState((previous) => ({
                        ...previous,
                        left: randomize(previous.left),
                        right: previous.compare ? randomize(previous.right) : previous.right,
                      }))
                    }
                  >
                    Randomize
                  </ActionButton>
                  <Toggle
                    pressed={compare}
                    onPressedChange={(pressed) =>
                      setState((previous) => ({ ...previous, compare: pressed }))
                    }
                  >
                    Compare
                  </Toggle>
                </div>
                <small data-lab="shortcut-hint">
                  <kbd>1–9</kbd> Palette <kbd>Shift+1–9</kbd> Component style <kbd>S</kbd> Hide or
                  show
                </small>
              </div>
            </>
          ) : (
            <ActionButton aria-expanded="false" onClick={() => setOpen(true)}>
              Style: {left.palette} / {left.style} <kbd>S</kbd>
            </ActionButton>
          )}
        </aside>
      )}
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing style lab root");
createRoot(root).render(<App />);
