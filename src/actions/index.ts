import type { PluginAction } from "./types";
import { addAdjustmentLayer } from "./addAdjustmentLayer";
import { moveToOutermostTrack } from "./moveToOutermostTrack";
import { findEdgeMisalignment } from "./findEdgeMisalignment";
import { clearIgnoredEdges } from "./clearIgnoredEdges";
import { listVideoEffects } from "./listVideoEffects";

/** ทุก action ของปลั๊กอิน — แผงและ Spell Book อ่านจากที่นี่ที่เดียว */
export const actions: PluginAction[] = [
  addAdjustmentLayer,
  moveToOutermostTrack,
  findEdgeMisalignment,
  clearIgnoredEdges,
  listVideoEffects,
];

export type { PluginAction, ActionResult, Finding } from "./types";
