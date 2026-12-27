import { type FC, useEffect, useRef, useState } from "react";

export type BackdropPage = "title" | "shop" | "victory" | "gameover";
export type BackdropStatus = "loading" | "loaded" | "cached" | "failed";

export interface TitleDynamicLayerSpec {
  readonly kind: "hair" | "fx";
  readonly file: string;
  /** hair 层绕美术给出的中心点摆动，如 "42% 38%" */
  readonly transformOrigin?: string;
}

/**
 * 开始页底图加载完后在后台预加载的其余页面名单。
 * 第 8 批美术交齐 shop/victory/gameover 底图后再填入，之前留空，不请求不存在的文件。
 */
export const PRELOAD_PAGES: readonly BackdropPage[] = [];

/**
 * 美术确认交付的开始页动态层名单（title_hair.webp / title_fx.webp）。
 * 发尾旋转轴取自 concepts/pages/README.md：(672, 356.4) / (1920, 1080) = 35% 33%。
 */
export const TITLE_DYNAMIC_LAYERS: readonly TitleDynamicLayerSpec[] = [
  { kind: "hair", file: "title_hair.webp", transformOrigin: "35% 33%" },
  { kind: "fx", file: "title_fx.webp" },
];

const loadedUrls = new Set<string>();
const preloadingUrls = new Set<string>();

export function assetUrl(relativePath: string): string {
  const base = import.meta.env.BASE_URL ?? "/";
  const normalized = base.endsWith("/") ? base : `${base}/`;
  return `${normalized}${relativePath.replace(/^\/+/, "")}`;
}

export function pageBackdropUrl(file: string): string {
  return assetUrl(`assets/pages/${file}`);
}

export function isBackdropLoaded(page: BackdropPage): boolean {
  return loadedUrls.has(pageBackdropUrl(`${page}_bg.webp`));
}

/** 仅用于单测在用例间重置内存缓存 */
export function resetPageBackdropCache(): void {
  loadedUrls.clear();
  preloadingUrls.clear();
}

function preloadPages(pages: readonly BackdropPage[]): void {
  for (const page of pages) {
    const url = pageBackdropUrl(`${page}_bg.webp`);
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

type LoadStatus = BackdropStatus;

interface DynamicLayerProps {
  spec: TitleDynamicLayerSpec;
}

const DynamicLayer: FC<DynamicLayerProps> = ({ spec }) => {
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

  if (status === "failed") return null;

  const ready = status === "loaded" || status === "cached";
  const animClass =
    spec.kind === "hair" ? "ui-page-backdrop-layer-hair" : "ui-page-backdrop-layer-fx";

  return (
    <img
      ref={imgRef}
      src={url}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`ui-page-backdrop-img ui-page-backdrop-layer ${animClass} ${
        status === "cached" ? "is-cached" : ready ? "is-loaded" : ""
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
  /** 强制压暗（如第 8 批商店/结算页）；开始页窄屏 (<1024px) 由 CSS 媒体查询自动压暗 */
  dimmed?: boolean;
  /** 可选覆盖动态层名单，默认读取 TITLE_DYNAMIC_LAYERS */
  dynamicLayers?: readonly TitleDynamicLayerSpec[];
  /** 可选覆盖预加载名单，默认读取 PRELOAD_PAGES */
  preloadList?: readonly BackdropPage[];
}

export const PageBackdrop: FC<PageBackdropProps> = ({
  page,
  onLoadedChange,
  onStatusChange,
  dimmed = false,
  dynamicLayers = page === "title" ? TITLE_DYNAMIC_LAYERS : [],
  preloadList = PRELOAD_PAGES,
}) => {
  const url = pageBackdropUrl(`${page}_bg.webp`);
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

  const isReady = status === "loaded" || status === "cached";

  useEffect(() => {
    onLoadedChange?.(isReady);
  }, [isReady, onLoadedChange]);

  useEffect(() => {
    onStatusChange?.(status);
  }, [status, onStatusChange]);

  useEffect(() => {
    if (page === "title" && isReady && preloadList.length > 0) {
      preloadPages(preloadList);
    }
  }, [page, isReady, preloadList]);

  return (
    <div
      className={`ui-page-backdrop ${page === "title" ? "is-title" : ""} ${dimmed ? "is-dimmed" : ""}`}
      aria-hidden="true"
      data-testid={`page-backdrop-${page}`}
      data-status={status}
    >
      <div className="ui-page-backdrop-stage">
        {status !== "failed" && (
          <img
            ref={imgRef}
            src={url}
            alt=""
            aria-hidden="true"
            draggable={false}
            className={`ui-page-backdrop-img ${
              status === "cached" ? "is-cached" : status === "loaded" ? "is-loaded" : ""
            }`}
            data-testid={`page-backdrop-img-${page}`}
            onLoad={() => {
              loadedUrls.add(url);
              setStatus((prev) => (prev === "cached" ? "cached" : "loaded"));
            }}
            onError={() => {
              setStatus("failed");
            }}
          />
        )}

        {isReady &&
          dynamicLayers.map((layer) => (
            <DynamicLayer key={`${layer.kind}-${layer.file}`} spec={layer} />
          ))}
      </div>

      {isReady && <div className="ui-page-backdrop-scrim" />}
    </div>
  );
};
