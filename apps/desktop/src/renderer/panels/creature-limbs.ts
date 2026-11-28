import {
  armEnds,
  legEnds,
  legStyles,
  limbSides,
  wingPatterns,
  wingRibCounts,
  wingSurfaceStructures,
  type CreatureLimb,
} from "@irudd/document";
import type { Fields } from "./core-form-model.js";
import { seed } from "./core-form-model.js";

export function limbFields(
  f: Fields,
  l: Exclude<CreatureLimb, { kind: "wing" }>,
): () => CreatureLimb {
  const pairs = f.numeric("Pairs", l.pairs, 1, 6, 1),
    side = f.choose("Sides", limbSides, l.side),
    from = f.numeric(
      "Front attachment",
      l.from,
      0,
      1,
      0.01,
      "First attachment along the spine from head to tail",
    ),
    to = f.numeric(
      "Rear attachment",
      l.to,
      0,
      1,
      0.01,
      "Last attachment along the spine from head to tail",
    ),
    girth = f.numeric("Limb thickness", l.girth, 0.3, 3),
    muscle = f.numeric("Muscle", l.muscle, 0, 1.6);
  const placement = () => ({
    pairs: pairs(),
    side: side(),
    from: from(),
    to: to(),
    girth: girth(),
    muscle: muscle(),
  });
  switch (l.kind) {
    case "leg": {
      const style = f.choose("Leg joints", legStyles, l.style),
        end = f.choose("Foot", legEnds, l.end),
        digits = f.numeric("Toes", l.digits, 0, 5, 1),
        splay = f.numeric("Leg splay", l.splay, 0, 78);
      return () => ({
        ...placement(),
        kind: l.kind,
        style: style(),
        end: end(),
        digits: digits(),
        splay: splay(),
        fan: l.fan,
        ...(style() === "insect" && l.sockets ? { sockets: true } : {}),
      });
    }
    case "arm": {
      const end = f.choose("Hand", armEnds, l.end),
        length = f.numeric("Limb length", l.length, 0.08, 3),
        drop = f.numeric("Arm drop", l.drop, -80, 90),
        forward = f.numeric("Arm reach", l.forward, -80, 90),
        elbow = f.numeric("Elbow bend", l.elbow, 0, 150),
        digits = f.numeric("Fingers", l.digits, 1, 6, 1);
      return () => ({
        ...l,
        ...placement(),
        end: end(),
        length: length(),
        drop: drop(),
        forward: forward(),
        digits: digits(),
        elbow: elbow(),
      });
    }
    case "fin": {
      const length = f.numeric("Limb length", l.length, 0.05, 2),
        chord = f.numeric("Fin chord", l.chord, 0.03, 1),
        sweep = f.numeric("Fin sweep", l.sweep, -40, 80);
      return () => ({ ...l, ...placement(), length: length(), chord: chord(), sweep: sweep() });
    }
    case "tentacle": {
      const length = f.numeric("Limb length", l.length, 0.1, 3),
        curl = f.numeric("Curl", l.curl, -1, 1),
        droop = f.numeric("Droop", l.droop, -60, 90),
        forward = f.numeric("Reach forward", l.forward, -80, 90),
        fan = f.numeric("Fan angle", l.fan, 0, 240);
      return () => ({
        ...l,
        ...placement(),
        length: length(),
        curl: curl(),
        droop: droop(),
        forward: forward(),
        fan: fan(),
      });
    }
  }
}

type Wing = Extract<CreatureLimb, { kind: "wing" }>;

export function wingFields(
  shape: Fields,
  attachment: Fields,
  layout: Fields | undefined,
  wing: Wing,
  gesture?: Parameters<Fields["numeric"]>[6],
): () => Wing {
  const length = shape.numeric("Wing length", wing.length, 0.1, 4, 0.01, undefined, gesture),
    rise = shape.numeric("Wing rise", wing.rise, -30, 85),
    sweep = shape.numeric("Wing sweep", wing.sweep, -40, 70),
    chord = shape.numeric("Wing chord", wing.chord, 0.03, 1.5);
  const from = attachment.numeric(
      "Front attachment",
      wing.from,
      0,
      1,
      0.01,
      "First attachment along the spine from head to tail",
    ),
    to = attachment.numeric(
      "Rear attachment",
      wing.to,
      0,
      1,
      0.01,
      "Last attachment along the spine from head to tail",
    ),
    girth = attachment.numeric("Limb thickness", wing.girth, 0.3, 3),
    muscle = attachment.numeric("Muscle", wing.muscle, 0, 1.6);
  const geometry = () => ({
    kind: wing.kind,
    length: length(),
    rise: rise(),
    sweep: sweep(),
    chord: chord(),
    from: from(),
    to: to(),
    girth: girth(),
    muscle: muscle(),
  });
  if (!layout) return () => ({ ...wing, ...geometry() });
  const pairs = layout.numeric("Pairs", wing.pairs, 1, 6, 1),
    side = layout.choose("Sides", limbSides, wing.side),
    structure = layout.choose(
      "Wing structure",
      ["plain", ...wingSurfaceStructures] as const,
      wing.structure,
    ),
    pattern = layout.choose(
      "Wing pattern",
      wingPatterns,
      wing.structure === "plain" ? "none" : wing.pattern,
    ),
    ribs = layout.numeric("Ribs or feathers", wing.structure === "plain" ? 5 : wing.ribs, 2, 12, 1);
  return () => {
    const base = { ...geometry(), pairs: pairs(), side: side() };
    const kind = structure();
    if (kind === "plain") return { ...base, structure: kind };
    const [min, max] = wingRibCounts[kind];
    return {
      ...base,
      structure: kind,
      ribs: Math.max(min, Math.min(max, ribs())),
      bend: wing.structure === "plain" ? 0.4 : wing.bend,
      notch: wing.structure === "plain" ? 0.42 : wing.notch,
      point: wing.structure === "plain" ? 0.6 : wing.point,
      pattern: pattern(),
      seed: wing.structure === "plain" ? seed() : wing.seed,
    };
  };
}
