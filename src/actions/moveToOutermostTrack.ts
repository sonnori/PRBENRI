import { premierepro } from "../globals";
import { OutermostIcon } from "./icons";
import type { PluginAction, ActionResult } from "./types";
import { copyEffects, type CopyReport } from "./lib/copyEffects";

type AnyItem = any;

type Picked = {
  item: AnyItem;
  trackIndex: number;
  start: number;
  end: number;
  name: string;
};

/**
 * หน่วยที่จะย้ายหนึ่งหน่วย
 *
 * คลิปที่ผูกภาพ-เสียงไว้ต้องนับเป็นหน่วยเดียว เพราะ clone หนึ่งครั้ง
 * จะขยับทั้งก้อน ถ้าเรียกแยกสองครั้งจะโคลนซ้ำแล้วทับของเดิม
 */
type Unit = { video?: Picked; audio?: Picked };

async function getSelected(sequence: AnyItem) {
  const video: Picked[] = [];
  const audio: Picked[] = [];

  const collect = async (track: AnyItem, trackIndex: number, into: Picked[]) => {
    const items = await track.getTrackItems(
      premierepro.Constants.TrackItemType.CLIP,
      false
    );
    for (const item of items) {
      if (!(await item.getIsSelected())) continue;
      into.push({
        item,
        trackIndex,
        start: (await item.getStartTime()).ticksNumber,
        end: (await item.getEndTime()).ticksNumber,
        name: await item.getName(),
      });
    }
  };

  const vCount = await sequence.getVideoTrackCount();
  for (let i = 0; i < vCount; i++) {
    await collect(await sequence.getVideoTrack(i), i, video);
  }

  const aCount = await sequence.getAudioTrackCount();
  for (let i = 0; i < aCount; i++) {
    await collect(await sequence.getAudioTrack(i), i, audio);
  }

  return { video, audio, vCount, aCount };
}

/**
 * จับคู่ภาพกับเสียงที่น่าจะเป็นคลิปเดียวกัน
 *
 * API ไม่มีวิธีถามว่าสองอันนี้ผูกกันอยู่ไหม เลยต้องเดาจาก
 * ชื่อเดียวกัน + เริ่มและจบเวลาเดียวกัน ซึ่งครอบคลุมกรณีคลิปที่ลากมาจาก
 * ไฟล์เดียวกันตามปกติ
 */
function pairUp(video: Picked[], audio: Picked[]): Unit[] {
  const units: Unit[] = [];
  const usedAudio = new Set<Picked>();

  for (const v of video) {
    const match = audio.find(
      (a) => !usedAudio.has(a) && a.start === v.start && a.end === v.end && a.name === v.name
    );
    if (match) usedAudio.add(match);
    units.push({ video: v, audio: match });
  }
  for (const a of audio) {
    if (!usedAudio.has(a)) units.push({ audio: a });
  }
  return units;
}

/** แทร็กนี้ว่างพอให้วางคลิปที่เลือกทั้งหมดไหม (ตัวที่เลือกเองไม่นับเป็นสิ่งกีดขวาง) */
async function trackIsFree(track: AnyItem, moving: Picked[]): Promise<boolean> {
  const items = await track.getTrackItems(
    premierepro.Constants.TrackItemType.CLIP,
    false
  );
  for (const existing of items) {
    if (await existing.getIsSelected()) continue;
    const s = (await existing.getStartTime()).ticksNumber;
    const e = (await existing.getEndTime()).ticksNumber;
    if (moving.some((m) => s < m.end && m.start < e)) return false;
  }
  return true;
}

