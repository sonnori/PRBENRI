import { premierepro } from "../globals";
import { MergeBinsIcon } from "./icons";
import { writeLog } from "./lib/log";
import type { PluginAction, ActionResult, Finding, FixResult } from "./types";

type AnyItem = any;

/**
 * ยุบ bin แปลกปลอมกลับเข้า bin ที่ Watchtower ผูกไว้
 *
 * Watchtower เขียนแท็กไว้บนทุก bin ที่มันดูแล เป็น JSON ในชื่อ property
 * premierePrivateProjectMetaData:knights_watchtower ซึ่งมี path ของโฟลเดอร์
 * ที่ bin นั้นผูกอยู่ตรงๆ (พิสูจน์แล้วด้วย Bin Probe บนโปรเจกต์จริง)
 *
 * แปลว่า bin ที่ "ไม่มีแท็ก" คือของที่ Premiere สร้างเองตอนลากไฟล์เข้ามา
 * มันจำลองโครงสร้างโฟลเดอร์ต้นทางขึ้นมาใหม่ซ้อนกับของเดิม งานของ action นี้
 * คือเอาคลิปในนั้นกลับไปไว้ bin ที่ผูกกับโฟลเดอร์เดียวกัน แล้วลบซากทิ้ง
 *
 * ปลายทางมาจากแท็ก ไม่ใช่ชื่อ bin — ชื่อซ้ำกันได้และซ้ำจริง (SCOTTY มี 3 อัน
 * คนละพ่อแม่ ทั้งสามอันถูกต้อง) เทียบด้วยชื่อเมื่อไรก็พังเมื่อนั้น
 */

/** ชื่อ property ที่ Watchtower ใช้ ถ้าเขาเปลี่ยน action นี้จะหาไม่เจอและหยุดเอง */
const TAG_PROP = "knights_watchtower";

/** กัน bin ที่อ้างวนกันเองทำให้เดินไม่จบ ลึกกว่านี้ไม่น่ามีจริง */
const MAX_DEPTH = 32;

/** จำนวนบรรทัดรายละเอียดต่อหนึ่งรายการ เกินนี้ย่อว่าเหลืออีกเท่าไร */
const DETAIL_LINES = 6;

/**
 * bin ที่ Premiere ดูแลเอง ไม่ใช่ซากจากการ import — ไม่แตะทั้งกอง
 *
 * ปกติพวกนี้รอดอยู่แล้วเพราะไฟล์ข้างในไม่ได้อยู่ใต้โฟลเดอร์ที่ Watchtower ดู
 * จับคู่ปลายทางไม่ติดก็ไม่ถูกย้ายและไม่ถูกลบ แต่ถ้าบังเอิญจับติดขึ้นมา
 * Recovered Clips คือที่ที่ Premiere เอาของที่กู้มาหลังแครชมากอง
 * การยุบมันทิ้งเงียบๆ เท่ากับลบป้ายเตือนที่ผู้ใช้ยังไม่ได้อ่าน
 *
 * เทียบด้วยชื่อทั้งที่ที่อื่นในไฟล์นี้ห้ามไว้ เพราะตรงนี้ใช้เพื่อ "ไม่ทำ"
 * ชื่อซ้ำแล้วข้ามเกินไปหนึ่งกองไม่เสียหาย ชื่อซ้ำแล้วย้ายผิดที่สิเสียหาย
 */
const PROTECTED = ["Motion Graphics Template Media", "Recovered Clips"];

type Tag = { path: string };

type Node = {
  item: AnyItem;
  folder: AnyItem;
  id: string;
  name: string;
  depth: number;
  parent: Node | null;
  isRoot: boolean;
  bins: Node[];
  /** เก็บเฉพาะของ bin ที่ไม่มีแท็ก — ของที่มีแท็กไม่ต้องแตะอยู่แล้ว */
  clips: AnyItem[];
  clipCount: number;
  tag: Tag | null;
};

type Move = {
  clip: AnyItem;
  clipName: string;
  from: Node;
  to: Node;
  /** จริงถ้าปลายทางมาจากพี่น้องในกองเดียวกัน ไม่ได้มาจากไฟล์ของตัวเอง */
  follow?: boolean;
};
type Stuck = { clip: AnyItem; clipName: string; from: Node; why: string };

