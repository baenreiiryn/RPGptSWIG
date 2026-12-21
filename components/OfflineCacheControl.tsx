"use client";
import { useEffect, useState } from "react";

export default function OfflineCacheControl() {
  const [supported, setSupported] = useState(false);
  const [ready, setReady] = useState(false);
  const [working, setWorking] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("caches" in window)) return;
    setSupported(true);
    void navigator.serviceWorker.getRegistration().then((registration) => {
      if (!registration?.active) return;
      const channel = new MessageChannel();
      channel.port1.onmessage = (event) => { setReady(Boolean(event.data.ready)); channel.port1.close(); };
      registration.active.postMessage({ type: "oracle-offline-status" }, [channel.port2]);
    }).catch(() => {});
  }, []);
  async function prepare() {
    setWorking(true); setError(""); setProgress("Preparando…");
    try {
      await navigator.serviceWorker.register("/oracle-offline-sw.js", { scope: "/" });
      const registration = await navigator.serviceWorker.ready;
      if (!registration.active) throw new Error("Runtime offline indisponível.");
      const channel = new MessageChannel();
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => { channel.port1.close(); reject(new Error("Preparação demorou demais. Tente novamente.")); }, 180000);
        channel.port1.onmessage = (event) => {
          if (event.data.error || event.data.ready) {
            window.clearTimeout(timer); channel.port1.close();
            if (event.data.error) reject(new Error(event.data.error)); else resolve();
          } else setProgress(`${event.data.done}/${event.data.total} arquivos`);
        };
        registration.active!.postMessage({ type: "oracle-prepare-offline" }, [channel.port2]);
      });
      setReady(true); setProgress("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Falha ao preparar a interface."); }
    finally { setWorking(false); }
  }
  if (!supported) return <p className="gptModelHint">Este navegador não permite preparar a interface offline.</p>;
  return <div className="localModelCard">
    <strong>{ready ? "Interface offline preparada" : "Jogar sem internet"}</strong>
    <small>Salva a interface e o texto do compêndio. Imagens já visitadas podem ficar em cache; sincronização na nuvem exige internet.</small>
    <button type="button" disabled={working} onClick={() => void prepare()}>{working ? progress : ready ? "Atualizar arquivos offline" : "Preparar interface offline"}</button>
    {error && <p className="gptModelHint" role="alert">{error}</p>}
  </div>;
}
