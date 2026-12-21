"use client";

import type { useOracleBridge } from "@/hooks/useOracleBridge";
import OfflineCacheControl from "@/components/OfflineCacheControl";
export type GptModelSettings = ReturnType<typeof useOracleBridge>;

export default function GptModelPicker({ settings, disabled = false }: { settings: GptModelSettings; disabled?: boolean }) {
  const { models, model, modelPreference, modelListStatus, setModel, economyMode, setEconomyMode, refresh, provider, local } = settings;
  const localMode = provider === "local";
  const locked = disabled || Boolean(local?.busy);
  const message = modelListStatus === "error"
    ? "Não foi possível carregar os modelos disponíveis."
    : modelListStatus !== "ready"
      ? "Carregando os modelos da conta…"
      : !models.length
        ? localMode ? "Baixe um modelo para usar a IA do celular." : "A conta não disponibilizou nenhum modelo."
        : !model && modelPreference
          ? "O modelo salvo não está disponível. Escolha outro."
          : !model
            ? "Escolha um modelo para ativar a IA. Nenhum será escolhido automaticamente."
            : "A escolha vale para as próximas chamadas de IA e fica salva neste dispositivo.";
  return (
    <div className="gptModelSettings">
      <label className="modelPicker">
        <span>Provedor de IA</span>
        <select value={provider} disabled={locked} onChange={(event) => settings.setProvider(event.target.value === "local" ? "local" : "gpt")}>
          <option value="gpt">ChatGPT · online</option>
          <option value="local">Gemma · no dispositivo</option>
        </select>
      </label>
      {localMode ? (
        <>
          <p className="gptModelHint">Processamento no próprio celular, sem login ou cota GPT. Não há envio automático ao ChatGPT.</p>
          {!local ? <p className="gptModelHint">O runtime Gemma requer o APK Android atualizado. Abra o OracleRPG nele.</p> : (
            <>
              <div className="localModelList">
                {local.models.map((entry) => (
                  <div className="localModelCard" key={entry.slug}>
                    <div><strong>{entry.displayName}</strong><small>{(entry.bytes / 1e9).toFixed(2).replace(".", ",")} GB · {entry.recommendedRamGb} GB RAM recomendados</small></div>
                    {entry.installed ? <div className="localModelActions"><button type="button" disabled={locked} onClick={() => setModel(entry.slug)}>{model === entry.slug ? "Selecionado" : "Usar"}</button><button type="button" disabled={locked || !!local.downloading} onClick={() => { if (window.confirm("Remover este modelo baixado do celular?")) void settings.localAction("remove", entry.slug); }}>Remover</button></div>
                      : local.downloading === entry.slug ? <div className="localDownload"><progress max={entry.bytes} value={local.downloadedBytes} /><small>{Math.min(100, Math.round(local.downloadedBytes / entry.bytes * 100))}%</small><button type="button" onClick={() => void settings.localAction("cancel-download")}>Cancelar</button></div>
                      : <button type="button" disabled={locked || !!local.downloading || local.freeBytes < entry.bytes + 256 * 1024 * 1024} onClick={() => { if (window.confirm(`Baixar ${entry.displayName} (${(entry.bytes / 1e9).toFixed(2)} GB)? Recomenda-se Wi-Fi.`)) void settings.localAction("download", entry.slug); }}>Baixar</button>}
                  </div>
                ))}
              </div>
              <p className="gptModelHint">{(local.freeBytes / 1e9).toFixed(1)} GB livres · {local.loaded ? `Motor ${local.backend.toUpperCase()} carregado` : "Modelo carregado sob demanda"}{local.busy ? " · Gerando…" : ""}</p>
              {local.downloadError && <p className="gptModelHint" role="alert">{local.downloadError}</p>}
              {local.inferenceError && <p className="gptModelHint" role="alert">{local.inferenceError}</p>}
              <label className="modelPicker"><span>Contexto local</span><select value={settings.localContext} disabled={locked} onChange={(event) => settings.setLocalContext(Number(event.target.value))}><option value={4096}>4K · menor memória</option><option value={8192}>8K · recomendado</option><option value={16384}>16K · mais memória</option></select></label>
              <label className="modelPicker"><span>Aceleração</span><select value={settings.localBackend} disabled={locked} onChange={(event) => settings.setLocalBackend(event.target.value === "cpu" ? "cpu" : "auto")}><option value="auto">GPU automática · fallback CPU</option><option value="cpu">CPU · compatibilidade</option></select></label>
              {local.loaded && <button type="button" className="ghost" disabled={locked} onClick={() => void settings.localAction("unload")}>Liberar memória do modelo</button>}
              <OfflineCacheControl />
            </>
          )}
        </>
      ) : settings.account?.connected ? (
        <p className="gptModelHint">ChatGPT conectado como {settings.account.name || settings.account.email || "conta ChatGPT"}.</p>
      ) : settings.status === "ready" ? (
        <button type="button" className="primary enabled" disabled={locked} onClick={() => void settings.connect()}>Conectar ChatGPT</button>
      ) : (
        <p className="gptModelHint">Abra o APK ou inicie o Oracle Bridge no computador e atualize a conexão.</p>
      )}
      <label className="modelPicker">
        <span>Modelo do Mestre IA</span>
        <select value={model} onChange={(event) => setModel(event.target.value)} disabled={locked || !models.length}>
          <option value="">Escolha um modelo</option>
          {models.map((entry) => <option key={entry.slug} value={entry.slug}>{entry.displayName}{entry.displayName !== entry.slug ? ` · ${entry.slug}` : ""}</option>)}
        </select>
      </label>
      <p className="gptModelHint" role="status">{message}</p>
      {modelListStatus === "error" && <button className="ghost" type="button" onClick={() => void refresh()}>Atualizar lista</button>}
      {!localMode && <label className="gptEconomyOption">
        <input type="checkbox" checked={economyMode} disabled={locked} onChange={(event) => setEconomyMode(event.target.checked)} />
        <span><strong>Economizar chamadas de IA</strong><small>Desativa buscas automáticas de imagens de cena, a síntese inicial de cronologia e a geração automática do grupo. Você ainda pode buscar imagens e gerar o grupo manualmente.</small></span>
      </label>}
      {localMode && <p className="gptModelHint">Modo local: buscas de imagem na web e gerações secundárias automáticas ficam desativadas. História, retratos e grupo podem ser gerados manualmente.</p>}
      {!localMode && settings.account?.connected && <button type="button" className="ghost" disabled={locked} onClick={() => void settings.logout()}>Desconectar ChatGPT</button>}
      {settings.error && <p className="gptModelHint" role="alert">{settings.error}</p>}
      <button className="ghost" type="button" onClick={() => void refresh()}>Atualizar conexão</button>
    </div>
  );
}
