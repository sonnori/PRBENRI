import { premierepro } from "../globals";
import { EdgeCheckIcon } from "./icons";
import type { PluginAction, ActionResult, Finding, FixResult } from "./types";
import { loadIgnored, addIgnored, clearIgnored } from "./lib/ignoreList";

type AnyItem = any;

/**
 * ขอบที่ห่างจากพวกไม่เกินนี้ ถือว่า "ตั้งใจให้ตรงกันแต่พลาด"
 * ห่างกว่านี้ถือว่าตั้งใจวางคนละที่ ไม่รายงาน
 */
const TOLERANCE_FRAMES = 2;

/** กันลิสต์ยาวจนแผงใช้ไม่ได้ ถ้าเกินนี้จะบอกว่ามีอีกเท่าไร */
const MAX_FINDINGS = 50;

/** หน่วยเวลาภายในของ Premiere — คงที่ ไม่ขึ้นกับ frame rate */
const TICKS_PER_SECOND = 254016000000;

/** ขอบหนึ่งด้านของคลิปหนึ่งก้อน */
type Edge = {
  ticks: number;
  /** index ฐาน 0 ผู้ใช้เห็นเป็น V(index+1) */
  trackIndex: number;
  clipName: string;
  kind: "head" | "tail";
  /** เวลาเริ่มของคลิปเจ้าของขอบ ใช้ตามหาคลิปนี้อีกครั้งตอนผู้ใช้กดดู */
  clipStart: number;
};

/**
 * หา ticks ต่อเฟรมของ sequence
 *
 * typings บอกว่าอยู่ที่ SequenceSettings แต่เผื่อ runtime ไม่ตรง
 * เลยลองทาง sequence ตรงๆ ด้วย คืน 0 ถ้าอ่านไม่ได้เลย
 */
async function ticksPerFrameOf(sequence: AnyItem): Promise<number> {
  try {
    const settings = await sequence.getSettings();
    const rate = settings?.getVideoFrameRate?.();
    if (rate?.ticksPerFrame) return rate.ticksPerFrame;
  } catch {
    /* ลองทางถัดไป */
  }
  try {
    const rate = sequence.getVideoFrameRate?.();
    if (rate?.ticksPerFrame) return rate.ticksPerFrame;
  } catch {
    /* ยอมแพ้ */
  }
  return 0;
}

/**
 * timecode แบบ non-drop-frame
 *
 * sequence 29.97 ที่ตั้งเป็น drop-frame จะเห็นเลขต่างจากใน Premiere เล็กน้อย
 * ไม่ใช่ปัญหาเพราะกดรายการแล้ว playhead วิ่งไปเองด้วย ticks จริง
 */
function timecode(ticks: number, tpf: number, fps: number): string {
  const frames = Math.round(ticks / tpf);
  const round = Math.max(1, Math.round(fps));
  const pad = (n: number) => String(n).padStart(2, "0");
  const totalSeconds = Math.floor(frames / round);
  return [
    pad(Math.floor(totalSeconds / 3600)),
    pad(Math.floor(totalSeconds / 60) % 60),
    pad(totalSeconds % 60),
    pad(frames % round),
  ].join(":");
}

/** อ่านขอบทั้งหมดของทุกแทร็กวิดีโอ เรียงตามเวลา */
async function collectEdges(sequence: AnyItem): Promise<Edge[]> {
  const edges: Edge[] = [];
  const trackCount = await sequence.getVideoTrackCount();

  for (let t = 0; t < trackCount; t++) {
    const track = await sequence.getVideoTrack(t);
    const items = await track.getTrackItems(
      premierepro.Constants.TrackItemType.CLIP,
      false
    );

    // ยิงพร้อมกันทั้งแทร็ก เรียงทีละก้อนช้าเกินไปใน sequence ใหญ่ๆ
    const clips = await Promise.all(
      items.map(async (item: AnyItem) => ({
        start: (await item.getStartTime()).ticksNumber,
        end: (await item.getEndTime()).ticksNumber,
        name: await item.getName(),
      }))
    );

    for (const clip of clips) {
      edges.push({
        ticks: clip.start,
        trackIndex: t,
        clipName: clip.name,
        kind: "head",
        clipStart: clip.start,
      });
      edges.push({
        ticks: clip.end,
        trackIndex: t,
        clipName: clip.name,
        kind: "tail",
        clipStart: clip.start,
      });
    }
  }

  return edges.sort((a, b) => a.ticks - b.ticks);
}

