import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../src/renderer/ui/workshop.css";
import "./layout.css";
import "./palettes/inkwell.css";
import "./type/workshop.css";
import "./styles/dusk-foundry.css";
import "./variants/bold-stages.css";
import "./variants/painted-top.css";
import { Choice } from "./controls.js";
import { lockedLook, parseVariants } from "./registry.js";
import { isScreen, ScreenFixture, screens, type Screen } from "./screens.js";

const screenChoices = Object.entries(screens).map(([value, label]) => ({
  value,
  label: `${value} · ${label}`,
}));

function readHash() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const value = hash.get("screen");
  const screen: Screen = isScreen(value) ? value : "A";
  return {
    screen,
    variants: parseVariants(hash.get("variant") ?? ""),
    capture: hash.has("capture"),
  };
}

function App() {
  const [{ screen, variants, capture }, setState] = useState(readHash);

  const navigate = useCallback((next: Screen) => {
    const hash = new URLSearchParams(location.hash.slice(1));
    hash.set("screen", next);
    history.replaceState(null, "", `#${hash}`);
    setState(readHash());
  }, []);

  useEffect(() => {
    document.body.dataset["ready"] = "true";
    const read = () => setState(readHash());
    const shortcuts = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        navigate("G");
      }
    };
    window.addEventListener("hashchange", read);
    window.addEventListener("keydown", shortcuts);
    return () => {
      window.removeEventListener("hashchange", read);
      window.removeEventListener("keydown", shortcuts);
    };
  }, [navigate]);

  return (
    <>
      {!capture && (
        <header data-lab-chrome data-workshop-theme {...lockedLook}>
          <strong>Workshop Style Lab</strong>
          <Choice
            compact
            label="Screen"
            items={screenChoices}
            value={screen}
            onChange={(value) => {
              if (isScreen(value)) navigate(value);
            }}
          />
        </header>
      )}
      <main data-lab-previews data-capture={capture || undefined}>
        <section
          key={screen}
          data-workshop-theme
          data-lab-scene
          {...lockedLook}
          data-variant={variants.length ? variants.join(" ") : undefined}
          data-screen={screen}
          aria-label="Screen preview"
        >
          <div data-lab="scene-heading">
            <span data-lab="screen-letter">{screen}</span>
            <h1>{screens[screen]}</h1>
          </div>
          <ScreenFixture screen={screen} onNavigate={navigate} capture={capture} />
        </section>
      </main>
    </>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing style lab root");
document.documentElement.dataset["palette"] = lockedLook["data-palette"];
createRoot(root).render(<App />);
