import { useState, useSyncExternalStore } from "react";
import { Textarea } from "@ui-sdk/react/textarea";
import { useWorkshopWindow } from "../workshop-context.js";
import { ActionButton, SwitchField, TextField, ChoiceField } from "../ui/controls.js";
import { fillVariationBrief } from "./variation-brief.js";
import { strengths } from "../direction.js";
import { CoreSection } from "./core-form-model.js";
import { useCoreEdit } from "./core-edit.js";
import type { createVariation } from "./variation.js";

export function VariationSettings() {
  const { editor, state } = useWorkshopWindow();
  return editor && <Fields key={state.documentId} variation={editor.variation} />;
}

function Fields({ variation }: { variation: ReturnType<typeof createVariation> }) {
  const { state, store, editor, session } = useWorkshopWindow();
  const { report } = useCoreEdit();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  useSyncExternalStore(variation.subscribe, variation.revision);
  const settings = variation.current();
  if (!settings) return null;
  const { direction, note, draft } = settings;
  const text = draft?.text ?? settings.text;
  const strength = draft?.strength ?? settings.strength;
  const code = draft?.code ?? settings.code;
  return (
    <div id="variation" className="core-fields">
      <ChoiceField
        label="Variation range"
        items={strengths.map((value) => ({
          value,
          label: value[0]?.toUpperCase() + value.slice(1),
        }))}
        value={strength}
        draft={draft?.strength === undefined ? undefined : "draft"}
        onChange={(next, source) => variation.input("strength", next, source, session)}
      />
      {direction && (
        <section className="core-fields" aria-label="Drawn direction">
          <strong>
            {direction.strength.charAt(0).toUpperCase() + direction.strength.slice(1)} ·{" "}
            {direction.magnitude}%
          </strong>
          {direction.cues.map((cue, index) => (
            <SwitchField
              key={cue}
              label={`Pin ${cue}`}
              aria-label={`Pin ${cue}`}
              checked={direction.pins[index] != null}
              onCheckedChange={(on) => variation.pinCue(index, on)}
            />
          ))}
          {direction.decks.map((deck) => (
            <SwitchField
              key={deck.label}
              label={`Pin ${deck.label} = ${deck.value}`}
              aria-label={`Pin ${deck.label} = ${deck.value}`}
              checked={deck.pin != null}
              onCheckedChange={(on) => variation.pinChoice(deck.label, on)}
            />
          ))}
        </section>
      )}
      <ActionButton
        onClick={() => {
          fillVariationBrief(store);
        }}
      >
        Ask agent
      </ActionButton>
      <CoreSection title="Variation decks">
        <Textarea
          aria-label="Random choices"
          maxLength={3200}
          rows={3}
          value={text}
          data-state={draft?.text === undefined ? undefined : "draft"}
          placeholder="mood = calm | wary | fierce"
          onValueChange={(next, source) => variation.input("text", next, source, session)}
        />
      </CoreSection>
      <CoreSection title="Direction code tools">
        <TextField
          label="Direction code"
          value={code}
          spellCheck={false}
          data-state={draft?.code === undefined ? undefined : "draft"}
          onValueChange={(next, source) => variation.input("code", next, source, session)}
        />
        <div className="row-actions">
          <ActionButton
            yoursOnly
            disabled={!direction}
            reason="Set a variation direction first."
            onClick={(event) => {
              if (session.isTrusted(event.nativeEvent)) void variation.copy();
            }}
          >
            Copy code
          </ActionButton>
          <ActionButton
            disabled={!code}
            reason="Paste a direction code first."
            onClick={() => variation.replay(code)}
          >
            Replay direction
          </ActionButton>
          <ActionButton
            disabled={!direction}
            reason="Set a variation direction first."
            onClick={() => variation.clear()}
          >
            Clear direction
          </ActionButton>
        </div>
      </CoreSection>
      <CoreSection title="Variation archive">
        <TextField
          label="Variation name"
          maxLength={120}
          value={name}
          data-agent-hidden
          onValueChange={setName}
        />
        <ActionButton
          yoursOnly
          disabled={!state.document || !!state.draftGhost}
          reason={
            state.draftGhost
              ? "Close the draft preview first."
              : "Open or create a character first."
          }
          busyLabel="Saving variation…"
          onClick={async (event) => {
            if (!editor || !session.isTrusted(event.nativeEvent) || saving) return;
            setSaving(true);
            await Promise.resolve(editor.proposals.saveCurrent(name))
              .then(() => setName(""))
              .catch(report)
              .finally(() => setSaving(false));
          }}
        >
          Keep current variation
        </ActionButton>
      </CoreSection>
      {note && <p role="status">{note}</p>}
    </div>
  );
}
