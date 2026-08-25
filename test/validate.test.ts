import { describe, expect, it } from "vitest";
import { validateMappingRecord, validateWorkRecord } from "../src/kb/validate.js";

const validMapping = {
  op_id: "OP-MIG-004",
  platform: "sitecore",
  platform_version: "xm-cloud",
  native_term: "Item import via Sitecore CLI",
  summary: "Bulk import.",
  source_urls: ["https://doc.sitecore.com/xm-cloud/example.html"],
  as_of: "2026-08-24",
  confidence: "high",
};

describe("validateMappingRecord", () => {
  it("accepts a well-formed record", () => {
    expect(validateMappingRecord(validMapping)).toEqual({ ok: true });
  });

  it("rejects non-object input", () => {
    expect(validateMappingRecord(null).ok).toBe(false);
    expect(validateMappingRecord([validMapping]).ok).toBe(false);
    expect(validateMappingRecord("x").ok).toBe(false);
  });

  it("rejects missing or malformed op_id", () => {
    const { op_id, ...noId } = validMapping;
    expect(validateMappingRecord(noId).ok).toBe(false);
    expect(validateMappingRecord({ ...validMapping, op_id: "MIG-4" }).ok).toBe(false);
    expect(validateMappingRecord({ ...validMapping, op_id: "OP-mig-004" }).ok).toBe(false);
  });

  it("rejects missing platform fields", () => {
    const { platform, ...noPlatform } = validMapping;
    expect(validateMappingRecord(noPlatform).ok).toBe(false);
    expect(validateMappingRecord({ ...validMapping, platform_version: "" }).ok).toBe(false);
  });

  it("rejects missing, empty, or non-https source_urls", () => {
    const { source_urls, ...noUrls } = validMapping;
    expect(validateMappingRecord(noUrls).ok).toBe(false);
    expect(validateMappingRecord({ ...validMapping, source_urls: [] }).ok).toBe(false);
    expect(
      validateMappingRecord({ ...validMapping, source_urls: ["http://doc.sitecore.com/x"] }).ok,
    ).toBe(false);
    expect(validateMappingRecord({ ...validMapping, source_urls: ["not a url"] }).ok).toBe(false);
  });

  it("rejects invalid enum values", () => {
    expect(validateMappingRecord({ ...validMapping, confidence: "certain" }).ok).toBe(false);
    expect(validateMappingRecord({ ...validMapping, fidelity: "loose" }).ok).toBe(false);
  });

  it("rejects malformed as_of", () => {
    expect(validateMappingRecord({ ...validMapping, as_of: "Aug 2026" }).ok).toBe(false);
  });
});

describe("validateWorkRecord", () => {
  const validWork = {
    engagement_type: "discovery-assessment",
    purpose: "Scope and risk.",
    source_urls: ["https://example.com/practice"],
  };

  it("accepts a record with an identifier field", () => {
    expect(validateWorkRecord(validWork)).toEqual({ ok: true });
    expect(
      validateWorkRecord({ artifact: "url-redirect-map", source_urls: ["https://example.com/a"] }),
    ).toEqual({ ok: true });
  });

  it("rejects records with no identifier", () => {
    expect(validateWorkRecord({ purpose: "orphan" }).ok).toBe(false);
  });

  it("enforces https source_urls like mapping records", () => {
    expect(
      validateWorkRecord({ engagement_type: "x", source_urls: ["http://insecure.example"] }).ok,
    ).toBe(false);
    expect(validateWorkRecord({ engagement_type: "x" }).ok).toBe(false);
  });
});
