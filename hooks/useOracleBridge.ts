"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { availableModel, normalizeBridgeModels, type BridgeModel } from "@/lib/gptModelSelection";

const BRIDGE_URL = "http://127.0.0.1:31415";

export type { BridgeModel } from "@/lib/gptModelSelection";
export type ModelListStatus = "idle" | "loading" | "ready" | "error";
const MODEL_KEY = "oraclerpg:gpt-model:v1";
const ECONOMY_KEY = "oraclerpg:gpt-economy:v1";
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
  const [models, setModels] = useState<BridgeModel[]>([]);
  const [modelPreference, setModelPreference] = useState("");
  const [modelListStatus, setModelListStatus] = useState<ModelListStatus>("idle");
  const [economyMode, setEconomyModePreference] = useState(false);
  const model = availableModel(models, modelPreference);
  const [error, setError] = useState("");
  const refreshing = useRef(false);

  const setModel = useCallback((slug: string) => {
    if (slug && !availableModel(models, slug)) return;
    setModelPreference(slug);
    try { window.localStorage.setItem(MODEL_KEY, slug); } catch {}
  }, [models]);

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
      setStatus("ready");
      setError("");
      if (data.account?.connected) {
        setModelListStatus((current) => current === "ready" ? current : "loading");
        try {
          const modelResponse = await fetch(`${BRIDGE_URL}/models`, { cache: "no-store" });
          if (!modelResponse.ok) throw new Error();
          const modelData = await modelResponse.json();
          if (!Array.isArray(modelData.models)) throw new Error();
          setModels(normalizeBridgeModels(modelData.models));
          setModelListStatus("ready");
        } catch {
          setModels([]);
          setModelListStatus("error");
        }
      } else {
        setModels([]);
        setModelListStatus("idle");
      }
    } catch {
      setAccount(null);
      setModels([]);
      setModelListStatus("idle");
      setStatus("missing");
    } finally {
      refreshing.current = false;
    }
  }, []);

  useEffect(() => {
    try {
      setModelPreference(window.localStorage.getItem(MODEL_KEY) || "");
      setEconomyModePreference(window.localStorage.getItem(ECONOMY_KEY) === "1");
    } catch {}
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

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

  const respond = useCallback(async (payload: {
    model: string;
    instructions: string;
    input: unknown[];
    tools?: unknown[];
    include?: string[];
    toolChoice?: unknown;
  }) => {
    if (!payload.model.trim()) throw new Error("Escolha um modelo do ChatGPT antes de usar o Mestre IA.");
    const response = await fetch(`${BRIDGE_URL}/responses`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!response.ok) {
      const err = new Error(data.error || "Falha no Mestre IA.");
      (err as Error & { code?: string }).code = data.code;
      throw err;
    }
    return data.response;
  }, []);

  return { status, account, models, model, modelPreference, modelListStatus, setModel, economyMode, setEconomyMode, error, refresh, connect, logout, respond };
}
