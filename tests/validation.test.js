import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ValidationError,
  sanitizeText,
  validateScenarioPayload,
  validateDispatchPayload,
  validateWeatherQuery
} from "../utils/validation.js";

describe("Input validation & sanitization", () => {
  it("sanitizes HTML/script characters and trims control bytes", () => {
    const cleaned = sanitizeText("  <script>alert('xss')</script>\nUrgent\tmeds  ");
    assert.equal(cleaned, "scriptalert(xss)/script Urgent meds");
  });

  it("accepts valid preset scenario payloads", () => {
    const res = validateScenarioPayload({ scenario: "flash_flood", intensity: 5 });
    assert.deepEqual(res, { mode: "preset_scenario", scenario: "flash_flood", intensity: 5 });
  });

  it("accepts valid corridor toggle payloads", () => {
    const res = validateScenarioPayload({ corridorId: "CORR-HWY-1", blocked: true });
    assert.deepEqual(res, { mode: "corridor_toggle", corridorId: "CORR-HWY-1", blocked: true });
  });

  it("rejects unknown scenarios and invalid intensities", () => {
    assert.throws(
      () => validateScenarioPayload({ scenario: "alien_invasion" }),
      ValidationError
    );
    assert.throws(
      () => validateScenarioPayload({ scenario: "flash_flood", intensity: 99 }),
      ValidationError
    );
    assert.throws(
      () => validateScenarioPayload({ corridorId: "bad<id>", blocked: true }),
      ValidationError
    );
    assert.throws(
      () => validateScenarioPayload({ corridorId: "CORR-HWY-1", blocked: "yes" }),
      ValidationError
    );
  });

  it("validates dispatch payload and rejects bad zone or cargo types", () => {
    const valid = validateDispatchPayload({
      focusZoneId: "ZONE-ALPHA",
      priorityItem: "medical_kits",
      notes: "<b>Expedite</b> ICU drop"
    });
    assert.deepEqual(valid, {
      focusZoneId: "ZONE-ALPHA",
      priorityItem: "medical_kits",
      notes: "bExpedite/b ICU drop"
    });

    assert.throws(
      () => validateDispatchPayload({ focusZoneId: "DROP TABLE" }),
      ValidationError
    );
    assert.throws(
      () => validateDispatchPayload({ priorityItem: "luxury_goods" }),
      ValidationError
    );
  });

  it("validates weather lat/lon bounds", () => {
    assert.deepEqual(validateWeatherQuery({ lat: "29.76", lon: "-95.37" }), {
      lat: 29.76,
      lon: -95.37
    });
    assert.throws(() => validateWeatherQuery({ lat: "120", lon: "0" }), ValidationError);
    assert.throws(() => validateWeatherQuery({ lat: "10", lon: "-200" }), ValidationError);
  });
});
