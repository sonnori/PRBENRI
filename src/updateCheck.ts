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
 * ผลการถาม GitHub
 *
 * แยก "ล่าสุดแล้ว" ออกจาก "ถามไม่สำเร็จ" เพราะตอนผู้ใช้กดเช็คเอง
 * สองอย่างนี้ต้องบอกคนละแบบ ถ้าเน็ตล่มแล้วไปบอกว่าล่าสุดแล้วคือโกหก
 */
export type UpdateStatus =
  | { kind: "update"; info: UpdateInfo }
  | { kind: "current"; latest: string }
  | { kind: "failed" };

export async function fetchUpdateStatus(): Promise<UpdateStatus> {
  try {
    const res = await fetch(LATEST_RELEASE, {
      headers: { Accept: "application/vnd.github+json" },
    });
    if (!res.ok) return { kind: "failed" };

    const data = await res.json();
    const latest = String(data.tag_name ?? "").replace(/^v/i, "");
    if (!latest) return { kind: "failed" };
    if (!isNewer(latest, currentVersion)) return { kind: "current", latest };

    const ccx = (data.assets ?? []).find((a: any) =>
      String(a.name ?? "").endsWith(".ccx")
    );
    return {
      kind: "update",
      info: {
        current: currentVersion,
        latest,
        pageUrl: data.html_url ?? `https://github.com/${REPO}/releases`,
        downloadUrl: ccx?.browser_download_url ?? null,
      },
    };
  } catch (e) {
    // ไม่มีเน็ต, repo ยังไม่มี release, GitHub ล่ม — ไม่ควรรบกวนการใช้งาน
    console.log("เช็คอัปเดตไม่สำเร็จ:", e);
    return { kind: "failed" };
  }
}

/** ทางลัดสำหรับการเช็คอัตโนมัติตอนเปิดแผง ที่สนใจแค่ว่ามีของใหม่ไหม */
export async function checkForUpdate(): Promise<UpdateInfo | null> {
  const status = await fetchUpdateStatus();
  return status.kind === "update" ? status.info : null;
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