type Plan = {
  all: Node[];
  root: Node;
  taggedCount: number;
  junkRoots: Node[];
  moves: Move[];
  stuck: Stuck[];
};

/** คืนค่าตัวเดิมที่ถอดตัวหนีของ XML แล้ว &amp; ต้องท้ายสุดกันถอดซ้อน */
function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function parseTag(meta: string): Tag | null {
  const m = meta.match(new RegExp(TAG_PROP + ">([\\s\\S]*?)<"));
  if (!m) return null;
  try {
    const o = JSON.parse(unescapeXml(m[1]));
    if (o && typeof o.path === "string" && o.path) return { path: o.path };
  } catch {
    /* แท็กอ่านไม่ออก ถือว่าไม่มี ดีกว่าเดาแล้วย้ายผิดที่ */
  }
  return null;
}

/**
 * ทำ path ให้เทียบกันได้
 *
 * ชื่อไทยและญี่ปุ่นจากคนละที่มาเขียนสระ/วรรณยุกต์คนละแบบได้ (NFC กับ NFD)
 * ตาเห็นเหมือนกันแต่สตริงไม่เท่ากัน ไม่ normalize ก่อนก็จับคู่ไม่ติด
 */
function normPath(p: string): string {
  return p.normalize("NFC").replace(/[\\/]+$/, "");
}

function dirOf(p: string): string {
  const n = normPath(p);
  const i = Math.max(n.lastIndexOf("/"), n.lastIndexOf("\\"));
  return i > 0 ? n.slice(0, i) : "";
}

/**
 * คืน FolderItem ถ้า item นี้เป็น bin ไม่ใช่ก็คืน null
 *
 * ถาม item ว่าตัวเองเป็นอะไรก่อน แล้วค่อย cast — ไม่ใช่ cast ไปเรื่อยแล้วดัก
 * ความล้มเหลว โปรเจกต์จริงมีคลิปหลักพัน การเดินต้นไม้หนึ่งรอบจึงกลายเป็น
 * การ cast ที่รู้อยู่แล้วว่าจะพังนับพันครั้ง (enum ProjectItemType เพิ่งมีใน
 * typings 27 ของเก่าไม่มีให้ใช้)
 *
 * ยังเหลือทางเดิมไว้เผื่อ runtime ไม่คืน type มา
 */
function asFolder(item: AnyItem): AnyItem | null {
  const types = (premierepro as AnyItem).Constants?.ProjectItemType;
  if (types && typeof item.type === "number") {
    if (item.type !== types.BIN && item.type !== types.ROOT) return null;
  }
  let f: AnyItem = null;
  try {
    f = premierepro.FolderItem.cast(item);
  } catch {
    return null;
  }
  return f && typeof f.getItems === "function" ? f : null;
}

/** ของที่ไม่มีไฟล์ต้นทางคืออะไร ใช้เขียนรายงานให้คนอ่านรู้เรื่อง */
async function whyNoFile(clip: AnyItem): Promise<string> {
  try {
    if (await premierepro.ClipProjectItem.cast(clip).isSequence()) return "เป็น sequence";
  } catch {
    /* ถามไม่ได้ก็ตอบกลางๆ */
  }
  return "ไม่มีไฟล์ต้นทาง";
}

async function readMeta(item: AnyItem): Promise<string> {
  try {
    return (await (premierepro as AnyItem).Metadata.getProjectMetadata(item)) ?? "";
  } catch {
    return "";
  }
}

async function walk(node: Node, all: Node[]): Promise<void> {
  if (node.depth >= MAX_DEPTH) return;
  const items: AnyItem[] = await node.folder.getItems();
  for (const item of items) {
    const f = asFolder(item);
    if (!f) {
      node.clipCount++;
      // รากของโปรเจกต์ไม่ใช่ของแปลกปลอม ของที่วางไว้ตรงนั้นไม่ต้องยุ่ง
      if (!node.tag && !node.isRoot) node.clips.push(item);
      continue;
    }
    const child: Node = {
      item,
      folder: f,
      id: item.getId(),
      name: item.name,
      depth: node.depth + 1,
      parent: node,
      isRoot: false,
      bins: [],
      clips: [],
      clipCount: 0,
      tag: parseTag(await readMeta(item)),
    };
    node.bins.push(child);
    all.push(child);
    await walk(child, all);
  }
}

