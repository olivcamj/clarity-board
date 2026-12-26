// data/labels.ts — label key → display name + badge tone

import type { LabelDef, LabelKey } from "@/types/task";
import demoData from "../lib/demo/demo-data.json";

export const LABELS: Record<LabelKey, LabelDef> = {
  design:   { name: "Design",   tone: "plum"  },
  frontend: { name: "Frontend", tone: "slate" },
  backend:  { name: "Backend",  tone: "ok"    },
  infra:    { name: "Infra",    tone: "warn"  },
  research: { name: "Research", tone: "info"  },
  bug:      { name: "Bug",      tone: "bad"   },
};

/** Person-id → display name for the demo dataset. Replace with your real user lookup. */
export const PEOPLE_BY_ID: Record<string, string> = Object.fromEntries(
  demoData.members.map(member => [member.id, member.name]),
);

export const personName = (id: string): string => PEOPLE_BY_ID[id] ?? id;
