import type { IconProps } from "./icons";
import type { ComponentType } from "react";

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
  /** ชื่อเต็ม ใช้ใน Spell Book และเป็น tooltip ของปุ่ม */
  name: string;
  /** ข้อความใต้ icon ควรสั้นพอให้อยู่ในช่องกริดได้โดยไม่ตัดคำ */
  shortLabel: string;
  /**
   * ภาพของปุ่ม
   *
   * เก็บเป็น component ไม่ใช่ element สำเร็จรูป เพราะต้องรับสีจากธีม
   * ตอนเรนเดอร์ (SVG ใน UXP รับได้แค่ค่าสีตรงๆ)
   */
  icon: ComponentType<IconProps>;
  /** กลุ่มสำหรับจัดหมวดในแผงและใน Spell Book */
  group: string;
  run: () => Promise<ActionResult>;
};
