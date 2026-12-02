import { PaymentMethod, TransactionType } from '@/types/database';

export interface BalanceTxSummary {
  type: TransactionType;
  amount: number;
  payment_method_id?: string | null;
  to_payment_method_id?: string | null;
}

/**
 * [회계 원리 기반 실시간 잔액 계산 엔진]
 *
 * 각 보유 자산(BANK, CASH)의 현재 잔액을 다음 공식으로 실시간 계산합니다:
 * 현재 잔액 = 시작 금액(initial_balance) + (수입 + 이체입금) - (지출 + 카드대금납부 + 이체출금)
 *
 * - 거래가 추가, 수정, 삭제되더라도 DB에 남아 있는 실제 거래 내역을 기준으로 계산되므로
 *   잔액이 어긋나거나 누락되는 현상이 원천적으로 차단됩니다.
 */
export function calculateAccountBalances(
  paymentMethods: PaymentMethod[],
  allTransactions: BalanceTxSummary[]
): PaymentMethod[] {
  // 계좌 ID별 거래 내역 순 증감액 맵
  const txNetMap = new Map<string, number>();

  for (const tx of allTransactions) {
    const amount = Number(tx.amount || 0);
    if (amount === 0) continue;

    if (tx.type === 'INCOME' && tx.payment_method_id) {
      txNetMap.set(tx.payment_method_id, (txNetMap.get(tx.payment_method_id) || 0) + amount);
    } else if (tx.type === 'EXPENSE' && tx.payment_method_id) {
      txNetMap.set(tx.payment_method_id, (txNetMap.get(tx.payment_method_id) || 0) - amount);
    } else if (tx.type === 'CARD_PAYMENT' && tx.payment_method_id) {
      txNetMap.set(tx.payment_method_id, (txNetMap.get(tx.payment_method_id) || 0) - amount);
    } else if (tx.type === 'TRANSFER') {
      if (tx.payment_method_id) {
        txNetMap.set(tx.payment_method_id, (txNetMap.get(tx.payment_method_id) || 0) - amount);
      }
      if (tx.to_payment_method_id) {
        txNetMap.set(tx.to_payment_method_id, (txNetMap.get(tx.to_payment_method_id) || 0) + amount);
      }
    }
  }

  return paymentMethods.map((pm) => {
    // 카드는 잔액 계산 제외
    if (pm.type !== 'BANK' && pm.type !== 'CASH') {
      return {
        ...pm,
        initial_balance: 0,
        balance: 0,
      };
    }

    // DB에 initial_balance 컬럼이 아직 없을 경우를 대비한 안전한 폴백 처리
    const hasInitialColumn = pm.initial_balance !== undefined && pm.initial_balance !== null;
    if (!hasInitialColumn) {
      return pm;
    }

    const initialBal = Number(pm.initial_balance || 0);
    const txNet = txNetMap.get(pm.id) || 0;

    return {
      ...pm,
      initial_balance: initialBal,
      balance: initialBal + txNet,
    };
  });
}
