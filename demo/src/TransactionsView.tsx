import { useEffect, useState } from 'react';
import { ApiError, api, type Card, type Transaction } from './api';
import { TransactionRow } from './TransactionRow';

const PAGE_SIZE = 20;

// The full list, paged with the API's cursor (nextCursor -> cursor).
export function TransactionsView({ userId, card, onBack }: { userId: string; card: Card; onBack: () => void }) {
  const [items, setItems] = useState<Transaction[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load(next?: string) {
    setLoading(true);
    setError(null);
    try {
      const page = await api.listTransactions(userId, card.id, PAGE_SIZE, next);
      setItems((prev) => (next ? [...prev, ...page.items] : page.items));
      setTotal(page.totalCount);
      setCursor(page.nextCursor);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, card.id]);

  return (
    <section className="tx-view" aria-labelledby="all-tx-h">
      <button className="link back" onClick={onBack}>
        ‹ Back
      </button>
      <h2 id="all-tx-h">
        Transactions · {card.maskedNumber}
        {total !== null && <span className="muted"> ({items.length} of {total})</span>}
      </h2>
      <div className="panel tx-panel">
        {items.map((t) => (
          <TransactionRow key={t.id} tx={t} />
        ))}
        {loading && <div className="skeleton small">Loading…</div>}
      </div>
      {error && (
        <p className="notice bad" role="alert">
          {error}
        </p>
      )}
      {cursor && !loading && (
        <button className="more" onClick={() => load(cursor)}>
          Load more
        </button>
      )}
    </section>
  );
}
