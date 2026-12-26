from __future__ import annotations

import io
import os
import re
import zipfile
import xml.etree.ElementTree as ET
from datetime import date

import fitz
import pandas as pd
import plotly.express as px
import requests
import streamlit as st


st.set_page_config(page_title="FinSight AI", page_icon="📊", layout="wide")

ACCOUNT_ROWS = [
    {"key": "revenue", "label": "매출액", "group": "성장성", "required": True, "statements": ("IS", "CIS"), "ids": ("ifrs-full_Revenue",), "aliases": ("매출액", "영업수익", "수익(매출액)", "매출액(영업수익)", "영업수익합계", "총영업수익")},
    {"key": "operatingIncome", "label": "영업이익", "group": "수익성", "required": True, "statements": ("IS", "CIS"), "ids": ("dart_OperatingIncomeLoss", "ifrs-full_ProfitLossFromOperatingActivities"), "aliases": ("영업이익", "영업이익(손실)", "영업손실", "영업손익")},
    {"key": "netIncome", "label": "당기순이익", "group": "수익성", "required": True, "statements": ("IS", "CIS"), "ids": ("ifrs-full_ProfitLoss",), "aliases": ("당기순이익", "분기순이익", "반기순이익", "연결당기순이익", "연결분기순이익", "연결반기순이익", "당기순이익(손실)", "분기순이익(손실)", "반기순이익(손실)", "당기순손익", "분기순손익", "반기순손익", "당기순손실", "분기순손실", "반기순손실", "연결총당기순이익", "연결총분기순이익")},
    {"key": "assets", "label": "자산총계", "group": "성장성", "required": True, "statements": ("BS",), "ids": ("ifrs-full_Assets",), "aliases": ("자산총계",)},
    {"key": "equity", "label": "자본총계", "group": "안정성", "required": True, "statements": ("BS",), "ids": ("ifrs-full_Equity",), "aliases": ("자본총계", "자본총액")},
    {"key": "liabilities", "label": "부채총계", "group": "안정성", "required": True, "statements": ("BS",), "ids": ("ifrs-full_Liabilities",), "aliases": ("부채총계",)},
    {"key": "currentAssets", "label": "유동자산", "group": "안정성", "required": False, "statements": ("BS",), "ids": ("ifrs-full_CurrentAssets",), "aliases": ("유동자산",)},
    {"key": "currentLiabilities", "label": "유동부채", "group": "안정성", "required": False, "statements": ("BS",), "ids": ("ifrs-full_CurrentLiabilities",), "aliases": ("유동부채",)},
    {"key": "operatingCashFlow", "label": "영업활동 현금흐름", "group": "현금흐름", "required": False, "statements": ("CF",), "ids": ("ifrs-full_CashFlowsFromUsedInOperatingActivities",), "aliases": ("영업활동현금흐름", "영업활동으로인한현금흐름", "영업활동으로 인한 현금흐름(사용)")},
    {"key": "capex", "label": "유형·무형자산 취득액", "group": "현금흐름", "required": False, "statements": ("CF",), "ids": (), "aliases": ("유형자산의취득", "유형자산취득", "유형및무형자산의취득", "유형무형자산취득")},
]
ROW_BY_KEY = {row["key"]: row for row in ACCOUNT_ROWS}
BENCHMARK = {
    "revenueGrowth": (2.35, "higher"), "operatingMargin": (5.20, "higher"),
    "netMargin": (4.25, "higher"), "roe": (6.39, "higher"), "roa": (2.92, "higher"),
    "debtRatio": (116.23, "lower"), "currentRatio": (131.60, "higher"),
}
METRIC_ROWS = [
    ("revenueGrowth", "매출 성장률", "%", "성장성", "매출액 전년 대비"),
    ("operatingGrowth", "영업이익 증가율", "%", "성장성", "영업이익 전년 대비"),
    ("operatingMargin", "영업이익률", "%", "수익성", "영업이익 ÷ 매출액"),
    ("netMargin", "순이익률", "%", "수익성", "당기순이익 ÷ 매출액"),
    ("roe", "ROE", "%", "수익성", "순이익 ÷ 평균 자본"),
    ("roa", "ROA", "%", "수익성", "순이익 ÷ 평균 자산"),
    ("debtRatio", "부채비율", "%", "안정성", "부채총계 ÷ 자본총계"),
    ("currentRatio", "유동비율", "%", "안정성", "유동자산 ÷ 유동부채"),
    ("fcf", "잉여현금흐름", "억원", "현금흐름", "영업현금흐름 − 자산 취득액"),
]
REPORTS = {"1분기": "11013", "반기": "11012", "3분기": "11014", "사업보고서": "11011"}
REPORT_QUARTER = {"11013": 1, "11012": 2, "11014": 3, "11011": 4}


def secret(name: str) -> str:
    try:
        return str(st.secrets.get(name, "") or os.getenv(name, ""))
    except Exception:
        return os.getenv(name, "")


def clean_name(value) -> str:
    return re.sub(r"[\s()（）·,]", "", str(value or "")).lower()


def parse_number(value):
    if value is None or (isinstance(value, float) and pd.isna(value)):
        return None
    text = str(value).strip()
    if not text or text == "-":
        return None
    try:
        number = float(text.replace(",", "").replace("(", "").replace(")", ""))
        return -number if text.startswith("(") else number
    except ValueError:
        return None


