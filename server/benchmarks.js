// Provider boundary for future industry/size benchmark data.
const annualNational = {
  id:'bok-nonfinancial-2025',year:2025,scope:'전국 비금융 영리법인기업',
  source:'한국은행 2025년 연간 기업경영분석',
  sourceUrl:'https://www.bok.or.kr/portal/bbs/B0000501/view.do?depth=201264&menuNo=201264&nttId=11065773&programType=newsData&relate=Y',
  metrics:{
    revenueGrowth:{value:2.35,direction:'higher'},
    operatingMargin:{value:5.20,direction:'higher'},
    netMargin:{value:4.25,direction:'higher'},
    roe:{value:6.39,direction:'higher',annualOnly:true},
    roa:{value:2.92,direction:'higher',annualOnly:true},
    debtRatio:{value:116.23,direction:'lower'},
    currentRatio:{value:131.60,direction:'higher'},
  },
};
export function getBenchmarks() { return annualNational; }
