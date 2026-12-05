/**
 * สีของแผง คำนวณใน JS ไม่พึ่ง CSS variable
 *
 * เหตุผล: ทดสอบบน Premiere 2027 แล้วพบว่า var() ใช้ได้เฉพาะใน CSS property
 * แต่ใช้ไม่ได้ในแอตทริบิวต์ fill ของ SVG — ค่าจะเป็นโมฆะแล้วตกเป็นสีดำ
 * เช่นเดียวกับ currentColor ที่ไม่สืบค่า color จาก CSS
 *
 * SVG รับได้แค่ค่าสีตรงๆ เลยต้องหาสีเองแล้วส่งเข้าไปเป็น prop
 */
export type Palette = {
  ink: string;
  surface: string;
  border: string;
  subtle: string;
  background: string;
};

const DARK: Palette = {
  ink: "#d8d8d8",
  surface: "#3c3c3c",
  border: "#565656",
  subtle: "#9a9a9a",
  background: "#232323",
};

const LIGHT: Palette = {
  ink: "#2d2d2d",
  surface: "#cfcfcf",
  border: "#a8a8a8",
  subtle: "#5e5e5e",
  background: "#ebebeb",
};

/** Premiere คืนค่าเป็น lightest | light | medium | dark | darkest */
export function paletteFor(theme: string | undefined): Palette {
  return theme && theme.startsWith("light") ? LIGHT : DARK;
}

export function currentTheme(): string {
  try {
    return (document as any).theme?.getCurrent?.() ?? "dark";
  } catch {
    return "dark";
  }
}
