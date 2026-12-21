import type { GameState } from "@/lib/game";
import { partyCompanions } from "@/lib/companions";
import styles from "./PartyCompanions.module.css";

export default function PartyCompanions({ state, decisionBlocked, onDecision }: {
  state: GameState;
  decisionBlocked: boolean;
  onDecision: (npcId: string, accept: boolean) => void;
}) {
  const party = partyCompanions(state);
  const offers = state.npcs.filter(npc => npc.companionOffer && !party.some(member => member.id === npc.id));
  return (
    <div id="party-sheet-panel" role="tabpanel" aria-labelledby="party-sheet-tab" className={styles.panel}>
      <h2>Companheiros do grupo</h2>
      {offers.length > 0 && <section aria-label="Propostas de entrada">
        <h3>Querem entrar no grupo</h3>
        {offers.map(npc => <article key={npc.id} className={styles.card}>
          <strong>{npc.name}</strong>
          <p>{npc.companionOffer?.reason}</p>
          <div className={styles.actions}>
            <button type="button" onClick={() => onDecision(npc.id, true)} disabled={decisionBlocked}>Aceitar {npc.name}</button>
            <button type="button" onClick={() => onDecision(npc.id, false)} disabled={decisionBlocked}>Recusar</button>
          </div>
        </article>)}
      </section>}
      {!party.length && <p>Você ainda não tem companheiros de grupo.</p>}
      {party.map(npc => <article key={npc.id} className={styles.card}>
        <h3>{npc.name}</h3>
        <p>{npc.role}</p>
        {npc.appearance && <p>{npc.appearance}</p>}
        <small>{npc.companion.reason}</small>
        <dl className={styles.stats}>
          <div><dt>Evasão</dt><dd>{npc.companion.evasion}</dd></div>
          <div><dt>PV máximos</dt><dd>{npc.companion.maxHp}</dd></div>
          <div><dt>Fadiga máxima</dt><dd>{npc.companion.maxStress}</dd></div>
        </dl>
      </article>)}
    </div>
  );
}
