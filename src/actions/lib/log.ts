/**
 * เขียนบันทึกลงโฟลเดอร์ข้อมูลของปลั๊กอิน
 *
 * แผงกว้างไม่พอจะโชว์ข้อมูลยาวๆ และคอนโซลของ UXP ต้องเปิด UDT ถึงจะเห็น
 * ไฟล์ในโฟลเดอร์ข้อมูลเปิดจาก Finder หรืออ่านจาก terminal ได้ตรงๆ
 */
export async function writeLog(name: string, lines: string[]): Promise<string> {
  const { storage } = require("uxp") as typeof import("uxp");
  const folder = await storage.localFileSystem.getDataFolder();
  const file = await folder.createFile(name, { overwrite: true });
  await file.write(
    [`เวลา: ${new Date().toISOString()}`, ...lines].join("\n") + "\n"
  );
  return file.nativePath;
}
