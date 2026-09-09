import { premierepro } from "../globals";
import type { PluginAction, ActionResult } from "./types";

type AnyItem = any;

/**
 * เครื่องมือ dev: หาสาเหตุว่าทำไม clone คลิปเสียงข้ามแทร็กไม่สำเร็จ
 *
 * ลองยิงจริงทีละแบบแล้วดูว่าแบบไหนลง เพื่อแยกให้ออกว่าเป็นเพราะ
 * "แทร็กปลายทางนั้นมีปัญหา" หรือ "clone เสียงไม่ได้เลยไม่ว่าไปไหน"
 */
export const debugAudioClone: PluginAction = {
  id: "dev.debugAudioClone",
  name: "🔬 Debug Audio Clone",
  group: "Dev",
  run: async (): Promise<ActionResult> => {
    const project = await premierepro.Project.getActiveProject();
    const sequence = await project.getActiveSequence();
    if (!sequence) return { ok: false, message: "ไม่พบ sequence" };

    const vCount = await sequence.getVideoTrackCount();
    const aCount = await sequence.getAudioTrackCount();
    const log: string[] = [];
    log.push(`วิดีโอ ${vCount} แทร็ก / เสียง ${aCount} แทร็ก`);

    // เก็บชื่อแทร็กเสียงไว้ดูว่าเป็นชนิดเดียวกันไหม
    const trackNames: string[] = [];
    for (let i = 0; i < aCount; i++) {
      const t = await sequence.getAudioTrack(i);
      const items = await t.getTrackItems(
        premierepro.Constants.TrackItemType.CLIP,
        false
      );
      trackNames.push(`  A${i + 1} "${t.name}" มี ${items.length} คลิป`);
    }
    log.push("แทร็กเสียง:", ...trackNames);

    // หาคลิปเสียงที่เลือกไว้
    let picked: AnyItem = null;
    let pickedTrack = -1;
    let pickedStart = 0;
    for (let i = 0; i < aCount && !picked; i++) {
      const t = await sequence.getAudioTrack(i);
      const items = await t.getTrackItems(
        premierepro.Constants.TrackItemType.CLIP,
        false
      );
      for (const it of items) {
        if (await it.getIsSelected()) {
          picked = it;
          pickedTrack = i;
          pickedStart = (await it.getStartTime()).ticksNumber;
          break;
        }
      }
    }

    if (!picked) {
      return { ok: false, message: log.join("\n") + "\n\n❌ ไม่ได้เลือกคลิปเสียงไว้" };
    }
    log.push(`เลือกคลิปเสียงบน A${pickedTrack + 1} (${await picked.getName()})`);

    const editor = premierepro.SequenceEditor.getEditor(sequence);
    const zero = premierepro.TickTime.createWithSeconds(0);

    /** clone ไปแทร็กเป้าหมายแล้วบอกว่าลงไหม */
    const tryClone = async (targetIndex: number, alignToVideo: boolean) => {
      const label = `A${targetIndex + 1} (alignToVideo=${alignToVideo})`;
      if (targetIndex === pickedTrack) return `  ${label}: ข้าม (ที่เดิม)`;

      const src = await (async () => {
        const t = await sequence.getAudioTrack(pickedTrack);
        const items = await t.getTrackItems(
          premierepro.Constants.TrackItemType.CLIP,
          false
        );
        for (const it of items) {
          if ((await it.getStartTime()).ticksNumber === pickedStart) return it;
        }
        return null;
      })();
      if (!src) return `  ${label}: หาคลิปต้นทางไม่เจอ`;

      try {
        project.lockedAccess(() => {
          project.executeTransaction((compound: AnyItem) => {
            compound.addAction(
              editor.createCloneTrackItemAction(
                src,
                zero,
                0,
                targetIndex - pickedTrack,
                alignToVideo,
                false
              )
            );
          }, `debug clone to ${label}`);
        });
      } catch (e) {
        return `  ${label}: ❌ โยน error — ${e}`;
      }

      const countNow = await sequence.getAudioTrackCount();
      if (targetIndex >= countNow) return `  ${label}: ❌ แทร็กไม่ถูกสร้าง (มี ${countNow})`;
      const t = await sequence.getAudioTrack(targetIndex);
      const items = await t.getTrackItems(
        premierepro.Constants.TrackItemType.CLIP,
        false
      );
      for (const it of items) {
        if ((await it.getStartTime()).ticksNumber === pickedStart) return `  ${label}: ✅ ลง`;
      }
      return `  ${label}: ❌ ไม่ลง (แทร็กนี้มี ${items.length} คลิป)`;
    };

    log.push("ผลการทดลอง:");
    // แทร็กติดกัน — ถ้าอันนี้ลง แปลว่า clone เสียงทำได้ ปัญหาอยู่ที่แทร็กปลายทาง
    log.push(await tryClone(Math.min(pickedTrack + 1, aCount - 1), false));
    // แทร็กล่างสุด แบบเดิมที่พัง
    log.push(await tryClone(aCount - 1, false));
    // แทร็กล่างสุด แต่เปลี่ยน alignToVideo
    log.push(await tryClone(aCount - 1, true));

    console.log(log.join("\n"));
    return { ok: true, message: log.join("\n") + "\n\n⚠️ กด Cmd+Z หลายครั้งเพื่อล้างของที่ทดลอง" };
  },
};
