import { describe, expect, it } from "vitest";
import {
  extractSafeHttpsHost,
  isStrictPublicHttpsUrl,
} from "../../src/utils/url";

describe("Strict public HTTPS URL utility", () => {
  it("accepts valid public HTTPS URLs", () => {
    expect(isStrictPublicHttpsUrl("https://booking.bromotenggersemeru.org/")).toBe(true);
    expect(isStrictPublicHttpsUrl("https://simaksi.menlhk.go.id/daftar?gunung=merbabu")).toBe(true);
    expect(isStrictPublicHttpsUrl("https://portal.example.co.id:8443/izin")).toBe(true);
    expect(extractSafeHttpsHost("https://booking.bromotenggersemeru.org/jalur")).toBe(
      "booking.bromotenggersemeru.org",
    );
  });

  it("rejects non-HTTPS, whitespace, credentials, and over-long URLs", () => {
    expect(isStrictPublicHttpsUrl("http://simaksi.menlhk.go.id")).toBe(false);
    expect(isStrictPublicHttpsUrl(" https://simaksi.menlhk.go.id")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://simaksi.menlhk.go.id ")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://simaksi.menlhk.go.id/a b")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://simaksi.menlhk.go.id\\path")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://user:pass@simaksi.menlhk.go.id")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://user@simaksi.menlhk.go.id")).toBe(false);
    expect(
      isStrictPublicHttpsUrl(`https://example.com/${"a".repeat(490)}`),
    ).toBe(false);
  });

  it("rejects localhost, internal domains, single-label hosts, and IP literals", () => {
    expect(isStrictPublicHttpsUrl("https://localhost/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://app.localhost/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://service.local/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://db.internal/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://intranet/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://127.0.0.1/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://10.0.0.1/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://2130706433/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://0x7f.0.0.1/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://0177.0.0.1/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://[::1]/simaksi")).toBe(false);
    expect(extractSafeHttpsHost("https://127.0.0.1/simaksi")).toBeNull();
  });

  it("rejects invalid ports", () => {
    expect(isStrictPublicHttpsUrl("https://example.com:0/path")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://example.com:0443/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://example.com:65536/path")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://example.com:abc/path")).toBe(false);
  });

  it("enforces canonical ASCII LDH hostnames (punycode allowed, raw Unicode/percent-encoded rejected)", () => {
    expect(isStrictPublicHttpsUrl("https://xn--mnchen-3ya.de/simaksi")).toBe(true);
    expect(extractSafeHttpsHost("https://XN--MNCHEN-3YA.DE/simaksi")).toBe(
      "xn--mnchen-3ya.de",
    );
    expect(isStrictPublicHttpsUrl("https://münchen.de/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://g%6fogle.com/")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://boo\u212Aing.example.go.id/simaksi")).toBe(false);
    expect(isStrictPublicHttpsUrl("https://\u0130stanbul.example.com/simaksi")).toBe(false);
    expect(extractSafeHttpsHost("https://münchen.de/simaksi")).toBeNull();
  });
});