def as_eok(raw):
    value = parse_number(raw)
    return None if value is None else round(value / 100_000_000, 2)


def find_dart_account(items, key):
    rule = ROW_BY_KEY[key]
    for statement in rule["statements"]:
        candidates = [item for item in items if item.get("sj_div") == statement]
        for account_id in rule["ids"]:
            match = next((item for item in candidates if item.get("account_id") == account_id), None)
            if match:
                return match
        aliases = {clean_name(alias) for alias in rule["aliases"]}
        match = next((item for item in candidates if clean_name(item.get("account_nm")) in aliases), None)
        if match:
            return match
    return None


def map_dart_accounts(items, report_code, industry_code="", cumulative=False):
    mapped, issues = {}, []
    annual = report_code == "11011"
    for row in ACCOUNT_ROWS:
        key = row["key"]
        if key == "capex":
            continue
        account = find_dart_account(items, key)
        if not account:
            if row["required"]:
                related_patterns = {"revenue": r"매출|영업수익|수익", "operatingIncome": r"영업이익|영업손실|영업손익", "netIncome": r"순이익|순손실|순손익", "assets": r"자산총계|자산합계", "equity": r"자본총계|자본합계|자본총액", "liabilities": r"부채총계|부채합계"}
                related = list(dict.fromkeys(item.get("account_nm", "") for item in items if re.search(related_patterns.get(key, r"$^"), item.get("account_nm", "")) and not re.search(r"법인세|계속영업|중단영업|지배|주당|포괄|재분류", item.get("account_nm", ""))))[:3]
                finance_names = list(dict.fromkeys(item.get("account_nm", "") for item in items if item.get("sj_div") in ("IS", "CIS") and re.match(r"^(보험수익|재보험수익|이자수익|순이자손익|수수료수익|순수수료수익|투자서비스수익|보험금융수익)", clean_name(item.get("account_nm")))))[:3]
                if key == "revenue" and str(industry_code)[:2] in {"64", "65", "66"} and finance_names:
                    sector = {"64": "금융업", "65": "보험 및 연금업", "66": "금융 및 보험 관련 서비스업"}[str(industry_code)[:2]]
                    issues.append({"key": key, "label": row["label"], "kind": "industry", "reason": f"{sector} 공시에 {', '.join(finance_names)} 등의 수익 항목이 표시되고 매출액 합계 계정은 확인되지 않았습니다."})
                else:
                    reason = "조회한 재무제표에서 대응 계정을 찾지 못했습니다."
                    if related:
                        reason += " 관련 표기: " + ", ".join(related) + "."
                    reason += " 연결·별도 기준과 원문 공시를 확인해주세요."
                    issues.append({"key": key, "label": row["label"], "kind": "unmatched", "reason": reason})
            continue
        if account.get("currency", "KRW") != "KRW":
            if row["required"]:
                issues.append({"key": key, "label": row["label"], "kind": "currency", "reason": f"{account.get('account_nm')} 공시 통화가 {account.get('currency')}입니다."})
            continue
        income = "IS" in row["statements"]
        cashflow = key == "operatingCashFlow"
        current_raw = account.get("thstrm_add_amount") or account.get("thstrm_amount") if cashflow or cumulative and income else account.get("thstrm_amount")
        if income and not annual:
            previous_raw = (account.get("frmtrm_add_amount") or account.get("frmtrm_q_amount")) if cumulative else account.get("frmtrm_q_amount")
        elif cashflow:
            previous_raw = account.get("frmtrm_add_amount") or account.get("frmtrm_q_amount") or account.get("frmtrm_amount")
        else:
            previous_raw = account.get("frmtrm_amount")
        current, previous = as_eok(current_raw), as_eok(previous_raw)
        if current is not None or previous is not None:
            mapped[key] = {"current": current, "prev": previous, "source": account.get("account_nm", "")}
        if row["required"] and (current is None or previous is None):
            comp = "전년 동기" if income and not annual else "비교 기간"
            missing = "당기" if current is None else comp
            if current is None and previous is None:
                missing = "당기·" + comp
            issues.append({"key": key, "label": row["label"], "kind": "period", "reason": f"{account.get('account_nm')} 계정은 있으나 {missing} 금액이 비어 있습니다."})

    capex_names = {clean_name(name) for name in ("유형자산의취득", "무형자산의취득", "유형및무형자산의취득", "유형무형자산취득")}
    capex_items = [item for item in items if item.get("sj_div") == "CF" and item.get("currency", "KRW") == "KRW" and clean_name(item.get("account_nm")) in capex_names]
    combined = [item for item in capex_items if clean_name(item.get("account_nm")) in {clean_name("유형및무형자산의취득"), clean_name("유형무형자산취득")}]
    selected = combined or capex_items
    if selected:
        def sum_amount(fields):
            amounts = [next((as_eok(item.get(field)) for field in fields if as_eok(item.get(field)) is not None), None) for item in selected]
            return None if any(value is None for value in amounts) else round(sum(abs(value) for value in amounts), 2)
        mapped["capex"] = {"current": sum_amount(("thstrm_add_amount", "thstrm_amount")), "prev": sum_amount(("frmtrm_add_amount", "frmtrm_q_amount", "frmtrm_amount")), "source": " + ".join(dict.fromkeys(item.get("account_nm", "") for item in selected))}
    return mapped, issues


