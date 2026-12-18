import { afterEach, describe, expect, it } from "vitest";
import {
  MAX_TAGS_PER_STREAM,
  addTagToStream,
  getTagsForStream,
} from "@/src/lib/streamTags";

afterEach(() => {
  localStorage.clear();
});

describe("addTagToStream", () => {
  it("returns true when a tag is added and false when at MAX_TAGS_PER_STREAM", () => {
    for (let i = 0; i < MAX_TAGS_PER_STREAM; i++) {
      expect(addTagToStream("stream-1", `tag-${i}`)).toBe(true);
    }

    expect(addTagToStream("stream-1", "overflow-tag")).toBe(false);
    expect(getTagsForStream("stream-1")).toHaveLength(MAX_TAGS_PER_STREAM);
  });

  it("returns false for empty, oversized, or duplicate tags", () => {
    expect(addTagToStream("stream-1", "   ")).toBe(false);
    expect(addTagToStream("stream-1", "x".repeat(33))).toBe(false);
    expect(addTagToStream("stream-1", "alpha")).toBe(true);
    expect(addTagToStream("stream-1", "alpha")).toBe(false);
  });
});
