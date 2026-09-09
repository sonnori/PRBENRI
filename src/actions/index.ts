import type { PluginAction } from "./types";
import { addAdjustmentLayer } from "./addAdjustmentLayer";
import { moveToOutermostTrack } from "./moveToOutermostTrack";
import { listVideoEffects } from "./listVideoEffects";
import { debugAudioClone } from "./debugAudioClone";

/** ทุก action ของปลั๊กอิน — แผงและ Spell Book อ่านจากที่นี่ที่เดียว */
export const actions: PluginAction[] = [
  addAdjustmentLayer,
  moveToOutermostTrack,
  listVideoEffects,
  debugAudioClone,
];

export type { PluginAction, ActionResult } from "./types";
