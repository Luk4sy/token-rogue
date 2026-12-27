import { type FC, useCallback, useEffect, useMemo, useRef, useState } from "react";

export type BackdropPage = "title" | "shop" | "victory" | "gameover";
export type BackdropStatus = "loading" | "loaded" | "cached" | "failed";

export type DynamicLayerKind = "hair" | "fx" | "water" | "confetti" | "whale";

export interface DynamicLayerSpec {
  readonly kind: DynamicLayerKind;
  readonly file: string;
  /** 绕美术给出的中心点变形，如 "35% 33%" 或 "96% 31%" */
  readonly transformOrigin?: string;
  /** 仅在视口宽度 >= minWidth 时才挂载并下载，窄屏不显示也不请求 */
  readonly minWidth?: number;
  /**
   * 必需层：底图已去除该层内容（如开始页底图去除了发梢），
   * 必须与底图一并就绪才展示，加载失败时整页回退到兜底方案避免残缺画面。
   */
  readonly required?: boolean;
}

/** 保持兼容导出类型名 */
export type TitleDynamicLayerSpec = DynamicLayerSpec;

/**
 * 开始页底图加载完后不立即预加载其余页面；
 * 其余三页在进入战斗（phase === "playing"）后再按空闲队列后台预加载。
 */
export const PRELOAD_PAGES: readonly BackdropPage[] = [];

/** 进入战斗后在后台串行空闲预加载的页面顺序（先商店/升级，再结算页） */
export const BATTLE_PRELOAD_PAGES: readonly BackdropPage[] = ["shop", "gameover", "victory"];

/** 各页面透明动态层配置（从下往上叠放，规格见 concepts/pages/README.md） */
export const PAGE_DYNAMIC_LAYERS: Readonly<Record<BackdropPage, readonly DynamicLayerSpec[]>> = {
  title: [
    {
      kind: "hair",
      file: "title_hair.webp",
      transformOrigin: "35% 33%",
      minWidth: 1024,
      required: true,
    },
    {
      kind: "fx",
      file: "title_fx.webp",
      minWidth: 1024,
    },
  ],
  shop: [],
  victory: [
    {
      kind: "water",
      file: "victory_water.webp",
      transformOrigin: "96% 31%",
    },
    {
      kind: "confetti",
      file: "victory_confetti.webp",
    },
  ],
  gameover: [
    {
      kind: "whale",
      file: "gameover_whale.webp",
      transformOrigin: "23% 27%",
    },
  ],
};

/** 开始页动态层名单（沿用既有导出名） */
export const TITLE_DYNAMIC_LAYERS: readonly DynamicLayerSpec[] = PAGE_DYNAMIC_LAYERS.title;

const loadedUrls = new Set<string>();
const preloadingUrls = new Set<string>();
let battlePreloadScheduled = false;
let battlePreloadTimerId: number | null = null;
let battlePreloadIdleId: number | null = null;

/** 进战后延后启动预加载，避开首帧初始化与首波刷怪 */
const BATTLE_PRELOAD_DELAY_MS = 1200;
/** 串行预加载每张图之间的喘息间隔（ms），避免战斗中连续解码引起掉帧 */
const BATTLE_PRELOAD_STEP_GAP_MS = 180;

export function assetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL ?? "/";
  const normalized = base.endsWith("/") ? base : `${base}/`;
  return `${normalized}${relativePath.replace(/^\/+/, "")}`;
}

export function pageBackdropUrl(file: string): string {
  return assetUrl(`assets/pages/${file}`);
}

export function matchesMinWidth(minWidth?: number): boolean {
  if (minWidth === undefined) return true;
  if (typeof window === "undefined") return true;
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(`(min-width: ${minWidth}px)`).matches;
  }
  return window.innerWidth >= minWidth;
}

export function isBackdropLoaded(page: BackdropPage): boolean {
  if (!loadedUrls.has(pageBackdropUrl(`${page}_bg.webp`))) return false;
  const requiredLayers = PAGE_DYNAMIC_LAYERS[page].filter(
    (layer) => layer.required && matchesMinWidth(layer.minWidth),
  );
  return requiredLayers.every((layer) => loadedUrls.has(pageBackdropUrl(layer.file)));
}

