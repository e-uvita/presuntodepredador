import { test, expect } from "bun:test";
import {
  resolveWaterParams,
  waterBleed,
  waterDefaults,
  waterMultilineDefaults,
} from "../src/lib/water-title";

const element = (attributes) => ({
  getAttribute: (name) => attributes[name] ?? null,
});

test("water params read data attributes and apply multiline overrides only past one line", () => {
  const root = element({
    "data-water-amplitude": "0.03",
    "data-water-hover-strength": "2",
    "data-water-multiline-frequency": "6",
    "data-water-speed": "nope",
  });
  const single = resolveWaterParams(root, 1);
  expect(single.amplitude).toBe(0.03);
  expect(single.hoverStrength).toBe(2);
  expect(single.frequency).toBe(waterDefaults.frequency);
  expect(single.speed).toBe(waterDefaults.speed);

  const double = resolveWaterParams(root, 2);
  expect(double.amplitude).toBe(waterMultilineDefaults.amplitude);
  expect(double.frequency).toBe(6);
  expect(double.hoverStrength).toBe(2);
});

test("safe area covers the largest wave and shrinks vertically per line", () => {
  const params = { ...waterDefaults, hoverRipple: 0, depth: 0, depthFold: 0 };
  const one = waterBleed(params, 1, 3);
  const two = waterBleed(params, 2, 3);
  expect(one.x).toBeCloseTo(params.amplitude * (1 + params.hoverStrength));
  expect(two.y).toBeCloseTo(one.y / 2);
  expect(waterBleed({ ...params, hoverStrength: 0 }, 1, 3).x).toBeCloseTo(params.amplitude);
});

test("pointer friction is configurable and clamped to the 0–1 range", () => {
  expect(resolveWaterParams(element({}), 1).pointerFriction).toBe(0.82);
  expect(
    resolveWaterParams(element({ "data-water-pointer-friction": "0.4" }), 1)
      .pointerFriction,
  ).toBe(0.4);
  expect(
    resolveWaterParams(element({ "data-water-pointer-friction": "2" }), 1)
      .pointerFriction,
  ).toBe(1);
  expect(
    resolveWaterParams(element({ "data-water-pointer-friction": "-1" }), 1)
      .pointerFriction,
  ).toBe(0);
});

test("safe area adds the relief perspective and fold to both axes", () => {
  const flat = { ...waterDefaults, depth: 0, depthFold: 0 };
  const base = waterBleed(flat, 1, 4);
  const deep = waterBleed({ ...flat, depth: 0.2, depthFold: 0.04 }, 1, 4);
  expect(deep.y - base.y).toBeCloseTo(0.1 / 0.8 + 0.04);
  expect(deep.x - base.x).toBeCloseTo(0.1 / 0.8 + 0.04 / 4);
});

test("depth attributes are read and clamped", () => {
  const params = resolveWaterParams(
    element({
      "data-water-depth": "0.9",
      "data-water-depth-noise": "-2",
      "data-water-dof-blur": "5",
      "data-water-dof-pointer": "3",
    }),
    1,
  );
  expect(params.depth).toBe(0.5);
  expect(params.depthNoise).toBe(0);
  expect(params.dofBlur).toBe(5);
  expect(params.dofPointer).toBe(1);
});
