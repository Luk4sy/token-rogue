import type { CreateRenderer } from "../contract/types";

export const createRenderer: CreateRenderer = () => ({
  async mount() {},
  render() {},
  toArena: () => null,
  destroy() {},
});
