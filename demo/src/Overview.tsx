import { useState } from 'react';
import { ApiError, api, type Card, type TransactionPage } from './api';
import { money, moneyOf, shortDate } from './format';
import { TransactionRow } from './TransactionRow';

const PREVIEW_SIZE = 3;

type Props = {
  userId: string;
  cards: Card[];
  card: Card;
  preview: TransactionPage | null;
  onSelectCard: (id: string) => void;
  onCardUpdated: (card: Card) => void;
  onShowTransactions: () => void;
};

export function Overview({ userId, cards, card, preview, onSelectCard, onCardUpdated, onShowTransactions }: Props) {
  const [activating, setActivating] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const { spend } = card;
  const usedPct = spend.limit.amount > 0 ? Math.min(100, (spend.spent.amount / spend.limit.amount) * 100) : 0;
  const moreCount = preview ? Math.max(0, preview.totalCount - PREVIEW_SIZE) : 0;

  async function activate() {
    setActivating(true);
    setNotice(null);
    try {
      onCardUpdated(await api.activateCard(userId, card.id));
      setNotice({ kind: 'ok', text: 'Your card is now active.' });
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError(String(e));
      setNotice({ kind: 'error', text: err.traceId ? `${err.message} (Trace ID: ${err.traceId})` : err.message });
    } finally {
      setActivating(false);
    }
  }

  return (
    <>
      <label className="company">
        <span className="visually-hidden">Card</span>
        <select value={card.id} onChange={(e) => onSelectCard(e.target.value)}>
          {cards.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
              {cards.length > 1 ? ` · ${c.maskedNumber}` : ''}
            </option>
          ))}
        </select>
      </label>

      <section className="card-area" aria-label="Card">
        {card.nextInvoice && (
          <div className={card.nextInvoice.status === 'OVERDUE' ? 'invoice-tab overdue' : 'invoice-tab'}>
            {card.nextInvoice.status === 'OVERDUE' ? 'Invoice overdue' : 'Invoice due'} ·{' '}
            {money(card.nextInvoice.amount)} · {shortDate(card.nextInvoice.dueDate)}
            <span className="chev" aria-hidden>›</span>
          </div>
        )}
        <div className={`card-visual status-${card.status.toLowerCase()}`}>
          <div className="card-top">
            <span className="card-brand">{card.name}</span>
            <span className="badge">{card.status}</span>
          </div>
          <div className="card-number">{card.maskedNumber}</div>
          <span className="chev chev-card" aria-hidden>›</span>
        </div>
      </section>

      <section className="panel" aria-labelledby="spend-h">
        <h2 id="spend-h">Remaining spend</h2>
        <div className="spend-row">
          <span className="spend-value">{moneyOf(spend.remaining, spend.limit)}</span>
          <span className="chev" aria-hidden>›</span>
        </div>
        <div
          className="bar"
          role="progressbar"
          aria-label="Share of limit spent"
          aria-valuenow={Math.round(usedPct)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="bar-fill" style={{ width: `${usedPct}%` }} />
        </div>
        <p className="muted right">
          {money(spend.spent)} spent · based on your set limit
        </p>
      </section>

      <section className="panel tx-panel" aria-labelledby="tx-h">
        <h2 id="tx-h">Latest transactions</h2>
        {preview === null && <div className="skeleton small">Loading…</div>}
        {preview && preview.items.length === 0 && <p className="muted">No transactions yet.</p>}
        {preview?.items.map((t) => <TransactionRow key={t.id} tx={t} />)}
      </section>
      {moreCount > 0 && (
        <button className="more" onClick={onShowTransactions}>
          {moreCount} more items in transaction view <span className="chev" aria-hidden>›</span>
        </button>
      )}

      <div className="actions">
        {notice && (
          <p className={notice.kind === 'ok' ? 'notice ok' : 'notice bad'} role="status">
            {notice.text}
          </p>
        )}
        {card.status === 'INACTIVE' && (
          <button className="primary" onClick={activate} disabled={activating}>
            {activating ? 'Activating…' : 'Activate card'}
          </button>
        )}
        <button className="primary" onClick={() => alert('Support is not part of this demo.')}>
          Contact Qred's support
        </button>
      </div>
    </>
  );
}
