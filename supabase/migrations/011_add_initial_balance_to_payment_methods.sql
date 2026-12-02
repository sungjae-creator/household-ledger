-- ====================================================================
-- 마이그레이션 파일: 011_add_initial_balance_to_payment_methods.sql
-- 설명:
-- 1. 결제수단/계좌(payment_methods) 테이블에 '시작 금액(initial_balance)' 컬럼 추가
-- 2. 기존 계좌들의 현재 잔액(balance)이 변하지 않도록
--    (기존 balance - 현재 DB 거래내역 순증감 합계)로 시작 금액 자동 역산 보정
-- ====================================================================

-- 1. 시작 금액(initial_balance) 컬럼 추가
ALTER TABLE public.payment_methods
ADD COLUMN IF NOT EXISTS initial_balance NUMERIC(14, 2) DEFAULT 0 NOT NULL;

-- 2. 기존 은행 계좌 및 현금(BANK, CASH)의 시작 금액 자동 역산 초기화
-- (이미 거래내역이 등록된 계좌의 경우, 현재 잔액 - 거래내역 순증감 = 시작 금액)
DO $$
DECLARE
    pm_rec RECORD;
    tx_net NUMERIC(14, 2);
BEGIN
    FOR pm_rec IN
        SELECT id, user_id, type, balance
        FROM public.payment_methods
        WHERE type IN ('BANK', 'CASH')
    LOOP
        -- 해당 계좌에서 발생한 모든 거래내역의 순 증감액 계산
        SELECT COALESCE(SUM(
            CASE
                WHEN type = 'INCOME' AND payment_method_id = pm_rec.id THEN amount
                WHEN type = 'EXPENSE' AND payment_method_id = pm_rec.id THEN -amount
                WHEN type = 'CARD_PAYMENT' AND payment_method_id = pm_rec.id THEN -amount
                WHEN type = 'TRANSFER' AND payment_method_id = pm_rec.id THEN -amount
                WHEN type = 'TRANSFER' AND to_payment_method_id = pm_rec.id THEN amount
                ELSE 0
            END
        ), 0)
        INTO tx_net
        FROM public.transactions
        WHERE user_id = pm_rec.user_id
          AND (payment_method_id = pm_rec.id OR to_payment_method_id = pm_rec.id);

        -- 시작 금액 = 기존 잔액 - 거래내역 순 증감액
        UPDATE public.payment_methods
        SET initial_balance = COALESCE(pm_rec.balance, 0) - tx_net
        WHERE id = pm_rec.id;
    END LOOP;
END $$;
