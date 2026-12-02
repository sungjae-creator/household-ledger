-- ====================================================================
-- 마이그레이션 파일: 010_cleanup_income_expense_categories.sql
-- 설명:
-- 1. 지출(EXPENSE) 대분류에 잘못 등록된 '주수입' 등 수입 관련 카테고리 제거
-- 2. 수입(INCOME) 대분류에서 중복/모호한 '급여', '금융소득' 대분류 제거
-- 3. 수입(INCOME) '주수입' 대분류 아래에 '급여' 항목 추가 및 기존 거래 안전 이관
-- 4. 신규 가입자 기본 시드 트리거(handle_new_user_setup)도 동일 기준으로 최신화
-- ====================================================================

DO $$
DECLARE
    u_rec RECORD;
    target_jusooip_salary_id UUID;
    target_busooip_interest_id UUID;
BEGIN
    -- 모든 사용자에 대해 순회하며 카테고리 정리
    FOR u_rec IN SELECT DISTINCT user_id FROM public.categories LOOP
        -- ----------------------------------------------------------------
        -- 1. '주수입 > 급여' (INCOME) 카테고리 확보 (없으면 생성)
        -- ----------------------------------------------------------------
        SELECT id INTO target_jusooip_salary_id
        FROM public.categories
        WHERE user_id = u_rec.user_id
          AND type = 'INCOME'
          AND major_name = '주수입'
          AND sub_name = '급여'
        LIMIT 1;

        IF target_jusooip_salary_id IS NULL THEN
            INSERT INTO public.categories (user_id, type, major_name, sub_name, color, sort_order)
            VALUES (u_rec.user_id, 'INCOME', '주수입', '급여', '#10B981', 1)
            RETURNING id INTO target_jusooip_salary_id;
        END IF;

        -- ----------------------------------------------------------------
        -- 2. '부수입 > 이자/배당금' (INCOME) 카테고리 확인 (기존 '이자/배당' 포함)
        -- ----------------------------------------------------------------
        SELECT id INTO target_busooip_interest_id
        FROM public.categories
        WHERE user_id = u_rec.user_id
          AND type = 'INCOME'
          AND major_name = '부수입'
          AND (sub_name = '이자/배당금' OR sub_name = '이자/배당')
        LIMIT 1;

        IF target_busooip_interest_id IS NULL THEN
            INSERT INTO public.categories (user_id, type, major_name, sub_name, color, sort_order)
            VALUES (u_rec.user_id, 'INCOME', '부수입', '이자/배당금', '#3B82F6', 10)
            RETURNING id INTO target_busooip_interest_id;
        END IF;

        -- ----------------------------------------------------------------
        -- 3. 기존 '급여' 대분류 거래 내역을 '주수입 > 급여'로 이관 후 삭제
        -- ----------------------------------------------------------------
        UPDATE public.transactions
        SET category_id = target_jusooip_salary_id
        WHERE user_id = u_rec.user_id
          AND category_id IN (
              SELECT id FROM public.categories
              WHERE user_id = u_rec.user_id AND type = 'INCOME' AND major_name = '급여'
          );

        DELETE FROM public.categories
        WHERE user_id = u_rec.user_id
          AND type = 'INCOME'
          AND major_name = '급여';

        -- ----------------------------------------------------------------
        -- 4. 기존 '금융소득' 대분류 거래 내역을 '부수입 > 이자/배당금'으로 이관 후 삭제
        -- ----------------------------------------------------------------
        UPDATE public.transactions
        SET category_id = target_busooip_interest_id
        WHERE user_id = u_rec.user_id
          AND category_id IN (
              SELECT id FROM public.categories
              WHERE user_id = u_rec.user_id AND type = 'INCOME' AND major_name = '금융소득'
          );

        DELETE FROM public.categories
        WHERE user_id = u_rec.user_id
          AND type = 'INCOME'
          AND major_name = '금융소득';

        -- ----------------------------------------------------------------
        -- 5. 지출(EXPENSE)에 잘못 들어간 '주수입' 등 수입 관련 카테고리 제거
        -- ----------------------------------------------------------------
        -- 혹시 해당 잘못된 카테고리를 참조 중인 수입 거래가 있다면 주수입>급여로 이관
        UPDATE public.transactions
        SET category_id = target_jusooip_salary_id
        WHERE user_id = u_rec.user_id
          AND type = 'INCOME'
          AND category_id IN (
              SELECT id FROM public.categories
              WHERE user_id = u_rec.user_id AND type = 'EXPENSE' AND major_name LIKE '%수입%'
          );

        DELETE FROM public.categories
        WHERE user_id = u_rec.user_id
          AND type = 'EXPENSE'
          AND major_name LIKE '%수입%';
    END LOOP;