/**
 * จับขอบที่อยู่ใกล้กันเป็นกลุ่มเดียว
 *
 * วัดระยะจากขอบแรกของกลุ่มเสมอ ไม่ใช่จากขอบก่อนหน้า ไม่งั้นขอบที่เรียงกัน
 * ห่างทีละเฟรมจะลากกลุ่มยาวไปเรื่อยๆ จนกินทั้ง timeline
 */
function clusterEdges(edges: Edge[], toleranceTicks: number): Edge[][] {
  const clusters: Edge[][] = [];
  let current: Edge[] = [];

  for (const edge of edges) {
    if (current.length === 0 || edge.ticks - current[0].ticks <= toleranceTicks) {
      current.push(edge);
    } else {
      clusters.push(current);
      current = [edge];
    }
  }
  if (current.length > 0) clusters.push(current);

  return clusters;
}

/** เวลาที่ขอบส่วนใหญ่ในกลุ่มใช้ร่วมกัน = จุดที่น่าจะตั้งใจ เสมอกันให้เอาตัวที่มาก่อน */
function dominantTicks(cluster: Edge[]): number {
  const counts = new Map<number, number>();
  for (const edge of cluster) {
    counts.set(edge.ticks, (counts.get(edge.ticks) ?? 0) + 1);
  }

  let best = cluster[0].ticks;
  let bestCount = -1;
  for (const [ticks, count] of counts) {
    if (count > bestCount || (count === bestCount && ticks < best)) {
      best = ticks;
      bestCount = count;
    }
  }
  return best;
}

/**
 * พาผู้ใช้ไปยังจุดที่รายงาน แล้วเลือกคลิปที่หลุดไว้ให้
 *
 * ตามหาคลิปใหม่ด้วยเวลาเริ่มแทนที่จะเก็บ reference ไว้ เพราะระหว่างนี้
 * ผู้ใช้อาจแก้ timeline ไปแล้ว และ reference ของ Premiere ก็หมดอายุง่าย
 */
function revealer(ticks: number, clips: Array<{ trackIndex: number; clipStart: number }>) {
  return async () => {
    const project = await premierepro.Project.getActiveProject();
    if (!project) return;
    const sequence = await project.getActiveSequence();
    if (!sequence) return;

    await sequence.setPlayerPosition(
      premierepro.TickTime.createWithTicks(String(ticks))
    );

    const found: AnyItem[] = [];
    for (const want of clips) {
      const track = await sequence.getVideoTrack(want.trackIndex);
      const items = await track.getTrackItems(
        premierepro.Constants.TrackItemType.CLIP,
        false
      );
      for (const item of items) {
        if ((await item.getStartTime()).ticksNumber === want.clipStart) {
          found.push(item);
          break;
        }
      }
    }
    if (found.length === 0) return;

    // selection ใช้ได้เฉพาะใน callback ห้ามมี await คั่นข้างใน
    premierepro.TrackItemSelection.createEmptySelection((selection: AnyItem) => {
      for (const item of found) selection.addItem(item, true);
      sequence.setSelection(selection);
    });
  };
}

/** คลิปหนึ่งก้อนที่ต้องขยับ พร้อมข้อมูลพอให้ตามหามันเจออีกครั้ง */
type Target = { trackIndex: number; clipStart: number; kind: "head" | "tail" };

async function findByStart(
  sequence: AnyItem,
  trackIndex: number,
  startTicks: number
): Promise<AnyItem | null> {
  const track = await sequence.getVideoTrack(trackIndex);
  const items = await track.getTrackItems(
    premierepro.Constants.TrackItemType.CLIP,
    false
  );
  for (const item of items) {
    if ((await item.getStartTime()).ticksNumber === startTicks) return item;
  }
  return null;
}

/**
 * ขยับขอบที่หลุดให้ไปตรงกับพวก
 *
 * createSetStartAction / createSetEndAction ตั้งเวลาของขอบใน sequence ตรงๆ
 * ทั้งหมดอยู่ใน transaction เดียว ผู้ใช้จึง Cmd+Z กลับได้ครั้งเดียวจบ
 *
 * อ่านค่ากลับมาเทียบของเดิมด้วย เพราะ Premiere อาจไม่ยอมขยับเมื่อไม่มี media
 * เหลือให้ยืด และยังบอกได้ด้วยว่ามันตัดขอบให้ หรือลากทั้งก้อนไป
 */
