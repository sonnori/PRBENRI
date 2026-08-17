import type { PluginAction } from "./types";
import { listVideoEffects } from "./listVideoEffects";
import { addAdjustmentLayer } from "./addAdjustmentLayer";

/** ทุก action ของปลั๊กอิน — แผงและ Spell Book อ่านจากที่นี่ที่เดียว */
export const actions: PluginAction[] = [addAdjustmentLayer, listVideoEffects];

export type { PluginAction, ActionResult } from "./types";