/** 仅用于单测在用例间重置内存缓存与后台预加载状态 */
export function resetPageBackdropCache(): void {
  loadedUrls.clear();
  preloadingUrls.clear();
  battlePreloadScheduled = false;
  if (battlePreloadTimerId !== null && typeof window !== "undefined") {
    window.clearTimeout(battlePreloadTimerId);
  }
  battlePreloadTimerId = null;
  if (
    battlePreloadIdleId !== null &&
    typeof window !== "undefined" &&
    typeof window.cancelIdleCallback === "function"
  ) {
    window.cancelIdleCallback(battlePreloadIdleId);
  }
  battlePreloadIdleId = null;
}

function scheduleIdle(cb: () => void): void {
  if (typeof window === "undefined") return;
  if (typeof window.requestIdleCallback === "function") {
    battlePreloadIdleId = window.requestIdleCallback(
      () => {
        battlePreloadIdleId = null;
        cb();
      },
      { timeout: 600 },
    );
  } else {
    battlePreloadTimerId = window.setTimeout(() => {
      battlePreloadTimerId = null;
      cb();
    }, 60);
  }
}

function preloadSingleUrl(url: string, onSettled: () => void): void {
  if (loadedUrls.has(url) || preloadingUrls.has(url)) {
    onSettled();
    return;
  }
  preloadingUrls.add(url);
  const img = new Image();
  const finish = (ok: boolean) => {
    preloadingUrls.delete(url);
    if (ok) loadedUrls.add(url);
    onSettled();
  };
  img.onload = () => {
    if (typeof img.decode === "function") {
      img
        .decode()
        .then(() => finish(true))
        .catch(() => finish(true));
    } else {
      finish(true);
    }
  };
  img.onerror = () => finish(false);
  img.src = url;
}

/** 获取指定页面在当前视口宽度下需要预加载的全部图片 URL（跳过窄屏不显示的层） */
export function getPreloadUrlsForPages(pages: readonly BackdropPage[]): string[] {
  const urls: string[] = [];
  for (const page of pages) {
    urls.push(pageBackdropUrl(`${page}_bg.webp`));
    for (const layer of PAGE_DYNAMIC_LAYERS[page]) {
      if (matchesMinWidth(layer.minWidth)) {
        urls.push(pageBackdropUrl(layer.file));
      }
    }
  }
  return urls;
}

/**
 * 进入战斗后调用：延迟启动、利用空闲周期串行逐张预加载商店/升级/通关/阵亡背景与透明层，
 * 避免拖慢开始页首开，也避免战斗中并发解码引发掉帧。
 */
export function scheduleBattleBackdropPreload(
  pages: readonly BackdropPage[] = BATTLE_PRELOAD_PAGES,
): void {
  if (typeof window === "undefined" || battlePreloadScheduled || pages.length === 0) return;
  const queue = getPreloadUrlsForPages(pages).filter(
    (url) => !loadedUrls.has(url) && !preloadingUrls.has(url),
  );
  if (queue.length === 0) {
    battlePreloadScheduled = true;
    return;
  }
  battlePreloadScheduled = true;

  let index = 0;
  const loadNext = () => {
    if (!battlePreloadScheduled || index >= queue.length) return;
    const url = queue[index++];
    if (!url) return;
    preloadSingleUrl(url, () => {
      if (!battlePreloadScheduled || index >= queue.length) return;
      battlePreloadTimerId = window.setTimeout(() => {
        battlePreloadTimerId = null;
        scheduleIdle(loadNext);
      }, BATTLE_PRELOAD_STEP_GAP_MS);
    });
  };

  battlePreloadTimerId = window.setTimeout(() => {
    battlePreloadTimerId = null;
    scheduleIdle(loadNext);
  }, BATTLE_PRELOAD_DELAY_MS);
}

function preloadPagesImmediately(pages: readonly BackdropPage[]): void {
  for (const url of getPreloadUrlsForPages(pages)) {
    if (loadedUrls.has(url) || preloadingUrls.has(url)) continue;
    preloadingUrls.add(url);
    const img = new Image();
    img.onload = () => {
      loadedUrls.add(url);
      preloadingUrls.delete(url);
    };
    img.onerror = () => {
      preloadingUrls.delete(url);
    };
    img.src = url;
  }
}

