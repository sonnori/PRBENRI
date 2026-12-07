import { BellIcon } from "./icons";
import type { PluginAction, ActionResult } from "./types";
import { clearIgnored } from "./lib/ignoreList";

export const clearIgnoredEdges: PluginAction = {
  id: "check.clearIgnored",
  name: "Clear Ignored Warnings",
  shortLabel: "ล้างที่ปิดไว้",
  icon: BellIcon,
  group: "Check",
  run: async (): Promise<ActionResult> => {
    const count = await clearIgnored();
    return {
      ok: true,
      message:
        count === 0
          ? "ไม่มีจุดที่ปิดเตือนไว้"
          : `เปิดเตือน ${count} จุดที่เคยปิดไว้กลับมาแล้ว`,
    };
  },
};
