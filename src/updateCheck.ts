import { version as currentVersion } from "../package.json";

const REPO = "sonnori/PRBENRI";
const LATEST_RELEASE = `https://api.github.com/repos/${REPO}/releases/latest`;

export type UpdateInfo = {
  current: string;
  latest: string;
  pageUrl: string;
  /** ลิงก์ไฟล์ .ccx ถ้าแนบไว้กับ release */
  downloadUrl: string | null;
};

/** เทียบเวอร์ชันแบบ x.y.z ทีละส่วน ไม่เทียบเป็นสตริงเพราะ "0.0.9" > "0.0.10" */
function isNewer(latest: string, current: string): boolean {
  const toParts = (v: string) =>
    v.replace(/^v/i, "").split(".").map((n) => parseInt(n, 10) || 0);
  const a = toParts(latest);
  const b = toParts(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

/**
 * ถาม GitHub ว่ามีเวอร์ชันใหม่กว่าที่ติดตั้งอยู่ไหม
 *
 * คืน null เมื่อเป็นเวอร์ชันล่าสุดแล้ว หรือเมื่อถามไม่สำเร็จ —
 * การเช็คอัปเดตล้มเหลวไม่ควรไปรบกวนการใช้งานปกติ
 * (ไม่มีเน็ต, repo ยังไม่มี release, GitHub ล่ม ฯลฯ)
 */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  try {
    const res = await fetch(LATEST_RELEASE, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return null;

    const data = await res.json();
    const latest = String(data.tag_name ?? "").replace(/^v/i, "");
    if (!latest || !isNewer(latest, currentVersion)) return null;

    const ccx = (data.assets ?? []).find((a: any) =>
      String(a.name ?? "").endsWith(".ccx")
    );
    return {
      current: currentVersion,
      latest,
      pageUrl: data.html_url ?? `https://github.com/${REPO}/releases`,
      downloadUrl: ccx?.browser_download_url ?? null,
    };
  } catch (e) {
    console.log("เช็คอัปเดตไม่สำเร็จ:", e);
    return null;
  }
}

/**
 * เปิดลิงก์ในเบราว์เซอร์ — UXP ติดตั้ง .ccx เองไม่ได้ ต้องให้ผู้ใช้ดับเบิลคลิก
 *
 * อาร์กิวเมนต์ที่สองคือข้อความที่ UXP เอาไปโชว์ในกล่องขอความยินยอม ไม่ใช่ตัวเลือก
 */
export async function openInBrowser(url: string) {
  const { shell } = require("uxp") as typeof import("uxp");
  await shell.openExternal(url, "เปิดหน้าดาวน์โหลดเวอร์ชันใหม่ของ PRBENRI");
}

export { currentVersion };
