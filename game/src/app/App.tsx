import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { AppSettings, UiActions } from "../contract/types";
import { GameUi } from "../ui";
import { DevPanel } from "./dev/DevPanel";
import type { AppParams } from "./params";
import { createRuntime, type Runtime } from "./runtime";

export function App({ params }: { params: AppParams }) {
  const host = useRef<HTMLDivElement>(null);
  const [runtime, setRuntime] = useState<Runtime | null>(null);
  const [error, setError] = useState<string | null>(null);

  // 运行时随 effect 创建和销毁：改 render/ 或 audio/ 触发热更新时会整套重建
  useEffect(() => {
    let created: Runtime;
    try {
      created = createRuntime(params, host.current!, {
        onReady: () => setRuntime(created),
        onError: setError,
      });
    } catch (cause) {
      if (!(cause instanceof RangeError)) throw cause;
      setError(cause.message);
      return;
    }
    return () => {
      created.destroy();
      setRuntime(null);
      setError(null);
    };
  }, [params]);

  return (
    <>
      <div ref={host} className="stage" data-testid="stage" />
      <div className="ui-layer">{runtime && <Interface runtime={runtime} showPanel={params.panel} />}</div>
      {error && (
        <div className="app-error" role="alert">
          <p>{error}</p>
          <button type="button" onClick={() => location.reload()}>刷新页面</button>
        </div>
      )}
    </>
  );
}

function Interface({ runtime, showPanel }: { runtime: Runtime; showPanel: boolean }) {
  const [settings, setSettings] = useState<AppSettings>({ muted: false, followPointer: false });
  const snapshot = useSyncExternalStore(runtime.driver.subscribe, runtime.driver.getSnapshot);
  const meta = useSyncExternalStore(runtime.subscribeMeta, runtime.getMeta);

  useEffect(() => runtime.applySettings(settings), [runtime, settings]);

  const actions = useMemo<UiActions>(() => ({
    ...runtime.metaActions,
    startRun: runtime.startRun,
    dispatch: runtime.driver.dispatch,
    setMuted: (muted) => {
      // 立刻生效，不等 effect：界面紧接着会发点击声，静音时不该响，取消静音时该响
      runtime.setMuted(muted);
      setSettings((s) => ({ ...s, muted }));
    },
    setFollowPointer: (followPointer) => setSettings((s) => ({ ...s, followPointer })),
    cue: runtime.playCue,
  }), [runtime]);
  const props = { snapshot, settings, actions, meta };

  return (
    <>
      <GameUi {...props} />
      {meta?.storage === "conflict" && <details className="save-recovery" open>
        <summary>{meta.interrupted ? "上次写入中断，结果未确认" : meta.unverified ? "无法核实存档版本，已保留原档" : "存档冲突，已停止写入"}，查看恢复步骤</summary>
        <p role="alert">请关闭其他游戏页，用最后保存此档的游戏版本重新打开。若仍提示冲突，请保留浏览器站点数据，
          备份此浏览器配置并联系维护者核对存档。不要清档或删除事务标记。</p>
      </details>}
      {showPanel && <DevPanel {...props} eventLog={runtime.eventLog} />}
    </>
  );
}
