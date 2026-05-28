import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export default async function (pi: ExtensionAPI) {
  const baseUrl = process.env.LOCAL_LLM_URL ?? "http://127.0.0.1:8080/v1";

  let models: Array<{ id: string }> = [];
  try {
    const response = await fetch(`${baseUrl}/models`);
    const payload = (await response.json()) as { data: Array<{ id: string }> };
    models = payload.data ?? [];
  } catch {
    // llama-server may still be loading the model on first launch; register the
    // provider anyway so /model can target it once the server warms up.
    models = [{ id: "gemma-3n-E2B-it" }];
  }

  pi.registerProvider("local-llama", {
    name: "Local llama.cpp",
    baseUrl,
    // llama-server does not validate the bearer; pi.dev requires a non-empty key
    // when authHeader is on. Literal placeholder avoids the env-var-name
    // resolution heuristic on the apiKey field.
    apiKey: "no-key-needed",
    api: "openai-completions",
    models: models.map((model) => ({
      id: model.id,
      name: model.id,
      reasoning: false,
      input: ["text"],
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      // Match llama-server's -c flag in entry.sh. Undersizing makes pi.dev
      // compact aggressively the moment its own system prompt loads.
      contextWindow: 32768,
      maxTokens: 8192,
    })),
  });
}