END $$;

-- ====================================================================
-- 향후 신규 회원가입 시에도 정리된 수입 카테고리 구조가 생성되도록 트리거 최신화
-- ====================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user_setup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- 1. 기본 결제수단 등록
    INSERT INTO public.payment_methods (user_id, name, type, sort_order) VALUES
    (NEW.id, '현금', 'CASH', 1),
    (NEW.id, '신용카드', 'CARD', 2),
    (NEW.id, '체크카드', 'CARD', 3),
    (NEW.id, '은행계좌', 'BANK', 4);

    -- 2. 기본 지출 카테고리 등록
    INSERT INTO public.categories (user_id, type, major_name, sub_name, color, sort_order) VALUES
    (NEW.id, 'EXPENSE', '식비', '주식', '#EF4444', 1),
    (NEW.id, 'EXPENSE', '식비', '부식', '#EF4444', 2),
    (NEW.id, 'EXPENSE', '식비', '외식', '#EF4444', 3),
    (NEW.id, 'EXPENSE', '식비', '카페/간식', '#EF4444', 4),
    (NEW.id, 'EXPENSE', '주거/통신', '월세', '#F97316', 5),
    (NEW.id, 'EXPENSE', '주거/통신', '관리비', '#F97316', 6),
    (NEW.id, 'EXPENSE', '주거/통신', '통신비/인터넷', '#F97316', 7),
    (NEW.id, 'EXPENSE', '주거/통신', '공과금', '#F97316', 8),
    (NEW.id, 'EXPENSE', '생활용품', '주방/욕실', '#F59E0B', 9),
    (NEW.id, 'EXPENSE', '생활용품', '가구/가전', '#F59E0B', 10),
    (NEW.id, 'EXPENSE', '생활용품', '잡화', '#F59E0B', 11),
    (NEW.id, 'EXPENSE', '의복/미용', '의류', '#10B981', 12),
    (NEW.id, 'EXPENSE', '의복/미용', '신발/잡화', '#10B981', 13),
    (NEW.id, 'EXPENSE', '의복/미용', '헤어/뷰티', '#10B981', 14),
    (NEW.id, 'EXPENSE', '건강/문화', '병원/약국', '#06B6D4', 15),
    (NEW.id, 'EXPENSE', '건강/문화', '운동/레저', '#06B6D4', 16),
    (NEW.id, 'EXPENSE', '건강/문화', '도서/공연/영화', '#06B6D4', 17),
    (NEW.id, 'EXPENSE', '교통/차량', '대중교통', '#3B82F6', 18),
    (NEW.id, 'EXPENSE', '교통/차량', '주유비', '#3B82F6', 19),
    (NEW.id, 'EXPENSE', '교통/차량', '정비/통행료', '#3B82F6', 20),
    (NEW.id, 'EXPENSE', '교육/육아', '학원/수강료', '#6366F1', 21),
    (NEW.id, 'EXPENSE', '교육/육아', '교재비', '#6366F1', 22),
    (NEW.id, 'EXPENSE', '경조사/회비', '축의/부의', '#8B5CF6', 23),
    (NEW.id, 'EXPENSE', '경조사/회비', '모임회비', '#8B5CF6', 24),
    (NEW.id, 'EXPENSE', '경조사/회비', '선물비', '#8B5CF6', 25),
    (NEW.id, 'EXPENSE', '금융/보험', '보장성보험', '#EC4899', 26),
    (NEW.id, 'EXPENSE', '금융/보험', '대출이자', '#EC4899', 27),
    (NEW.id, 'EXPENSE', '기타', '기타지출', '#64748B', 28);

    -- 3. 정리된 기본 수입 카테고리 등록 (주수입 / 부수입으로 일원화)
    INSERT INTO public.categories (user_id, type, major_name, sub_name, color, sort_order) VALUES
    (NEW.id, 'INCOME', '주수입', '급여', '#10B981', 1),
    (NEW.id, 'INCOME', '주수입', '상여금', '#10B981', 2),
    (NEW.id, 'INCOME', '부수입', '이자/배당금', '#3B82F6', 3),
    (NEW.id, 'INCOME', '부수입', '중고판매', '#F59E0B', 4),
    (NEW.id, 'INCOME', '부수입', '기타수입', '#F59E0B', 5);

    RETURN NEW;
END;
$$;
