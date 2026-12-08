import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.js";

const mockFetch = async () => ({
  ok: true,
  json: async () => ({
    current: {
      time: "2026-12-08T08:15",
      temperature_2m: 25.0,
      precipitation: 1.5,
      wind_speed_10m: 15.0,
      weather_code: 2,
      visibility: 9500
    }
  })
});

describe("Express API Integration Tests", () => {
  let server;
  let baseUrl;

  before(async () => {
    delete process.env.GEMINI_API_KEY;
    const app = createApp({ fetchFn: mockFetch });
    await new Promise((resolve) => {
      server = app.listen(0, "127.0.0.1", () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it("GET /health returns 200 ok", async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.aiMode, "deterministic-fallback");
  });

  it("GET /api/state and GET /api/weather return operational data", async () => {
    const stateRes = await fetch(`${baseUrl}/api/state`);
    assert.equal(stateRes.status, 200);
    const stateJson = await stateRes.json();
    assert.equal(stateJson.state.warehouses.length, 3);
    assert.equal(stateJson.state.zones.length, 4);

    const weatherRes = await fetch(`${baseUrl}/api/weather`);
    assert.equal(weatherRes.status, 200);
    const weatherJson = await weatherRes.json();
    assert.equal(weatherJson.weather.source, "open-meteo");
  });

  it("POST /api/scenario validates inputs and triggers flash_flood + dispatch rerouting", async () => {
    const badRes = await fetch(`${baseUrl}/api/scenario`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: "invalid_scenario" })
    });
    assert.equal(badRes.status, 400);

    const floodRes = await fetch(`${baseUrl}/api/scenario`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: "flash_flood", intensity: 5 })
    });
    assert.equal(floodRes.status, 200);
    const floodJson = await floodRes.json();
    assert.ok(floodJson.state.activeScenarios.includes("flash_flood"));

    const dispatchRes = await fetch(`${baseUrl}/api/dispatch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ focusZoneId: "ZONE-ALPHA", priorityItem: "medical_kits" })
    });
    assert.equal(dispatchRes.status, 200);
    const dispatchJson = await dispatchRes.json();
    assert.equal(dispatchJson.dispatchResult.cycleId, "CYCLE-0001");
    assert.ok(dispatchJson.dispatchResult.confirmedOrders.length > 0);
    assert.equal(dispatchJson.state.cycleCount, 1);
  });

  it("POST /api/scenario resets state cleanly and rejects malformed JSON", async () => {
    const malformedRes = await fetch(`${baseUrl}/api/dispatch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json"
    });
    assert.equal(malformedRes.status, 400);

    const resetRes = await fetch(`${baseUrl}/api/scenario`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: "reset" })
    });
    assert.equal(resetRes.status, 200);
    const resetJson = await resetRes.json();
    assert.equal(resetJson.state.cycleCount, 0);
    assert.equal(resetJson.state.activeScenarios.length, 0);
  });
});
