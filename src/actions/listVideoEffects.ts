import { premierepro } from "../globals";
import { SlidersIcon } from "./icons";
import type { PluginAction, ActionResult } from "./types";

/**
 * เครื่องมือชั่วคราวสำหรับ dev: ดึงรายชื่อ video effect ทั้งหมดที่เครื่องนี้มี
 *
 * จำเป็นเพราะ VideoFilterFactory.createComponent() รับ "matchName"
 * (เช่น 'PR.ADBE Solarize', 'AE.ADBE Mosaic') ไม่ใช่ชื่อที่เห็นใน UI
 * เราต้องรู้ matchName ที่แท้จริงของ Transform กับ Camera Shake ก่อนถึงจะเขียน action จริงได้
 */
export const listVideoEffects: PluginAction = {
  id: "dev.listVideoEffects",
  name: "List Video Effects",
  shortLabel: "Effects",
  icon: SlidersIcon,
  group: "Dev",
  run: async (): Promise<ActionResult> => {
    const factory = premierepro.VideoFilterFactory;
    const matchNames = await factory.getMatchNames();
    const displayNames = await factory.getDisplayNames();

    // จับคู่ index ต่อ index — สอง array นี้เรียงตรงกัน
    const pairs = matchNames.map((matchName, i) => ({
      matchName,
      displayName: displayNames[i] ?? "(ไม่มีชื่อ)",
    }));

    console.log(`พบ video effect ทั้งหมด ${pairs.length} ตัว`);
    console.table(pairs);

    // คัดเฉพาะตัวที่เราตามหา
    const wanted = pairs.filter(({ displayName, matchName }) =>
      /transform|shake|กล้อง/i.test(`${displayName} ${matchName}`)
    );

    console.log("=== ตัวที่น่าจะใช่ ===");
    wanted.forEach(({ displayName, matchName }) =>
      console.log(`"${displayName}"  ->  ${matchName}`)
    );

    const summary = wanted
      .map(({ displayName, matchName }) => `${displayName} = ${matchName}`)
      .join("\n");

    return {
      ok: true,
      message:
        `เจอเอฟเฟกต์ ${pairs.length} ตัว (ดูทั้งหมดใน console)\n\n` +
        `ตัวที่ตรงกับ transform/shake:\n${summary || "— ไม่เจอ —"}`,
    };
  },
};
