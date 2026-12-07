import { uxp } from "../../globals";

/**
 * รายการคำเตือนที่ผู้ใช้สั่งให้เงียบ
 *
 * เก็บเป็นไฟล์ในโฟลเดอร์ข้อมูลของปลั๊กอินเอง ไม่ใช่ในโปรเจกต์ Premiere
 * เพราะเป็นความเห็นของคนตัด ไม่ใช่ข้อมูลของงาน และต้องอยู่ข้ามการปิดเปิด
 *
 * กุญแจที่ใช้ตั้งใจให้ไม่มีเวลาสัมบูรณ์อยู่ด้วย จุดที่ปิดไว้จะได้ไม่กลับมา
 * เตือนใหม่ทุกครั้งที่มีการ ripple ด้านหน้าแล้วทั้ง timeline เลื่อน
 */
const FILE_NAME = "ignored-edges.json";

/** อ่านไฟล์ครั้งเดียวต่อการเปิดแผงหนึ่งครั้ง */
let cache: Set<string> | null = null;

async function entry(): Promise<any> {
  const folder = await (uxp as any).storage.localFileSystem.getDataFolder();
  try {
    return await folder.getEntry(FILE_NAME);
  } catch {
    // ยังไม่เคยปิดเตือนอะไรเลย ไฟล์จึงยังไม่มี
    return await folder.createFile(FILE_NAME, { overwrite: true });
  }
}

export async function loadIgnored(): Promise<Set<string>> {
  if (cache) return cache;
  try {
    const text = await (await entry()).read();
    const parsed = JSON.parse(text || "[]");
    cache = new Set<string>(Array.isArray(parsed) ? parsed : []);
  } catch (e) {
    // อ่านไม่ได้ก็แค่ไม่มีใครถูกปิดเตือน ไม่ควรทำให้ตัวตรวจใช้ไม่ได้
    console.error("อ่านรายการที่ปิดเตือนไม่ได้", e);
    cache = new Set<string>();
  }
  return cache;
}

async function persist(keys: Set<string>) {
  try {
    await (await entry()).write(JSON.stringify([...keys]));
  } catch (e) {
    console.error("บันทึกรายการที่ปิดเตือนไม่ได้", e);
  }
}

export async function addIgnored(key: string): Promise<void> {
  const keys = await loadIgnored();
  keys.add(key);
  await persist(keys);
}

/** คืนจำนวนที่ล้างไป */
export async function clearIgnored(): Promise<number> {
  const keys = await loadIgnored();
  const count = keys.size;
  keys.clear();
  await persist(keys);
  return count;
}
