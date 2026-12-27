import { Assets } from "pixi.js";

/** 读一份素材。失败时报清楚缺了什么并返回 null，由调用方换成简单图形，游戏照常能玩。 */
export async function tryLoad<T>(url: string, part: string): Promise<T | null> {
  try {
    const asset = await Assets.load<T>(url);
    if (asset) return asset;
    throw new Error("内容为空");
  } catch (error) {
    console.error(`素材加载失败，${part}改用简单图形：${url}`, error);
    return null;
  }
}
