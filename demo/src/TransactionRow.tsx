import type { Transaction } from './api';
import { money, shortDate } from './format';

export function TransactionRow({ tx }: { tx: Transaction }) {
  return (
    <div className={`tx tx-${tx.status.toLowerCase()}`}>
      <div>
        <div className="tx-merchant">{tx.merchant}</div>
        <div className="tx-meta">{shortDate(tx.date)}</div>
      </div>
      <div className="tx-right">
        <div className="tx-amount">{money(tx.amount)}</div>
        <div className="tx-meta">{tx.status.toLowerCase()}</div>
      </div>
    </div>
  );
}