export const moveToOutermostTrack: PluginAction = {
  id: "timeline.moveToOutermostTrack",
  name: "Move to Top/Bottom Most",
  shortLabel: "Outermost",
  icon: OutermostIcon,
  group: "Timeline",
  run: async (): Promise<ActionResult> => {
    const project = await premierepro.Project.getActiveProject();
    if (!project) return { ok: false, message: "ไม่พบโปรเจกต์ที่เปิดอยู่" };

    const sequence = await project.getActiveSequence();
    if (!sequence) return { ok: false, message: "ไม่พบ sequence ที่เปิดอยู่" };

    const { video, audio, vCount, aCount } = await getSelected(sequence);
    if (video.length === 0 && audio.length === 0) {
      return { ok: false, message: "ยังไม่ได้เลือกคลิปใน timeline" };
    }

    // ปลายทาง: วิดีโอเอาบนสุด เสียงเอาล่างสุด — ทั้งคู่คือ index สูงสุด
    let videoTarget = -1;
    if (video.length > 0) {
      const top = vCount - 1;
      videoTarget = (await trackIsFree(await sequence.getVideoTrack(top), video))
        ? top
        : vCount;
    }
    let audioTarget = -1;
    if (audio.length > 0) {
      const bottom = aCount - 1;
      audioTarget = (await trackIsFree(await sequence.getAudioTrack(bottom), audio))
        ? bottom
        : aCount;
    }

    const units = pairUp(video, audio).filter((u) => {
      const vMoves = u.video ? u.video.trackIndex !== videoTarget : false;
      const aMoves = u.audio ? u.audio.trackIndex !== audioTarget : false;
      return vMoves || aMoves;
    });

    if (units.length === 0) {
      return { ok: true, message: "ทุกคลิปที่เลือกอยู่ปลายทางแล้ว ไม่ต้องย้าย" };
    }

    const editor = premierepro.SequenceEditor.getEditor(sequence);
    const noTimeShift = premierepro.TickTime.createWithSeconds(0);

    // createCloneTrackItemAction โคลนเฉพาะ trackItem ที่ส่งเข้าไปเท่านั้น
    // ไม่ได้ลากคู่ที่ผูกกันไปด้วย ถึงจะรับ offset ทั้งสองฝั่งก็ตาม
    // เลยต้องยิงแยกฝั่งภาพและฝั่งเสียง
    //
    // alignToVideo ต้องเป็น true ไม่งั้นคลิปเสียงจะถูกวางผิดเวลา
    // (พิสูจน์ด้วย debugAudioClone: false = ลงแต่เลื่อน, true = ตรงเป๊ะ)
    project.lockedAccess(() => {
      project.executeTransaction((compound: AnyItem) => {
        for (const u of units) {
          if (u.video && u.video.trackIndex !== videoTarget) {
            compound.addAction(
              editor.createCloneTrackItemAction(
                u.video.item,
                noTimeShift,
                videoTarget - u.video.trackIndex,
                0,
                true,
                false
              )
            );
          }
          if (u.audio && u.audio.trackIndex !== audioTarget) {
            compound.addAction(
              editor.createCloneTrackItemAction(
                u.audio.item,
                noTimeShift,
                0,
                audioTarget - u.audio.trackIndex,
                true,
                false
              )
            );
          }
        }
      }, "Clone to outermost track");
    });

    // ไปหยิบคลิปมาใหม่สดๆ เสมอ reference เก่าหมดอายุข้าม await
    const findAt = async (trackIndex: number, start: number, isVideo: boolean) => {
      const count = isVideo
        ? await sequence.getVideoTrackCount()
        : await sequence.getAudioTrackCount();
      if (trackIndex >= count) return null;
      const track = isVideo
        ? await sequence.getVideoTrack(trackIndex)
        : await sequence.getAudioTrack(trackIndex);
      const items = await track.getTrackItems(
        premierepro.Constants.TrackItemType.CLIP,
        false
      );
      for (const it of items) {
        if ((await it.getStartTime()).ticksNumber === start) return it;
      }
      return null;
    };

    // ยืนยันว่า clone ลงปลายทางครบก่อน ถ้าไม่ครบห้ามลบของเดิม
    const missing: string[] = [];
    for (const u of units) {
      if (
        u.video &&
        u.video.trackIndex !== videoTarget &&
        !(await findAt(videoTarget, u.video.start, true))
      ) {
        missing.push(`ภาพ "${u.video.name}" ไม่ถึง V${videoTarget + 1}`);
      }
      if (
        u.audio &&
        u.audio.trackIndex !== audioTarget &&
        !(await findAt(audioTarget, u.audio.start, false))
      ) {
        missing.push(`เสียง "${u.audio.name}" ไม่ถึง A${audioTarget + 1}`);
      }
    }
    if (missing.length > 0) {
      return {
        ok: false,
        message:
          "clone ไม่ถึงปลายทาง จึงไม่ลบของเดิม (ตอนนี้มีของซ้ำ ให้กด Cmd+Z)\n" +
          missing.join("\n"),
      };
    }

    // ลอกเอฟเฟกต์จากตัวเดิมไปตัวที่ clone ก่อนลบ
    //
    // createCloneTrackItemAction สร้างคลิปใหม่จาก project item ไม่ได้ลอก
    // สถานะบน timeline มาด้วย เอฟเฟกต์ที่ใส่ไว้จึงหายถ้าไม่ทำขั้นนี้
    const totals: CopyReport = { effectsAdded: 0, paramsCopied: 0, failures: [] };
    const merge = (r: CopyReport) => {
      totals.effectsAdded += r.effectsAdded;
      totals.paramsCopied += r.paramsCopied;
      totals.failures.push(...r.failures);
    };

    // ลบของเดิม — หยิบใหม่จากตำแหน่งต้นทางที่จดไว้
    const originals: AnyItem[] = [];
    for (const u of units) {
      if (u.video && u.video.trackIndex !== videoTarget) {
        const found = await findAt(u.video.trackIndex, u.video.start, true);
        if (found) {
          const clone = await findAt(videoTarget, u.video.start, true);
          if (clone) merge(await copyEffects(project, found, clone, true));
          originals.push(found);
        }
      }
      if (u.audio && u.audio.trackIndex !== audioTarget) {
        const found = await findAt(u.audio.trackIndex, u.audio.start, false);
        if (found) {
          const clone = await findAt(audioTarget, u.audio.start, false);
          if (clone) merge(await copyEffects(project, found, clone, false));
          originals.push(found);
        }
      }
    }

    if (originals.length > 0) {
      // ทุกอย่างต้องอยู่ใน callback ของ createEmptySelection
      // selection ใช้ได้เฉพาะตอนที่ callback ยังทำงานอยู่ ถ้าดึงออกมาใช้ข้างนอก
      // addItem จะคืน false เงียบๆ เหมือนกฎของ lockedAccess
      //
      // originals ถูกหยิบมาสดๆ ก่อนหน้านี้แล้ว และไม่มี await คั่นจนถึงตรงนี้
      // reference จึงยังไม่หมดอายุ
      let added = 0;
      premierepro.TrackItemSelection.createEmptySelection((selection: AnyItem) => {
        for (const item of originals) {
          if (selection.addItem(item, true)) added++;
        }
        if (added === 0) return;

        project.lockedAccess(() => {
          project.executeTransaction((compound: AnyItem) => {
            compound.addAction(
              editor.createRemoveItemsAction(
                selection,
                false, // ripple = false ไม่ให้คลิปอื่นเลื่อนตาม
                premierepro.Constants.MediaType.ANY
              )
            );
          }, "Remove originals");
        });
      });

      if (added === 0) {
        return {
          ok: false,
          message: `ใส่คลิปลง selection ไม่ได้สักอัน (มี ${originals.length}) — ของเดิมยังอยู่`,
        };
      }
    }

    // ตรวจซ้ำว่าลบจริง ไม่งั้นต้องบอกว่ากลายเป็น copy
    let leftOver = 0;
    for (const u of units) {
      if (u.video && u.video.trackIndex !== videoTarget) {
        if (await findAt(u.video.trackIndex, u.video.start, true)) leftOver++;
      }
      if (u.audio && u.audio.trackIndex !== audioTarget) {
        if (await findAt(u.audio.trackIndex, u.audio.start, false)) leftOver++;
      }
    }
    if (leftOver > 0) {
      return {
        ok: false,
        message: `ย้ายไปปลายทางแล้ว แต่ลบของเดิมไม่ได้ ${leftOver} คลิป\nกลายเป็น copy ต้องลบเอง`,
      };
    }

    const pairs = units.filter((u) => u.video && u.audio).length;
    const parts: string[] = [];
    if (video.length > 0) {
      parts.push(`ภาพ → V${videoTarget + 1}${videoTarget >= vCount ? " (แทร็กใหม่)" : ""}`);
    }
    if (audio.length > 0) {
      parts.push(`เสียง → A${audioTarget + 1}${audioTarget >= aCount ? " (แทร็กใหม่)" : ""}`);
    }
    if (pairs > 0) parts.push(`(${pairs} ก้อนเป็นคลิปภาพ+เสียงผูกกัน)`);
    if (totals.effectsAdded > 0) parts.push(`ลอกเอฟเฟกต์ ${totals.effectsAdded} ตัว`);
    if (totals.failures.length > 0) {
      parts.push(`⚠️ ลอกค่าไม่ได้ ${totals.failures.length} ตัว (ดู console)`);
      console.log("ลอกไม่สำเร็จ:", totals.failures);
    }

    return { ok: true, message: `ย้าย ${units.length} ก้อน\n` + parts.join("\n") };
  },
};