function fixer(base: number, targets: Target[]) {
  return async (): Promise<FixResult> => {
    const project = await premierepro.Project.getActiveProject();
    if (!project) return { ok: false, message: "ไม่พบโปรเจกต์ที่เปิดอยู่" };
    const sequence = await project.getActiveSequence();
    if (!sequence) return { ok: false, message: "ไม่พบ sequence ที่เปิดอยู่" };

    const before: Array<{ target: Target; item: AnyItem; end: number }> = [];
    for (const target of targets) {
      const item = await findByStart(sequence, target.trackIndex, target.clipStart);
      if (!item) {
        return {
          ok: false,
          message: `หาคลิปบน V${target.trackIndex + 1} ไม่เจอ — timeline เปลี่ยนไปแล้ว กดตรวจใหม่`,
        };
      }
      before.push({ target, item, end: (await item.getEndTime()).ticksNumber });
    }

    const time = premierepro.TickTime.createWithTicks(String(base));
    project.lockedAccess(() => {
      project.executeTransaction((compound: AnyItem) => {
        for (const row of before) {
          compound.addAction(
            row.target.kind === "head"
              ? row.item.createSetStartAction(time)
              : row.item.createSetEndAction(time)
          );
        }
      }, "Align clip edges");
    });

    const stuck: string[] = [];
    const slid: string[] = [];
    for (const row of before) {
      const label = `V${row.target.trackIndex + 1}`;
      // ขอบหัวที่ขยับแล้วจะเริ่มที่ base ส่วนขอบท้ายยังเริ่มที่เดิม
      const item = await findByStart(
        sequence,
        row.target.trackIndex,
        row.target.kind === "head" ? base : row.target.clipStart
      );
      if (!item) {
        stuck.push(label);
        continue;
      }
      const end = (await item.getEndTime()).ticksNumber;
      const edge = row.target.kind === "head" ? base : end;
      if (edge !== base) stuck.push(label);
      // ตัดขอบหัวไม่ควรทำให้ขอบท้ายขยับตาม ถ้าขยับแปลว่าลากทั้งก้อน
      else if (row.target.kind === "head" && end !== row.end) slid.push(label);
    }

    if (stuck.length === targets.length) {
      return {
        ok: false,
        message: `ขยับไม่ได้เลย (${stuck.join(", ")}) อาจไม่มี media เหลือให้ยืด`,
      };
    }

    const notes = [`ขยับให้ตรงแล้ว ${targets.length - stuck.length} ขอบ`];
    if (stuck.length > 0) notes.push(`${stuck.join(", ")} ขยับไม่ได้`);
    if (slid.length > 0) notes.push(`${slid.join(", ")} เลื่อนทั้งก้อน ไม่ได้ตัดแค่ขอบ`);
    notes.push("Cmd+Z ถ้าไม่ถูกใจ");
    return { ok: stuck.length === 0 && slid.length === 0, message: notes.join(" · ") };
  };
}

