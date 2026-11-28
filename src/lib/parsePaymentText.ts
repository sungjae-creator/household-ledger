import { Category, PaymentMethod, TransactionType } from '@/types/database';

export interface ParsedPaymentResult {
  type: TransactionType;
  transactionDate: string;
  amount: string;
  description: string;
  matchedPaymentMethodId: string;
  matchedPaymentType: 'CARD' | 'BANK' | 'CASH' | '';
  suggestedMajor: string;
  suggestedCategoryId: string;
  categoryMatchSource: 'KEYWORD' | 'NONE';
}

/**
 * 카카오톡 결제 알림톡, 문자(SMS), 은행 푸시 알림 텍스트를 해독하여
 * 가계부 거래 항목을 자동으로 추출하는 스마트 파서
 */
export function parsePaymentNotificationText(
  rawText: string,
  paymentMethods: PaymentMethod[],
  categories: Category[]
): ParsedPaymentResult {
  const today = new Date();
  const currentYear = today.getFullYear();
  const currentMonth = today.getMonth() + 1;
  const defaultDate = today.toISOString().split('T')[0];

  // 1. 줄 단위 분리 및 카톡 광고/불필요 안내 문구 필터링
  const ignoreLinePatterns = [
    '채널 추가',
    '마케팅 메시지',
    '카카오톡으로 받기',
    '무료수신거부',
    '수신거부',
    '고객센터',
    'web발신',
    '웹발신',
    '이용해 주셔서',
    '감사합니다',
    '앱에서 확인',
    '바로가기',
    'http://',
    'https://',
    '발신전용',
  ];

  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => {
      if (!line) return false;
      const lower = line.toLowerCase();
      return !ignoreLinePatterns.some((pattern) => lower.includes(pattern));
    });

  const cleanFullText = lines.join(' ');
  const noSpaceFullText = cleanFullText.replace(/\s+/g, '').toLowerCase();

  // 2. 거래 유형 (수입 vs 지출) 판별
  // '입금'이 있고 '승인'/'출금'/'결제'/'일시불' 등이 없으면 수입(INCOME)으로 판별
  const hasIncomeWord = cleanFullText.includes('입금') && !cleanFullText.includes('입금자') ? true : cleanFullText.includes('입금');
  const hasExpenseWord =
    cleanFullText.includes('승인') ||
    cleanFullText.includes('결제') ||
    cleanFullText.includes('출금') ||
    cleanFullText.includes('일시불') ||
    cleanFullText.includes('할부') ||
    cleanFullText.includes('취소');

  const type: TransactionType = hasIncomeWord && !hasExpenseWord ? 'INCOME' : 'EXPENSE';

  // 3. 금액 추출 ('누적', '잔액', '한도' 등이 포함된 줄 제외)
  let extractedAmount = '';
  const nonAmountLineKeywords = ['누적', '잔액', '한도', '포인트', '마일리지', '합계', '잔여'];

  for (const line of lines) {
    if (nonAmountLineKeywords.some((kw) => line.includes(kw))) {
      continue;
    }
    const wonMatch = line.match(/([\d,]+)\s*원/);
    if (wonMatch) {
      const numeric = wonMatch[1].replace(/,/g, '');
      if (parseInt(numeric, 10) > 0) {
        extractedAmount = numeric;
        break;
      }
    }
  }

  // 4. 날짜 추출 (YYYY-MM-DD -> MM/DD -> MM.DD -> M월 D일 순)
  let extractedDate = defaultDate;
  const fullDateMatch = cleanFullText.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (fullDateMatch) {
    const y = fullDateMatch[1];
    const m = fullDateMatch[2].padStart(2, '0');
    const d = fullDateMatch[3].padStart(2, '0');
    extractedDate = `${y}-${m}-${d}`;
  } else {
    const shortDateMatch = cleanFullText.match(/(?:^|\s|,)(\d{1,2})[./](\d{1,2})(?:\s|$|:|,)/);
    const korDateMatch = cleanFullText.match(/(\d{1,2})월\s*(\d{1,2})일/);

    const mRaw = shortDateMatch ? shortDateMatch[1] : korDateMatch ? korDateMatch[1] : null;
    const dRaw = shortDateMatch ? shortDateMatch[2] : korDateMatch ? korDateMatch[2] : null;

    if (mRaw && dRaw) {
      const mNum = parseInt(mRaw, 10);
      const dNum = parseInt(dRaw, 10);
      if (mNum >= 1 && mNum <= 12 && dNum >= 1 && dNum <= 31) {
        // 만약 1월에 12월 결제 문자를 입력하면 전년도로 보정
        const targetYear = currentMonth === 1 && mNum === 12 ? currentYear - 1 : currentYear;
        extractedDate = `${targetYear}-${String(mNum).padStart(2, '0')}-${String(dNum).padStart(2, '0')}`;
      }
    }
  }

  // 5. 결제수단 / 계좌 자동 매칭 (공백 제거 비교로 '춘식이 모바일 로카' <-> '춘식이모바일로카' 완벽 매칭)
  let matchedPaymentMethodId = '';
  let matchedPaymentType: 'CARD' | 'BANK' | 'CASH' | '' = '';

  const candidatePayments =
    type === 'INCOME'
      ? paymentMethods.filter((pm) => pm.type === 'BANK' || pm.type === 'CASH')
      : paymentMethods;

  // 1차: 등록된 결제수단 이름 전체(공백 제거)가 텍스트에 포함되는지 확인
  for (const pm of candidatePayments) {
    const cleanPmName = pm.name.replace(/\s+/g, '').toLowerCase();
    if (cleanPmName && noSpaceFullText.includes(cleanPmName)) {
      matchedPaymentMethodId = pm.id;
      matchedPaymentType = pm.type === 'CARD' || pm.type === 'BANK' || pm.type === 'CASH' ? pm.type : 'CARD';
      break;
    }
  }

  // 2차: 부분 키워드 매칭 (예: '삼성카드' 등록 시 텍스트에 '삼성' 포함, '롯데' -> '로카' 등)
  if (!matchedPaymentMethodId) {
    const cardKeywords = ['삼성', '현대', '신한', '국민', 'kb', '롯데', '로카', '하나', '우리', '농협', 'nh', '카카오', '토스', '네이버', '춘식이', 'bc'];
    for (const pm of candidatePayments) {
      const cleanPmName = pm.name.replace(/\s+/g, '').toLowerCase();
      for (const kw of cardKeywords) {
        if (cleanPmName.includes(kw) && noSpaceFullText.includes(kw)) {
          matchedPaymentMethodId = pm.id;
          matchedPaymentType = pm.type === 'CARD' || pm.type === 'BANK' || pm.type === 'CASH' ? pm.type : 'CARD';
          break;
        }
      }
      if (matchedPaymentMethodId) break;
    }
  }

  // 6. 사용처(가맹점) 추출
  // 카드사명, 본인 이름/마스킹, 금액, 날짜, 누적/잔액 줄 등을 제외하고 순수 사용처 줄 찾기
  let extractedDescription = '';
  const cardIssuerKeywords = [
    '삼성카드',
    '현대카드',
    '신한카드',
    '국민카드',
    'kb국민',
    '롯데카드',
    '하나카드',
    '우리카드',
    '농협카드',
    'nh카드',
    '비씨카드',
    '카카오뱅크',
    '토스뱅크',
    '하나저축은행',
    '로카',
  ];

  const candidateDescLines: string[] = [];

  for (const line of lines) {
    const noSpaceLine = line.replace(/\s+/g, '').toLowerCase();

    // 누적/잔액 줄 제외
    if (nonAmountLineKeywords.some((kw) => line.includes(kw))) continue;

    // 매칭된 결제수단 이름이 들어간 줄 제외 (예: '황*재 춘식이 모바일 로카(7*4*)')
    if (matchedPaymentMethodId) {
      const matchedPm = paymentMethods.find((p) => p.id === matchedPaymentMethodId);
      if (matchedPm && noSpaceLine.includes(matchedPm.name.replace(/\s+/g, '').toLowerCase())) {
        continue;
      }
    }

    // 카드번호 마스킹(예: 7*4*, 1234-****)이나 이름 마스킹(황*재) + 카드사명 줄 제외
    if (/\d\*+\d|\*\d+\*/.test(line) && (cardIssuerKeywords.some((k) => noSpaceLine.includes(k)) || line.includes('님'))) {
      continue;
    }

    // 순수 금액/승인만 있는 줄 제외 (예: '14,810원 승인')
    const strippedAmountAndAction = line
      .replace(/[\d,]+\s*원/g, '')
      .replace(/(승인|결제|출금|입금|일시불|할부|\d+개월|취소)/g, '')
      .trim();
    if (!strippedAmountAndAction) continue;

    // 순수 날짜/시간/일시불만 있는 줄 제외 (예: '일시불, 11/26 12:28')
    const strippedDateTime = strippedAmountAndAction
      .replace(/\d{4}[-./]\d{1,2}[-./]\d{1,2}/g, '')
      .replace(/\d{1,2}[./]\d{1,2}/g, '')
      .replace(/\d{1,2}:\d{2}(:\d{2})?/g, '')
      .replace(/[,.\-\s()\[\]]/g, '')
      .trim();
    if (!strippedDateTime) continue;

    // [현대카드] 같은 대괄호 헤더만 있는 줄 제외
    if (/^\[.+\]$/.test(line.trim()) && cardIssuerKeywords.some((k) => noSpaceLine.includes(k))) {
      continue;
    }

    // 만약 한 줄에 날짜/금액과 가맹점명이 섞여 있다면(예: '11/28 10:30 다이소 4,000원') 정제된 문자열 사용
    const cleanedLine = line
      .replace(/\[[^\]]+\]/g, '')
      .replace(/[\d,]+\s*원/g, '')
      .replace(/\d{4}[-./]\d{1,2}[-./]\d{1,2}/g, '')
      .replace(/\d{1,2}[./]\d{1,2}/g, '')
      .replace(/\d{1,2}:\d{2}(:\d{2})?/g, '')
      .replace(/\b(일시불|할부|승인|결제|출금|입금)\b/g, '')
      .replace(/^[,\s-]+|[,\s-]+$/g, '')
      .trim();

    if (cleanedLine && cleanedLine.length >= 2) {
      candidateDescLines.push(cleanedLine);
    }
  }

  if (candidateDescLines.length > 0) {
    extractedDescription = candidateDescLines[0];
  }

  // 7. 2단계 키워드 기반 카테고리 추천 (1단계 과거 DB 기록은 호출부에서 우선 조회)
  let suggestedMajor = '';
  let suggestedCategoryId = '';
  let categoryMatchSource: 'KEYWORD' | 'NONE' = 'NONE';

  if (extractedDescription) {
    const descLower = extractedDescription.toLowerCase();
    const targetCategories = categories.filter((c) => c.type === type);

    const keywordRules: { keywords: string[]; majorKeywords: string[]; subKeywords: string[] }[] =
      type === 'EXPENSE'
        ? [
            {
              keywords: ['그로서리', '마트', '슈퍼', '이마트', '홈플러스', '롯데마트', '코스트코', '하나로', '식자재', '반찬', '정육', '마켓컬리', '오아시스'],
              majorKeywords: ['식비'],
              subKeywords: ['부식', '장보기', '식료품'],
            },
            {
              keywords: ['스타벅스', '커피', '카페', '투썸', '이디야', '메가', '컴포즈', '빽다방', '폴바셋', '할리스', '파리바게뜨', '뚜레쥬르', '베이커리', '디저트'],
              majorKeywords: ['식비'],
              subKeywords: ['카페', '간식', '커피'],
            },
            {
              keywords: ['배달', '배민', '우아한형제들', '요기요', '쿠팡이츠', '식당', '김밥', '치킨', '피자', '국밥', '초밥', '삼겹', '갈비', '짜장', '짬뽕', '버거', '맥도날드', '롯데리아', '맘스터치', '한솥'],
              majorKeywords: ['식비'],
              subKeywords: ['외식'],
            },
            {
              keywords: ['주유', 's-oil', '에쓰오일', 'gs칼텍스', 'sk에너지', '오일뱅크', '충전소'],
              majorKeywords: ['교통', '차량'],
              subKeywords: ['주유', '유류'],
            },
            {
              keywords: ['하이패스', '주차', '택시', '카카오t', '티머니', '코레일', '철도', 'srt', '버스', '지하철', '톨게이트'],
              majorKeywords: ['교통', '차량'],
              subKeywords: ['주차', '대중교통', '택시', '통행'],
            },
            {
              keywords: ['다이소', '생활용품'],
              majorKeywords: ['생활용품'],
              subKeywords: ['잡화', '소모', '생필품'],
            },
            {
              keywords: ['편의점', 'gs25', 'cu', '세븐일레븐', '이마트24', '미니스톱'],
              majorKeywords: ['식비', '생활용품'],
              subKeywords: ['간식', '부식', '잡화'],
            },
            {
              keywords: ['병원', '의원', '치과', '안과', '피부과', '내과', '정형외과', '약국', '한의원'],
              majorKeywords: ['건강', '문화', '의료'],
              subKeywords: ['병원', '약국', '의료'],
            },
            {
              keywords: ['올리브영', '미용실', '헤어', '유니클로', '무신사', '지그재그', '의류'],
              majorKeywords: ['의복', '미용'],
              subKeywords: ['헤어', '뷰티', '의류'],
            },
            {
              keywords: ['통신', 'skt', 'kt', 'lgu+', '관리비', '도시가스', '한전', '전기요금', '수도'],
              majorKeywords: ['주거', '통신'],
              subKeywords: ['통신', '관리비', '공과금'],
            },
          ]
        : [
            {
              keywords: ['급여', '월급', '상여', '보너스'],
              majorKeywords: ['주수입', '수입'],
              subKeywords: ['급여', '상여'],
            },
            {
              keywords: ['이자', '배당'],
              majorKeywords: ['부수입', '수입'],
              subKeywords: ['이자', '금융'],
            },
          ];

    for (const rule of keywordRules) {
      if (rule.keywords.some((kw) => descLower.includes(kw))) {
        // 1차: 대분류와 소분류가 모두 일치하는 카테고리 찾기
        let found = targetCategories.find(
          (c) =>
            rule.majorKeywords.some((mk) => c.major_name.includes(mk)) &&
            rule.subKeywords.some((sk) => c.sub_name.includes(sk))
        );
        // 2차: 대분류만이라도 일치하는 첫 번째 카테고리 찾기
        if (!found) {
          found = targetCategories.find((c) =>
            rule.majorKeywords.some((mk) => c.major_name.includes(mk))
          );
        }
        if (found) {
          suggestedMajor = found.major_name;
          suggestedCategoryId = found.id;
          categoryMatchSource = 'KEYWORD';
          break;
        }
      }
    }
  }

  return {
    type,
    transactionDate: extractedDate,
    amount: extractedAmount,
    description: extractedDescription,
    matchedPaymentMethodId,
    matchedPaymentType,
    suggestedMajor,
    suggestedCategoryId,
    categoryMatchSource,
  };
}
