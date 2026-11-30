import { describe, expect, it } from "vitest";
import { compareReadings, moveCursor, percent, shade } from "./lab";

describe("lab helpers", () => {
  it("formats percentages", () => {
    expect(percent(0.98765)).toBe("98.8%");
    expect(percent(1, 0)).toBe("100%");
  });

  it("maps values to grey levels and clamps", () => {
    expect(shade(0)).toBe(0);
    expect(shade(1)).toBe(255);
    expect(shade(0.5)).toBe(128);
    expect(shade(-3)).toBe(0);
    expect(shade(9)).toBe(255);
    expect(shade(undefined)).toBe(0);
  });

  it("keeps the grid cursor inside the 28x28 grid", () => {
    expect(moveCursor({ row: 0, col: 0 }, "ArrowUp")).toEqual({ row: 0, col: 0 });
    expect(moveCursor({ row: 27, col: 27 }, "ArrowDown")).toEqual({ row: 27, col: 27 });
    expect(moveCursor({ row: 5, col: 5 }, "ArrowRight")).toEqual({ row: 5, col: 6 });
    const same = { row: 3, col: 3 };
    expect(moveCursor(same, "a")).toBe(same);
  });

  it("describes agreement, disagreement and failure without claiming correctness", () => {
    const p = (mode, digit) => ({ mode, digit });
    expect(compareReadings([p("original", 7), p("robust", 7)]).kind).toBe("agree");
    const dis = compareReadings([p("original", 1), p("robust", 7)]);
    expect(dis.kind).toBe("disagree");
    expect(dis.text).toMatch(/original reads 1/);
    expect(compareReadings([p("original", null), p("robust", 4)]).kind).toBe("one");
    expect(compareReadings([p("original", null), p("robust", null)]).kind).toBe("none");
    expect(compareReadings([p("original", 3), p("robust", 3)]).text).not.toMatch(/correct|right/i);
  });
});
