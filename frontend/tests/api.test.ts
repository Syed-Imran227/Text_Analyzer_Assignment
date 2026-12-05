import { describe, expect, it } from "vitest";
import { extractFastApiError } from "@/lib/api";

describe("extractFastApiError", () => {
  it("extracts item-level 422 FastAPI validation errors into itemErrors", () => {
    const body = {
      detail: [
        {
          loc: ["body", "texts", 2],
          msg: "Passage 3 has 120 words; must be between 150 and 250 words.",
          type: "value_error",
        },
        {
          loc: ["body", "texts", 7],
          msg: "Passage 8 has 280 words; must be between 150 and 250 words.",
          type: "value_error",
        },
      ],
    };

    const error = extractFastApiError(422, body);
    expect(error.status).toBe(422);
    expect(error.itemErrors[2]).toContain("Passage 3 has 120 words");
    expect(error.itemErrors[7]).toContain("Passage 8 has 280 words");
    expect(error.validationErrors).toHaveLength(2);
    expect(error.message).toContain("2 validation issues total");
  });

  it("extracts 429 retry-after header and detail message", () => {
    const error = extractFastApiError(
      429,
      { detail: "Rate limit exceeded. Please retry in 42 seconds." },
      "42"
    );
    expect(error.status).toBe(429);
    expect(error.retryAfterSeconds).toBe(42);
    expect(error.message).toContain("42 seconds");
  });

  it("provides clean fallback messages for 502 and 504 upstream failures", () => {
    const gatewayError = extractFastApiError(502, null);
    expect(gatewayError.status).toBe(502);
    expect(gatewayError.message).toContain("Nothing was saved");

    const timeoutError = extractFastApiError(504, null);
    expect(timeoutError.status).toBe(504);
    expect(timeoutError.message).toContain("timed out");
  });
});
