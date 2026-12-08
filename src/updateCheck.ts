import { version as currentVersion } from "../package.json";

const REPO = "sonnori/PRBENRI";
const LATEST_RELEASE = `https://api.github.com/repos/${REPO}/releases/latest`;

export type UpdateInfo = {
  current: string;
  latest: string;
  pageUrl: string;
  /** ลิงก์ไฟล์ .ccx ถ้าแนบไว้กับ release */
  downloadUrl: string | null;
  /** ไฟล์ทั้งหมดที่แนบมากับ release: ชื่อไฟล์ → ลิงก์ดาวน์โหลด */
  assets: Record<string, string>;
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

    const assets: Record<string, string> = {};
    for (const a of data.assets ?? []) {
      if (a?.name && a?.browser_download_url) {
        assets[String(a.name)] = String(a.browser_download_url);
      }
    }
    const ccx = Object.keys(assets).find((n) => n.endsWith(".ccx"));

    return {
      kind: "update",
      info: {
        current: currentVersion,
        latest,
        pageUrl: data.html_url ?? `https://github.com/${REPO}/releases`,
        downloadUrl: ccx ? assets[ccx] : null,
        assets,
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
 * เปิดลิงก์ในเบราว์เซอร์
 *
 * อาร์กิวเมนต์ที่สองคือข้อความที่ UXP เอาไปโชว์ในกล่องขอความยินยอม ไม่ใช่ตัวเลือก
 */
export async function openInBrowser(url: string) {
  const { shell } = require("uxp") as typeof import("uxp");
  await shell.openExternal(url, "เปิดหน้าดาวน์โหลดเวอร์ชันใหม่ของ PRBENRI");
}

export type InstallResult = { ok: boolean; message: string };

/**
 * โหลด .ccx มาเองแล้วส่งต่อให้ตัวติดตั้งของ Adobe (UPIA)
 *
 * ปลั๊กอินติดตั้งตัวเองไม่ได้ โฟลเดอร์ปลั๊กอินเป็นของ UPIA ที่ดูแล PluginsInfo.json
 * อยู่ เขียนทับตรงๆ แล้ว Premiere จะไม่โหลดให้ ทางที่ใกล้ที่สุดคือโหลดไฟล์มาวางไว้
 * แล้วสั่งเปิด ให้ OS ส่งต่อให้ UPIA เอง ผู้ใช้จะเห็นกล่องติดตั้งของ Adobe เลย
 * ข้ามทั้งเบราว์เซอร์และ Finder
 *
 * ถ้าโหลดเองไม่สำเร็จจะถอยไปเปิดเบราว์เซอร์ให้ เพื่อให้ยังอัปเดตได้ด้วยมือ
 */
export async function downloadAndInstall(
  info: UpdateInfo
): Promise<InstallResult> {
  if (!info.downloadUrl) {
    await openInBrowser(info.pageUrl);
    return { ok: false, message: "release นี้ไม่มีไฟล์ .ccx แนบไว้ · เปิดหน้า release ให้แล้ว" };
  }

  try {
    const res = await fetch(info.downloadUrl);
    if (!res.ok) throw new Error(`GitHub ตอบ ${res.status}`);

    const bytes = await res.arrayBuffer();
    // ถ้า redirect พลาดแล้วได้หน้า HTML มาแทน ขนาดจะเล็กผิดปกติ
    if (bytes.byteLength < 10000) {
      throw new Error(`ได้มาแค่ ${bytes.byteLength} ไบต์`);
    }

    const { storage, shell } = require("uxp") as typeof import("uxp");
    const folder = await storage.localFileSystem.getTemporaryFolder();
    const file = await folder.createFile(`PRBENRI-${info.latest}.ccx`, {
      overwrite: true,
    });
    await file.write(bytes, { format: storage.formats.binary });

    await shell.openPath(file.nativePath, `ติดตั้ง PRBENRI ${info.latest}`);
    return {
      ok: true,
      message: "โหลดเสร็จ · กล่องติดตั้งของ Adobe กำลังเปิด กด Install แล้วรีสตาร์ท Premiere",
    };
  } catch (e) {
    console.log("โหลด .ccx เองไม่สำเร็จ:", e);
    await openInBrowser(info.downloadUrl);
    return {
      ok: false,
      message: `โหลดเองไม่สำเร็จ (${String(e)}) · เปิดเบราว์เซอร์ให้แทน`,
    };
  }
}

export { currentVersion };
