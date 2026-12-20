"use client";

import type { BridgeModel, ModelListStatus } from "@/hooks/useOracleBridge";

export type GptModelSettings = {
  models: BridgeModel[];
  model: string;
  modelPreference: string;
  modelListStatus: ModelListStatus;
  setModel: (model: string) => void;
  economyMode: boolean;
  setEconomyMode: (enabled: boolean) => void;
  refresh: () => void | Promise<void>;
};

export default function GptModelPicker({ settings, disabled = false }: { settings: GptModelSettings; disabled?: boolean }) {
  const { models, model, modelPreference, modelListStatus, setModel, economyMode, setEconomyMode, refresh } = settings;
  const message = modelListStatus === "error"
    ? "Não foi possível carregar os modelos disponíveis."
    : modelListStatus !== "ready"
      ? "Carregando os modelos da conta…"
      : !models.length
        ? "A conta não disponibilizou nenhum modelo."
        : !model && modelPreference
          ? "O modelo salvo não está disponível. Escolha outro."
          : !model
            ? "Escolha um modelo para ativar a IA. Nenhum será escolhido automaticamente."
            : "A escolha vale para as próximas chamadas de IA e fica salva neste dispositivo.";
  return (
    <div className="gptModelSettings">
      <label className="modelPicker">
        <span>Modelo do Mestre IA</span>
        <select value={model} onChange={(event) => setModel(event.target.value)} disabled={disabled || !models.length}>
          <option value="">Escolha um modelo</option>
          {models.map((entry) => <option key={entry.slug} value={entry.slug}>{entry.displayName}{entry.displayName !== entry.slug ? ` · ${entry.slug}` : ""}</option>)}
        </select>
      </label>
      <p className="gptModelHint" role="status">{message}</p>
      {modelListStatus === "error" && <button className="ghost" type="button" onClick={() => void refresh()}>Atualizar lista</button>}
      <label className="gptEconomyOption">
        <input type="checkbox" checked={economyMode} onChange={(event) => setEconomyMode(event.target.checked)} />
        <span><strong>Economizar chamadas de IA</strong><small>Desativa buscas automáticas de imagens de cena, a síntese inicial de cronologia e a geração automática do grupo. Você ainda pode buscar imagens e gerar o grupo manualmente.</small></span>
      </label>
    </div>
  );
}
