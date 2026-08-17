import React, { useState } from "react";

import { uxp } from "./globals";
import { actions } from "./actions";
import type { ActionResult } from "./actions";

const id = uxp.entrypoints._pluginInfo.id;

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

  const runAction = async (action: (typeof actions)[number]) => {
    setRunning(action.id);
    setResult(null);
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
    <main>
      {groupActions().map(([group, items]) => (
        <section key={group}>
          <h2>{group}</h2>
          {items.map((action) => (
            <button
              key={action.id}
              className="action"
              disabled={running !== null}
              onClick={() => runAction(action)}
            >
              {running === action.id ? "กำลังทำงาน…" : action.name}
            </button>
          ))}
        </section>
      ))}

      {result && (
        <div className={result.ok ? "result ok" : "result error"}>
          {result.message}
        </div>
      )}
    </main>
  );
};
