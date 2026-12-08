const elements = {
  weatherStatus: document.getElementById("weather-status"),
  aiModeBadge: document.getElementById("ai-mode-badge"),
  cycleCount: document.getElementById("cycle-count"),
  statusBanner: document.getElementById("status-banner"),
  activeScenariosBadge: document.getElementById("active-scenarios-badge"),
  executiveSummaryText: document.getElementById("executive-summary-text"),
  networkSvg: document.getElementById("network-svg"),
  corridorGrid: document.getElementById("corridor-grid"),
  zoneCards: document.getElementById("zone-cards"),
  logStream: document.getElementById("agent-log-stream"),
  fleetTableBody: document.getElementById("fleet-table-body"),
  ordersList: document.getElementById("orders-list"),
  warehouseTableBody: document.getElementById("warehouse-table-body"),
  focusZoneSelect: document.getElementById("focus-zone-select"),
  priorityItemSelect: document.getElementById("priority-item-select"),
  btnRunDispatch: document.getElementById("btn-run-dispatch"),
  btnReset: document.getElementById("btn-reset"),
  scenarioButtons: Array.from(document.querySelectorAll("[data-scenario]"))
};

let currentState = null;

function setBanner(text) {
  elements.statusBanner.textContent = text;
}

function escapeText(value) {
  return String(value ?? "");
}

function createEl(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = escapeText(text);
  return el;
}

