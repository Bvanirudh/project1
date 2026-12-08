import { GoogleGenAI } from "@google/genai";

const MODEL_NAME = "gemini-2.5-flash";
const DEFAULT_TIMEOUT_MS = 8000;

/**
 * Calls Google Gemini 2.5 Flash via @google/genai for structured JSON reasoning,
 * falling back deterministically if GEMINI_API_KEY is absent, rate-limited, or fails.
 */
export async function generateStructuredCoordination({
  prompt,
  fallbackFactory,
  clientOverride = null,
  timeoutMs = DEFAULT_TIMEOUT_MS
}) {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();

  if (!apiKey && !clientOverride) {
    return {
      data: fallbackFactory("GEMINI_API_KEY not set"),
      engine: "deterministic-fallback",
      fallbackReason: "GEMINI_API_KEY not configured"
    };
  }

  let timerId = null;
  try {
    const ai = clientOverride || new GoogleGenAI({ apiKey });
    const timeoutPromise = new Promise((_, reject) => {
      timerId = setTimeout(() => reject(new Error("Gemini request timeout")), timeoutMs);
    });

    const response = await Promise.race([
      ai.models.generateContent({
        model: MODEL_NAME,
        contents: prompt,
        config: {
          responseMimeType: "application/json",
          temperature: 0.2
        }
      }),
      timeoutPromise
    ]);

    const rawText = typeof response?.text === "string" ? response.text : "";
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object") {
      throw new Error("Empty or non-object JSON returned from Gemini");
    }

    return {
      data: parsed,
      engine: MODEL_NAME,
      fallbackReason: null
    };
  } catch (err) {
    const message = err?.message || "Unknown Gemini error";
    const isRateLimit =
      err?.status === 429 ||
      message.includes("429") ||
      message.toLowerCase().includes("rate") ||
      message.toLowerCase().includes("quota");
    const reason = isRateLimit ? "Gemini API rate limit (429)" : message;

    return {
      data: fallbackFactory(reason),
      engine: "deterministic-fallback",
      fallbackReason: reason
    };
  } finally {
    if (timerId) {
      clearTimeout(timerId);
    }
  }
}
