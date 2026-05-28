import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const SPINNER = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
const POLL_INTERVAL_MS = 500;
const REQUEST_TIMEOUT_MS = 2_000;
const MAX_WAIT_MS = 120_000;

async function fetchModels(baseUrl: string): Promise<Array<{ id: string }>> {
  const r = await fetch(`${baseUrl}/models`, {
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const payload = (await r.json()) as { data: Array<{ id: string }> };
  return payload.data ?? [];
}

export default async function (pi: ExtensionAPI) {
  const baseUrl = process.env.LOCAL_LLM_URL ?? "http://127.0.0.1:8080/v1";

  // Fast path: server is already up. Skip the spinner entirely.
  let models: Array<{ id: string }> = [];
  try {
    models = await fetchModels(baseUrl);
  } catch {
    // Slow path: wait for the model to finish loading on first launch.
    const start = Date.now();
    const useSpinner = process.stdout.isTTY === true;
    process.stdout.write("Starting Gemma... (the first launch warms up the model and can take ~30s)\n");

    let frame = 0;
    while (Date.now() - start < MAX_WAIT_MS) {
      try {
        models = await fetchModels(baseUrl);
        break;
      } catch {
        // not ready yet
      }
      if (useSpinner) {
        const elapsed = Math.floor((Date.now() - start) / 1000);
        process.stdout.write(`\r${SPINNER[frame % SPINNER.length]} loading Gemma (${elapsed}s) `);
        frame++;
      }
      await new Promise((res) => setTimeout(res, POLL_INTERVAL_MS));
    }
    if (useSpinner) process.stdout.write("\r\x1b[K");
  }

  if (models.length === 0) {
    process.stdout.write(
      "⚠ Gemma is not responding yet. The local-llama provider will be registered with a placeholder model.\n" +
      "  Watch /tmp/llama-server.log for progress, then run /reload inside pi once Gemma is ready.\n",
    );
    models = [{ id: "gemma-3n-E2B-it" }];
  } else {
    process.stdout.write("Gemma is ready.\n");
  }

  pi.registerProvider("local-llama", {
    name: "Local llama.cpp",
    baseUrl,
    apiKey: "no-key-needed",
    api: "openai-completions",
    models: models.map((model) => ({
      id: model.id,
      name: model.id,
      reasoning: false,
      input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      contextWindow: 32768,
      maxTokens: 8192,
    })),
  });
}