async function apiRequest(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function renderHeader(state, aiMode) {
  elements.aiModeBadge.textContent =
    aiMode === "gemini-2.5-flash" ? "Gemini 2.5 Flash (Live)" : "Deterministic Simulation";
  elements.cycleCount.textContent = String(state.cycleCount || 0);

  if (state.lastWeather) {
    const w = state.lastWeather;
    elements.weatherStatus.textContent = `${w.condition} • ${w.precipitationMm} mm/h • ${w.windKmh} km/h (${w.source})`;
  }

  const active = state.activeScenarios || [];
  elements.activeScenariosBadge.textContent =
    active.length > 0 ? active.join(", ").toUpperCase() : "NOMINAL";

  for (const btn of elements.scenarioButtons) {
    const scenarioId = btn.getAttribute("data-scenario");
    btn.setAttribute("aria-pressed", active.includes(scenarioId) ? "true" : "false");
  }
}

function renderNetworkSvg(state) {
  const svg = elements.networkSvg;
  svg.replaceChildren();

  const svgNs = "http://www.w3.org/2000/svg";
  const allNodes = new Map();
  for (const w of state.warehouses) allNodes.set(w.id, { ...w, kind: "warehouse" });
  for (const z of state.zones) allNodes.set(z.id, { ...z, kind: "zone" });
  for (const j of state.junctions) allNodes.set(j.id, { ...j, kind: "junction" });

  // Draw corridors
  for (const corr of state.corridors) {
    const a = allNodes.get(corr.from);
    const b = allNodes.get(corr.to);
    if (!a || !b) continue;

    const line = document.createElementNS(svgNs, "line");
    line.setAttribute("x1", a.x);
    line.setAttribute("y1", a.y);
    line.setAttribute("x2", b.x);
    line.setAttribute("y2", b.y);
    line.setAttribute("stroke-width", corr.status === "blocked" ? "1.3" : "1.1");

    if (corr.status === "blocked") {
      line.setAttribute("stroke", "#ef4444");
      line.setAttribute("stroke-dasharray", "2.2,1.5");
    } else if (corr.status === "hazardous") {
      line.setAttribute("stroke", "#f59e0b");
      line.setAttribute("stroke-dasharray", "3.5,1.2");
    } else {
      line.setAttribute("stroke", "#22c55e");
    }
    svg.appendChild(line);
  }

  // Highlight active vehicle routes
  for (const unit of state.fleet) {
    for (const cid of unit.assignedRoute || []) {
      const corr = state.corridors.find((c) => c.id === cid);
      if (!corr) continue;
      const a = allNodes.get(corr.from);
      const b = allNodes.get(corr.to);
      if (!a || !b) continue;
      const glow = document.createElementNS(svgNs, "line");
      glow.setAttribute("x1", a.x);
      glow.setAttribute("y1", a.y);
      glow.setAttribute("x2", b.x);
      glow.setAttribute("y2", b.y);
      glow.setAttribute("stroke", "#38bdf8");
      glow.setAttribute("stroke-width", "0.65");
      glow.setAttribute("stroke-opacity", "0.95");
      svg.appendChild(glow);
    }
  }

  // Draw nodes
  for (const node of allNodes.values()) {
    const g = document.createElementNS(svgNs, "g");
    if (node.kind === "warehouse") {
      const rect = document.createElementNS(svgNs, "rect");
      rect.setAttribute("x", node.x - 2.6);
      rect.setAttribute("y", node.y - 2.6);
      rect.setAttribute("width", "5.2");
      rect.setAttribute("height", "5.2");
      rect.setAttribute("rx", "0.8");
      rect.setAttribute("fill", "#0284c7");
      rect.setAttribute("stroke", "#e0f2fe");
      rect.setAttribute("stroke-width", "0.5");
      g.appendChild(rect);
    } else if (node.kind === "zone") {
      const circle = document.createElementNS(svgNs, "circle");
      circle.setAttribute("cx", node.x);
      circle.setAttribute("cy", node.y);
      circle.setAttribute("r", "3.1");
      circle.setAttribute(
        "fill",
        node.severity === "critical" ? "#dc2626" : node.severity === "high" ? "#d97706" : "#2563eb"
      );
      circle.setAttribute("stroke", "#f8fafc");
      circle.setAttribute("stroke-width", "0.55");
      g.appendChild(circle);
    } else {
      const diamond = document.createElementNS(svgNs, "circle");
      diamond.setAttribute("cx", node.x);
      diamond.setAttribute("cy", node.y);
      diamond.setAttribute("r", "1.7");
      diamond.setAttribute("fill", "#94a3b8");
      g.appendChild(diamond);
    }

    const label = document.createElementNS(svgNs, "text");
    label.setAttribute("x", node.x);
    label.setAttribute("y", node.y - 4.2);
    label.setAttribute("text-anchor", "middle");
    label.setAttribute("fill", "#f8fafc");
    label.setAttribute("font-size", "2.9");
    label.setAttribute("font-weight", "700");
    label.textContent = node.id.replace("ZONE-", "Z-");
    g.appendChild(label);
    svg.appendChild(g);
  }
}

function renderCorridorGrid(state) {
  elements.corridorGrid.replaceChildren();
  for (const corr of state.corridors) {
    const btn = createEl("button", `corridor-card status-${corr.status}`);
    btn.type = "button";
    btn.setAttribute("role", "listitem");
    btn.setAttribute(
      "aria-label",
      `${corr.name} from ${corr.from} to ${corr.to}, status ${corr.status}. Click to toggle blockage.`
    );

    const top = createEl("div", "corridor-top");
    top.appendChild(createEl("span", "mono", corr.id));
    top.appendChild(createEl("span", `badge badge-${corr.status}`, corr.status));
    btn.appendChild(top);

    btn.appendChild(createEl("div", "", corr.name));
    btn.appendChild(
      createEl("div", "mono", `${corr.from} ↔ ${corr.to} (${corr.baseTimeMin}m)`)
    );
    if (corr.hazardReason) {
      btn.appendChild(createEl("div", "", corr.hazardReason));
    }

    btn.addEventListener("click", () => toggleCorridor(corr.id, corr.status !== "blocked"));
    elements.corridorGrid.appendChild(btn);
  }
}

function renderZoneCards(state) {
  elements.zoneCards.replaceChildren();
  for (const zone of state.zones) {
    const card = createEl("article", "zone-card");
    const head = createEl("div", "zone-card-head");
    head.appendChild(createEl("strong", "", zone.name));
    head.appendChild(createEl("span", `badge badge-${zone.severity}`, zone.severity));
    card.appendChild(head);

    card.appendChild(
      createEl(
        "div",
        "mono",
        `Med:${zone.demand.medical_kits} • H2O:${zone.demand.potable_water}L • Food:${zone.demand.food_rations} • Gen:${zone.demand.generators}`
      )
    );
    elements.zoneCards.appendChild(card);
  }
}

function renderFleetTable(state) {
  elements.fleetTableBody.replaceChildren();
  for (const unit of state.fleet) {
    const tr = document.createElement("tr");
    const tdUnit = createEl("td", "");
    tdUnit.appendChild(createEl("strong", "mono", unit.id));
    tdUnit.appendChild(createEl("div", "", unit.callsign));
    tr.appendChild(tdUnit);

    tr.appendChild(
      createEl("td", "mono", `${unit.currentNode} (${unit.gps.lat.toFixed(2)}, ${unit.gps.lon.toFixed(2)})`)
    );
    tr.appendChild(createEl("td", "mono", `${unit.fuelPct}%`));
    tr.appendChild(createEl("td", "mono", `${unit.maxPayloadKg} kg`));

    const tdStatus = document.createElement("td");
    const badgeClass = unit.status.includes("rerouted")
      ? "badge-hazardous"
      : unit.status === "dispatched"
        ? "badge-open"
        : "badge-info";
    tdStatus.appendChild(createEl("span", `badge ${badgeClass}`, unit.status));
    tr.appendChild(tdStatus);

    tr.appendChild(
      createEl(
        "td",
        "mono",
        unit.assignedRoute && unit.assignedRoute.length > 0 ? unit.assignedRoute.join(" → ") : "Standby"
      )
    );
    elements.fleetTableBody.appendChild(tr);
  }
}

function renderWarehouseTable(state) {
  elements.warehouseTableBody.replaceChildren();
  for (const wh of state.warehouses) {
    const tr = document.createElement("tr");
    const tdName = createEl("td", "");
    tdName.appendChild(createEl("strong", "mono", wh.id));
    tdName.appendChild(createEl("div", "", wh.name));
    tr.appendChild(tdName);

    tr.appendChild(createEl("td", "", wh.elevation));

    const medTd = createEl(
      "td",
      wh.inventory.medical_kits < 25 ? "mono low-stock" : "mono",
      String(wh.inventory.medical_kits)
    );
    tr.appendChild(medTd);
    tr.appendChild(createEl("td", "mono", String(wh.inventory.potable_water)));
    tr.appendChild(createEl("td", "mono", String(wh.inventory.food_rations)));
    tr.appendChild(createEl("td", "mono", String(wh.inventory.generators)));
    elements.warehouseTableBody.appendChild(tr);
  }
}

function renderOrders(state) {
  elements.ordersList.replaceChildren();
  if (!state.recentOrders || state.recentOrders.length === 0) {
    elements.ordersList.appendChild(
      createEl("p", "subtitle", "No dispatch orders issued yet.")
    );
    return;
  }

  for (const order of state.recentOrders.slice(0, 6)) {
    const card = createEl("article", "order-card");
    const head = createEl("div", "order-head");
    head.appendChild(createEl("strong", "mono", order.orderId));
    head.appendChild(
      createEl(
        "span",
        `badge ${order.rerouted ? "badge-hazardous" : "badge-open"}`,
        order.rerouted ? "REROUTED" : "CONFIRMED"
      )
    );
    card.appendChild(head);
    card.appendChild(
      createEl("div", "", `${order.callsign}: ${order.fromWarehouse} → ${order.toZone}`)
    );
    card.appendChild(
      createEl("div", "mono", `Path: ${order.pathNodes.join(" → ")} • ETA ${order.etaMinutes}m`)
    );
    const cargoText = Object.entries(order.cargo)
      .map(([k, v]) => `${k.replace("_", " ")}: ${v}`)
      .join(", ");
    card.appendChild(createEl("div", "", `Cargo (${order.cargoWeightKg} kg): ${cargoText}`));
    elements.ordersList.appendChild(card);
  }
}

function buildLogElement(entry) {
  const li = createEl("li", `log-entry stage-${entry.stage}`);
  const meta = createEl("div", "log-meta");
  meta.appendChild(
    createEl("span", "log-route", `${entry.fromAgent} → ${entry.toAgent}`)
  );
  meta.appendChild(
    createEl("span", "", `${entry.stage} • ${new Date(entry.timestamp).toLocaleTimeString()}`)
  );
  li.appendChild(meta);
  li.appendChild(createEl("div", "", entry.message));
  return li;
}

function renderLogs(logs) {
  elements.logStream.replaceChildren();
  for (const entry of (logs || []).slice(0, 24)) {
    elements.logStream.appendChild(buildLogElement(entry));
  }
}

function renderAll(state, aiMode) {
  currentState = state;
  renderHeader(state, aiMode);
  renderNetworkSvg(state);
  renderCorridorGrid(state);
  renderZoneCards(state);
  renderFleetTable(state);
  renderWarehouseTable(state);
  renderOrders(state);
  renderLogs(state.agentLogs);
}

async function toggleCorridor(corridorId, blocked) {
  try {
    setBanner(`Updating corridor ${corridorId}...`);
    const data = await apiRequest("/api/scenario", {
      method: "POST",
      body: JSON.stringify({ corridorId, blocked })
    });
    renderAll(data.state, data.aiMode);
    setBanner(data.message);
  } catch (err) {
    setBanner(`Error: ${err.message}`);
  }
}

async function triggerScenario(scenario) {
  try {
    setBanner(`Applying scenario '${scenario}'...`);
    const data = await apiRequest("/api/scenario", {
      method: "POST",
      body: JSON.stringify({ scenario, intensity: 4 })
    });
    renderAll(data.state, data.aiMode);
    if (scenario === "reset") {
      elements.executiveSummaryText.textContent = "Network reset. Awaiting autonomous dispatch cycle.";
    }
    setBanner(data.message);
  } catch (err) {
    setBanner(`Error: ${err.message}`);
  }
}

async function runDispatchCycle() {
  elements.btnRunDispatch.disabled = true;
  setBanner("Swarm cycle active: Agent 1 (Weather) → Agent 2 (Supply) → Agent 3 (Fleet) → Agent 4 (Coordinator)...");

  try {
    const payload = {
      focusZoneId: elements.focusZoneSelect.value || null,
      priorityItem: elements.priorityItemSelect.value || null
    };
    const data = await apiRequest("/api/dispatch", {
      method: "POST",
      body: JSON.stringify(payload)
    });

    const { dispatchResult, state, aiMode } = data;
    elements.executiveSummaryText.textContent = dispatchResult.executiveSummary;

    // Render updated operational tables & map
    currentState = state;
    renderHeader(state, aiMode);
    renderNetworkSvg(state);
    renderCorridorGrid(state);
    renderZoneCards(state);
    renderFleetTable(state);
    renderWarehouseTable(state);
    renderOrders(state);

    // Stream new reasoning log entries incrementally into the aria-live stream
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      renderLogs(state.agentLogs);
    } else {
      const priorLogs = (state.agentLogs || []).slice(dispatchResult.reasoningLog.length);
      renderLogs(priorLogs);
      for (let i = 0; i < dispatchResult.reasoningLog.length; i += 1) {
        await new Promise((r) => setTimeout(r, 140));
        elements.logStream.prepend(buildLogElement(dispatchResult.reasoningLog[i]));
      }
    }

    setBanner(
      `${dispatchResult.cycleId} complete: ${dispatchResult.confirmedOrders.length} order(s) confirmed via ${dispatchResult.aiEngine}.`
    );
  } catch (err) {
    setBanner(`Dispatch failed: ${err.message}`);
  } finally {
    elements.btnRunDispatch.disabled = false;
  }
}

async function bootstrap() {
  for (const btn of elements.scenarioButtons) {
    btn.addEventListener("click", () => triggerScenario(btn.getAttribute("data-scenario")));
  }
  elements.btnReset.addEventListener("click", () => triggerScenario("reset"));
  elements.btnRunDispatch.addEventListener("click", runDispatchCycle);

  try {
    const [stateRes, weatherRes] = await Promise.all([
      apiRequest("/api/state"),
      apiRequest("/api/weather")
    ]);
    stateRes.state.lastWeather = weatherRes.weather;
    renderAll(stateRes.state, stateRes.aiMode);
    setBanner("Connected to Swarm Command Backend. Live weather telemetry synchronized.");
  } catch (err) {
    setBanner(`Initialization error: ${err.message}`);
  }
}

bootstrap();
