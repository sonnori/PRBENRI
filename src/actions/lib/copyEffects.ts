import { premierepro } from "../../globals";

type AnyItem = any;

export type CopyReport = {
  effectsAdded: number;
  paramsCopied: number;
  failures: string[];
};

/**
 * ทำสำเนาสถานะเอฟเฟกต์จากคลิปหนึ่งไปอีกคลิปหนึ่ง
 *
 * จำเป็นเพราะ createCloneTrackItemAction สร้างคลิปใหม่จาก project item
 * ไม่ได้ลอกสถานะบน timeline มาด้วย เอฟเฟกต์ที่ใส่ไว้เลยหายตอนย้าย
 *
 * ตัวที่ clone มาได้ intrinsic component (Motion, Opacity ฯลฯ) ของมันเองอยู่แล้ว
 * ส่วนที่เกินจากนั้นในคลิปต้นทางคือเอฟเฟกต์ที่ผู้ใช้ใส่เอง ต้องเติมให้
 */
export async function copyEffects(
  project: AnyItem,
  source: AnyItem,
  target: AnyItem,
  isVideo: boolean
): Promise<CopyReport> {
  const report: CopyReport = { effectsAdded: 0, paramsCopied: 0, failures: [] };

  const srcChain = await source.getComponentChain();
  let dstChain = await target.getComponentChain();
  const srcCount = srcChain.getComponentCount();
  const dstCount = dstChain.getComponentCount();

  // เติมเอฟเฟกต์ที่ปลายทางยังไม่มี
  // ถ้า clone ลอกมาครบอยู่แล้ว srcCount จะเท่า dstCount แล้วข้ามขั้นนี้ไปเอง
  if (srcCount > dstCount) {
    const matchNames: string[] = [];
    for (let i = dstCount; i < srcCount; i++) {
      matchNames.push(await srcChain.getComponentAtIndex(i).getMatchName());
    }

    const created: AnyItem[] = [];
    for (const matchName of matchNames) {
      try {
        // ฝั่งเสียงใช้ factory คนละตัวและรับ displayName ไม่ใช่ matchName
        created.push(
          isVideo
            ? await premierepro.VideoFilterFactory.createComponent(matchName)
            : await premierepro.AudioFilterFactory.createComponentByDisplayName(
                matchName,
                target
              )
        );
      } catch (e) {
        report.failures.push(`สร้าง ${matchName} ไม่ได้`);
      }
    }

    if (created.length > 0) {
      project.lockedAccess(() => {
        project.executeTransaction((compound: AnyItem) => {
          for (const component of created) {
            compound.addAction(dstChain.createAppendComponentAction(component));
          }
        }, "Copy effects");
      });
      report.effectsAdded = created.length;
      dstChain = await target.getComponentChain();
    }
  }

  // ลอกค่าพารามิเตอร์ของทุก component รวม intrinsic ด้วย
  // เพราะ Position / Scale / Opacity ที่ผู้ใช้ปรับไว้ก็อยู่ในนั้น
  const shared = Math.min(srcChain.getComponentCount(), dstChain.getComponentCount());
  for (let i = 0; i < shared; i++) {
    const srcComp = srcChain.getComponentAtIndex(i);
    const dstComp = dstChain.getComponentAtIndex(i);
    const paramCount = Math.min(srcComp.getParamCount(), dstComp.getParamCount());

    for (let p = 0; p < paramCount; p++) {
      const srcParam = srcComp.getParam(p);
      const dstParam = dstComp.getParam(p);
      const label = `${await srcComp.getDisplayName()}.${srcParam.displayName}`;

      try {
        if (srcParam.isTimeVarying()) {
          const times = srcParam.getKeyframeListAsTickTimes();
          const values: AnyItem[] = [];
          for (const t of times) values.push(await srcParam.getValueAtTime(t));

          project.lockedAccess(() => {
            project.executeTransaction((compound: AnyItem) => {
              compound.addAction(dstParam.createSetTimeVaryingAction(true));
              times.forEach((t: AnyItem, k: number) => {
                const kf = dstParam.createKeyframe(values[k]);
                kf.position = t;
                compound.addAction(dstParam.createAddKeyframeAction(kf));
              });
            }, "Copy keyframes");
          });
        } else {
          const value = await srcParam.getValueAtTime(await source.getStartTime());
          project.lockedAccess(() => {
            project.executeTransaction((compound: AnyItem) => {
              compound.addAction(
                dstParam.createSetValueAction(dstParam.createKeyframe(value))
              );
            }, "Copy param");
          });
        }
        report.paramsCopied++;
      } catch (e) {
        report.failures.push(label);
      }
    }
  }

  return report;
}
