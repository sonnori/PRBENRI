import type { PluginAction } from "./types";
import { addAdjustmentLayer } from "./addAdjustmentLayer";
import { moveToOutermostTrack } from "./moveToOutermostTrack";
import { listVideoEffects } from "./listVideoEffects";

/** ทุก action ของปลั๊กอิน — แผงและ Spell Book อ่านจากที่นี่ที่เดียว */
export const actions: PluginAction[] = [
  addAdjustmentLayer,
  moveToOutermostTrack,
  listVideoEffects,
];

export type { PluginAction, ActionResult } from "./types";
