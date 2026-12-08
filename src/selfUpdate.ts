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
};

const fsp = () => require("fs") as unknown as Fs;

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
  path: ReturnType<typeof joiner>;
};

/**
 * หาที่อยู่ของทุกอย่างจากโฟลเดอร์ตัวเอง ไม่ฮาร์ดโค้ด home directory
 *
 *   .../Adobe/UXP/Plugins/External/com.prbenri.uxp_premierepro_0.0.26
 *                 └─ ขึ้นไป 3 ชั้นจะเจอ UXP ที่มี PluginsInfo อยู่ข้างใน
 */
async function findLayout(): Promise<Layout> {
  const { storage } = require("uxp") as typeof import("uxp");
  const folder = await storage.localFileSystem.getPluginFolder();
  const currentDir: string = folder.nativePath;
  const path = joiner(currentDir);

  const uxpDir = path.up(currentDir, 3);
  return {
    currentDir,
    externalDir: path.up(currentDir, 1),
    registryPath: path.join(uxpDir, "PluginsInfo", "v1", "premierepro.json"),
    path,
  };
}

async function readJson(fs: Fs, path: string): Promise<any> {
  const raw = await fs.readFile(path, { encoding: "utf-8" });
  return JSON.parse(typeof raw === "string" ? raw : String(raw));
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
  const layout = await findLayout();
  const { path } = layout;

  // อ่านทะเบียนก่อนทำอะไร ถ้ารูปแบบไม่ใช่อย่างที่คิดก็ถอยตั้งแต่ยังไม่เขียนอะไร
  let registry: any;
  try {
    registry = await readJson(fs, layout.registryPath);
  } catch (e) {
    return { ok: false, message: `อ่านทะเบียนปลั๊กอินไม่ได้ (${String(e)})` };
  }
  const list = registry?.plugins;
  if (!Array.isArray(list)) {
    return { ok: false, message: "ทะเบียนปลั๊กอินรูปแบบไม่ตรงที่คาด ไม่กล้าแก้" };
  }
  const entry = list.find((p: any) => p?.pluginId === PLUGIN_ID);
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

  try {
    await fs.mkdir(newDir, { recursive: true });
    await fs.mkdir(path.join(newDir, "assets"), { recursive: true });
    await fs.writeFile(path.join(newDir, "index.html"), files.html);
    await fs.writeFile(path.join(newDir, "assets", "index.js"), files.js);
    await fs.writeFile(path.join(newDir, "manifest.json"), files.manifest);

    // ไอคอนไม่ได้อยู่ใน release ก๊อปจากของเดิมมา เปลี่ยนไอคอนต้องลง .ccx
    const iconsSrc = path.join(layout.currentDir, "icons");
    const iconsDst = path.join(newDir, "icons");
    await fs.mkdir(iconsDst, { recursive: true });
    for (const name of await fs.readdir(iconsSrc)) {
      await fs.copyFile(path.join(iconsSrc, name), path.join(iconsDst, name));
    }
  } catch (e) {
    // ทะเบียนยังไม่ถูกแตะ ของเดิมยังใช้ได้ปกติ
    return { ok: false, message: `เขียนไฟล์ไม่สำเร็จ (${String(e)}) · ของเดิมยังอยู่ครบ` };
  }

  // ขั้นสุดท้าย ชี้ทะเบียนไปที่ของใหม่
  // path ในทะเบียนใช้โทเคน $localPlugins ต้องคงรูปแบบนั้นไว้
  try {
    entry.path = `$localPlugins/External/${newDirName}`;
    entry.versionString = info.latest;
    await fs.writeFile(layout.registryPath, JSON.stringify(registry));
  } catch (e) {
    return {
      ok: false,
      message: `แก้ทะเบียนไม่สำเร็จ (${String(e)}) · ของเดิมยังใช้ได้`,
    };
  }

  return {
    ok: true,
    message: `ติดตั้ง ${info.latest} แล้ว · ปิดแล้วเปิด Premiere ใหม่`,
  };
}

