import { test, expect } from "bun:test";
import { readFileSync } from "node:fs";
import { parseSrt } from "../src/lib/srt-parser";

process.env.BASE_URL ??= "/presuntodepredador/";
const { chapters } = await import("../src/data/chapters");

test("each chapter points to an existing, parseable SRT under public/", () => {
  for (const chapter of chapters) {
    expect(chapter.subtitlesSrc).toBeDefined();
    const path = decodeURIComponent(
      chapter.subtitlesSrc.replace(/^\/presuntodepredador\//, ""),
    );
    const cues = parseSrt(readFileSync(`public/${path}`, "utf8"));
    expect(cues.length).toBeGreaterThan(0);
  }
});
