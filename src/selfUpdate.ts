import type { UpdateInfo } from "./updateCheck";

/**
 * ติดตั้งเวอร์ชันใหม่เองโดยไม่ผ่านตัวติดตั้งของ Adobe
 *
 * ทำได้เพราะปลั๊กอินที่ลงแล้วเป็นไฟล์ธรรมดาในโฟลเดอร์ธรรมดา และทะเบียนที่
 * Premiere อ่านตอนเปิดก็เป็น JSON ธรรมดา ไม่ได้ถูกล็อกอะไร เราจึงวางโฟลเดอร์
 * เวอร์ชันใหม่ข้างๆ ของเดิม แล้วชี้ทะเบียนไปที่ของใหม่
 *
 *   Plugins/External/com.prbenri.uxp_premierepro_0.0.27/   ← วางใหม่
 *   PluginsInfo/v1/premierepro.json                        ← ชี้ไปที่ใหม่
 *
 * ลำดับสำคัญมาก: เขียนโฟลเดอร์ใหม่ให้ครบก่อน ค่อยแตะทะเบียนเป็นขั้นสุดท้าย
 * ถ้าพังระหว่างทาง ทะเบียนยังชี้ของเดิมที่ใช้งานได้อยู่ ปลั๊กอินไม่ตาย
 */

const PLUGIN_ID = "com.prbenri.uxp_premierepro";

export type SelfUpdateResult = {
  ok: boolean;
  message: string;
  /** release ไม่มีไฟล์ให้อัปเอง ต้องถอยไปลง .ccx ผ่านตัวติดตั้งของ Adobe */
  needsManualInstall?: boolean;
};

type Fs = {
  writeFile(path: string, data: string | ArrayBuffer): Promise<number>;
  readFile(path: string, options?: { encoding?: string }): Promise<any>;
  mkdir(path: string, options?: { recursive?: boolean }): Promise<number>;
  readdir(path: string): Promise<string[]>;
  copyFile(src: string, dest: string): Promise<number>;
  lstat(path: string): Promise<any>;
  unlink(path: string): Promise<number>;
  rmdir(path: string): Promise<number>;
};

const fsp = () => require("fs") as unknown as Fs;

/**
 * เขียนบันทึกการอัปเดตลงโฟลเดอร์ข้อมูลของปลั๊กอิน
 *
 * แบนเนอร์กว้างไม่พอจะโชว์ path ยาวๆ และคอนโซลของ UXP ต้องเปิด UDT ถึงจะเห็น
 * ไฟล์ในโฟลเดอร์ข้อมูลอ่านจาก Finder หรือ terminal ได้ตรงๆ
 */
async function logDiag(lines: string[]) {
  try {
    const { storage } = require("uxp") as typeof import("uxp");
    const folder = await storage.localFileSystem.getDataFolder();
    const file = await folder.createFile("update-log.txt", { overwrite: true });
    await file.write(
      [`เวลา: ${new Date().toISOString()}`, ...lines].join("\n") + "\n"
    );
  } catch (e) {
    console.log("เขียน log ไม่ได้:", e);
  }
}

/**
 * ตัดตัวคั่นท้าย path ทิ้ง
 *
 * nativePath ของ UXP ลงท้ายด้วยสแลชเสมอ ถ้าปล่อยไว้ split จะได้ช่องว่าง
 * มาเป็นสมาชิกท้ายสุด แล้วการนับขึ้นข้างบนจะเพี้ยนไปหนึ่งชั้นทุกครั้ง
 */
function trimEnd(p: string): string {
  return p.replace(/[\\/]+$/, "");
}

/** ต่อ path ด้วยตัวคั่นของระบบที่กำลังรันอยู่ ดูจาก path ที่ UXP ให้มา */
function joiner(samplePath: string) {
  const sep = samplePath.includes("\\") ? "\\" : "/";
  return {
    sep,
    join: (...parts: string[]) => parts.join(sep),
    up: (p: string, levels = 1) => {
      const parts = p.split(sep);
      return parts.slice(0, parts.length - levels).join(sep);
    },
    last: (p: string) => p.split(sep).pop() ?? "",
  };
}