async function buildPlan(project: AnyItem): Promise<Plan> {
  const rootFolder = await project.getRootItem();
  const root: Node = {
    item: rootFolder,
    folder: rootFolder,
    id: "",
    name: "(root)",
    depth: 0,
    parent: null,
    isRoot: true,
    bins: [],
    clips: [],
    clipCount: 0,
    tag: null,
  };
  const all: Node[] = [];
  await walk(root, all);

  // แผนที่ path -> bin ที่ผูกไว้ ตัวแรกที่เจอชนะ ถ้ามีสองอันผูก path เดียวกัน
  const byPath = new Map<string, Node>();
  const byLower = new Map<string, Node>();
  let taggedCount = 0;
  for (const n of all) {
    if (!n.tag) continue;
    taggedCount++;
    const k = normPath(n.tag.path);
    if (!byPath.has(k)) byPath.set(k, n);
    const kl = k.toLowerCase();
    if (!byLower.has(kl)) byLower.set(kl, n);
  }

  const moves: Move[] = [];
  const stuck: Stuck[] = [];
  for (const n of all) {
    if (n.tag || protectedPile(n)) continue;
    for (const clip of n.clips) {
      const clipName = clip.name;
      let media = "";
      try {
        media = (await premierepro.ClipProjectItem.cast(clip).getMediaFilePath()) ?? "";
      } catch {
        media = "";
      }
      if (!media) {
        stuck.push({ clip, clipName, from: n, why: await whyNoFile(clip) });
        continue;
      }
      const dir = dirOf(media);
      // ตรงตัวก่อน แล้วค่อยลองไม่สนตัวพิมพ์ เพราะ APFS ปกติไม่สนอยู่แล้ว
      const to = byPath.get(dir) ?? byLower.get(dir.toLowerCase());
      if (!to) {
        stuck.push({
          clip,
          clipName,
          from: n,
          why: dir ? `ไม่มี bin ที่ผูกกับ ${dir}` : `path แปลก: ${media}`,
        });
        continue;
      }
      if (to.id === n.id) continue;
      moves.push({ clip, clipName, from: n, to });
    }
  }

  // ต้นตอของแต่ละกอง — bin ไม่มีแท็กที่พ่อแม่เป็นรากหรือเป็นของ Watchtower
  const junkRoots = all.filter(
    (n) => !n.tag && !protectedPile(n) && (!!n.parent?.isRoot || !!n.parent?.tag)
  );

  /**
   * ของที่ไม่มีไฟล์ของตัวเอง (sequence, title, สีพื้น) ให้ตามพี่น้องในกองไป
   *
   * มันบอกปลายทางตัวเองไม่ได้ แต่กองที่มันอยู่บอกได้ ถ้าคลิปอื่นในกองเดียวกัน
   * ชี้ไปที่เดียวกันหมด ก็ชัดว่ากองนี้ควรไปรวมที่นั่น ไม่งั้นต่อให้ย้ายคลิป
   * ออกหมดแล้ว bin เปล่าก็ยังค้างอยู่เพราะของพวกนี้ค้างอยู่ข้างใน
   *
   * กองที่ปลายทางแตกเป็นหลายที่ หรือไม่มีปลายทางเลย ไม่เดา ปล่อยไว้อย่างนั้น
   */
  const stillStuck: Stuck[] = [];
  for (const r of junkRoots) {
    const ids = new Set(subtree(r).map((x) => x.id));
    const mine = moves.filter((m) => ids.has(m.from.id));
    const theirs = stuck.filter((x) => ids.has(x.from.id));
    const dests = new Set(mine.map((m) => m.to.id));
    if (dests.size !== 1) {
      stillStuck.push(...theirs);
      continue;
    }
    const to = mine[0].to;
    for (const st of theirs) {
      moves.push({ clip: st.clip, clipName: st.clipName, from: st.from, to, follow: true });
    }
  }

  return { all, root, taggedCount, junkRoots, moves, stuck: stillStuck };
}

/** จริงถ้าตัวมันเองหรือบรรพบุรุษของมันเป็น bin ที่ Premiere ดูแลเอง */
function protectedPile(n: Node | null): boolean {
  for (let p = n; p && !p.isRoot; p = p.parent) {
    if (PROTECTED.indexOf(p.name) >= 0) return true;
  }
  return false;
}

