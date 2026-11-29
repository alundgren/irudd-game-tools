import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { createToaster } from "@ui-sdk/react/toast";
import {
  ActionButton,
  CheckboxField,
  ChoiceField,
  Chip,
  MenuButton,
  PanelTabs,
  SegmentedField,
  SplitButton,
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
        <ActionButton disabled reason="Create a character first.">
          Export GLB
        </ActionButton>
      </div>
      <TextField label="Character name" defaultValue="Mosswing" data-state="draft" />
      <ValueSlider label="Wingspan" defaultValue={32} data-state="draft" />
      <div>
        <SwitchField label="Show grid" /> <Chip>Wireframe</Chip>
      </div>
      <div>
        <ChoiceField
          label="Shading"
          compact
          value="studio"
          items={[
            { value: "studio", label: "Studio" },
            { value: "clay", label: "Clay", disabled: true },
          ]}
          onChange={() => {}}
        />
        <MenuButton label="Camera">
          <ActionButton>Frame character</ActionButton>
        </MenuButton>
        <SplitButton
          label="Shuffle scope"
          action={{ children: "Shuffle selected part" }}
          variants={[{ value: "whole", label: "Whole character", onSelect: () => {} }]}
        />
      </div>
      <CheckboxField label="Mirror edits" defaultChecked="indeterminate" />
      <SegmentedField
        label="Camera direction"
        items={["Front", "Side", "Back"]}
        defaultValue="Front"
      />
      <PanelTabs
        label="Inspector views"
        defaultValue="body"
        pages={[
          { value: "body", title: "Body", content: "Body plan" },
          { value: "surface", title: "Surface", content: "Surface finish" },
        ]}
      />
      <DraftBar
        title="Draft ready"
        author="Atlas"
        summary="Wider wings"
        conflict="One locked part"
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