@st.cache_data(ttl=86400, show_spinner=False)
def load_companies(api_key):
    response = requests.get("https://opendart.fss.or.kr/api/corpCode.xml", params={"crtfc_key": api_key}, timeout=30)
    response.raise_for_status()
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        name = next((item for item in archive.namelist() if item.lower().endswith(".xml")), None)
        if not name:
            raise ValueError("DART 기업 목록 형식이 올바르지 않습니다.")
        root = ET.fromstring(archive.read(name))
    companies = []
    for item in root.findall(".//list"):
        corp_code = (item.findtext("corp_code") or "").strip()
        corp_name = (item.findtext("corp_name") or "").strip()
        stock_code = (item.findtext("stock_code") or "").strip()
        if corp_code and corp_name:
            companies.append({"corpCode": corp_code, "name": corp_name, "stockCode": stock_code})
    return companies


def search_companies(query, api_key, limit=20):
    q = query.strip().lower()
    if not q:
        return []
    matches = [item for item in load_companies(api_key) if q in item["name"].lower() or q in item["stockCode"]]
    return sorted(matches, key=lambda item: (item["name"].lower() != q and item["stockCode"] != q, not bool(item["stockCode"]), item["name"]))[:limit]


def get_company_industry(corp_code, api_key):
    response = requests.get("https://opendart.fss.or.kr/api/company.json", params={"crtfc_key": api_key, "corp_code": corp_code}, timeout=15)
    data = response.json()
    return data.get("induty_code", "") if data.get("status") == "000" else ""


def get_financials(corp_code, year, report_code, fs_div, api_key):
    response = requests.get("https://opendart.fss.or.kr/api/fnlttSinglAcntAll.json", params={"crtfc_key": api_key, "corp_code": corp_code, "bsns_year": str(year), "reprt_code": report_code, "fs_div": fs_div}, timeout=30)
    response.raise_for_status()
    return response.json()


def calculate_metrics(rows):
    values = {row["key"]: row for row in rows}
    def val(key, col="current"):
        return parse_number(values.get(key, {}).get(col))
    def pct(a, b):
        return None if a is None or b in (None, 0) else (a - b) / abs(b) * 100
    def ratio(a, b):
        return None if a is None or b in (None, 0) else a / b * 100
    def avg(a, b):
        return None if a is None or b is None else (a + b) / 2
    data = {
        "revenueGrowth": pct(val("revenue"), val("revenue", "prev")),
        "operatingGrowth": pct(val("operatingIncome"), val("operatingIncome", "prev")),
        "operatingMargin": ratio(val("operatingIncome"), val("revenue")),
        "netMargin": ratio(val("netIncome"), val("revenue")),
        "roe": ratio(val("netIncome"), avg(val("equity", "prev"), val("equity"))),
        "roa": ratio(val("netIncome"), avg(val("assets", "prev"), val("assets"))),
        "debtRatio": ratio(val("liabilities"), val("equity")),
        "currentRatio": ratio(val("currentAssets"), val("currentLiabilities")),
        "fcf": None if val("operatingCashFlow") is None or val("capex") is None else val("operatingCashFlow") - val("capex"),
    }
    return [{"key": key, "name": name, "value": data[key], "unit": unit, "group": group, "note": note} for key, name, unit, group, note in METRIC_ROWS]


def initial_rows():
    return [{"key": item["key"], "label": item["label"], "group": item["group"], "required": item["required"], "prev": None, "current": None, "source": ""} for item in ACCOUNT_ROWS]


