import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { VisibleDraftChanges, NameEdit } from "./draft-fields.js";
import { type PanelRegistration, visibleInspectorPanels } from "./panel-registry.js";
import { useWorkshopWindow } from "./workshop-context.js";
import {
  stageTabs,
  inspectorScope,
  type InspectorTab,
  type WindowState,
  type WindowStore,
} from "./window-state.js";
import type { WindowSession } from "./window-session.js";
import { ActionButton, Chevron } from "./ui/controls.js";
import { AgentSelectionLabel, PartSelectionIdentity } from "./panels/core-parts.js";

const tabNames = {
  all: "All",
  body: "Body plan",
  variation: "Variation",
  scale: "Scale",
  part: "Part",
  surface: "Surface",
  face: "Face",
  hair: "Hair",
  wear: "Wear",
  refs: "Refs",
  motion: "Motion",
  pose: "Pose",
  review: "Review",
  export: "Export",
};

function InspectorSection({
  item,
  open,
  onOpenChange,
}: {
  item: Extract<PanelRegistration, { tab: InspectorTab }>;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const Panel = item.component;
  const { state, store } = useWorkshopWindow();
  useEffect(() => {
    if (item.id !== "family-body-plan" || !open || !state.inspectorOpen) return;
    store.set({ bodyPlanOpen: true });
    return () => store.set({ bodyPlanOpen: false });
  }, [item.id, open, state.inspectorOpen, store]);
  const request = state.inspectorSection;
  const section = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (request?.id !== item.id || (item.tier === 3 && !open)) return;
    const target = section.current;
    const subsection =
      request.item && target
        ? [...target.querySelectorAll<HTMLElement>("[data-inspector-subsection]")].find(
            (entry) => entry.dataset["inspectorSubsection"] === request.item,
          )
        : undefined;
    if (subsection instanceof HTMLDetailsElement) subsection.open = true;
    const trigger = subsection?.querySelector<HTMLButtonElement>(
      ':scope > [data-slot="collapsible-trigger"][aria-expanded="false"]',
    );
    trigger?.click();
    const scroller = target?.closest<HTMLElement>(".shell-inspector");
    if (target && scroller) {
      const header = scroller.querySelector(".shell-inspector-top");
      const offset = header?.getBoundingClientRect().height ?? 0;
      scroller.scrollTop +=
        (subsection ?? target).getBoundingClientRect().top -
        scroller.getBoundingClientRect().top -
        offset;
    }
    if (!request.focus) return;
    const frame = requestAnimationFrame(() => {
      const content = subsection
        ? (subsection.querySelector('[data-slot="collapsible-panel"]') ?? subsection)
        : item.tier === 3
          ? target?.querySelector('[data-slot="collapsible-panel"]')
          : target;
      const first = content?.querySelector<HTMLElement>(
        '[role="combobox"]:not([disabled]), [role="slider"], input:not([type="hidden"]):not([hidden]):not([disabled]), [data-slot="button"]:not([disabled]), [data-slot="collapsible-trigger"]',
      );
      first?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [item.id, item.tier, request, open]);
  const content = <Panel key={request?.id === item.id ? request.item : undefined} />;
  const summary = item.summary?.(state);
  return (
    <div
      ref={section}
      data-inspector-section={item.id}
      data-section-tier={item.tier}
      data-body-card={item.tab === "body" || undefined}
    >
      {item.tier === 3 ? (
        <Collapsible id={item.id} className="core-section" open={open} onOpenChange={onOpenChange}>
          <h3>
            <CollapsibleTrigger aria-label={item.title} aria-description={summary}>
              {item.title}
              {summary && <span className="inspector-card-summary">{summary}</span>}
            </CollapsibleTrigger>
          </h3>
          <CollapsiblePanel>{content}</CollapsiblePanel>
        </Collapsible>
      ) : (
        <section aria-label={item.title}>
          {!item.hideTitle && <h3>{item.title}</h3>}
          {content}
        </section>
      )}
    </div>
  );
}

export function Inspector({
  state,
  store,
  session,
  panels,
  exportResult,
  tools,
  hidden,
  onResize,
}: {
  state: WindowState;
  store: WindowStore;
  session: WindowSession;
  panels: readonly PanelRegistration[];
  exportResult?: ReactNode;
  tools?: ReactNode;
  hidden: boolean;
  onResize?: (width: number) => void;
}) {
  const subjectId = useId();
  const selection = state.document?.parts.find((entry) => entry.id === state.selection);
  const sections = visibleInspectorPanels(state, panels).sort(
    (a, b) => (a.order ?? 0) - (b.order ?? 0),
  );
  const tabs = stageTabs[state.stage].filter((entry) =>
    sections.some((item) => item.tab === entry),
  );
  const tab = tabs.find((entry) => entry === state.tab) ?? tabs[0];
  const scope = inspectorScope(tab);
  const part = scope === "part" ? selection : undefined;
  const author = state.selectionAuthor;
  const label = scope === "part" ? part?.label : (state.document?.label ?? "Character");
  const draft = state.inspect?.proposals.find((proposal) => proposal.status === "draft");
  const area = `${state.stage}:${tab}`;
  const request = state.inspectorSection;
  const [fold, setFold] = useState<{ area: string; request: typeof request; id: string | null }>({
    area,
    request,
    id: request?.id ?? null,
  });
  if (fold.area !== area || fold.request !== request)
    setFold({ area, request, id: request?.id ?? null });
  const scroller = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
  }, [area, part?.id, state.shapeMode]);
  useEffect(() => {
    const panel = scroller.current;
    if (!panel || !onResize) return;
    const observer = new ResizeObserver(() => {
      if (panel.offsetWidth) onResize(panel.offsetWidth);
    });
    observer.observe(panel);
    return () => observer.disconnect();
  }, [onResize]);
  return (
    <aside
      ref={scroller}
      className="shell-inspector"
      data-panel-interior
      aria-label="Inspector"
      hidden={hidden}
      data-shell-region
      tabIndex={-1}
    >
      {exportResult}
      <Tabs<InspectorTab>
        data-workshop-panel-tabs
        value={tab ?? null}
        onValueChange={(next) => {
          if (next) store.set({ tab: next, inspectorSection: null });
        }}
      >
        <div className="shell-inspector-top">
          <header data-inspector-scope={scope} data-part-selection={part ? "" : undefined}>
            <small>
              {part ? (
                author?.kind === "agent" ? (
                  <AgentSelectionLabel author={author} />
                ) : (
                  "Your selection"
                )
              ) : scope === "character" ? (
                "Whole character"
              ) : (
                "No part selected"
              )}
            </small>
            {label && (
              <h2>
                {state.document ? (
                  <Popover>
                    <PopoverTrigger
                      render={<ActionButton />}
                      aria-label={part ? "Rename selected part" : "Rename character"}
                      aria-describedby={subjectId}
                      title={part ? "Rename selected part" : "Rename character"}
                    >
                      <span id={subjectId}>
                        {part ? <PartSelectionIdentity part={part} /> : label}
                      </span>
                      <Chevron />
                    </PopoverTrigger>
                    <PopoverContent className="shell-menu">
                      <PopoverTitle>{part ? "Rename part" : "Rename character"}</PopoverTitle>
                      <NameEdit
                        key={`${part?.id ?? state.document.id}:${label}`}
                        partId={part?.id}
                        label={label}
                        session={session}
                        store={store}
                        disabled={state.inspect?.access.mode !== "writable"}
                        pending={!!draft}
                      />
                    </PopoverContent>
                  </Popover>
                ) : (
                  label
                )}
              </h2>
            )}
          </header>
          <TabsList aria-label="Inspector tabs">
            {tabs.map((entry) => (
              <TabsTab key={entry} value={entry}>
                {tabNames[entry]}
              </TabsTab>
            ))}
          </TabsList>
          {tools}
        </div>
        {draft && <VisibleDraftChanges />}
        {tabs.map((entry) => (
          <TabsPanel key={entry} value={entry}>
            {tab === entry && renderSections(entry)}
          </TabsPanel>
        ))}
      </Tabs>
    </aside>
  );

  function renderSections(entry: InspectorTab) {
    return sections.map((item) => {
      if (item.tab !== entry) return null;
      const initial = sections.find(
        (entry) => entry.tab === item.tab && entry.defaultOpen?.includes(state.stage),
      );
      const open = (fold.id ?? initial?.id) === item.id;
      return (
        <InspectorSection
          key={item.id}
          item={item}
          open={open}
          onOpenChange={(next) => setFold({ area, request, id: next ? item.id : "" })}
        />
      );
    });
  }
}
