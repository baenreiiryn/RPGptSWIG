export type AiProvider = "gpt" | "local";
export type LocalModel = {
  slug: string; displayName: string; bytes: number; recommendedRamGb: number; installed: boolean;
};
export type LocalAiStatus = {
  supported: boolean; models: LocalModel[]; downloading: string; downloadedBytes: number;
  downloadError: string; inferenceError: string; busy: boolean; loaded: string; backend: string;
  ramBytes: number; freeBytes: number;
};
export function isLocalModel(model: string) {
  return model.startsWith("local:");
}
export function providerForModel(model: string): AiProvider {
  return isLocalModel(model) ? "local" : "gpt";
}
export function responsePath(model: string) {
  return isLocalModel(model) ? "/local/responses" : "/responses";
}
export function installedLocalModels(status: LocalAiStatus | null) {
  return status?.supported ? status.models.filter((model) => model.installed) : [];
}