def parse_pdf(uploaded):
    doc = fitz.open(stream=uploaded.getvalue(), filetype="pdf")
    all_rows = []
    for page_no, page in enumerate(doc, 1):
        for line in page.get_text("text").splitlines():
            text = line.strip()
            if text:
                all_rows.append({"page": page_no, "text": text})
    full = "\n".join(row["text"] for row in all_rows)
    period, company, comparison = "", "", "previous"
    company_match = re.search(r"(?:주식회사|㈜)?\s*([가-힣A-Za-z0-9·& ]{2,30})(?:\s*\(으)?\s*재무상태표", full)
    if company_match:
        company = re.sub(r"주식회사|㈜", "", company_match.group(1)).strip()
    for known in ("삼성전자", "우리은행", "SK하이닉스", "현대자동차"):
        if known in full or known.lower() in uploaded.name.lower():
            company = known
            break
    report_date = re.search(r"(20\d{2})[.](\d{2})[.]\d{2}\s*현재", full)
    date_match = re.search(r"(20\d{2})[년.\-/ ]+\s*(\d{1,2})\s*월", full)
    if report_date:
        period = f"{report_date.group(1)} {((int(report_date.group(2)) + 2) // 3)}분기"
    elif date_match:
        period = f"{date_match.group(1)} {((int(date_match.group(2)) + 2) // 3)}분기"
    divisor = 100 if re.search(r"단위\s*[:：]?\s*백만원", full) else 100_000 if re.search(r"단위\s*[:：]?\s*천원", full) else 100_000_000 if re.search(r"단위\s*[:：]?\s*원\b", full) else 1
    bs_start = next((row for row in all_rows if row["page"] > 10 and re.match(r"^(?:\d+(?:-\d+)?[.)]?\s*)?연결\s*재무상태표\s*$", row["text"])), None)
    income_start = next((row for row in all_rows if row["page"] > 10 and re.match(r"^(?:\d+(?:-\d+)?[.)]?\s*)?연결\s*(?:포괄)?손익계산서\s*$", row["text"])), None)
    summary = next((row for row in all_rows if row["page"] > 10 and re.search(r"요약연결재무정보|요약연결재무상태표", row["text"])), None)
    if bs_start and income_start:
        pages = set(range(bs_start["page"], bs_start["page"] + 2)) | set(range(income_start["page"], income_start["page"] + 2))
        parse_rows = [row for row in all_rows if row["page"] in pages]
    elif summary:
        parse_rows = [row for row in all_rows if summary["page"] <= row["page"] <= summary["page"] + 1]
    else:
        parse_rows = all_rows
    found = {}
    for item in parse_rows:
        line = re.sub(r"^\s*(?:[0-9]+|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]+)\s*[.．]?\s*", "", item["text"])
        line = re.sub(r"\(\s*주\s*[^)]*\)", "", line)
        # Keep the account label before the first grouped amount, as the browser importer does.
        label = re.split(r"(?<!\d)\d{1,3}(?:,\d{3})+", line, maxsplit=1)[0]
        label_norm = clean_name(label)
        row_match = next((row for row in ACCOUNT_ROWS if any(label_norm == clean_name(alias) or (label_norm.startswith(clean_name(alias)) and re.match(r"^[a-z]", label_norm[len(clean_name(alias)):])) for alias in row["aliases"])), None)
        if not row_match:
            continue
        numbers = [parse_number(match.group(0)) for match in re.finditer(r"\(?-?\d[\d,]*(?:\.\d+)?\)?", line)]
        numbers = [value for value in numbers if value is not None]
        if len(numbers) < 2:
            continue
        is_flow = row_match["key"] in {"revenue", "operatingIncome", "netIncome"}
        if is_flow and len(numbers) >= 4:
            comparison = "quarter"
            values = [numbers[0], numbers[2]]
        else:
            values = numbers[:2]
        found[row_match["key"]] = {"current": round(values[0] / divisor, 2), "prev": round(values[1] / divisor, 2), "source": item["text"]}
    if not found:
        raise ValueError("계정과 금액을 찾지 못했습니다. 텍스트 선택이 가능한 PDF인지 확인해주세요.")
    return found, company, period, comparison


def load_csv(uploaded):
    raw = uploaded.getvalue()
    frame = None
    for encoding in ("utf-8-sig", "cp949", "utf-8"):
        try:
            frame = pd.read_csv(io.BytesIO(raw), encoding=encoding)
            break
        except (UnicodeDecodeError, pd.errors.ParserError):
            continue
    if frame is None:
        raise ValueError("CSV 파일을 읽지 못했습니다.")
    columns = {str(col).lower(): col for col in frame.columns}
    label_col = next((col for name, col in columns.items() if any(token in name for token in ("항목", "계정", "account", "name"))), None)
    prev_col = next((col for name, col in columns.items() if any(token in name for token in ("전기", "prev", "prior"))), None)
    current_col = next((col for name, col in columns.items() if any(token in name for token in ("당기", "current", "this"))), None)
    if not all((label_col, prev_col, current_col)):
        raise ValueError("CSV 헤더에서 항목, 전기, 당기 열을 확인해주세요.")
    found = {}
    for row in ACCOUNT_ROWS:
        match = next((record for _, record in frame.iterrows() if any(clean_name(alias) in clean_name(record[label_col]) for alias in row["aliases"])), None)
        if match is not None:
            found[row["key"]] = {"prev": parse_number(match[prev_col]), "current": parse_number(match[current_col]), "source": str(match[label_col])}
    if not found:
        raise ValueError("재무 계정 항목을 찾지 못했습니다.")
    return found


def update_rows(found):
    rows = initial_rows()
    for row in rows:
        if row["key"] in found:
            row.update(found[row["key"]])
    return rows


def current_period_key(year, quarter):
    return f"{year}:{['11013', '11012', '11014', '11011'][quarter - 1]}"