function useActiveLayers(layers: readonly DynamicLayerSpec[]): readonly DynamicLayerSpec[] {
  const minWidthsKey = layers
    .map((l) => l.minWidth ?? "")
    .filter(Boolean)
    .join(",");

  const [viewportTick, setViewportTick] = useState(0);

  useEffect(() => {
    if (!minWidthsKey || typeof window === "undefined") return;
    const widths = Array.from(
      new Set(layers.map((l) => l.minWidth).filter((w): w is number => w !== undefined)),
    );
    if (widths.length === 0) return;

    const onChange = () => setViewportTick((t) => t + 1);
    if (typeof window.matchMedia === "function") {
      const mqls = widths.map((w) => window.matchMedia(`(min-width: ${w}px)`));
      for (const mql of mqls) {
        mql.addEventListener("change", onChange);
      }
      return () => {
        for (const mql of mqls) {
          mql.removeEventListener("change", onChange);
        }
      };
    }
    window.addEventListener("resize", onChange);
    return () => window.removeEventListener("resize", onChange);
  }, [layers, minWidthsKey]);

  return useMemo(() => {
    void viewportTick;
    return layers.filter((layer) => matchesMinWidth(layer.minWidth));
  }, [layers, viewportTick]);
}

type LoadStatus = BackdropStatus;

interface DynamicLayerProps {
  spec: DynamicLayerSpec;
  /** 整页是否允许可见（用于必需层与底图同步显现，避免先闪缺发底图） */
  revealReady: boolean;
  onLayerStatus?: (file: string, status: LoadStatus) => void;
}

const DynamicLayer: FC<DynamicLayerProps> = ({ spec, revealReady, onLayerStatus }) => {
  const url = pageBackdropUrl(spec.file);
  const imgRef = useRef<HTMLImageElement>(null);
  const [status, setStatus] = useState<LoadStatus>(() =>
    loadedUrls.has(url) ? "cached" : "loading",
  );

  useEffect(() => {
    if (loadedUrls.has(url)) {
      setStatus("cached");
      return;
    }
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      loadedUrls.add(url);
      setStatus("cached");
    } else {
      setStatus("loading");
    }
  }, [url]);

  useEffect(() => {
    onLayerStatus?.(spec.file, status);
  }, [onLayerStatus, spec.file, status]);

  if (status === "failed") return null;

  const selfReady = status === "loaded" || status === "cached";
  const show = revealReady && selfReady;
  const animClass = `ui-page-backdrop-layer-${spec.kind}`;

  return (
    <img
      ref={imgRef}
      src={url}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`ui-page-backdrop-img ui-page-backdrop-layer ${animClass} ${
        show ? (status === "cached" ? "is-cached" : "is-loaded") : ""
      }`}
      style={spec.transformOrigin ? { transformOrigin: spec.transformOrigin } : undefined}
      data-testid={`page-backdrop-layer-${spec.kind}`}
      onLoad={() => {
        loadedUrls.add(url);
        setStatus((prev) => (prev === "cached" ? "cached" : "loaded"));
      }}
      onError={() => {
        setStatus("failed");
      }}
    />
  );
};

export interface PageBackdropProps {
  page: BackdropPage;
  /** 通知父组件底图是否已就绪（供开始页切换文字标题视觉隐藏） */
  onLoadedChange?: (loaded: boolean) => void;
  /** 通知父组件底图完整加载状态（loading / loaded / cached / failed） */
  onStatusChange?: (status: BackdropStatus) => void;
  /** 强制压暗；开始页窄屏 (<1024px) 由 CSS 媒体查询自动压暗 */
  dimmed?: boolean;
  /** 可选覆盖动态层名单，默认读取 PAGE_DYNAMIC_LAYERS[page] */
  dynamicLayers?: readonly DynamicLayerSpec[];
  /** 可选覆盖预加载名单，默认留空（由进战后统一后台预加载） */
  preloadList?: readonly BackdropPage[];
}

