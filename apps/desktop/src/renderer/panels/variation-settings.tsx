import { useRef, useState, useSyncExternalStore } from "react";
import { Textarea } from "@ui-sdk/react/textarea";
import { useWorkshopWindow } from "../workshop-context.js";
import { ActionButton, SwitchField, TextField } from "../ui/controls.js";
import { strengths } from "../direction.js";
import { Choice } from "./choice.js";
import type { createVariation } from "./variation.js";

const referenceRoles = ["Face", "Body silhouette", "Garment", "Color and surface"].map((value) => ({
  value,
  label: value,
}));

export function VariationSettings() {
  const { editor, state } = useWorkshopWindow();
  return editor && <Fields key={state.documentId} variation={editor.variation} />;
}

function Fields({ variation }: { variation: ReturnType<typeof createVariation> }) {
  const { state, session } = useWorkshopWindow();
  const [role, setRole] = useState(referenceRoles[0]?.value ?? "Face");
  const file = useRef<HTMLInputElement>(null);
  useSyncExternalStore(variation.subscribe, variation.revision);
  const settings = variation.current();
  if (!settings) return null;
  const { text, code, direction, references, strength, note } = settings;
  const part = state.document?.parts.find(({ id }) => id === state.selection);
  return (
    <div id="variation" className="collab-fields">
      <Choice
        label="Variation range"
        items={strengths.map((value) => ({ value, label: value }))}
        value={strength}
        onChange={variation.setStrength}
      />
      <Textarea
        aria-label="Random choices"
        maxLength={3200}
        placeholder="mood = calm | wary | fierce"
        rows={3}
        value={text}
        onValueChange={variation.setChoices}
      />
      <ActionButton
        onClick={(event) =>
          void session.runEdit(variation.drawDirection, { event: event.nativeEvent }, false)
        }
      >
        {direction ? "Redraw direction" : "Draw direction"}
      </ActionButton>
      {direction && (
        <section className="collab-fields" aria-label="Drawn direction">
          <strong>
            {direction.strength} · {direction.magnitude}%
          </strong>
          {direction.cues.map((cue, index) => (
            <SwitchField
              key={cue}
              label={`Pin ${cue}`}
              checked={direction.pins[index] != null}
              onCheckedChange={(on) => variation.pinCue(index, on)}
            />
          ))}
          {direction.decks.map((deck) => (
            <SwitchField
              key={deck.label}
              label={`Pin ${deck.label} = ${deck.value}`}
              checked={deck.pin != null}
              onCheckedChange={(on) => variation.pinChoice(deck.label, on)}
            />
          ))}
        </section>
      )}
      <TextField
        label="Direction code"
        value={code}
        onValueChange={variation.setCode}
        spellCheck={false}
      />
      <div className="row-actions">
        <ActionButton
          yoursOnly
          disabled={!direction}
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) void variation.copy();
          }}
        >
          Copy code
        </ActionButton>
        <ActionButton disabled={!code} onClick={() => variation.replay()}>
          Replay direction
        </ActionButton>
        <ActionButton disabled={!direction} onClick={() => variation.clear()}>
          Clear direction
        </ActionButton>
      </div>
      <Choice label="Reference role" items={referenceRoles} value={role} onChange={setRole} />
      <ActionButton
        yoursOnly
        onClick={(event) => {
          if (session.isTrusted(event.nativeEvent)) file.current?.click();
        }}
      >
        Add visual references…
      </ActionButton>
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        hidden
        data-agent-hidden
        onChange={(event) => {
          if (!session.isTrusted(event.nativeEvent)) return;
          const files = Array.from(event.currentTarget.files ?? []);
          event.currentTarget.value = "";
          void variation.attach(files, role);
        }}
      />
      {references.map((reference) => (
        <ActionButton
          key={reference.digest + reference.label}
          tier={3}
          onClick={() => variation.remove(reference)}
        >
          Remove {reference.label ?? "reference"}
        </ActionButton>
      ))}
      {part && (
        <SwitchField
          label={`Protect ${part.label} in agent edits`}
          checked={settings.protected.has(part.id)}
          data-agent-hidden={settings.protected.has(part.id) || undefined}
          onCheckedChange={(on, details) => {
            if (!on && !session.isTrusted(details.event)) details.cancel();
            else variation.protect(part.id, on);
          }}
        />
      )}
      {note && <p role="status">{note}</p>}
    </div>
  );
}
