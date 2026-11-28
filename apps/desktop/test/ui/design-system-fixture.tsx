import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { createToaster } from "@ui-sdk/react/toast";
import { Toggle } from "@ui-sdk/react/toggle";
import {
  ActionButton,
  SwitchField,
  TextField,
  ValueSlider,
} from "../../src/renderer/ui/controls.js";
import { DraftBar, Pin, PresenceChip, WorkshopToasts } from "../../src/renderer/ui/feedback.js";
import "../../src/renderer/ui/workshop.css";

const toaster = createToaster();

function Fixture() {
  useEffect(() => {
    document.body.dataset["ready"] = "true";
  }, []);
  return (
    <>
      <div>
        <ActionButton tier={1} tone="primary">
          Shuffle body
        </ActionButton>
        <ActionButton tier={1} size="compact">
          Draw variation
        </ActionButton>
        <ActionButton size="hud">Focus</ActionButton>
        <ActionButton tier={3}>Reset seed</ActionButton>
      </div>
      <TextField label="Character name" defaultValue="Mosswing" data-state="draft" />
      <ValueSlider label="Wingspan" defaultValue={32} data-state="draft" />
      <div>
        <SwitchField label="Show grid" /> <Toggle>Wireframe</Toggle>
      </div>
      <Tabs defaultValue="body">
        <TabsList aria-label="Inspector views">
          <TabsTab value="body">Body</TabsTab>
          <TabsTab value="surface">Surface</TabsTab>
        </TabsList>
        <TabsPanel value="body">Body plan</TabsPanel>
        <TabsPanel value="surface">Surface finish</TabsPanel>
      </Tabs>
      <DraftBar
        title="Draft ready"
        author="Atlas"
        summary="Wider wings"
        conflict="One locked part"
        reveal
        onAccept={() => {}}
        onAdjust={() => {}}
        onDiscard={() => {}}
      />
      <div>
        <PresenceChip name="You" author="person" />
        <Popover>
          <PopoverTrigger data-workshop-presence-trigger>
            <PresenceChip name="Atlas" author="agent" state="drafting" />
          </PopoverTrigger>
          <PopoverContent>Agent connection</PopoverContent>
        </Popover>
      </div>
      <Pin
        number={1}
        label="Wing tip"
        reveal
        ref={(element) => {
          element?.style.setProperty("--x", "82px");
          element?.style.setProperty("--y", "550px");
        }}
      />
      <ActionButton
        onClick={() => {
          toaster("View restored", { description: "Front view", duration: Infinity });
        }}
      >
        Notify
      </ActionButton>
      <WorkshopToasts toaster={toaster} />
      <div id="camera" aria-hidden="true" />
    </>
  );
}

document.addEventListener("securitypolicyviolation", (event) => {
  document.documentElement.dataset["cspViolation"] = event.effectiveDirective;
});
new MutationObserver((mutations) => {
  if (
    mutations.some(({ addedNodes }) =>
      [...addedNodes].some((node) => node instanceof HTMLStyleElement),
    )
  )
    document.documentElement.dataset["injectedStyle"] = "true";
}).observe(document, { subtree: true, childList: true });

const root = document.getElementById("root");
if (!root) throw new Error("Missing design-system fixture root");
root.style.display = "grid";
root.style.gap = "12px";
root.style.margin = "32px";
createRoot(root).render(<Fixture />);
