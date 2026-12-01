import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, type Card, type TransactionPage } from './api';
import { Overview } from './Overview';
import { TransactionsView } from './TransactionsView';

// Auth is mocked in the case study: the API trusts the x-user-id header (see README "Demo data").
const USERS = [
  { id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', label: 'User A', hint: 'inactive card' },
  { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', label: 'User B', hint: 'active card' },
];

export type LoadError = { message: string; traceId?: string | undefined };
const toError = (e: unknown): LoadError =>
  e instanceof ApiError ? { message: e.message, traceId: e.traceId } : { message: String(e) };

export function App() {
  const [userId, setUserId] = useState(USERS[0]!.id);
  const [cards, setCards] = useState<Card[] | null>(null);
  const [cardId, setCardId] = useState<string | null>(null);
  const [preview, setPreview] = useState<TransactionPage | null>(null);
  const [error, setError] = useState<LoadError | null>(null);
  const [view, setView] = useState<'overview' | 'transactions'>('overview');
  const [reloadKey, setReloadKey] = useState(0);

  const card = cards?.find((c) => c.id === cardId) ?? null;

  // Cards for the current user.
  useEffect(() => {
    let cancelled = false;
    setCards(null);
    setError(null);
    setView('overview');
    api.listCards(userId).then(
      (res) => {
        if (cancelled) return;
        setCards(res.items);
        setCardId(res.items[0]?.id ?? null);
      },
      (e) => !cancelled && setError(toError(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [userId, reloadKey]);

  // The 3 latest transactions for the selected card (the home screen shows totalCount - 3 as "N more").
  useEffect(() => {
    if (!cardId) return;
    let cancelled = false;
    setPreview(null);
    api.listTransactions(userId, cardId, 3).then(
      (page) => !cancelled && setPreview(page),
      (e) => !cancelled && setError(toError(e)),
    );
    return () => {
      cancelled = true;
    };
  }, [userId, cardId, reloadKey]);

  const replaceCard = useCallback(
    (updated: Card) => setCards((prev) => prev?.map((c) => (c.id === updated.id ? updated : c)) ?? null),
    [],
  );

  return (
    <div className="page">
      <aside className="devbar" aria-label="Demo controls">
        <span className="devbar-title">
          Demo · {import.meta.env.MODE === 'mock' ? 'Prism mock :4010' : 'real API :3000'}
        </span>
        <div className="devbar-users" role="group" aria-label="Signed-in user">
          {USERS.map((u) => (
            <button
              key={u.id}
              className={u.id === userId ? 'chip chip-on' : 'chip'}
              aria-pressed={u.id === userId}
              onClick={() => setUserId(u.id)}
              title={u.id}
            >
              {u.label} <small>({u.hint})</small>
            </button>
          ))}
          <button className="chip" onClick={() => setReloadKey((k) => k + 1)}>
            Reload
          </button>
        </div>
      </aside>

      <main className="phone">
        <header className="topbar">
          <div className="logo">Logo</div>
          <button className="menu" onClick={() => alert('The menu is not part of this demo.')}>
            Menu
          </button>
        </header>

        {error && (
          <div className="error" role="alert">
            <strong>Something went wrong.</strong> {error.message}
            {error.traceId && <div className="trace">Trace ID: {error.traceId}</div>}
            <button className="link" onClick={() => setReloadKey((k) => k + 1)}>
              Try again
            </button>
          </div>
        )}

        {!error && cards === null && <div className="skeleton">Loading…</div>}

        {cards && cards.length === 0 && <div className="empty">You don't have any cards yet.</div>}

        {cards && card && view === 'overview' && (
          <Overview
            userId={userId}
            cards={cards}
            card={card}
            preview={preview}
            onSelectCard={setCardId}
            onCardUpdated={replaceCard}
            onShowTransactions={() => setView('transactions')}
          />
        )}

        {card && view === 'transactions' && (
          <TransactionsView userId={userId} card={card} onBack={() => setView('overview')} />
        )}
      </main>
    </div>
  );
}
