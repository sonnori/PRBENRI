import React, { useEffect, useState } from "react";

import { actions } from "./actions";
import type { ActionResult, FixResult } from "./actions";
import { CloseIcon } from "./actions/icons";
import { currentTheme, paletteFor } from "./theme";
import {
  checkForUpdate,
  downloadAndInstall,
  fetchUpdateStatus,
  currentVersion,
  type InstallResult,
  type UpdateInfo,
} from "./updateCheck";
import { selfUpdate } from "./selfUpdate";

declare global {
  namespace JSX {
    interface IntrinsicElements {
      "uxp-panel": React.DetailedHTMLProps<
        React.HTMLAttributes<HTMLElement> & { panelid?: string },
        HTMLElement
      >;
    }
  }
}

/** เรียง action ตามกลุ่ม โดยคงลำดับที่ประกาศไว้ใน actions array */
function groupActions() {
  const groups = new Map<string, typeof actions>();
  for (const action of actions) {
    const list = groups.get(action.group) ?? [];
    list.push(action);
    groups.set(action.group, list);
  }
  return [...groups.entries()];
}

export const App = () => {
  const [running, setRunning] = useState<string | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [theme, setTheme] = useState<string>(currentTheme);
  // จำว่าไล่ดูถึงจุดไหนแล้ว ลิสต์ยาวๆ จะได้ไม่หลงว่าดูอันไหนไปแล้ว
  const [visited, setVisited] = useState<number[]>([]);
  const [current, setCurrent] = useState<number | null>(null);
  // จุดที่เพิ่งกดปิดเตือน เอาออกจากลิสต์ทันทีโดยไม่ต้องสแกนใหม่
  const [dismissed, setDismissed] = useState<number[]>([]);
  // แถวที่กำลังแก้อยู่ กันกดซ้ำระหว่างที่ Premiere ยังทำไม่เสร็จ
  const [fixing, setFixing] = useState<number | null>(null);
  const [outcomes, setOutcomes] = useState<Record<number, FixResult>>({});
  // ปุ่มลงมือรวดเดียว แยกจาก fixing เพราะคุมทั้งลิสต์ ไม่ใช่แถวเดียว
  const [bulking, setBulking] = useState(false);
  // จำไว้ว่าผลที่เห็นอยู่มาจาก action ไหน ปุ่มตรวจใหม่จะได้รันตัวเดิมซ้ำ
  const [lastAction, setLastAction] = useState<(typeof actions)[number] | null>(null);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  // ผลของการกดเช็คเอง แยกจากการเช็คอัตโนมัติที่เงียบไว้ตอนล้มเหลว
  const [checkState, setCheckState] = useState<
    "idle" | "checking" | "current" | "failed"
  >("idle");
  // ความคืบหน้าของการโหลด .ccx มาติดตั้ง
  const [installing, setInstalling] = useState(false);
  const [installed, setInstalled] = useState<InstallResult | null>(null);

  // ถาม GitHub ครั้งเดียวตอนเปิดแผง ล้มเหลวก็เงียบไป ไม่ขวางการใช้งาน
  useEffect(() => {
    checkForUpdate().then(setUpdate);
  }, []);

  // ตามธีมของ Premiere เวลาผู้ใช้สลับระหว่างสว่าง/มืด
  useEffect(() => {
    const onThemeChange = () => setTheme(currentTheme());
    const t = (document as any).theme;
    t?.addEventListener?.("updated", onThemeChange);
    return () => t?.removeEventListener?.("updated", onThemeChange);
  }, []);

  const palette = paletteFor(theme);

  const runAction = async (action: (typeof actions)[number]) => {
    setRunning(action.id);
    setResult(null);
    setVisited([]);
    setCurrent(null);
    setDismissed([]);
    setFixing(null);
    setOutcomes({});
    setLastAction(action);
    try {
      setResult(await action.run());
    } catch (e) {
      console.error(e);
      setResult({ ok: false, message: String(e) });
    } finally {
      setRunning(null);
    }
  };

  return (
    <main style={{ backgroundColor: palette.background }}>
      {update && (
        <div
          className="update"
          style={{ backgroundColor: palette.surface, borderColor: palette.border }}
          onClick={() => {
            if (installing) return;
            setInstalling(true);
            setInstalled(null);
            selfUpdate(update)
              .then((res) =>
                // release เก่าที่แนบมาแค่ .ccx ยังอัปได้ผ่านตัวติดตั้งของ Adobe
                res.needsManualInstall ? downloadAndInstall(update) : res
              )
              .then(setInstalled)
              .finally(() => setInstalling(false));
          }}
          title={update.pageUrl}
        >
          <span style={{ color: palette.ink }}>
            มีเวอร์ชันใหม่ {update.latest}
          </span>
          <span style={{ color: installed && !installed.ok ? "#e5a34d" : palette.subtle }}>
            {installing
              ? "กำลังโหลด…"
              : installed
                ? installed.message
                : `ของคุณคือ ${update.current} · กดเพื่อโหลดและติดตั้ง`}
          </span>
        </div>
      )}

      {groupActions().map(([group, items]) => (
        <section key={group}>
          {/* text-transform ไม่อยู่ใน CSS ที่ UXP รองรับ ต้องทำตัวใหญ่ใน JS */}
          <h2 style={{ color: palette.subtle }}>{group.toUpperCase()}</h2>

          <div className="grid">
            {items.map((action) => {
              const Icon = action.icon;
              const busy = running !== null;
              return (
                <div className="cell" key={action.id}>
                  {/* ห้ามใช้ <button> — ใน UXP มันเป็น widget ของระบบที่รับแค่
                      ข้อความ แล้วทิ้ง element ลูกที่เหลือ ทำให้ icon หายทั้งก้อน */}
                  <div
                    className={busy ? "action is-disabled" : "action"}
                    title={action.name}
                    style={{
                      backgroundColor: palette.surface,
                      borderColor: palette.border,
                    }}
                    onClick={() => {
                      if (!busy) runAction(action);
                    }}
                  >
                    <span className="icon">
                      <Icon color={palette.ink} />
                    </span>
                    <span className="label" style={{ color: palette.ink }}>
                      {running === action.id ? "…" : action.shortLabel}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <div className="version" style={{ color: palette.subtle }}>
        PRBENRI v{currentVersion}
        {" · "}
        <span
          className="version-check"
          style={{ color: palette.subtle }}
          onClick={() => {
            if (checkState === "checking") return;
            setCheckState("checking");
            fetchUpdateStatus().then((status) => {
              if (status.kind === "update") {
                setUpdate(status.info);
                setCheckState("idle");
              } else {
                setCheckState(status.kind === "current" ? "current" : "failed");
              }
            });
          }}
        >
          {checkState === "checking"
            ? "กำลังเช็ค…"
            : checkState === "current"
              ? "ล่าสุดแล้ว"
              : checkState === "failed"
                ? "เช็คไม่ได้ ลองใหม่"
                : "ตรวจอัปเดต"}
        </span>
      </div>

      {result && (
        <div
          className={result.ok ? "result ok" : "result error"}
          style={{ backgroundColor: palette.surface, color: palette.ink }}
        >
          {result.message}
        </div>
      )}

      {result && (result.findings || result.unsilence || result.bulk) && lastAction && (
        <div className="toolbar">
          <div
            className="tool"
            style={{ backgroundColor: palette.surface, borderColor: palette.border, color: palette.ink }}
            onClick={() => {
              if (running === null) runAction(lastAction);
            }}
          >
            {running !== null ? "กำลังตรวจ…" : "ตรวจใหม่"}
          </div>

          {result.bulk && (
            <div
              className="tool"
              style={{ backgroundColor: palette.surface, borderColor: palette.border, color: palette.ink }}
              onClick={() => {
                if (running !== null || bulking || fixing !== null) return;
                setBulking(true);
                // ลิสต์ที่ค้างอยู่เป็นภาพก่อนลงมือ ใช้ต่อไม่ได้ ตรวจใหม่ทันที
                result
                  .bulk!.run()
                  .then((r) => {
                    setResult((prev) =>
                      prev ? { ...prev, message: r.message, findings: undefined, bulk: undefined } : prev
                    );
                    return runAction(lastAction);
                  })
                  .catch((e) => {
                    setResult((prev) => (prev ? { ...prev, ok: false, message: String(e) } : prev));
                  })
                  .finally(() => setBulking(false));
              }}
            >
              {bulking ? "กำลังรวม…" : result.bulk.label}
            </div>
          )}

          {result.unsilence && (
            <div
              className="tool"
              style={{ backgroundColor: palette.surface, borderColor: palette.border, color: palette.ink }}
              onClick={() => {
                if (running !== null) return;
                // ล้างแล้วตรวจซ้ำทันที ไม่งั้นลิสต์ที่เห็นยังเป็นของรอบก่อน
                result.unsilence!.run()
                  .then(() => runAction(lastAction))
                  .catch((e) => console.error(e));
              }}
            >
              ล้างที่ปิดไว้ ({result.unsilence.count})
            </div>
          )}
        </div>
      )}

      {result?.findings && (
        <div className="findings">
          {result.findings.map((finding, i) => {
            if (dismissed.indexOf(i) >= 0) return null;
            const seen = visited.indexOf(i) >= 0;
            const classes = ["finding"];
            if (seen) classes.push("is-seen");
            if (current === i) classes.push("is-current");
            return (
              <div
                className={classes.join(" ")}
                key={i}
                style={{
                  backgroundColor: palette.surface,
                  borderColor: current === i ? palette.ink : palette.border,
                }}
              >
                {/* ปุ่มปิดเตือนเป็นพี่น้องกับตัวเนื้อหา ไม่ได้ซ้อนอยู่ข้างใน
                    จะได้ไม่ต้องพึ่ง stopPropagation ซึ่งยังไม่ได้พิสูจน์บน UXP */}
                <div
                  className="finding-body"
                  onClick={() => {
                    setCurrent(i);
                    setVisited((prev) => (prev.indexOf(i) >= 0 ? prev : [...prev, i]));
                    // ล้มเหลวก็ไม่ควรทำให้แผงพัง แค่บอกไว้ใน console
                    finding.reveal().catch((e) => console.error(e));
                  }}
                >
                  <span className="finding-label" style={{ color: palette.ink }}>
                    {finding.label}
                  </span>
                  <span className="finding-detail" style={{ color: palette.subtle }}>
                    {finding.detail}
                  </span>
                  {outcomes[i] && (
                    <span
                      className="finding-outcome"
                      style={{ color: outcomes[i].ok ? "#6fbf73" : "#e5a34d" }}
                    >
                      {outcomes[i].message}
                    </span>
                  )}
                </div>

                {finding.fix && !outcomes[i] && (
                  <div
                    className="finding-fix"
                    title={finding.fixHint ?? "ทำตามบรรทัด แก้: ที่เขียนไว้ทันที ย้อนกลับด้วย Cmd+Z"}
                    style={{ color: palette.subtle }}
                    onClick={() => {
                      if (fixing !== null) return;
                      setFixing(i);
                      const done = (r: FixResult) => {
                        setOutcomes((prev) => ({ ...prev, [i]: r }));
                        setFixing(null);
                      };
                      finding
                        .fix!()
                        .then(done)
                        .catch((e) => done({ ok: false, message: String(e) }));
                    }}
                  >
                    {fixing === i ? "…" : finding.fixLabel ?? "แก้"}
                  </div>
                )}

                {finding.ignore && (
                  <div
                    className="finding-ignore"
                    title="ตั้งใจให้เป็นแบบนี้ ไม่ต้องเตือนอีก"
                    onClick={() => {
                      setDismissed((prev) => [...prev, i]);
                      finding.ignore!().catch((e) => console.error(e));
                    }}
                  >
                    <CloseIcon color={palette.subtle} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
};
