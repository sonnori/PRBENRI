import type { PluginAction } from "./types";
import { addAdjustmentLayer } from "./addAdjustmentLayer";
import { moveToOutermostTrack } from "./moveToOutermostTrack";
import { findEdgeMisalignment } from "./findEdgeMisalignment";
import { listVideoEffects } from "./listVideoEffects";
import { probeBinMetadata } from "./probeBinMetadata";
import { mergeDuplicateBins } from "./mergeDuplicateBins";

/** ทุก action ของปลั๊กอิน — แผงและ Spell Book อ่านจากที่นี่ที่เดียว */
export const actions: PluginAction[] = [
  addAdjustmentLayer,
  moveToOutermostTrack,
  findEdgeMisalignment,
  listVideoEffects,
  mergeDuplicateBins,
  probeBinMetadata,
];

export type { PluginAction, ActionResult, Finding, FixResult } from "./types";
