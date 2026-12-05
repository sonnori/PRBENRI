import React from "react";

/**
 * icon ของปุ่มใน panel
 *
 * UXP ไม่ใช่เบราว์เซอร์ SVG renderer รองรับแค่รูปทรงง่ายๆ
 * ใช้ได้: <rect> <circle> <path d> + แอตทริบิวต์ fill / fill-rule / stroke
 * ห้ามใช้: <text> <defs> <use> gradient mask
 *
 * สีต้องเป็นค่าสีตรงๆ เท่านั้น — ทดสอบบน Premiere 2027 แล้วทั้ง
 * fill="currentColor" และ fill="var(--x)" ตกเป็นสีดำทั้งคู่
 * เลยต้องรับสีมาเป็น prop จากชั้นบนที่คำนวณตามธีมไว้แล้ว
 *
 * และห้ามวาง icon ไว้ใน <button> เพราะ UXP ปฏิบัติกับ button เป็น widget
 * ของระบบที่รับแค่ข้อความ แล้วทิ้ง element ลูกที่เหลือ
 */
export type IconProps = { color: string };

const Svg = ({ color, children }: IconProps & { children: React.ReactNode }) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill={color}>
    {children}
  </svg>
);

/** ชั้นซ้อนกันสามชั้น + เครื่องหมายบวก */
export const AdjustmentLayerIcon = ({ color }: IconProps) => (
  <Svg color={color}>
    <rect x="2" y="4" width="20" height="3" />
    <rect x="2" y="10.5" width="20" height="3" />
    <rect x="2" y="17" width="11" height="3" />
    <rect x="16" y="16.5" width="6" height="2" />
    <rect x="18" y="14.5" width="2" height="6" />
  </Svg>
);

/** ลูกศรดันออกไปชนขอบบนและขอบล่าง */
export const OutermostIcon = ({ color }: IconProps) => (
  <Svg color={color}>
    <rect x="3" y="2" width="18" height="2" />
    <path d="M12 6 L16 10.5 L8 10.5 Z" />
    <path d="M12 18 L8 13.5 L16 13.5 Z" />
    <rect x="3" y="20" width="18" height="2" />
  </Svg>
);

/** สไลเดอร์สามแถว สื่อถึงการปรับแต่งเอฟเฟกต์ */
export const SlidersIcon = ({ color }: IconProps) => (
  <Svg color={color}>
    <rect x="2" y="5" width="20" height="2" />
    <rect x="14" y="2.5" width="3" height="7" />
    <rect x="2" y="11" width="20" height="2" />
    <rect x="6" y="8.5" width="3" height="7" />
    <rect x="2" y="17" width="20" height="2" />
    <rect x="16" y="14.5" width="3" height="7" />
  </Svg>
);