type Layout = {
  /** โฟลเดอร์ปลั๊กอินที่กำลังรันอยู่ */
  currentDir: string;
  /** โฟลเดอร์ External ที่เก็บปลั๊กอินทุกตัว */
  externalDir: string;
  /** ไฟล์ทะเบียนที่ Premiere อ่านตอนเปิด */
  registryPath: string;
  /** ทะเบียนที่อ่านมาได้แล้ว อ่านซ้ำไม่ได้แปลว่าเปล่าประโยชน์ */
  registry: any;
  path: ReturnType<typeof joiner>;
  /**
   * แปลง path ให้อยู่ในรูปที่ fs ของ UXP รับ
   *
   * รูปที่ใช้ได้ไม่เหมือนกันในแต่ละเครื่อง/แต่ละเวอร์ชัน path ของ macOS มี
   * ช่องว่างใน "Application Support" ซึ่งอาจต้องเข้ารหัสถ้า UXP มองเป็น URL
   * เลยหาเอาตอนรันว่ารูปไหนอ่านไฟล์ได้จริง แล้วใช้รูปนั้นกับทุกคำสั่งต่อจากนั้น
   */
  fsPath: (p: string) => string;
};

/** รูปแบบ path ที่ fs ของ UXP อาจรับ เรียงจากที่น่าจะใช่ที่สุด */
const PATH_FORMS: { name: string; of: (p: string) => string }[] = [
  { name: "bare", of: (p) => p },
  { name: "file:", of: (p) => `file:${p}` },
  { name: "file: encoded", of: (p) => `file:${encodeURI(p)}` },
  { name: "file://", of: (p) => `file://${p}` },
  { name: "file:// encoded", of: (p) => `file://${encodeURI(p)}` },
];

/**
 * หาที่อยู่ของทุกอย่างโดยไม่ฮาร์ดโค้ด home directory
 *
 * ถามตำแหน่งตัวเองจาก UXP ได้สองทาง ซึ่งให้ path คนละที่กัน:
 *
 *   Plugins/External/com.prbenri.uxp_premierepro_0.0.28       ← getPluginFolder
 *   PluginsStorage/PPRO/27/External/com.prbenri.../PluginData ← getDataFolder
 *
 * ทั้งคู่อยู่ใต้โฟลเดอร์ UXP เดียวกัน แค่คนละความลึก ลองทั้งสองทางเพราะ
 * getPluginFolder อาจคืน path เสมือนที่ fs เอาไปใช้ต่อไม่ได้
 */
async function findLayout(): Promise<Layout> {
  const fs = fsp();
  const { storage } = require("uxp") as typeof import("uxp");
  const lfs = storage.localFileSystem;

  const tried: string[] = [];
  const roots: { uxpDir: string; currentDir: string | null }[] = [];

  try {
    const pluginFolder = await lfs.getPluginFolder();
    const p: string = trimEnd(pluginFolder.nativePath);
    tried.push(`plugin=${p}`);
    roots.push({ uxpDir: joiner(p).up(p, 3), currentDir: p });
  } catch (e) {
    tried.push(`plugin=อ่านไม่ได้`);
  }

  try {
    const dataFolder = await lfs.getDataFolder();
    const p: string = trimEnd(dataFolder.nativePath);
    tried.push(`data=${p}`);
    // PluginData → com.prbenri... → External → 27 → PPRO → PluginsStorage → UXP
    roots.push({ uxpDir: joiner(p).up(p, 6), currentDir: null });
  } catch (e) {
    tried.push(`data=อ่านไม่ได้`);
  }

  for (const { uxpDir, currentDir } of roots) {
    const path = joiner(uxpDir);
    const registryPath = path.join(uxpDir, "PluginsInfo", "v1", "premierepro.json");
    for (const form of PATH_FORMS) {
      try {
        const raw = await fs.readFile(form.of(registryPath), { encoding: "utf-8" });
        const registry = JSON.parse(typeof raw === "string" ? raw : String(raw));
        if (!Array.isArray(registry?.plugins)) continue;
        await logDiag([
          `อ่านทะเบียนได้ด้วยรูปแบบ: ${form.name}`,
          `ทะเบียน: ${registryPath}`,
          ...tried,
        ]);
        return {
          currentDir: currentDir ?? findInstalledDir(registry, path, uxpDir),
          externalDir: path.join(uxpDir, "Plugins", "External"),
          registryPath,
          registry,
          path,
          fsPath: form.of,
        };
      } catch (e) {
        // รูปนี้ไม่ได้ ลองรูปถัดไป
      }
    }
  }

  // ไม่เจอเลย — บันทึก path ที่ลองไว้ จะได้รู้ว่าของจริงอยู่ไหนโดยไม่ต้องเดาอีก
  await logDiag(["หาทะเบียนไม่เจอ", ...tried]);
  throw new Error(`หาทะเบียนไม่เจอ · ดู update-log.txt`);
}

