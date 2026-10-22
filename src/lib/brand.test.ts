import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BRAND_LOGOS } from "./brand";

// Die Original-Logos dürfen nicht verändert, neu komprimiert oder ersetzt werden.
describe("Original-Logos", () => {
  for (const [key, logo] of Object.entries(BRAND_LOGOS)) {
    it(`${key} ist byte-genau das gelieferte Original`, () => {
      const file = readFileSync(path.join(process.cwd(), "public", logo.src));
      expect(createHash("sha256").update(file).digest("hex")).toBe(logo.sha256);
    });
  }
});
