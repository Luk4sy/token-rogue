// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { App } from "./App";
import { parseParams } from "./params";

let frames: FrameRequestCallback[] = [];
let now = 0;
const nextFrame = () => act(() => {
  const due = frames;
  frames = [];
  now += 1000 / 60;
  for (const callback of due) callback(now);
});

beforeEach(() => {
  frames = [];
  now = 0;
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => frames.push(callback));
  vi.stubGlobal("cancelAnimationFrame", () => { frames = []; });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("静止阶段里的操作，下一帧就出现在开发面板的事件里", async () => {
  await act(async () => {
    render(<App params={parseParams("?engine=fake&scene=shop&panel=1")} />);
  });
  nextFrame();
  const log = () => screen.getByTestId("dev-events").textContent;
  expect(log()).toContain("wave_cleared");
  fireEvent.click(screen.getByRole("button", { name: /^买 🐋/ }));
  nextFrame();
  expect(log()).toContain("card_bought");
});
