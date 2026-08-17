/**
 * แหล่งความจริงเดียวของทุก action ในปลั๊กอิน
 *
 * action หนึ่งตัว -> ปุ่มในแผง + (ภายหลัง) command ของ Spell Book
 * เพิ่ม action ใหม่ = เพิ่ม object ใน src/actions/index.ts ที่เดียว
 */
export type ActionResult = {
  ok: boolean;
  message: string;
};

export type PluginAction = {
  /** ใช้เป็น commandID ของ Spell Book ด้วย ห้ามซ้ำ */
  id: string;
  /** ชื่อที่โชว์บนปุ่มและใน Spell Book */
  name: string;
  /** กลุ่มสำหรับจัดหมวดใน Spell Book */
  group: string;
  run: () => Promise<ActionResult>;
};
