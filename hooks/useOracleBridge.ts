"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { availableModel, normalizeBridgeModels, type BridgeModel } from "@/lib/gptModelSelection";
import { installedLocalModels, isLocalModel, responsePath, type AiProvider, type LocalAiStatus } from "@/lib/localAi";

const BRIDGE_URL = "http://127.0.0.1:31415";

export type { BridgeModel } from "@/lib/gptModelSelection";
export type ModelListStatus = "idle" | "loading" | "ready" | "error";
const MODEL_KEY = "oraclerpg:gpt-model:v1";
const ECONOMY_KEY = "oraclerpg:gpt-economy:v1";
const PROVIDER_KEY = "oraclerpg:ai-provider:v1";
const LOCAL_MODEL_KEY = "oraclerpg:local-model:v1";
const LOCAL_CONTEXT_KEY = "oraclerpg:local-context:v1";
const LOCAL_BACKEND_KEY = "oraclerpg:local-backend:v1";
export type BridgeAccount = {
  email: string | null;
  name: string | null;
  clientId: string | null;
  scopes: string[];
  connected: boolean;
};

export type BridgeStatus = "checking" | "missing" | "ready" | "connecting" | "error";

export function useOracleBridge() {
  const [status, setStatus] = useState<BridgeStatus>("checking");
  const [account, setAccount] = useState<BridgeAccount | null>(null);
  const [gptModels, setGptModels] = useState<BridgeModel[]>([]);
  const [gptPreference, setGptPreference] = useState("");
  const [gptListStatus, setGptListStatus] = useState<ModelListStatus>("idle");
  const [local, setLocal] = useState<LocalAiStatus | null>(null);
  const [localPreference, setLocalPreference] = useState("");
  const [provider, setProviderPreference] = useState<AiProvider>("gpt");
  const providerRef = useRef<AiProvider>("gpt");
  const [localContext, setLocalContextPreference] = useState(8192);
  const [localBackend, setLocalBackendPreference] = useState<"auto" | "cpu">("auto");
  const [economyPreference, setEconomyModePreference] = useState(false);
  const economyMode = provider === "local" || economyPreference;
  const models = provider === "local" ? installedLocalModels(local) : gptModels;
  const modelPreference = provider === "local" ? localPreference : gptPreference;
  const modelListStatus = provider === "local" ? (local ? "ready" : "idle") : gptListStatus;
  const model = availableModel(models, modelPreference);
  const connected = provider === "local" ? Boolean(local?.supported && models.length) : Boolean(account?.connected);
  const [error, setError] = useState("");
  const refreshing = useRef(false);

  const setModel = useCallback((slug: string) => {
    if (slug && !availableModel(models, slug)) return;
    const key = provider === "local" ? LOCAL_MODEL_KEY : MODEL_KEY;
    if (provider === "local") setLocalPreference(slug); else setGptPreference(slug);
    try { window.localStorage.setItem(key, slug); } catch {}
  }, [models, provider]);

  const setProvider = useCallback((value: AiProvider) => {
    providerRef.current = value;
    setProviderPreference(value);
    try { window.localStorage.setItem(PROVIDER_KEY, value); } catch {}
    // The current turn captures its model; never redirect it to another provider.
  }, []);
  const setLocalContext = useCallback((value: number) => {
    if (![4096, 8192, 16384].includes(value)) return;
    setLocalContextPreference(value);
    try { window.localStorage.setItem(LOCAL_CONTEXT_KEY, String(value)); } catch {}
  }, []);
  const setLocalBackend = useCallback((value: "auto" | "cpu") => {
    if (value !== "auto" && value !== "cpu") return;
    setLocalBackendPreference(value);
    try { window.localStorage.setItem(LOCAL_BACKEND_KEY, value); } catch {}
  }, []);

  const setEconomyMode = useCallback((enabled: boolean) => {
    setEconomyModePreference(enabled);
    try { window.localStorage.setItem(ECONOMY_KEY, enabled ? "1" : "0"); } catch {}
  }, []);

  const refresh = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      const response = await fetch(`${BRIDGE_URL}/health`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = await response.json();
      setAccount(data.account || null);
      setLocal(data.local?.supported && Array.isArray(data.local.models) ? data.local : null);
      setStatus("ready");
      setError("");
      if (data.account?.connected && providerRef.current === "gpt") {
        setGptListStatus((current) => current === "ready" ? current : "loading");
        try {
          const modelResponse = await fetch(`${BRIDGE_URL}/models`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
          if (!modelResponse.ok) throw new Error();
          const modelData = await modelResponse.json();
          if (!Array.isArray(modelData.models)) throw new Error();
          setGptModels(normalizeBridgeModels(modelData.models).filter((entry) => !isLocalModel(entry.slug)));
          setGptListStatus("ready");
        } catch {
          setGptModels([]);
          setGptListStatus("error");
        }
      } else {
        setGptModels([]);
        setGptListStatus("idle");
      }
    } catch {
      setAccount(null);
      setGptModels([]);
      setLocal(null);
      setGptListStatus("idle");
      setStatus("missing");
    } finally {
      refreshing.current = false;
    }
  }, []);

  useEffect(() => {
    try {
      setGptPreference(window.localStorage.getItem(MODEL_KEY) || "");
      setLocalPreference(window.localStorage.getItem(LOCAL_MODEL_KEY) || "");
      const storedProvider = window.localStorage.getItem(PROVIDER_KEY) === "local" ? "local" : "gpt";
      providerRef.current = storedProvider;
      setProviderPreference(storedProvider);
      const storedContext = Number(window.localStorage.getItem(LOCAL_CONTEXT_KEY));
      if ([4096, 8192, 16384].includes(storedContext)) setLocalContextPreference(storedContext);
      setLocalBackendPreference(window.localStorage.getItem(LOCAL_BACKEND_KEY) === "cpu" ? "cpu" : "auto");
      setEconomyModePreference(window.localStorage.getItem(ECONOMY_KEY) === "1");
    } catch {}
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);
  useEffect(() => { void refresh(); }, [provider, refresh]);

  const connect = useCallback(async () => {
    setStatus("connecting");
    setError("");
    try {
      const response = await fetch(`${BRIDGE_URL}/auth/start`, { method: "POST" });
      if (!response.ok) throw new Error("Não foi possível iniciar o login.");
      window.setTimeout(() => void refresh(), 1500);
    } catch (cause) {
      setStatus("missing");
      setError(cause instanceof Error ? cause.message : "Oracle Bridge indisponível.");
    }
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await fetch(`${BRIDGE_URL}/auth/logout`, { method: "POST" });
    } finally {
      await refresh();
    }
  }, [refresh]);

  const localAction = useCallback(async (action: "download" | "cancel-download" | "remove" | "unload", slug?: string) => {
    setError("");
    try {
      const response = await fetch(`${BRIDGE_URL}/local/${action}`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: slug }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Falha no modelo local.");
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Falha no modelo local.");
    }
  }, [refresh]);

  const respond = useCallback(async (payload: {
    model: string;
    instructions: string;
    input: unknown[];
    tools?: unknown[];
    include?: string[];
    toolChoice?: unknown;
  }) => {
    if (!payload.model.trim()) throw new Error("Escolha um modelo antes de usar o Mestre IA.");
    const localRequest = isLocalModel(payload.model);
    if (localRequest && payload.tools?.some((tool) => (tool as { type?: string }).type === "web_search")) {
      throw new Error("Busca de imagens na web não está disponível no modelo local. Selecione GPT para usar esta função.");
    }
    const response = await fetch(`${BRIDGE_URL}${responsePath(payload.model)}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(localRequest ? {
        ...payload,
        localContext, localBackend,
        localMaxOutput: payload.instructions.startsWith("MESTRE LOCAL") ? 512 : 1200,
      } : payload),
    });
    const data = await response.json();
    if (!response.ok) {
      const err = new Error(data.error || "Falha no Mestre IA.");
      (err as Error & { code?: string }).code = data.code;
      throw err;
    }
    return data.response;
  }, [localContext, localBackend]);

  return { status, account, connected, provider, setProvider, local, localContext, setLocalContext, localBackend, setLocalBackend, localAction, models, model, modelPreference, modelListStatus, setModel, economyMode, setEconomyMode, error, refresh, connect, logout, respond };
}