export const PageBackdrop: FC<PageBackdropProps> = ({
  page,
  onLoadedChange,
  onStatusChange,
  dimmed = false,
  dynamicLayers = PAGE_DYNAMIC_LAYERS[page],
  preloadList = PRELOAD_PAGES,
}) => {
  const url = pageBackdropUrl(`${page}_bg.webp`);
  const imgRef = useRef<HTMLImageElement>(null);
  const [baseStatus, setBaseStatus] = useState<LoadStatus>(() =>
    loadedUrls.has(url) ? "cached" : "loading",
  );
  const [requiredStatuses, setRequiredStatuses] = useState<Record<string, LoadStatus>>({});

  const activeLayers = useActiveLayers(dynamicLayers);
  const activeRequiredLayers = useMemo(
    () => activeLayers.filter((layer) => layer.required),
    [activeLayers],
  );

  useEffect(() => {
    if (loadedUrls.has(url)) {
      setBaseStatus("cached");
      return;
    }
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      loadedUrls.add(url);
      setBaseStatus("cached");
    } else {
      setBaseStatus("loading");
    }
  }, [url]);

  const handleLayerStatus = useCallback((file: string, nextStatus: LoadStatus) => {
    setRequiredStatuses((prev) => (prev[file] === nextStatus ? prev : { ...prev, [file]: nextStatus }));
  }, []);

  // 计算整页有效状态：底图或任一激活的必需层失败 -> failed；全部就绪 -> cached/loaded；否则 loading
  const effectiveStatus: LoadStatus = useMemo(() => {
    if (baseStatus === "failed") return "failed";
    for (const layer of activeRequiredLayers) {
      const st =
        requiredStatuses[layer.file] ??
        (loadedUrls.has(pageBackdropUrl(layer.file)) ? "cached" : "loading");
      if (st === "failed") return "failed";
    }
    if (baseStatus === "loading") return "loading";
    let allCached = baseStatus === "cached";
    for (const layer of activeRequiredLayers) {
      const st =
        requiredStatuses[layer.file] ??
        (loadedUrls.has(pageBackdropUrl(layer.file)) ? "cached" : "loading");
      if (st === "loading") return "loading";
      if (st !== "cached") allCached = false;
    }
    return allCached ? "cached" : "loaded";
  }, [activeRequiredLayers, baseStatus, requiredStatuses]);

  const isReady = effectiveStatus === "loaded" || effectiveStatus === "cached";
  const baseReady = baseStatus === "loaded" || baseStatus === "cached";

  useEffect(() => {
    onLoadedChange?.(isReady);
  }, [isReady, onLoadedChange]);

  useEffect(() => {
    onStatusChange?.(effectiveStatus);
  }, [effectiveStatus, onStatusChange]);

  useEffect(() => {
    if (page === "title" && isReady && preloadList.length > 0) {
      preloadPagesImmediately(preloadList);
    }
  }, [page, isReady, preloadList]);

  return (
    <div
      className={`ui-page-backdrop is-${page} ${dimmed ? "is-dimmed" : ""}`}
      aria-hidden="true"
      data-testid={`page-backdrop-${page}`}
      data-status={effectiveStatus}
    >
      {effectiveStatus !== "failed" && (
        <div className="ui-page-backdrop-stage">
          <img
            ref={imgRef}
            src={url}
            alt=""
            aria-hidden="true"
            draggable={false}
            className={`ui-page-backdrop-img ${
              effectiveStatus === "cached"
                ? "is-cached"
                : effectiveStatus === "loaded"
                  ? "is-loaded"
                  : ""
            }`}
            data-testid={`page-backdrop-img-${page}`}
            onLoad={() => {
              loadedUrls.add(url);
              setBaseStatus((prev) => (prev === "cached" ? "cached" : "loaded"));
            }}
            onError={() => {
              setBaseStatus("failed");
            }}
          />

          {activeLayers.map((layer) => {
            // 必需层随底图并发加载以便同步显现；非必需层等底图就绪后再挂载
            if (!layer.required && !baseReady) return null;
            return (
              <DynamicLayer
                key={`${layer.kind}-${layer.file}`}
                spec={layer}
                revealReady={isReady}
                onLayerStatus={layer.required ? handleLayerStatus : undefined}
              />
            );
          })}
        </div>
      )}

      {isReady && <div className="ui-page-backdrop-scrim" />}
    </div>
  );
};
