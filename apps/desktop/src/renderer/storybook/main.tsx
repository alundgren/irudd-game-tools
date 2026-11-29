import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ChoiceField } from "../ui/controls.js";
import "../ui/workshop.css";
import "../action-feedback.css";
import "./storybook.css";
import { isStoryId, stories, storyIds, type StoryId } from "./catalog.js";
import { StoryEntry } from "./entries.js";

const choices = storyIds.map((value) => ({ value, label: stories[value] }));

function readHash() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const entry = hash.get("entry");
  return { id: isStoryId(entry) ? entry : "button", capture: hash.has("capture") } as const;
}

function Storybook() {
  const [{ id, capture }, setStory] = useState(readHash);
  useEffect(() => {
    document.body.dataset["ready"] = "true";
    const read = () => setStory(readHash());
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  function choose(next: StoryId) {
    location.hash = new URLSearchParams({ entry: next }).toString();
  }

  return (
    <main className="storybook" data-capture={capture || undefined}>
      {!capture && (
        <header className="story-picker">
          <ChoiceField compact label="Component" items={choices} value={id} onChange={choose} />
          <p>Hover, press or tab to a control to see how it responds.</p>
        </header>
      )}
      <StoryEntry key={id} id={id} />
    </main>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing storybook root");
createRoot(root).render(<Storybook />);