export const findEdgeMisalignment: PluginAction = {
  id: "check.edgeMisalignment",
  name: `Find Misaligned Edges (≤ ${TOLERANCE_FRAMES} frames)`,
  shortLabel: "ขอบเหลื่อม",
  icon: EdgeCheckIcon,
  group: "Check",
  run: async (): Promise<ActionResult> => {
    const project = await premierepro.Project.getActiveProject();
    if (!project) return { ok: false, message: "ไม่พบโปรเจกต์ที่เปิดอยู่" };

    const sequence = await project.getActiveSequence();
    if (!sequence) return { ok: false, message: "ไม่พบ sequence ที่เปิดอยู่" };

    const tpf = await ticksPerFrameOf(sequence);
    if (!tpf) {
      return { ok: false, message: "อ่าน frame rate ของ sequence ไม่ได้" };
    }
    const fps = TICKS_PER_SECOND / tpf;

    const edges = await collectEdges(sequence);
    const trackCount = await sequence.getVideoTrackCount();
    if (edges.length === 0) {
      return { ok: false, message: "ไม่มีคลิปวิดีโอใน sequence นี้" };
    }

    const clusters = clusterEdges(edges, TOLERANCE_FRAMES * tpf);
    const ignored = await loadIgnored();
    const sequenceKey = sequence.guid?.toString?.() ?? sequence.name ?? "sequence";
    const findings: Finding[] = [];
    let silenced = 0;

    for (const cluster of clusters) {
      // ขอบในกลุ่มตรงกันหมด = จุดตัดนี้สะอาด
      if (new Set(cluster.map((e) => e.ticks)).size < 2) continue;

      const base = dominantTicks(cluster);
      const outliers = cluster.filter((e) => e.ticks !== base);
      const deltas = outliers.map((e) => Math.round((e.ticks - base) / tpf));
      const worst = Math.max(...deltas.map(Math.abs));

      const lines = outliers.map((edge, i) => {
        const delta = deltas[i];
        const n = Math.abs(delta);
        const side = edge.kind === "head" ? "หัวคลิป" : "ท้ายคลิป";
        const dir = delta < 0 ? `เร็วไป ${n}` : `ช้าไป ${n}`;

        // ขอบที่มาช้าต้องดึงย้อนกลับ ขอบที่มาเร็วต้องดันไปข้างหน้า
        // "ยืด" ต้องมี media เหลือพอ ส่วน "ตัด" ทำได้เสมอ
        const plan =
          edge.kind === "head"
            ? delta > 0
              ? `ยืดหัวมาข้างหน้า ${n} เฟรม`
              : `ตัดหัวเข้ามา ${n} เฟรม`
            : delta > 0
              ? `ตัดท้ายเข้ามา ${n} เฟรม`
              : `ยืดท้ายออกไป ${n} เฟรม`;

        return (
          `V${edge.trackIndex + 1} · ${side} "${edge.clipName}" · ${dir} เฟรม\n` +
          `   แก้: ${plan}`
        );
      });

      // ไม่เอาเวลาสัมบูรณ์มาเป็นกุญแจ จุดที่ปิดไว้จะได้ไม่กลับมาเตือนใหม่
      // ทุกครั้งที่ ripple ด้านหน้าแล้วทั้ง timeline เลื่อน
      const key = [
        sequenceKey,
        ...outliers
          .map((e, i) => `V${e.trackIndex + 1}:${e.kind}:${e.clipName}:${deltas[i]}`)
          .sort(),
      ].join("|");

      if (ignored.has(key)) {
        silenced++;
        continue;
      }

      findings.push({
        label: `${timecode(base, tpf, fps)} · เหลื่อม ${worst} เฟรม`,
        detail: [...lines, `ขอบที่ตรงกัน ${cluster.length - outliers.length} อัน`].join("\n"),
        reveal: revealer(
          base,
          outliers.map((e) => ({ trackIndex: e.trackIndex, clipStart: e.clipStart }))
        ),
        ignore: () => addIgnored(key),
        fix: fixer(
          base,
          outliers.map((e) => ({
            trackIndex: e.trackIndex,
            clipStart: e.clipStart,
            kind: e.kind,
          }))
        ),
      });
    }

    const total = findings.length;
    const shown = findings.slice(0, MAX_FINDINGS);

    const silencedNote = silenced > 0 ? `\nปิดเตือนไว้ ${silenced} จุด` : "";
    const unsilence = (count: number) =>
      count > 0
        ? { count, run: async () => void (await clearIgnored()) }
        : undefined;

    if (total === 0) {
      return {
        ok: true,
        message:
          `สแกน ${trackCount} แทร็กวิดีโอ · ${edges.length} ขอบ\n` +
          `ขอบตรงกันหมด ไม่พบจุดเหลื่อมในเกณฑ์ ≤ ${TOLERANCE_FRAMES} เฟรม` +
          silencedNote,
        unsilence: unsilence(silenced),
      };
    }

    return {
      ok: false,
      message:
        `สแกน ${trackCount} แทร็กวิดีโอ · ${edges.length} ขอบ\n` +
        `เจอ ${total} จุดที่ขอบเหลื่อมกัน (เกณฑ์ ≤ ${TOLERANCE_FRAMES} เฟรม)` +
        (total > shown.length ? `\nแสดง ${shown.length} จุดแรก` : "") +
        silencedNote +
        `\nกดรายการเพื่อไปยังจุดนั้น · แก้ = ทำตามที่เขียนไว้ทันที · ✕ = ปิดเตือน`,
      findings: shown,
      unsilence: unsilence(silenced),
    };
  },
};
