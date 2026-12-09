import { describe, it, expect } from "vitest";
import { formatPis, maskPis, cpfAware, maskDocField } from "@/lib/cpf";
describe("PIS", () => {
  it("formata 000.00000.00-0", () => {
    expect(formatPis("12345678901")).toBe("123.45678.90-1");
    expect(cpfAware("pis", "12345678901")).toBe("123.45678.90-1");
    expect(maskPis("1234567")).toBe("123.4567");
    expect(maskDocField("pis", "123456789012")).toBe("123.45678.90-1");
  });
});
