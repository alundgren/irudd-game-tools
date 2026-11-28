import type { MotionPreview } from "@irudd/character";

type Rig = MotionPreview["rig"];
const names = new WeakMap<Rig, ReadonlyMap<string, { label: string; group: string }>>();
const minor =
  /\b(teeth|tooth|fang|tusk|nostril|iris|pupil|eye|lid|eyelid|brow|lash|membrane|feathers?)s?\b/i;
const anatomy: Readonly<Record<string, readonly string[]>> = {
  thigh: ["hip", "thigh midpoint", "thigh end"],
  shin: ["knee", "shin midpoint", "shin end"],
  foot: ["ankle", "foot midpoint", "toes"],
  "upper arm": ["shoulder", "upper arm midpoint", "upper arm end"],
  forearm: ["elbow", "forearm midpoint", "forearm end"],
  hand: ["wrist", "palm", "fingers"],
  wing: ["shoulder", "elbow", "wrist", "tip"],
};
const capital = (name: string) => name.charAt(0).toLocaleUpperCase() + name.slice(1);

export function minorJoint(label: string) {
  return minor.test(label);
}

export function jointNames(rig: Rig) {
  const known = names.get(rig);
  if (known) return known;
  const regions = [...(rig.regions?.values() ?? [])];
  const entries = new Map<string, { label: string; group: string }>();
  for (const [key, { address }] of rig.bindings) {
    if (!address.part) {
      entries.set(key, { label: "Whole skeleton", group: "Body" });
      continue;
    }
    const region = rig.regions?.get(address.part);
    const original = region?.part.label ?? address.part;
    const part = original.replace(/\b(leg|wing|arm|fin|tail|head) 1\b/i, (numbered, kind: string) =>
      regions.some(({ part }) => new RegExp(`\\b${kind} [2-9]\\d*\\b`, "i").test(part.label))
        ? numbered
        : kind,
    );
    const role = region?.role ?? "";
    const side = /^(left|right)\b/i.exec(part)?.[0] ?? "";
    const limb = /\b(leg|arm|wing|fin|tail|head)(?: \d+)?\b/i.exec(part)?.[0];
    const family =
      role === "thigh" || role === "shin" || role === "foot"
        ? "leg"
        : role === "upper arm" || role === "forearm" || role === "hand"
          ? "arm"
          : role === "wing"
            ? "wing"
            : "";
    const group = minorJoint(part)
      ? "More"
      : capital([side, limb ?? family].filter(Boolean).join(" ")) || "Body";
    const station = address.station;
    const landmark = anatomy[role]?.[station];
    const prefix = /^(left|right)(?: (?:leg|arm)(?: \d+)?)?/i.exec(part)?.[0] ?? "";
    let label = part;
    if (address.digit) label = `${part} ${address.digit} ${station + 1}`;
    else if (landmark && role === "wing") {
      const wingLandmark =
        station === (region?.bones.length ?? 4) - 1 && station > 0 ? "tip" : landmark;
      label = `${part} ${wingLandmark}`;
    } else if (landmark) label = [prefix, landmark].filter(Boolean).join(" ");
    else if (station > 0) label = `${part} ${station + 1}`;
    entries.set(key, { label: capital(label), group });
  }
  names.set(rig, entries);
  return entries;
}