/** bin ที่ลบได้ = ไม่มีแท็ก ไม่มีคลิปเหลือ และลูกทุกตัวลบได้หมด */
function deletable(n: Node): boolean {
  if (n.isRoot || n.tag || protectedPile(n)) return false;
  if (n.clipCount > 0) return false;
  return n.bins.every(deletable);
}

function subtree(n: Node, into: Node[] = []): Node[] {
  into.push(n);
  for (const b of n.bins) subtree(b, into);
  return into;
}

/**
 * ลงมือจริง
 *
 * แยกเป็นสอง transaction โดยตั้งใจ ย้ายก่อน แล้วอ่านโครงสร้างใหม่เพื่อ
 * ยืนยันว่า bin ว่างจริง ค่อยลบ ถ้ารวมเป็นก้อนเดียว การย้ายที่ล้มเหลว
 * เงียบๆ จะทำให้คำสั่งลบกินคลิปที่ยังอยู่ข้างในไปด้วย
 *
 * @param onlyRootId ลงมือเฉพาะกองนี้กองเดียว ไม่ใส่ = ทั้งโปรเจกต์
 */
async function apply(onlyRootId: string | null): Promise<FixResult> {
  const project = await premierepro.Project.getActiveProject();
  if (!project) return { ok: false, message: "ไม่มีโปรเจกต์เปิดอยู่" };

  const plan = await buildPlan(project);
  if (!plan.taggedCount) {
    return {
      ok: false,
      message: "ไม่เจอแท็ก Watchtower แล้ว — ไม่ลงมือ กดตรวจใหม่",
    };
  }

  let moves = plan.moves;
  if (onlyRootId) {
    const target = plan.all.find((n) => n.id === onlyRootId);
    if (!target) return { ok: false, message: "หา bin นี้ไม่เจอแล้ว กดตรวจใหม่" };
    const ids = new Set(subtree(target).map((n) => n.id));
    moves = moves.filter((m) => ids.has(m.from.id));
  }

  if (moves.length) {
    // Action ต้องถูกสร้างข้างใน lockedAccess ถ้าสร้างข้างนอกแล้ว await คั่น
    // reference จะหมดอายุ แล้วโยน "The script object is no longer valid"
    project.lockedAccess(() => {
      project.executeTransaction((compound: AnyItem) => {
        for (const m of moves) {
          compound.addAction(m.from.folder.createMoveItemAction(m.clip, m.to.folder));
        }
      }, "Merge duplicate bins");
    });
  }

  // อ่านใหม่ทั้งต้น การย้ายเพิ่งเกิด ของเดิมในมือเป็นภาพก่อนย้ายไปแล้ว
  const after = await buildPlan(project);
  let candidates = after.all.filter(deletable);
  if (onlyRootId) {
    const target = after.all.find((n) => n.id === onlyRootId);
    const ids = new Set(target ? subtree(target).map((n) => n.id) : []);
    candidates = candidates.filter((n) => ids.has(n.id));
  }
  // ลบแค่ตัวบนสุดของแต่ละสาย ตัวลูกที่ว่างเปล่าหายไปพร้อมกันเอง
  const dels = candidates.filter((n) => !(n.parent && deletable(n.parent)));

  if (dels.length) {
    project.lockedAccess(() => {
      project.executeTransaction((compound: AnyItem) => {
        for (const n of dels) {
          compound.addAction(n.parent!.folder.createRemoveItemAction(n.item));
        }
      }, "Remove emptied bins");
    });
  }

  // อ่านจากต้นไม้หลังย้าย ไม่ใช่ลบกันเอง — ที่เหลือคือของที่ยังย้ายได้จริง
  const tail = after.moves.length ? ` · ยังเหลืออีก ${after.moves.length} คลิป` : "";
  return {
    ok: true,
    message:
      `ย้าย ${moves.length} คลิป · ลบ ${dels.length} bin${tail}` +
      (moves.length || dels.length ? " · Cmd+Z สองครั้งเพื่อย้อน" : ""),
  };
}

