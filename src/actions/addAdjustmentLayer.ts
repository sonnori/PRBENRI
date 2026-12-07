import { premierepro } from "../globals";
import { AdjustmentLayerIcon } from "./icons";
import type { PluginAction, ActionResult } from "./types";

/** matchName ที่ได้จากการ dump ด้วยปุ่ม List Video Effects บนเครื่องนี้ */
const TRANSFORM = "AE.ADBE Geometry2";

type AnyItem = any;

/** ช่วงเวลาต่อเนื่องหนึ่งก้อน = adjustment layer หนึ่งอัน */
type Group = {
  start: number;
  end: number;
  startTime: AnyItem;
  endTime: AnyItem;
  /** แทร็กสูงสุดที่คลิปในก้อนนี้อยู่ ใช้เป็นจุดเริ่มไล่ขึ้น */
  topTrack: number;
};

/**
 * จำชื่อ adjustment layer ที่เห็นตอนบอกผู้ใช้ให้ไปสร้าง
 *
 * ใช้เทียบว่าอันไหน "เพิ่งโผล่มาใหม่" ในการกดครั้งถัดไป จะได้รู้แน่ว่า
 * อันนั้นถูกสร้างตอน sequence ปัจจุบันเปิดอยู่ (Premiere ตั้งขนาดให้ตรงเอง)
 * ถ้าเดาจากชื่ออย่างเดียวอาจไปหยิบของเก่าจาก sequence คนละขนาดมาใช้
 */
let seenBeforePrompt: Set<string> | null = null;

/** ไล่เก็บ ProjectItem ทุกตัวในโปรเจกต์แบบ recursive */
async function allItems(folder: AnyItem, out: AnyItem[] = []): Promise<AnyItem[]> {
  for (const item of await folder.getItems()) {
    // FolderItem มี getItems() ส่วน ClipProjectItem ไม่มี — ใช้เป็นตัวแยกประเภท
    if (typeof item.getItems === "function") await allItems(item, out);
    else out.push(item);
  }
  return out;
}

/** ชื่อที่เราตั้งเองเมื่อรู้ขนาดแล้ว */
const sizedName = (res: string) => `Adjustment Layer ${res}`;

/** ชื่อเริ่มต้นที่ Premiere ตั้งให้ เช่น "Adjustment Layer" หรือ "Adjustment Layer 2" */
const hasDefaultName = (name: string) => /^adjustment layer(\s+\d+)?$/i.test(name);

/** ชื่อที่เราเคยตั้งไว้แล้ว ไม่ว่าขนาดไหน */
const hasSizedName = (name: string) => /^adjustment layer \d+x\d+$/i.test(name);

/** คลิปที่ถูก select อยู่ พร้อมเลข track ที่มันอยู่ */
async function getSelectedVideoClips(sequence: AnyItem) {
  const trackCount = await sequence.getVideoTrackCount();
  const selected: { item: AnyItem; trackIndex: number }[] = [];

  for (let i = 0; i < trackCount; i++) {
    const track = await sequence.getVideoTrack(i);
    const items = await track.getTrackItems(premierepro.Constants.TrackItemType.CLIP, false);
    for (const item of items) {
      if (await item.getIsSelected()) selected.push({ item, trackIndex: i });
    }
  }
  return selected;
}

/**
 * รวมคลิปที่เลือกเป็นก้อนตามความต่อเนื่องของเวลา
 *
 * คลิปที่ปลายชนกันพอดี (จบ == เริ่ม) หรือทับกัน ถือเป็นก้อนเดียว
 * ถ้าห่างกันจะแยกก้อน เพื่อไม่ให้ adjustment layer ไปคลุมคลิปที่ไม่ได้เลือก
 */
async function groupByContiguity(
  selected: { item: AnyItem; trackIndex: number }[]
): Promise<Group[]> {
  const ranges: Group[] = [];
  for (const { item, trackIndex } of selected) {
    const s = await item.getStartTime();
    const e = await item.getEndTime();
    ranges.push({
      start: s.ticksNumber,
      end: e.ticksNumber,
      startTime: s,
      endTime: e,
      topTrack: trackIndex,
    });
  }

  ranges.sort((a, b) => a.start - b.start);

  const groups: Group[] = [];
  for (const r of ranges) {
    const last = groups[groups.length - 1];
    if (last && r.start <= last.end) {
      // ต่อกันหรือทับกัน — ขยายก้อนเดิม
      if (r.end > last.end) {
        last.end = r.end;
        last.endTime = r.endTime;
      }
      last.topTrack = Math.max(last.topTrack, r.topTrack);
    } else {
      groups.push({ ...r });
    }
  }
  return groups;
}