def get_recent_periods(year, report_code):
    quarter = REPORT_QUARTER[report_code]
    end = int(year) * 4 + quarter - 1
    return [{"year": (end - 3 + idx) // 4, "quarter": (end - 3 + idx) % 4 + 1} for idx in range(4)]


def get_quarter_history(company, year, report_code, fs_div, api_key, industry_code):
    periods = get_recent_periods(year, report_code)
    needed = set()
    for period in periods:
        q = period["quarter"]
        y = period["year"]
        needed.add(current_period_key(y, q))
        prev_y, prev_q = (y - 1, 4) if q == 1 else (y, q - 1)
        needed.add(current_period_key(prev_y, prev_q))
        if q == 4:
            needed.add(current_period_key(y - 1, 3))
    reports = {}
    for report_key in sorted(needed):
        report_year, code = report_key.split(":")
        try:
            reports[report_key] = get_financials(company["corpCode"], report_year, code, fs_div, api_key)
        except Exception:
            reports[report_key] = None
    history = []
    for period in periods:
        year_value, q = period["year"], period["quarter"]
        code = ["11013", "11012", "11014", "11011"][q - 1]
        report = reports.get(current_period_key(year_value, q))
        if not report or report.get("status") != "000":
            history.append({"period": f"{year_value}년 {q}분기", "available": False, "metrics": []})
            continue
        current, _ = map_dart_accounts(report.get("list", []), code, industry_code)
        prev_y, prev_q = (year_value - 1, 4) if q == 1 else (year_value, q - 1)
        previous_report = reports.get(current_period_key(prev_y, prev_q))
        opening, _ = map_dart_accounts(previous_report.get("list", []), ["11013", "11012", "11014", "11011"][prev_q - 1], industry_code) if previous_report and previous_report.get("status") == "000" else ({}, [])
        if q == 4:
            previous_year_q3 = reports.get(current_period_key(year_value - 1, 3))
            same_year_q3, _ = map_dart_accounts(previous_report.get("list", []), "11014", industry_code, cumulative=True) if previous_report and previous_report.get("status") == "000" else ({}, [])
            previous_year_cumulative, _ = map_dart_accounts(previous_year_q3.get("list", []), "11014", industry_code, cumulative=True) if previous_year_q3 and previous_year_q3.get("status") == "000" else ({}, [])
            current_report = current
            for key in ("revenue", "operatingIncome", "netIncome"):
                annual = current_report.get(key, {})
                current_q3 = same_year_q3.get(key, {}).get("current")
                previous_q3 = previous_year_cumulative.get(key, {}).get("current")
                current[key] = {"current": None if annual.get("current") is None or current_q3 is None else round(annual["current"] - current_q3, 2), "prev": None if annual.get("prev") is None or previous_q3 is None else round(annual["prev"] - previous_q3, 2)}
        if q > 1:
            for key in ("operatingCashFlow", "capex"):
                now = current.get(key, {}).get("current")
                prev = opening.get(key, {}).get("current")
                if now is not None and prev is not None:
                    current.setdefault(key, {})["current"] = round(now - prev, 2)
        for key in ("assets", "equity", "liabilities", "currentAssets", "currentLiabilities"):
            current.setdefault(key, {})["prev"] = opening.get(key, {}).get("current")
        quarter_rows = [{"key": row["key"], **current.get(row["key"], {})} for row in ACCOUNT_ROWS]
        history.append({"period": f"{year_value}년 {q}분기", "available": True, "metrics": calculate_metrics(quarter_rows)})
    return history


def render_metric_cards(rows, industry_code="", annual=False):
    metrics = calculate_metrics(rows)
    equity = next((parse_number(row.get("current")) for row in rows if row["key"] == "equity"), None)
    cols = st.columns(3)
    for index, metric in enumerate(metrics):
        value = metric["value"]
        benchmark = BENCHMARK.get(metric["key"])
        state, benchmark_note = "", ""
        if benchmark and value is not None and str(industry_code)[:2] not in {"64", "65", "66"} and (metric["key"] not in {"roe", "roa"} or annual) and (metric["key"] != "debtRatio" or equity is not None and equity > 0):
            reference, direction = benchmark
            state = "positive" if (value - reference) * (1 if direction == "higher" else -1) > 0.00001 else "negative" if abs(value - reference) > 0.00001 else "equal"
            benchmark_note = f"한국은행 참고치 {reference:.2f}% · " + {"positive": "참고치 대비 양호", "negative": "참고치 대비 낮음", "equal": "참고치와 동일"}[state]
        bg = {"positive": "#eff8f1", "negative": "#fff1f0", "equal": "#f3f5f8", "": "#ffffff"}[state]
        display = "—" if value is None else (f"{value:,.2f} 억원" if metric["unit"] == "억원" else f"{value:,.2f}%")
        cols[index % 3].markdown(f"<div style='background:{bg};border:1px solid #e6eaf0;border-radius:12px;padding:16px;margin:4px 0 12px;min-height:120px'><div style='font-size:12px;color:#64748b'>{metric['group']}</div><div style='font-weight:650;margin:4px 0'>{metric['name']}</div><div style='font-size:23px;font-weight:700;color:#17233b'>{display}</div><div style='font-size:12px;color:#64748b;margin-top:6px'>{benchmark_note or metric['note']}</div></div>", unsafe_allow_html=True)
    return metrics


def render_input_editor():
    rows = st.session_state.fin_rows
    frame = pd.DataFrame([{ "계정": row["label"], "비교값": row.get("prev"), "당기": row.get("current"), "단위": "억원"} for row in rows], index=[row["key"] for row in rows])
    edited = st.data_editor(frame, hide_index=True, use_container_width=True, num_rows="fixed", column_config={"계정": st.column_config.TextColumn(disabled=True), "비교값": st.column_config.NumberColumn(format="localized", step=1.0), "당기": st.column_config.NumberColumn(format="localized", step=1.0), "단위": st.column_config.TextColumn(disabled=True)}, key="financial_editor")
    for row in st.session_state.fin_rows:
        row["prev"] = parse_number(edited.loc[row["key"], "비교값"])
        row["current"] = parse_number(edited.loc[row["key"], "당기"])


def fetch_selected_company(company, year, report_label, fs_div, api_key):
    report_code = REPORTS[report_label]
    payload = get_financials(company["corpCode"], year, report_code, fs_div, api_key)
    if payload.get("status") != "000" or not payload.get("list"):
        raise ValueError(payload.get("message") or "해당 공시의 재무 데이터가 없습니다.")
    industry = get_company_industry(company["corpCode"], api_key)
    mapped, issues = map_dart_accounts(payload["list"], report_code, industry)
    return update_rows(mapped), issues, industry


def go_to_competitors():
    st.session_state.main_nav = "경쟁사 비교"


st.markdown("""
<style>
    .block-container {max-width: 1440px; padding-top: 2rem; padding-bottom: 4rem;}
    h1, h2, h3 {letter-spacing: -0.03em;}
    [data-testid="stMetric"] {background: white; border: 1px solid #e8ebf1; border-radius: 12px; padding: 14px 16px;}
    div[data-testid="stDataEditor"] {border-radius: 10px; overflow: hidden;}
</style>
""", unsafe_allow_html=True)

st.title("📊 FinSight AI")
st.caption("재무제표를 불러오고 주요 지표를 계산합니다. 분석 결과는 참고용이며 원문 공시와 대조해주세요.")
api_key = secret("DART_API_KEY") or secret("DART_KEY")
openai_key = secret("OPENAI_API_KEY")
nav = st.sidebar.radio("FinSight", ("재무 분석", "경쟁사 비교", "AI 인사이트"), label_visibility="collapsed", key="main_nav")
if "fin_rows" not in st.session_state:
    st.session_state.fin_rows = initial_rows()
if "dart_selected" not in st.session_state:
    st.session_state.dart_selected = None
if "company_options" not in st.session_state:
    st.session_state.company_options = []
if "analysis_issues" not in st.session_state:
    st.session_state.analysis_issues = []
if "industry_code" not in st.session_state:
    st.session_state.industry_code = ""
if "quarter_history" not in st.session_state:
    st.session_state.quarter_history = []
if "analyzed" not in st.session_state:
    st.session_state.analyzed = False


if nav == "재무 분석":
    left, right = st.columns([3, 1])
    with left:
        st.header("재무제표 분석")
    with right:
        company_name = st.text_input("기업명", key="company_name", placeholder="예: 삼성전자")
    meta1, meta2, meta3 = st.columns([1, 1, 1])
    year = meta1.number_input("사업연도", min_value=2000, max_value=date.today().year, value=date.today().year - 1, step=1)
    report_label = meta2.selectbox("보고서", tuple(REPORTS.keys()), index=2)
    fs_div = meta3.selectbox("재무제표 기준", ("CFS", "OFS"), format_func=lambda item: "연결" if item == "CFS" else "별도")

    st.subheader("STEP 01 · 재무 데이터 입력")
    manual_tab, file_tab, dart_tab = st.tabs(("직접 입력", "PDF / CSV", "DART 공시 조회"))
    with manual_tab:
        st.caption("모든 금액은 억원 단위입니다. 손익 항목은 비교 기간 대비, 재무상태 항목은 전기말 대비로 계산합니다.")
    with file_tab:
        uploaded = st.file_uploader("텍스트 선택이 가능한 PDF 또는 CSV를 올리세요", type=("pdf", "csv"), key="financial_upload")
        if uploaded is not None and st.button("파일 읽기", key="read_financial_file"):
            try:
                if uploaded.name.lower().endswith(".pdf"):
                    found, detected_company, detected_period, comparison = parse_pdf(uploaded)
                    if detected_company:
                        st.session_state.imported_company_name = detected_company
                    if detected_period:
                        st.session_state.period_label = detected_period
                    st.session_state.comparison_type = comparison
                else:
                    found = load_csv(uploaded)
                st.session_state.fin_rows = update_rows(found)
                st.session_state.pop("financial_editor", None)
                st.session_state.analysis_issues = []
                st.session_state.analyzed = False
                detected = st.session_state.get("imported_company_name")
                st.success(f"{len(found)}개 계정 값을 읽었습니다." + (f" 기업명 감지: {detected}." if detected else "") + " 원문과 대조한 뒤 분석하세요.")
                st.rerun()
            except Exception as error:
                st.error(f"파일을 읽지 못했습니다: {error}")
    with dart_tab:
        if not api_key:
            st.warning("DART API 키가 없습니다. Streamlit 앱 설정의 Secrets에 DART_API_KEY를 추가해주세요.")
        query = st.text_input("기업 검색", placeholder="기업명 또는 종목코드", key="dart_query")
        if st.button("기업 검색", disabled=not api_key or not query.strip(), key="search_dart_company"):
            try:
                st.session_state.company_options = search_companies(query, api_key)
                if not st.session_state.company_options:
                    st.info("검색 결과가 없습니다.")
            except Exception as error:
                st.error(f"DART 기업 검색에 실패했습니다: {error}")
        if st.session_state.company_options:
            selected = st.selectbox("검색 결과", st.session_state.company_options, format_func=lambda item: f"{item['name']} · {item['stockCode'] or '비상장'} · {item['corpCode']}", key="dart_company_select")
            st.session_state.dart_selected = selected
        def load_dart(include_quarters):
            try:
                with st.spinner("DART 재무제표를 불러오는 중…"):
                    rows, issues, industry = fetch_selected_company(st.session_state.dart_selected, year, report_label, fs_div, api_key)
                    company = st.session_state.dart_selected
                    report_code = REPORTS[report_label]
                    history = get_quarter_history(company, int(year), report_code, fs_div, api_key, industry) if include_quarters else []
                st.session_state.fin_rows = rows
                st.session_state.pop("financial_editor", None)
                st.session_state.analysis_issues = issues
                st.session_state.industry_code = industry
                st.session_state.loaded_company_name = company["name"]
                st.session_state.analysis_context = (company, int(year), report_code, fs_div)
                st.session_state.quarter_history = history
                st.session_state.comparison_type = "annual" if report_code == "11011" else "quarter"
                st.session_state.analyzed = True if include_quarters else False
                st.success("재무제표와 분석 결과" + (" 및 최근 4개 분기 그래프" if include_quarters else " 입력값") + "를 불러왔습니다.")
                st.rerun()
            except Exception as error:
                st.error(str(error))
        button_cols = st.columns(2)
        if button_cols[0].button("공시 불러오기", disabled=not api_key or not st.session_state.dart_selected, key="load_dart_financials"):
            load_dart(False)
        if button_cols[1].button("전부 불러오기", disabled=not api_key or not st.session_state.dart_selected, key="load_all_dart"):
            load_dart(True)
        if st.session_state.analysis_issues:
            with st.expander("공시 항목 확인", expanded=True):
                for issue in st.session_state.analysis_issues:
                    st.markdown(f"**{issue['label']} · {'업종별 표시 차이' if issue['kind'] == 'industry' else '확인 필요'}**  \n{issue['reason']}")

    st.divider()
    render_input_editor()
    action1, action2, _ = st.columns([1, 1, 4])
    if action1.button("재무 분석 실행", type="primary", key="run_analysis"):
        missing = [row["label"] for row in st.session_state.fin_rows if row["required"] and (row.get("current") is None or row.get("prev") is None) and not any(issue["key"] == row["key"] and issue["kind"] == "industry" for issue in st.session_state.analysis_issues)]
        if missing:
            st.session_state.analyzed = False
            st.error("필수 계정의 비교값과 당기 값을 확인해주세요: " + ", ".join(missing))
        else:
            st.session_state.analyzed = True
    if action2.button("입력 지우기", key="clear_financials"):
        st.session_state.fin_rows = initial_rows()
        st.session_state.pop("financial_editor", None)
        st.session_state.analysis_issues = []
        st.session_state.quarter_history = []
        st.session_state.analyzed = False
        st.rerun()

    if st.session_state.analyzed:
        st.subheader(f"STEP 02 · {company_name or st.session_state.get('loaded_company_name') or st.session_state.get('imported_company_name') or '기업'} 재무 분석 결과")
        annual_comparison = st.session_state.get("comparison_type") == "annual" or report_label == "사업보고서"
        st.caption(f"{st.session_state.get('period_label', f'{year}년 {report_label}')} · 손익은 {'전년 대비' if annual_comparison else '전년 동기 대비'}, 재무상태는 전기말 대비")
        st.markdown("색상은 한국은행 2025년 전국 비금융 영리법인 연간 통계 참고치와 비교한 표시입니다. 분기 수치와 연간 기준의 기간 차이가 있습니다.")
        metrics = render_metric_cards(st.session_state.fin_rows, st.session_state.industry_code, report_label == "사업보고서")
        with st.expander("수치 기반 요약", expanded=True):
            for metric in metrics[:4]:
                value = metric["value"]
                if value is None:
                    statement = "자료가 없어 계산할 수 없습니다."
                elif "증가율" in metric["name"]:
                    statement = ("증가" if value >= 0 else "감소") + f"하여 {abs(value):,.1f}%를 기록했습니다."
                else:
                    statement = f"{value:,.1f}{metric['unit']}입니다."
                st.write(f"**{metric['name']}**은(는) {statement}")
        context = st.session_state.get("analysis_context")
        if context and api_key:
            if st.button("최근 4개 분기 그래프 불러오기", key="load_quarter_history"):
                try:
                    with st.spinner("분기 공시를 조회하는 중… DART 요청이 여러 번 발생합니다."):
                        st.session_state.quarter_history = get_quarter_history(*context[:1], context[1], context[2], context[3], api_key, st.session_state.industry_code)
                    st.rerun()
                except Exception as error:
                    st.error(f"분기 데이터를 가져오지 못했습니다: {error}")
        if st.session_state.quarter_history:
            st.subheader("STEP 03 · 최근 4개 분기 분석")
            history = st.session_state.quarter_history
            definitions = [metric for metric in calculate_metrics([]) if metric["unit"] == "%"] + [metric for metric in calculate_metrics([]) if metric["unit"] == "억원"]
            chosen = st.multiselect("그래프에 표시할 항목", [metric["name"] for metric in definitions], default=[metric["name"] for metric in definitions])
            records = []
            for period in history:
                item = {"분기": period["period"]}
                for metric in period["metrics"]:
                    item[metric["name"]] = metric["value"]
                records.append(item)
            frame = pd.DataFrame(records)
            if chosen and not frame.empty:
                st.line_chart(frame.set_index("분기")[chosen], height=340)
            if any(not period["available"] for period in history):
                st.warning("일부 분기 공시를 조회하지 못했습니다. 확인되지 않은 값은 그래프에서 비워 둡니다.")
            st.caption("4분기 손익과 현금흐름은 연간 누적에서 3분기 누적을 뺍니다. 분기 ROE와 ROA는 연율화하지 않습니다.")
            st.button("경쟁사 비교하기 →", key="go_competitor", on_click=go_to_competitors)

elif nav == "경쟁사 비교":
    st.header("경쟁사 비교")
    st.caption("DART에서 같은 보고서 기준으로 두 기업의 주요 재무비율을 나란히 봅니다.")
    if not api_key:
        st.warning("DART_API_KEY를 Streamlit Secrets에 설정해주세요.")
    companies = []
    cols = st.columns(2)
    for index, col in enumerate(cols):
        with col:
            query = st.text_input(f"기업 {index + 1} 검색", key=f"competitor_query_{index}")
            if st.button(f"기업 {index + 1} 찾기", key=f"competitor_search_{index}", disabled=not api_key or not query.strip()):
                try:
                    st.session_state[f"competitor_results_{index}"] = search_companies(query, api_key)
                except Exception as error:
                    st.error(str(error))
            options = st.session_state.get(f"competitor_results_{index}", [])
            selected = st.selectbox(f"기업 {index + 1} 결과", options, format_func=lambda item: f"{item['name']} · {item['stockCode'] or item['corpCode']}", key=f"competitor_select_{index}") if options else None
            companies.append(selected)
    year = st.number_input("사업연도", min_value=2000, max_value=date.today().year, value=date.today().year - 1, key="competitor_year")
    report = st.selectbox("보고서", tuple(REPORTS.keys()), index=2, key="competitor_report")
    basis = st.selectbox("재무제표", ("CFS", "OFS"), format_func=lambda item: "연결" if item == "CFS" else "별도", key="competitor_basis")
    if st.button("비교 분석", type="primary", disabled=not api_key or not all(companies), key="compare_companies"):
        try:
            comparison = []
            for company in companies:
                rows, _, _ = fetch_selected_company(company, year, report, basis, api_key)
                comparison.append((company["name"], calculate_metrics(rows)))
            metric_map = {name: [next((item["value"] for item in metrics if item["name"] == name), None) for _, metrics in comparison] for _, name, _, _, _ in METRIC_ROWS}
            chart_data = pd.DataFrame({"지표": list(metric_map), companies[0]["name"]: [metric_map[name][0] for name in metric_map], companies[1]["name"]: [metric_map[name][1] for name in metric_map]})
            st.session_state.comparison_result = comparison
            st.session_state.comparison_chart = chart_data
        except Exception as error:
            st.error(f"비교 분석에 실패했습니다: {error}")
    if st.session_state.get("comparison_result"):
        comparison = st.session_state.comparison_result
        chart_data = st.session_state.comparison_chart
        metric_names = [name for _, name, _, _, _ in METRIC_ROWS]
        selected_metrics = st.multiselect("비교할 지표", metric_names, default=metric_names, key="comparison_metric_filter")
        st.dataframe(chart_data[chart_data["지표"].isin(selected_metrics)].set_index("지표"), use_container_width=True)
        st.bar_chart(chart_data[chart_data["지표"].isin(selected_metrics)].set_index("지표"), height=380)

else:
    st.header("AI 인사이트")
    if not openai_key:
        st.info("AI 대화 검색을 사용하려면 Streamlit 앱 설정의 Secrets에 OPENAI_API_KEY를 추가해주세요. OpenAI API 결제는 ChatGPT 구독과 별도입니다.")
    else:
        st.caption("현재 분석 입력값에 대해 질문할 수 있습니다. DART 도구 검색은 재무 분석 페이지의 기업 검색에서 사용하세요.")
        if "chat_messages" not in st.session_state:
            st.session_state.chat_messages = []
        for message in st.session_state.chat_messages:
            with st.chat_message(message["role"]):
                st.markdown(message["content"])
        prompt = st.chat_input("재무 지표에 대해 질문하세요")
        if prompt:
            st.session_state.chat_messages.append({"role": "user", "content": prompt})
            rows_context = [{row["label"]: {"비교값": row.get("prev"), "당기": row.get("current")} for row in st.session_state.fin_rows}]
            metrics_context = calculate_metrics(st.session_state.fin_rows)
            try:
                response = requests.post("https://api.openai.com/v1/responses", headers={"Authorization": f"Bearer {openai_key}", "Content-Type": "application/json"}, json={"model": secret("OPENAI_MODEL") or "gpt-5.4-mini", "instructions": "한국어 재무 공시 분석 도우미입니다. 전달된 값만 사용하고 없는 수치는 만들지 마세요. 투자 매수/매도 추천은 하지 마세요.", "input": f"재무 입력: {rows_context}\n계산 지표: {metrics_context}\n질문: {prompt}", "store": False, "max_output_tokens": 1600}, timeout=75)
                data = response.json()
                if not response.ok:
                    code = data.get("error", {}).get("code", "")
                    answer = "현재 서버 크레딧 문제로 AI 검색을 이용할 수 없습니다. 관리자에게 문의해주세요." if code in {"credit_balance_exhausted", "insufficient_quota"} else data.get("error", {}).get("message", "AI 응답을 받지 못했습니다.")
                else:
                    answer = "\n".join(part.get("text", "") for item in data.get("output", []) if item.get("type") == "message" for part in item.get("content", []) if part.get("type") == "output_text") or "AI 응답을 완성하지 못했습니다."
            except requests.RequestException:
                answer = "AI 응답 시간이 초과됐습니다. 잠시 후 다시 시도해주세요."
            st.session_state.chat_messages.append({"role": "assistant", "content": answer})
            st.rerun()
