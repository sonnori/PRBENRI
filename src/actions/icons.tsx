import React from "react";

/**
 * icon ของปุ่มใน panel
 *
 * ข้อจำกัดของ UXP ที่พิสูจน์มาแล้วบน Premiere 2027:
 * - ใช้ได้เฉพาะ <rect> <circle> <path d>; ห้าม <text> <defs> <use> gradient mask
 * - ห้ามวางไว้ใน <button> เพราะ UXP ทิ้ง element ลูกของ button
 * - fill ที่ React เซ็ตผ่าน prop ไม่มีผล ไม่ว่าจะเป็น currentColor, var()
 *   หรือเลขสีตรงๆ — ออกมาดำหมด
 *
 * เลยต้องประกอบ SVG เป็นสตริงแล้วให้ parser ของ UXP อ่าน fill ตั้งแต่แรก
 * วิธีนี้คือช่อง C ในแถบทดสอบ ซึ่งเป็นช่องเดียวที่เรนเดอร์รูปได้จริง
 *
 * หลักการออกแบบ: เงาร่างของแต่ละตัวต้องต่างกันชัดที่ 22px
 */
export type IconProps = { color: string };

const svg = (body: string, color: string, size: number) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${color}">${body}</svg>`;

const RawIcon = ({
  body,
  color,
  size = 22,
}: {
  body: string;
  color: string;
  size?: number;
}) => <span dangerouslySetInnerHTML={{ __html: svg(body, color, size) }} />;

/** แผ่นซ้อนกันแบบ isometric — เงาร่างเป็นข้าวหลามตัด */
const ADJUSTMENT =
  '<path d="M12 1.5 L23 7 L12 12.5 L1 7 Z"/>' +
  '<path d="M1 11.4 L3.6 10.1 L12 14.3 L20.4 10.1 L23 11.4 L12 17 Z"/>' +
  '<path d="M1 16 L3.6 14.7 L12 18.9 L20.4 14.7 L23 16 L12 21.6 Z"/>';

/** ลูกศรดันออกไปชนขอบบนและขอบล่าง */
const OUTERMOST =
  '<rect x="2" y="1.5" width="20" height="2.5"/>' +
  '<path d="M12 5.5 L17.5 11.5 L13.6 11.5 L13.6 12.5 L10.4 12.5 L10.4 11.5 L6.5 11.5 Z"/>' +
  '<path d="M12 18.5 L6.5 12.5 L10.4 12.5 L10.4 11.5 L13.6 11.5 L13.6 12.5 L17.5 12.5 Z"/>' +
  '<rect x="2" y="20" width="20" height="2.5"/>';

/** สไลเดอร์ — แท่งนอนพร้อมปุ่มเลื่อนคนละตำแหน่ง */
const SLIDERS =
  '<rect x="2" y="4.75" width="20" height="2.5"/>' +
  '<rect x="14.5" y="2" width="3.5" height="8"/>' +
  '<rect x="2" y="10.75" width="20" height="2.5"/>' +
  '<rect x="6" y="8" width="3.5" height="8"/>' +
  '<rect x="2" y="16.75" width="20" height="2.5"/>' +
  '<rect x="13" y="14" width="3.5" height="8"/>';

/** เส้นอ้างอิงตั้ง กับสองก้อนที่ขอบไม่ตรงกัน — ก้อนล่างยื่นเลยเส้นออกมา */
const EDGE_CHECK =
  '<rect x="10.5" y="1" width="2" height="22"/>' +
  '<rect x="13" y="3.5" width="9" height="6"/>' +
  '<rect x="6" y="14.5" width="16" height="6"/>';

/** สอง bin บนไหลลงรวมเป็น bin เดียวข้างล่าง — เงาร่างเป็นนาฬิกาทราย */
const MERGE_BINS =
  '<path d="M1 3 H5.5 L6.8 4.6 H10 V9.5 H1 Z"/>' +
  '<path d="M14 3 H18.5 L19.8 4.6 H23 V9.5 H14 Z"/>' +
  '<path d="M10.4 10.5 H13.6 V13.2 H16.2 L12 17.4 L7.8 13.2 H10.4 Z"/>' +
  '<path d="M3 18 H8 L9.3 19.6 H21 V23 H3 Z"/>';

/** กากบาท — ใช้เป็นปุ่มปิดเตือนในลิสต์ผลตรวจ */
const CLOSE =
  '<path d="M5 6.4 L6.4 5 L12 10.6 L17.6 5 L19 6.4 L13.4 12 L19 17.6 L17.6 19 L12 13.4 L6.4 19 L5 17.6 L10.6 12 Z"/>';

export const AdjustmentLayerIcon = ({ color }: IconProps) => (
  <RawIcon body={ADJUSTMENT} color={color} />
);
export const OutermostIcon = ({ color }: IconProps) => (
  <RawIcon body={OUTERMOST} color={color} />
);
export const SlidersIcon = ({ color }: IconProps) => (
  <RawIcon body={SLIDERS} color={color} />
);
export const EdgeCheckIcon = ({ color }: IconProps) => (
  <RawIcon body={EDGE_CHECK} color={color} />
);
export const MergeBinsIcon = ({ color }: IconProps) => (
  <RawIcon body={MERGE_BINS} color={color} />
);
export const CloseIcon = ({ color }: IconProps) => (
  <RawIcon body={CLOSE} color={color} size={12} />
);