/**
 * ลบทั้งกองพร้อมของข้างใน
 *
 * สำหรับกองที่หาปลายทางไม่ได้เลย — ของข้างในไม่มีไฟล์บนดิสก์ (Black Video,
 * sequence) จะเอาไปวางตรงไหนก็เป็นการเดา เครื่องมือตัดสินให้ไม่ได้
 * แต่ผู้ใช้ตัดสินได้ ปุ่มนี้จึงมีไว้ให้กดเอง ไม่มีทางถูกเรียกอัตโนมัติ
 */
async function wipePile(rootId: string): Promise<FixResult> {
  const project = await premierepro.Project.getActiveProject();
  if (!project) return { ok: false, message: "ไม่มีโปรเจกต์เปิดอยู่" };

  const plan = await buildPlan(project);
  const n = plan.all.find((x) => x.id === rootId);
  if (!n) return { ok: false, message: "หา bin นี้ไม่เจอแล้ว กดตรวจใหม่" };
  // กันไว้อีกชั้น เผื่อ id ไปตรงกับของที่ไม่ควรแตะหลังโครงสร้างเปลี่ยน
  if (n.tag) return { ok: false, message: "bin นี้ Watchtower ผูกไว้ ไม่ลบให้" };
  if (protectedPile(n)) return { ok: false, message: "bin นี้ Premiere ดูแลเอง ไม่ลบให้" };
  if (!n.parent) return { ok: false, message: "ลบรากของโปรเจกต์ไม่ได้" };

  const inside = subtree(n);
  const clips = inside.reduce((sum, b) => sum + b.clipCount, 0);

  project.lockedAccess(() => {
    project.executeTransaction((compound: AnyItem) => {
      compound.addAction(n.parent!.folder.createRemoveItemAction(n.item));
    }, "Delete stray bin");
  });

  return {
    ok: true,
    message: `ลบ ${inside.length} bin พร้อมของข้างใน ${clips} ชิ้น · Cmd+Z เพื่อย้อน`,
  };
}

function describe(plan: Plan, n: Node): Finding {
  const ids = new Set(subtree(n).map((x) => x.id));
  const mine = plan.moves.filter((m) => ids.has(m.from.id));
  const theirs = plan.stuck.filter((s) => ids.has(s.from.id));

  const lines: string[] = [];
  for (const m of mine.slice(0, DETAIL_LINES)) {
    lines.push(`${m.clipName} ${m.follow ? "⇢" : "→"} ${m.to.name}`);
  }
  if (mine.length > DETAIL_LINES) lines.push(`… อีก ${mine.length - DETAIL_LINES} คลิป`);
  for (const s of theirs.slice(0, DETAIL_LINES)) {
    lines.push(`${s.clipName} — ${s.why}`);
  }
  if (theirs.length > DETAIL_LINES) lines.push(`… ค้างอีก ${theirs.length - DETAIL_LINES} คลิป`);

  const binCount = ids.size;
  const head =
    `${n.name} · ${binCount} bin · ย้าย ${mine.length}` +
    (theirs.length ? ` · ค้าง ${theirs.length}` : "");

  return {
    label: head,
    detail: lines.join("\n") || "ว่างเปล่า — ลบได้เลย",
    // UXP เลือก item ในหน้าต่าง Project ให้ไม่ได้ กดแล้วได้แค่ทำเครื่องหมายว่าดูแล้ว
    reveal: async () => {},
    // มีของย้ายได้ = ยุบตามปกติ ไม่มีเลย = เหลือทางเดียวคือลบทั้งกอง
    fix: mine.length ? () => apply(n.id) : () => wipePile(n.id),
    fixLabel: mine.length ? undefined : "ลบ",
    fixHint: mine.length
      ? undefined
      : `ลบ ${binCount} bin นี้พร้อมของข้างในทั้งหมด ย้อนด้วย Cmd+Z`,
  };
}