/** หาโฟลเดอร์ที่ลงไว้จากทะเบียน เผื่อ getPluginFolder ใช้ไม่ได้ */
function findInstalledDir(
  registry: any,
  path: ReturnType<typeof joiner>,
  uxpDir: string
): string {
  const entry = registry.plugins.find((p: any) => p?.pluginId === PLUGIN_ID);
  const token = String(entry?.path ?? "");
  const name = token.split("/").pop() ?? "";
  return path.join(uxpDir, "Plugins", "External", name);
}

/** โหลดเป็นข้อความ สำหรับไฟล์ที่ต้องอ่านเนื้อในก่อนเขียนลงดิสก์ */
async function downloadText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`โหลด ${url} ไม่ได้ (${res.status})`);
  return await res.text();
}

async function download(url: string, minBytes: number): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`โหลด ${url} ไม่ได้ (${res.status})`);
  const bytes = await res.arrayBuffer();
  // ถ้า redirect พลาดแล้วได้หน้า HTML มาแทน ขนาดจะเล็กผิดปกติ
  if (bytes.byteLength < minBytes) {
    throw new Error(`ไฟล์เล็กผิดปกติ ได้มา ${bytes.byteLength} ไบต์`);
  }
  return bytes;
}

export async function selfUpdate(info: UpdateInfo): Promise<SelfUpdateResult> {
  const need = ["index.html", "index.js", "manifest.json"];
  const missing = need.filter((n) => !info.assets[n]);
  if (missing.length) {
    return {
      ok: false,
      message: `release นี้ไม่มีไฟล์ ${missing.join(", ")} · ถอยไปลง .ccx`,
      needsManualInstall: true,
    };
  }

  const fs = fsp();

  // หาทะเบียนให้เจอก่อนทำอะไร ถ้าหาไม่เจอก็ถอยตั้งแต่ยังไม่เขียนอะไร
  let layout: Layout;
  try {
    layout = await findLayout();
  } catch (e) {
    return { ok: false, message: `อ่านทะเบียนปลั๊กอินไม่ได้ · ${String(e)}` };
  }
  const { path, fsPath, registry } = layout;

  const entry = registry.plugins.find((p: any) => p?.pluginId === PLUGIN_ID);
  if (!entry) {
    return { ok: false, message: `ไม่เจอ ${PLUGIN_ID} ในทะเบียน` };
  }

  // โหลดให้ครบทุกไฟล์ก่อน ถ้าขาดไฟล์ไหนจะได้ไม่ไปเขียนอะไรทิ้งไว้ครึ่งๆ
  let files: { html: ArrayBuffer; js: ArrayBuffer; manifest: string };
  try {
    const [html, js, manifest] = await Promise.all([
      download(info.assets["index.html"], 100),
      download(info.assets["index.js"], 10000),
      downloadText(info.assets["manifest.json"]),
    ]);
    files = { html, js, manifest };
  } catch (e) {
    return { ok: false, message: `โหลดไฟล์ไม่สำเร็จ (${String(e)})` };
  }

  // manifest ที่อยู่ใน .ccx ไม่เหมือนที่อยู่ใน dist/ — ตัวแพ็กแก้ id กับ host
  // อีกชั้น ถ้าปล่อย release ด้วยไฟล์ผิดตัว id จะไม่ตรงกับทะเบียน แล้ว
  // Premiere จะไม่โหลดปลั๊กอินให้เลย เช็คตรงนี้ก่อนแตะอะไรบนดิสก์
  try {
    const m = JSON.parse(files.manifest);
    if (m?.id !== PLUGIN_ID) {
      return {
        ok: false,
        message: `manifest ใน release ผิดตัว (id = ${m?.id}) · ไม่ติดตั้ง`,
      };
    }
    if (String(m?.version ?? "") !== info.latest) {
      return {
        ok: false,
        message: `manifest บอกเวอร์ชัน ${m?.version} แต่ release บอก ${info.latest} · ไม่ติดตั้ง`,
      };
    }
  } catch (e) {
    return { ok: false, message: `manifest ใน release อ่านไม่ออก (${String(e)})` };
  }

  // โฟลเดอร์ใหม่ชื่อเดียวกับที่ตัวติดตั้งของ Adobe จะตั้ง เผื่อวันหลังกลับไปลง .ccx
  const newDirName = `${PLUGIN_ID}_${info.latest}`;
  const newDir = path.join(layout.externalDir, newDirName);
  let previousDirName = "";

  try {
    await fs.mkdir(fsPath(newDir), { recursive: true });
    await fs.mkdir(fsPath(path.join(newDir, "assets")), { recursive: true });
    await fs.writeFile(fsPath(path.join(newDir, "index.html")), files.html);
    await fs.writeFile(fsPath(path.join(newDir, "assets", "index.js")), files.js);
    await fs.writeFile(fsPath(path.join(newDir, "manifest.json")), files.manifest);

    // ไอคอนไม่ได้อยู่ใน release ก๊อปจากของเดิมมา เปลี่ยนไอคอนต้องลง .ccx
    const iconsSrc = path.join(layout.currentDir, "icons");
    const iconsDst = path.join(newDir, "icons");
    await fs.mkdir(fsPath(iconsDst), { recursive: true });
    for (const name of await fs.readdir(fsPath(iconsSrc))) {
      await fs.copyFile(
        fsPath(path.join(iconsSrc, name)),
        fsPath(path.join(iconsDst, name))
      );
    }
  } catch (e) {
    // ทะเบียนยังไม่ถูกแตะ ของเดิมยังใช้ได้ปกติ
    return { ok: false, message: `เขียนไฟล์ไม่สำเร็จ (${String(e)}) · ของเดิมยังอยู่ครบ` };
  }

  // ขั้นสุดท้าย ชี้ทะเบียนไปที่ของใหม่
  // path ในทะเบียนใช้โทเคน $localPlugins ต้องคงรูปแบบนั้นไว้
  try {
    previousDirName = String(entry.path ?? "").split("/").pop() ?? "";
    entry.path = `$localPlugins/External/${newDirName}`;
    entry.versionString = info.latest;
    await fs.writeFile(fsPath(layout.registryPath), JSON.stringify(registry));
  } catch (e) {
    return {
      ok: false,
      message: `แก้ทะเบียนไม่สำเร็จ (${String(e)}) · ของเดิมยังใช้ได้`,
    };
  }

  // เก็บกวาดหลังอัปสำเร็จแล้ว ถ้าลบไม่ได้ก็ไม่เป็นไร การอัปเดตจบไปแล้ว
  const swept = await sweepOldVersions(fs, layout, previousDirName, newDirName);

  return {
    ok: true,
    message: `ติดตั้ง ${info.latest} แล้ว · ปิดแล้วเปิด Premiere ใหม่${swept}`,
  };
}

