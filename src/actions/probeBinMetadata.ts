import { premierepro } from "../globals";
import { SlidersIcon } from "./icons";
import { writeLog } from "./lib/log";
import type { PluginAction, ActionResult } from "./types";

type AnyItem = any;

/**
 * สำรวจว่า UXP อ่านแท็กของ Watchtower บน bin ได้ไหม
 *
 * ฟีเจอร์รวม bin ซ้ำต้องแยกให้ออกว่า bin ไหนที่ Watchtower ผูกไว้ (ห้ามแตะ)
 * กับ bin ไหนเป็นของแปลกปลอมที่ควรยุบ สเปกเดิมอ่านจากไฟล์ .prproj ตรงๆ
 * ซึ่งเป็น gzip XML ที่ UXP แตกเองไม่ได้ ถ้าอ่านผ่าน Metadata API ได้ก็จบ
 * ไม่ต้องยุ่งกับไฟล์โปรเจกต์เลย
 *
 * ตัวนี้ไม่แก้อะไรทั้งนั้น อ่านอย่างเดียว
 */

const MARKER = "watchtower";
/** ตัวอย่าง metadata ที่เก็บไว้ดูโครงสร้าง เก็บไม่กี่ตัวพอ ไม่งั้นไฟล์บวม */
const SAMPLES = 3;
const SAMPLE_CHARS = 4000;

type BinInfo = {
  name: string;
  id: string;
  depth: number;
  childCount: number;
  project: string;
  xmp: string;
};

async function readMetadata(item: AnyItem): Promise<{ project: string; xmp: string }> {
  const meta = (premierepro as AnyItem).Metadata;
  let project = "";
  let xmp = "";
  try {
    project = (await meta.getProjectMetadata(item)) ?? "";
  } catch (e) {
    project = `<อ่านไม่ได้: ${String(e)}>`;
  }
  try {
    xmp = (await meta.getXMPMetadata(item)) ?? "";
  } catch (e) {
    xmp = `<อ่านไม่ได้: ${String(e)}>`;
  }
  return { project, xmp };
}

/** เดินทั้งต้นไม้ เก็บเฉพาะ bin */
async function collectBins(folder: AnyItem, depth: number, into: BinInfo[]) {
  const items: AnyItem[] = await folder.getItems();
  for (const item of items) {
    let asFolder: AnyItem = null;
    try {
      asFolder = premierepro.FolderItem.cast(item);
    } catch (e) {
      asFolder = null;
    }
    if (!asFolder) continue;

    const children: AnyItem[] = await asFolder.getItems();
    const { project, xmp } = await readMetadata(item);
    into.push({
      name: item.name,
      id: item.getId(),
      depth,
      childCount: children.length,
      project,
      xmp,
    });
    await collectBins(asFolder, depth + 1, into);
  }
}

async function run(): Promise<ActionResult> {
  const project = await premierepro.Project.getActiveProject();
  if (!project) return { ok: false, message: "ไม่มีโปรเจกต์เปิดอยู่" };

  const root = await project.getRootItem();
  const bins: BinInfo[] = [];
  try {
    await collectBins(root, 0, bins);
  } catch (e) {
    return { ok: false, message: `เดินโครงสร้างโปรเจกต์ไม่สำเร็จ: ${String(e)}` };
  }

  if (!bins.length) return { ok: false, message: "ไม่เจอ bin ในโปรเจกต์นี้" };

  const has = (b: BinInfo) =>
    (b.project + b.xmp).toLowerCase().includes(MARKER);
  const tagged = bins.filter(has);

  // ชื่อซ้ำ คือสิ่งที่ฟีเจอร์นี้ต้องไปจัดการ นับไว้ดูภาพรวมตั้งแต่ตอนนี้
  const byName = new Map<string, number>();
  for (const b of bins) byName.set(b.name, (byName.get(b.name) ?? 0) + 1);
  const dupes = [...byName.entries()]
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1]);

  const lines: string[] = [
    `bin ทั้งหมด: ${bins.length}`,
    `bin ที่มีคำว่า "${MARKER}" ใน metadata: ${tagged.length}`,
    "",
    `ชื่อที่ซ้ำกัน: ${dupes.length} ชื่อ`,
    ...dupes.slice(0, 40).map(([name, n]) => `  ${n} × ${name}`),
    "",
    "=== bin ทั้งหมด (ชื่อ | ลูก | มีแท็ก | ขนาด metadata) ===",
    ...bins.map(
      (b) =>
        `${"  ".repeat(b.depth)}${b.name} | ${b.childCount} | ` +
        `${has(b) ? "มีแท็ก" : "-"} | project ${b.project.length} ตัวอักษร, xmp ${b.xmp.length}`
    ),
  ];

  // เก็บตัวอย่างดิบไว้ดูว่าแท็กอยู่ตรงไหนในโครงสร้าง
  const samples = (tagged.length ? tagged : bins).slice(0, SAMPLES);
  for (const b of samples) {
    lines.push(
      "",
      `=== ตัวอย่าง: ${b.name} (${b.id}) ===`,
      "--- project metadata ---",
      b.project.slice(0, SAMPLE_CHARS),
      "--- xmp metadata ---",
      b.xmp.slice(0, SAMPLE_CHARS)
    );
  }

  let where = "";
  try {
    where = await writeLog("bin-probe.txt", lines);
  } catch (e) {
    return { ok: false, message: `เขียนไฟล์ผลไม่สำเร็จ: ${String(e)}` };
  }

  return {
    ok: true,
    message:
      `bin ${bins.length} อัน · ชื่อซ้ำ ${dupes.length} ชื่อ · ` +
      `มีแท็ก Watchtower ${tagged.length} อัน\nเขียนผลไว้ที่ ${where}`,
  };
}

export const probeBinMetadata: PluginAction = {
  id: "dev.probeBinMetadata",
  name: "สำรวจ metadata ของ bin",
  shortLabel: "Bin Probe",
  icon: SlidersIcon,
  group: "Dev",
  run,
};