/** แผนทั้งฉบับในรูปข้อความ พร้อม path เต็มที่แผงแสดงไม่ไหว */
function planLines(plan: Plan, junkBins: number): string[] {
  const lines: string[] = [
    `bin ทั้งหมด ${plan.all.length} · มีแท็ก Watchtower ${plan.taggedCount}`,
    `bin แปลกปลอม ${junkBins} อัน รวม ${plan.junkRoots.length} กอง`,
    `ย้ายได้ ${plan.moves.length} คลิป · ไม่รู้ปลายทาง ${plan.stuck.length} คลิป`,
  ];
  for (const n of plan.junkRoots) {
    const ids = new Set(subtree(n).map((x) => x.id));
    lines.push("", `=== ${n.name} ===`);
    for (const b of subtree(n)) {
      lines.push(`${"  ".repeat(b.depth - n.depth)}[bin] ${b.name} · คลิป ${b.clipCount}`);
    }
    for (const m of plan.moves.filter((x) => ids.has(x.from.id))) {
      lines.push(
        `  ${m.follow ? "ตามไป" : "ย้าย"}: ${m.clipName}`,
        `        ${m.from.name} -> ${m.to.name}`,
        `        ปลายทางผูกกับ ${m.to.tag!.path}`
      );
    }
    for (const st of plan.stuck.filter((x) => ids.has(x.from.id))) {
      lines.push(`  ค้าง: ${st.clipName} (ใน ${st.from.name}) — ${st.why}`);
    }
  }
  return lines;
}

async function run(): Promise<ActionResult> {
  const project = await premierepro.Project.getActiveProject();
  if (!project) return { ok: false, message: "ไม่มีโปรเจกต์เปิดอยู่" };

  let plan: Plan;
  try {
    plan = await buildPlan(project);
  } catch (e) {
    return { ok: false, message: `เดินโครงสร้างโปรเจกต์ไม่สำเร็จ: ${String(e)}` };
  }

  if (!plan.all.length) return { ok: false, message: "ไม่เจอ bin ในโปรเจกต์นี้" };

  // สเปกของ Watchtower เป็นของปลั๊กอินเขา เปลี่ยนเมื่อไรก็ได้
  // อ่านไม่เจอแล้วเดาต่อ = ย้ายคลิปมั่ว หยุดแล้วบอกดีกว่า
  if (!plan.taggedCount) {
    return {
      ok: false,
      message:
        `อ่าน bin ได้ ${plan.all.length} อัน แต่ไม่เจอแท็ก Watchtower สักอัน\n` +
        "ถ้าโปรเจกต์นี้ไม่ได้ใช้ Watchtower ก็ถูกแล้ว ถ้าใช้อยู่แปลว่าเขาเปลี่ยนวิธีเก็บแท็ก — ยังไม่ลงมืออะไรทั้งนั้น",
    };
  }

  if (!plan.junkRoots.length) {
    return {
      ok: true,
      message: `bin ${plan.all.length} อัน ผูกกับ Watchtower ครบ ไม่มีอะไรต้องยุบ`,
    };
  }

  const findings = plan.junkRoots.map((n) => describe(plan, n));
  const junkBins = plan.junkRoots.reduce((sum, n) => sum + subtree(n).length, 0);

  // แผงกว้างไม่พอให้อ่าน path เต็มๆ และลิสต์ยาวเกินกว่าจะไล่ดูบนจอ
  // เขียนแผนทั้งฉบับลงไฟล์ไว้ตรวจก่อนลงมือ ไม่สำเร็จก็ไม่เป็นไร
  let where = "";
  try {
    where = await writeLog("merge-bins-plan.txt", planLines(plan, junkBins));
  } catch {
    /* ลิสต์ในแผงยังใช้ได้ ไม่ต้องล้มทั้ง action */
  }

  return {
    ok: true,
    message:
      `bin แปลกปลอม ${junkBins} อัน (${plan.junkRoots.length} กอง) · ` +
      `ย้ายได้ ${plan.moves.length} คลิป` +
      (plan.stuck.length ? ` · ไม่รู้ปลายทาง ${plan.stuck.length} คลิป` : "") +
      (where ? `\nแผนทั้งฉบับอยู่ที่ ${where}` : ""),
    findings,
    // ไม่มีอะไรให้ย้าย = ไม่มีปุ่มรวม เหลือแต่ปุ่มลบรายกองที่ต้องกดเอง
    bulk: plan.moves.length
      ? { label: `รวมทั้งหมด (${plan.junkRoots.length})`, run: () => apply(null) }
      : undefined,
  };
}

export const mergeDuplicateBins: PluginAction = {
  id: "project.mergeDuplicateBins",
  name: "ยุบ bin ซ้ำกลับเข้าที่",
  shortLabel: "Merge Bins",
  icon: MergeBinsIcon,
  group: "Project",
  run,
};