/** true ถ้าแทร็กนี้มีของทับช่วง [start, end) อยู่ */
async function isTrackBusy(
  sequence: AnyItem,
  trackIndex: number,
  start: number,
  end: number,
  planned: { track: number; start: number; end: number }[]
): Promise<boolean> {
  // ของที่เราวางไปแล้วในรอบนี้ยังไม่ถูกนับใน getTrackItems เสมอไป เลยเช็คเองด้วย
  if (planned.some((p) => p.track === trackIndex && p.start < end && start < p.end)) {
    return true;
  }

  const track = await sequence.getVideoTrack(trackIndex);
  const items = await track.getTrackItems(premierepro.Constants.TrackItemType.CLIP, false);

  for (const item of items) {
    const s = (await item.getStartTime()).ticksNumber;
    const e = (await item.getEndTime()).ticksNumber;
    // สองช่วงทับกันเมื่อ แต่ละอันเริ่มก่อนที่อีกอันจะจบ
    if (s < end && start < e) return true;
  }
  return false;
}

export const addAdjustmentLayer: PluginAction = {
  id: "timeline.addAdjustmentLayer",
  name: "Add Adjustment Layer",
  shortLabel: "Adjustment",
  icon: AdjustmentLayerIcon,
  group: "Timeline",
  run: async (): Promise<ActionResult> => {
    const project = await premierepro.Project.getActiveProject();
    if (!project) return { ok: false, message: "ไม่พบโปรเจกต์ที่เปิดอยู่" };

    const sequence = await project.getActiveSequence();
    if (!sequence) return { ok: false, message: "ไม่พบ sequence ที่เปิดอยู่" };

    const selected = await getSelectedVideoClips(sequence);
    if (selected.length === 0) {
      return { ok: false, message: "ยังไม่ได้เลือกคลิปวิดีโอใน timeline" };
    }

    // API สร้าง adjustment layer เองไม่ได้ และอ่านขนาดของ project item ก็ไม่ได้
    // เลยผูกขนาดไว้กับ "ชื่อ" แทน: ตัวที่เราใช้จะถูกตั้งชื่อเป็น
    // "Adjustment Layer 3840x2160" ทำให้เลือกตัวที่ตรงกับ sequence ได้
    const frame = await sequence.getFrameSize();
    const res = `${Math.round(frame.width)}x${Math.round(frame.height)}`;
    const wanted = sizedName(res);

    const items = await allItems(await project.getRootItem());
    let adjItem = items.find((i) => i.name === wanted) ?? null;
    let renamedFrom: string | null = null;

    if (!adjItem) {
      // ยังไม่มีของขนาดนี้ — รับเอาตัวที่ผู้ใช้เพิ่งสร้างหลังจากเราบอกไป
      // เพราะ Premiere ตั้งขนาดตาม sequence ที่เปิดอยู่ตอนสร้างให้เอง
      const fresh = items.find(
        (i) => hasDefaultName(i.name) && !(seenBeforePrompt?.has(i.getId()) ?? false)
      );

      if (fresh && seenBeforePrompt) {
        project.lockedAccess(() => {
          project.executeTransaction((compound: AnyItem) => {
            compound.addAction(fresh.createSetNameAction(wanted));
          }, "Name adjustment layer by resolution");
        });
        renamedFrom = fresh.name;
        adjItem = fresh;
        seenBeforePrompt = null;
      }
    }

    if (!adjItem) {
      // จดไว้ว่าตอนนี้มีอะไรอยู่บ้าง เพื่อให้กดครั้งหน้ารู้ว่าอันไหนเพิ่งสร้าง
      seenBeforePrompt = new Set(
        items.filter((i) => hasDefaultName(i.name) || hasSizedName(i.name)).map((i) => i.getId())
      );
      const others = items.filter((i) => hasSizedName(i.name)).map((i) => i.name);
      return {
        ok: false,
        message:
          `ยังไม่มี "${wanted}" ในโปรเจกต์\n\n` +
          `สร้างที่ File → New → Adjustment Layer ตอนนี้เลย ` +
          `(Premiere จะตั้งขนาดตาม sequence นี้ให้เอง) แล้วกดปุ่มนี้อีกครั้ง — ` +
          `ผมจะตั้งชื่อให้เอง ครั้งต่อไปไม่ต้องทำอะไรอีก` +
          (others.length ? `\n\nที่มีอยู่แล้ว: ${others.join(", ")}` : ""),
      };
    }

    const groups = await groupByContiguity(selected);
    const editor = premierepro.SequenceEditor.getEditor(sequence);
    const zero = premierepro.TickTime.createWithSeconds(0);

    const planned: { track: number; start: number; end: number }[] = [];
    const placedItems: AnyItem[] = [];
    const report: string[] = [];

    for (const group of groups) {
      // ไล่ขึ้นไปหาแทร็กว่างเหนือคลิปที่เลือก
      const trackCount = await sequence.getVideoTrackCount();
      let targetTrack = trackCount; // ไม่เจอเลย = ใช้ index เกินจำนวน ให้ Premiere สร้างแทร็กใหม่
      for (let i = group.topTrack + 1; i < trackCount; i++) {
        if (!(await isTrackBusy(sequence, i, group.start, group.end, planned))) {
          targetTrack = i;
          break;
        }
      }
      const createdNewTrack = targetTrack >= trackCount;
      const duration = group.endTime.subtract(group.startTime);

      // ต้องแยกเป็นสอง transaction — ถ้ารวมกัน overwrite จะอ่าน in/out ค่าเก่า
      // เพราะ action ทั้งคู่ถูกสร้างพร้อมกันก่อนที่อันแรกจะมีผล ทำให้ได้ความยาวผิด
      //
      // ต้องสร้าง action ข้างใน lockedAccess เท่านั้น ถ้าสร้างข้างนอก
      // reference จะหมดอายุระหว่าง await แล้วโยน "The script object is no longer valid"
      project.lockedAccess(() => {
        project.executeTransaction((compound: AnyItem) => {
          // in/out point อยู่บน ClipProjectItem ไม่ใช่ ProjectItem ต้อง cast ก่อน
          const adjClip = premierepro.ClipProjectItem.cast(adjItem);
          compound.addAction(adjClip.createSetInOutPointsAction(zero, duration));
        }, "Trim Adjustment Layer");
      });

      project.lockedAccess(() => {
        project.executeTransaction((compound: AnyItem) => {
          compound.addAction(
            editor.createOverwriteItemAction(adjItem, group.startTime, targetTrack, 0)
          );
        }, "Add Adjustment Layer");
      });

      planned.push({ track: targetTrack, start: group.start, end: group.end });

      // หา trackItem ที่เพิ่งวาง เพื่อเอา component chain มาใส่เอฟเฟกต์
      const placedTrack = await sequence.getVideoTrack(targetTrack);
      const items = await placedTrack.getTrackItems(
        premierepro.Constants.TrackItemType.CLIP,
        false
      );
      let placed: AnyItem = null;
      for (const item of items) {
        if ((await item.getStartTime()).ticksNumber === group.start) placed = item;
      }

      if (!placed) {
        report.push(`V${targetTrack + 1} · ⚠️ วางแล้วแต่หาคลิปกลับไม่เจอ`);
        continue;
      }

      // ตรวจความยาวที่ได้จริง ถ้าไม่ตรงก็ยืด/หดปลายให้ตรงเป๊ะ
      // เชื่อค่าที่อ่านกลับมาเท่านั้น ไม่เชื่อว่า in/out จะให้ผลตามที่ขอ
      let actualEnd = (await placed.getEndTime()).ticksNumber;
      if (actualEnd !== group.end) {
        project.lockedAccess(() => {
          project.executeTransaction((compound: AnyItem) => {
            compound.addAction(placed.createSetEndAction(group.endTime));
          }, "Fit Adjustment Layer");
        });
        actualEnd = (await placed.getEndTime()).ticksNumber;
      }

      placedItems.push(placed);

      const wanted = duration.seconds;
      const got = (await placed.getDuration()).seconds;
      const exact = actualEnd === group.end;
      report.push(
        `V${targetTrack + 1} · ${got.toFixed(2)}s` +
          (exact ? "" : ` ⚠️ ขอ ${wanted.toFixed(2)}s`) +
          (createdNewTrack ? " (แทร็กใหม่)" : "")
      );
    }

    // ใส่ Transform ให้ทุกอันรวดเดียว — งาน async ให้เสร็จก่อนเข้าล็อก
    const chains = await Promise.all(placedItems.map((i) => i.getComponentChain()));
    const components = await Promise.all(
      placedItems.map(() => premierepro.VideoFilterFactory.createComponent(TRANSFORM))
    );

    // แทรกที่ตำแหน่ง 0 แทนการต่อท้าย — Premiere ตรึง Motion/Opacity/Time Remapping
    // ไว้บนสุดเสมอ Transform จึงไปอยู่ใต้สามอันนั้น แต่เป็นอันแรกของเอฟเฟกต์ที่ใส่เอง
    // (ตรวจแล้วกับ Premiere 27.0.0) ซึ่งจะมีผลจริงเมื่อใส่หลายเอฟเฟกต์ในอนาคต
    project.lockedAccess(() => {
      project.executeTransaction((compound: AnyItem) => {
        chains.forEach((chain, i) => {
          compound.addAction(chain.createInsertComponentAction(components[i], 0));
        });
      }, "Add Transform");
    });

    return {
      ok: true,
      message:
        `วาง Adjustment Layer ${groups.length} อัน จาก ${selected.length} คลิปที่เลือก\n` +
        (renamedFrom ? `ตั้งชื่อ "${renamedFrom}" → "${wanted}" ให้แล้ว\n` : "") +
        `ใช้ "${wanted}" · sequence ${res}\n` +
        report.join("\n") +
        `\nใส่ Transform แล้ว`,
    };
  },
};
