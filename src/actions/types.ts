import type { IconProps } from "./icons";
import type { ComponentType } from "react";

/**
 * แหล่งความจริงเดียวของทุก action ในปลั๊กอิน
 *
 * action หนึ่งตัว -> ปุ่มในแผง + (ภายหลัง) command ของ Spell Book
 * เพิ่ม action ใหม่ = เพิ่ม object ใน src/actions/index.ts ที่เดียว
 */
/**
 * หนึ่งรายการในผลตรวจที่กดแล้วพาไปดูของจริงได้
 *
 * action ที่เป็น "ตัวตรวจ" ไม่ควรแก้อะไรเอง — รายงานแล้วให้ผู้ใช้
 * ไล่ยืนยันทีละจุด reveal จึงทำได้แค่พาไปยังจุดนั้น ไม่เปลี่ยนงาน
 */
export type Finding = {
  /** บรรทัดหัวของรายการ ควรขึ้นต้นด้วย timecode */
  label: string;
  /** รายละเอียดใต้ label หลายบรรทัดได้ */
  detail: string;
  reveal: () => Promise<void>;
  /** ถ้ามี แผงจะแสดงปุ่มปิดเตือนให้ สำหรับจุดที่ตั้งใจทำแบบนั้น */
  ignore?: () => Promise<void>;
  /**
   * ถ้ามี แผงจะแสดงปุ่มแก้ให้ โดยบังคับกดยืนยันอีกครั้งก่อนลงมือ
   * ตัวแก้ต้องทำในหนึ่ง transaction เสมอ ผู้ใช้จะได้ Cmd+Z กลับได้ครั้งเดียวจบ
   */
  fix?: () => Promise<FixResult>;
  /** ป้ายบนปุ่มแก้ ไม่ใส่ = "แก้" ใส่เมื่อสิ่งที่จะเกิดไม่ใช่การแก้ธรรมดา */
  fixLabel?: string;
  /** ข้อความเมื่อเอาเมาส์ชี้ปุ่มแก้ ควรบอกให้ชัดว่ากดแล้วเกิดอะไร */
  fixHint?: string;
};

export type FixResult = { ok: boolean; message: string };

export type ActionResult = {
  ok: boolean;
  message: string;
  /** ถ้ามี แผงจะแสดงเป็นลิสต์ที่กดได้ใต้ message */
  findings?: Finding[];
  /**
   * ถ้ามี แผงจะมีปุ่มลงมือรวดเดียวทั้งลิสต์ อยู่แถวเดียวกับปุ่มตรวจใหม่
   *
   * สำหรับงานที่ลิสต์ยาวเกินกว่าจะกดทีละรายการไหว กดแล้วตรวจใหม่ให้เอง
   * เพราะลิสต์ที่ค้างอยู่เป็นภาพก่อนลงมือ ใช้ต่อไม่ได้แล้ว
   */
  bulk?: { label: string; run: () => Promise<FixResult> };
  /** ถ้ามี แผงจะมีปุ่มเปิดเตือนที่ปิดไว้กลับมา เหนือลิสต์ */
  unsilence?: { count: number; run: () => Promise<void> };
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