/** ลบไฟล์ทั้งโฟลเดอร์ UXP ไม่มีคำสั่งลบแบบ recursive มาให้ */
async function removeTree(fs: Fs, dir: string, layout: Layout): Promise<void> {
  const { path, fsPath } = layout;
  for (const name of await fs.readdir(fsPath(dir))) {
    const child = path.join(dir, name);
    try {
      await fs.unlink(fsPath(child));
    } catch (e) {
      // ลบแบบไฟล์ไม่ได้ แปลว่าน่าจะเป็นโฟลเดอร์
      await removeTree(fs, child, layout);
    }
  }
  await fs.rmdir(fsPath(dir));
}

/**
 * ลบโฟลเดอร์เวอร์ชันเก่า
 *
 * เก็บตัวก่อนหน้าไว้หนึ่งตัว เผื่อตัวใหม่โหลดไม่ขึ้นแล้วต้องชี้ทะเบียนกลับ
 * แตะเฉพาะโฟลเดอร์ที่ขึ้นต้นด้วย id ของปลั๊กอินนี้ ของคนอื่นไม่ยุ่ง
 */
async function sweepOldVersions(
  fs: Fs,
  layout: Layout,
  keepDirName: string,
  newDirName: string
): Promise<string> {
  const { path, fsPath, externalDir } = layout;
  // ไม่รู้ว่าตัวไหนคือตัวก่อนหน้า แปลว่าไม่มีทางถอย อย่าเพิ่งลบอะไร
  if (!keepDirName) return "";
  const removed: string[] = [];
  try {
    for (const name of await fs.readdir(fsPath(externalDir))) {
      if (!name.startsWith(`${PLUGIN_ID}_`)) continue;
      if (name === keepDirName || name === newDirName) continue;
      try {
        await removeTree(fs, path.join(externalDir, name), layout);
        removed.push(name);
      } catch (e) {
        console.log("ลบไม่ได้:", name, e);
      }
    }
  } catch (e) {
    console.log("อ่านโฟลเดอร์ External ไม่ได้:", e);
  }
  if (!removed.length) return "";
  await logDiag([`ลบเวอร์ชันเก่า ${removed.length} โฟลเดอร์`, ...removed]);
  return ` · ลบของเก่า ${removed.length} เวอร์ชัน`;
}

