import { describe, expect, it } from "vitest";
import { canResumeDownload, getDownloadResourceIdentity, isAutoResumeEligible, parseContentRange } from "./resumable-downloads";

describe("resumable offline downloads", () => {
  it("parses a valid byte range and rejects malformed or impossible ranges", () => {
    expect(parseContentRange("bytes 1048576-2097151/4194304")).toEqual({
      start: 1048576,
      end: 2097151,
      total: 4194304,
    });
    expect(parseContentRange(null)).toBeNull();
    expect(parseContentRange("bytes 10-9/20")).toBeNull();
    expect(parseContentRange("bytes 0-20/20")).toBeNull();
    expect(parseContentRange("items 0-9/10")).toBeNull();
  });

  it("resumes only when the server confirms the exact offset and matching ETag", () => {
    const headers = new Headers({
      "content-range": "bytes 4096-8191/16384",
      etag: '"media-v4"',
    });
    expect(canResumeDownload(4096, { etag: '"media-v4"' }, { status: 206, headers })).toBe(true);
    expect(canResumeDownload(4096, { etag: '"media-v3"' }, { status: 206, headers })).toBe(false);
    expect(canResumeDownload(4097, { etag: '"media-v4"' }, { status: 206, headers })).toBe(false);
    expect(canResumeDownload(4096, { etag: '"media-v4"' }, { status: 200, headers })).toBe(false);
  });

  it("auto-resumes interrupted and offline jobs but respects manual pauses", () => {
    expect(isAutoResumeEligible({ status: "paused", pauseReason: "offline" })).toBe(true);
    expect(isAutoResumeEligible({ status: "paused", pauseReason: "interrupted" })).toBe(true);
    expect(isAutoResumeEligible({ status: "paused", pauseReason: "user" })).toBe(false);
    expect(isAutoResumeEligible({ status: "paused" })).toBe(false);
    expect(isAutoResumeEligible({ status: "failed", pauseReason: "offline" })).toBe(false);
    expect(isAutoResumeEligible({ status: "downloading" })).toBe(false);
  });

  it("keeps the same resource identity when a signed URL rotates", () => {
    const metadata = { resourceIdentity: "r2:post-123" };
    expect(getDownloadResourceIdentity("https://cdn.example/old?sig=old", metadata))
      .toBe(getDownloadResourceIdentity("https://cdn.example/new?sig=new", metadata));
    expect(getDownloadResourceIdentity("https://cdn.example/file?sig=one", {}))
      .not.toBe(getDownloadResourceIdentity("https://cdn.example/file?sig=two", {}));
  });

  it("supports Last-Modified validation when no ETag is available", () => {
    const headers = new Headers({
      "content-range": "bytes 2048-4095/8192",
      "last-modified": "Sat, 27 Dec 2026 08:00:00 GMT",
    });
    expect(canResumeDownload(2048, { lastModified: "Sat, 27 Dec 2026 08:00:00 GMT" }, { status: 206, headers })).toBe(true);
    expect(canResumeDownload(2048, { lastModified: "Fri, 26 Dec 2026 08:00:00 GMT" }, { status: 206, headers })).toBe(false);
    expect(canResumeDownload(2048, {}, { status: 206, headers })).toBe(false);
  });
});
