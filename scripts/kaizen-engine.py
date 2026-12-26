#!/usr/bin/env python3
"""Kaizen Neural Engine v2 — hoc pattern tu du lieu cong doan de de xuat toi uu.

v2 (2026-12-07, stat-honesty fix sau audit thu cong):
  - Don vi phan tich = (nhan hang, cong doan, STT, ma hang), KHONG gop theo
    ten don thuan: cung mot ten (vd "Can luyen kin") xuat hien o nhieu dong
    STT khac nhau = nhieu thao tac con khac nhau; gop theo ten tao bien dong
    gia (1934% o v1 la chenh lech giua cac dong STT, khong phai mot thao tac).
  - Chi so "hien tai" lay tu file dinh muc MOI NHAT cua tung ma hang
    (file id co tien to ngay YYMMDD); cac ban cu chi dung de tinh xu huong.
  - Guard du lieu thieu can cu: sub-feat co <2 gia tri thoi gian so, hoac
    ghi_chu cho thay co so tinh theo me ("giay/khuon/100 doi") ma thoi gian
    khong khop -> khong xep hang, chi dem vao stats. (v1 da xep "Rua khung
    + chui dau" 49,8 phut/lan tu DUY NHAT mot o so 2988,19 giay trong khi
    31/32 luot con lai khong co so va ghi_chu ghi 200 giay/khuon/100 doi.)
  - Phat hien "da cai tien": cung (cong doan, STT, ma hang) nhung ten doi o
    file moi hon voi thoi gian thap hon (vd "May chot day quai" 200s ->
    "May chot day quai,cat chi" 100s, ghi_chu "chuyen 1k sang lap trinh")
    -> ghi nhan cai tien, khong danh dau bat thuong nua.
  - Evidence Giam lao dong kem benchmark lien nhan (cong doan tuong tu o
    nhan khac co thoi gian thap hon) de doi chieu pham vi thao tac.

Triet ly: phep tinh giao cho chuong trinh; khong tu nhan "AI du doan"
khi chua co mo hinh huan luyen that. Diem so rut tu dinh muc trong file,
chua phai do thuc te tai xuong.

v2.1 (2026-12-08, audit phan con lai cua 2026-12-07): guard "nghi khac co
so theo dong thuan" — trong nhom cung (nhan, cong doan san xuat, ten,
chu ky ghi chu kg/doi hoac ghi chu), neu >=3 dong cung chum quanh trung
vi (lech <=1,5x) ma mot dong lech >=3x thi dong do bi danh dau nghi khac
co so (vd 5 STT Can luyen kin cua file CALF cu 260720: 35/55/45/57,81/50s
so voi dong thuan 0,34/2,4/3,2/3,02/13,91s cung kg/doi; ban SS27 ke tiep
cua chinh CALF da ghi gia tri nho). Dong bi danh dau khong vao xep hang
Giam lao dong/Thay thu cong/Bat thuong, khong tinh vao chenh lech Chuan
hoa; thay vao do thanh de xuat "Nghi khac co so" de TTKT xac nhan/sua
file. Gia tri <1s (0,25-0,53s) deu gan ghi chu kg/doi voi ti le ~13-20
giay/kg -> co so theo doi, khong phai theo me.
"""
import hashlib
import json
import os
import re
import unicodedata
from collections import defaultdict
from datetime import datetime, timezone

WEB = os.environ.get("WEB_DIR", "/home/hatch/workspace/pfc-web")
STAGES = os.path.join(WEB, "public/data/stages.json")
INDEX = os.path.join(WEB, "public/data/index.json")
OUT = os.path.join(WEB, "public/data/kaizen.json")

STOPWORDS = {
    "va", "và", "cua", "của", "cho", "voi", "với", "cac", "các",
    "de", "để", "duoc", "được", "theo", "trong", "tren", "trên",
}


def norm(s: str) -> str:
    s = unicodedata.normalize("NFD", str(s).lower())
    s = "".join(c for c in s if unicodedata.category(c) != "Mn")
    s = s.replace("đ", "d")
    s = re.sub(r"[^a-z0-9\s]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def tokens(s: str) -> set:
    return {t for t in norm(s).split() if t and t not in STOPWORDS}


def jaccard(a: set, b: set) -> float:
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def num(x) -> float:
    try:
        v = float(x)
        return v if v == v and abs(v) != float("inf") else 0.0
    except (TypeError, ValueError):
        return 0.0


def fmt_sec(s: float) -> str:
    if s >= 3600:
        return f"{s/3600:.1f} giờ".replace(".", ",")
    if s >= 60:
        return f"{s/60:.1f} phút".replace(".", ",")
    return f"{s:.1f} giây".replace(".", ",")


def fmt_num(x: float, digits=1) -> str:
    return f"{x:.{digits}f}".replace(".", ",")


def file_date(file_id: str) -> int:
    """Tien to ngay YYMMDD trong file id (vd 260926-...) -> so de so sanh."""
    base = file_id.split("/")[-1]
    m = re.match(r"^(\d{6})-", base)
    return int(m.group(1)) if m else 0


EQUIP_ABBR = {
    "tc": "Thủ công",
    "1k": "Máy may 1 kim",
    "vắt sổ": "Máy vắt sổ",
    "lập trình": "Máy may lập trình",
}
NO_EQUIP = {"Thủ công"}


def expand_equip(name: str) -> str:
    n = name.strip()
    return EQUIP_ABBR.get(n.lower(), n)


def entry_equip(f) -> set:
    equip = set()
    dc = f.get("dung_cu")
    if isinstance(dc, list):
        equip.update(expand_equip(t) for t in dc if str(t).strip())
    elif isinstance(dc, str) and dc.strip():
        equip.add(expand_equip(dc))
    tb = f.get("thiet_bi")
    if tb and str(tb).strip():
        equip.add(expand_equip(tb))
    equip.discard("Thủ công")
    return equip


BATCH_BASIS_HINTS = ["giây/khuôn", "giay/khuon", "/100 đôi", "/100 doi"]


def main():
    stages = json.load(open(STAGES, encoding="utf-8"))
    index = json.load(open(INDEX, encoding="utf-8"))
    file_ht = {}
    for b in index["brands"]:
        for f in b["files"]:
            file_ht[f"{b['id']}/{f['id']}"] = (f.get("hinh_the") or "", f.get("colors") or [])

    # ---------- FEATURE LAYER v2 ----------
    # sub-feat: (brand, stage, ten, stt, ma_hang)
    subs = {}
    skipped_basis = 0
    for bid, b in stages["brands"].items():
        for st in b["stages"].values():
            for cd in st["cong_doan"]:
                for f in cd["files"]:
                    ht, cl = file_ht.get(f.get("file", ""), ("", []))
                    ma = ht or "—"
                    key = (bid, st["stage"], cd["ten"], f.get("stt"), ma)
                    sub = subs.setdefault(key, {
                        "brand_id": bid, "brand": b["name"],
                        "stage": st["stage"], "ten": cd["ten"],
                        "stt": f.get("stt"), "ma_hang": ma,
                        "toks": tokens(cd["ten"]),
                        "entries": [],
                    })
                    sub["entries"].append({
                        "file": f.get("file", ""),
                        "date": file_date(f.get("file", "")),
                        "sheet": f.get("sheet", ""),
                        "colors": cl,
                        "t": num(f.get("thoi_gian_s")),
                        "nguoi": num(f.get("nguoi")),
                        "ghi_chu": str(f.get("ghi_chu") or ""),
                        "equip": entry_equip(f),
                    })

    # Ngay file moi nhat cua tung ma hang (dung cho guard v2.2/v2.3 va quy tac
    # dong don le o file moi nhat duoi day).
    ma_latest_date = {}
    for sub in subs.values():
        k = (sub["brand_id"], sub["ma_hang"])
        for e in sub["entries"]:
            if e["date"] > ma_latest_date.get(k, 0):
                ma_latest_date[k] = e["date"]

    feats = []
    skipped_insufficient = 0
    for sub in subs.values():
        entries = sub["entries"]
        numeric = [e for e in entries if e["t"] > 0]
        # Dong chi co 1 gia tri so nhung nam trong file moi nhat cua ma la
        # dinh muc hien tai (vd SS27 danh so lai STT, ma chi co 1 file SS27
        # nhu ANKLE 260819): giu lai. Dong don le o file cu thi thieu can cu.
        single_latest = (
            len(numeric) == 1
            and numeric[0]["date"] == ma_latest_date.get((sub["brand_id"], sub["ma_hang"]), 0))
        if len(numeric) < 2 and not single_latest:
            skipped_insufficient += 1
            continue
        max_date = max(e["date"] for e in numeric)
        latest = [e for e in numeric if e["date"] == max_date]
        # co so tinh theo me (batch) nhung thoi gian khong khop -> khong xep hang
        if any(h in norm(e["ghi_chu"]) or h in e["ghi_chu"].lower()
               for e in latest for h in BATCH_BASIS_HINTS):
            skipped_basis += 1
            continue
        min_date = min(e["date"] for e in numeric)
        first = [e for e in numeric if e["date"] == min_date]
        t_cur = sum(e["t"] for e in latest) / len(latest)
        t_first = sum(e["t"] for e in first) / len(first)
        nguoi_cur = max((e["nguoi"] for e in latest), default=0.0)
        equip = set()
        for e in latest:
            equip.update(e["equip"])
        colors = sorted({c for e in entries for c in e["colors"]})
        ghi_chu_latest = sorted({e["ghi_chu"] for e in latest if e["ghi_chu"]})
        feats.append({
            **{k: sub[k] for k in ("brand_id", "brand", "stage", "ten", "stt", "ma_hang", "toks")},
            "t_cur": t_cur, "t_first": t_first,
            "first_date": min_date, "latest_date": max_date,
            "nguoi_cur": nguoi_cur,
            "equip": sorted(equip),
            "colors": colors,
            "n_numeric": len(numeric),
            "n_entries": len(entries),
            "latest_entries": latest,
            "all_entries": entries,
            "ghi_chu": ghi_chu_latest,
        })

    # nhom cung (brand, stage, ten, stt) qua cac ma hang
    by_op = defaultdict(list)
    for f in feats:
        by_op[(f["brand_id"], f["stage"], norm(f["ten"]), f["stt"])].append(f)
    for f in feats:
        grp = by_op[(f["brand_id"], f["stage"], norm(f["ten"]), f["stt"])]
        f["n_ma_op"] = len({g["ma_hang"] for g in grp})
        f["op_group"] = grp

    # ---------- GUARD v2.2: dong chi con o file cu ----------
    # "Hien tai" cua mot dong phai nam trong file moi nhat cua chinh ma hang
    # do. Dong co ten khong con xuat hien trong file moi nhat cua ma (vd
    # "Dan chan bun + phu bot cach li" 600s chi o file CALF cu 260703/260710,
    # ban SS27 260926 ghi "Dan chan bun" 195s o STT 66) la so cu da bi thay
    # the/doi ten/tach buoc: khong tinh vao tong dinh muc va xep hang, chuyen
    # thanh cau hoi TTKT. Cung ten nhung danh so lai STT o file moi thi khong
    # phai dong cu (ten van con trong file moi nhat).
    latest_tens = defaultdict(set)
    for sub in subs.values():
        k = (sub["brand_id"], sub["ma_hang"])
        if any(e["date"] == ma_latest_date.get(k) for e in sub["entries"]):
            latest_tens[(k[0], k[1], sub["stage"])].add(norm(sub["ten"]))
    for f in feats:
        k = (f["brand_id"], f["ma_hang"])
        f["ma_latest_date"] = ma_latest_date.get(k, f["latest_date"])
        f["stale_old"] = (
            f["latest_date"] < f["ma_latest_date"]
            and norm(f["ten"]) not in latest_tens.get((k[0], k[1], f["stage"]), set()))
    n_stale_old = sum(1 for f in feats if f["stale_old"])

    # ---------- GUARD v2.3: dong bi thay the do ban moi danh so lai STT ----------
    # Cung (brand, stage, ten, ma_hang) nhung khac STT: dong co latest_date cu
    # hon la ban cu cua cung mot thao tac (vd SS27 danh so lai STT: Ve sinh
    # CALF STT87 o file cu -> STT85 o SS27). Guard v2.2 khong bat duoc vi ten
    # van con trong file moi nhat. Dong cung ten cung ma cung ngay file moi
    # nhat (thao tac lap o 2 vi tri trong cung file) thi giu ca hai.
    same_op_latest = {}
    for f in feats:
        k = (f["brand_id"], f["stage"], norm(f["ten"]), f["ma_hang"])
        same_op_latest[k] = max(same_op_latest.get(k, 0), f["latest_date"])
    for f in feats:
        k = (f["brand_id"], f["stage"], norm(f["ten"]), f["ma_hang"])
        f["superseded"] = f["latest_date"] < same_op_latest[k]
    n_superseded = sum(1 for f in feats if f["superseded"])

    # ---------- GUARD v2.1: nghi khac co so theo dong thuan ----------
    def note_sig(f):
        txt = norm("; ".join(f["ghi_chu"]))
        m = re.search(r"(\d+(?:[.,]\d+)?)\s*kg", txt)
        if m:
            return "kg:" + m.group(1).replace(",", ".")
        return txt

    def median(vals):
        s = sorted(vals)
        n = len(s)
        return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2

    for f in feats:
        f["note_sig"] = note_sig(f)
        f["basis_suspect"] = False
        f["suspect_reason"] = ""
    by_cons = defaultdict(list)
    for f in feats:
        # Dong superseded van o lai trong nhom dong thuan: co so cua chung
        # (vd 5 dong Can luyen kin file CALF cu) van can TTKT xac nhan.
        by_cons[(f["brand_id"], f["stage"], norm(f["ten"]), f["note_sig"])].append(f)
    suspect_groups = []
    for key, grp in by_cons.items():
        if len(grp) < 4:
            continue
        med = median([g["t_cur"] for g in grp])
        if med <= 0:
            continue
        cluster = [g for g in grp if med / 1.5 <= g["t_cur"] <= med * 1.5]
        if len(cluster) < 3:
            continue
        cmed = median([g["t_cur"] for g in cluster])
        sig = key[3]
        candidates = []
        for g in grp:
            if g in cluster:
                continue
            ratio = max(g["t_cur"] / cmed, cmed / g["t_cur"]) if cmed > 0 and g["t_cur"] > 0 else 0
            if ratio < 3:
                continue
            # Nhom khong ghi chu: cung ten chua chac cung thao tac (bai hoc v1).
            # Chi danh dau khi dong lech trung STT voi mot dong dong thuan o ma
            # hang khac (cung o thao tac), tranh danh dau nham hai thao tac con
            # khac nhau chi trung ten.
            if sig == "" and not any(
                    c["stt"] == g["stt"] and c["ma_hang"] != g["ma_hang"] for c in cluster):
                continue
            candidates.append((g, ratio))
        # Phan phoi hai dinh (nhom lech dong hon chum dong thuan) -> khong danh
        # dau: do la hai thao tac con khac nhau, khong phai loi co so.
        if not candidates or len(candidates) >= len(cluster):
            continue
        suspects = []
        for g, ratio in candidates:
            g["basis_suspect"] = True
            g["suspect_reason"] = (
                f"lech {fmt_num(ratio)}x so voi dong thuan {fmt_sec(cmed)} "
                f"cua {len(cluster)} dong cung ten/cung ghi chu")
            suspects.append(g)
        suspect_groups.append((key, cluster, suspects, cmed))

    # Guard v2.1b: nghi khac co so lien nhan — cung ten, lech >=10x so voi
    # trung vi lien nhan (vd Quet keo ban JILEON 385,57s so voi ADIDAS/TERRA
    # 3,6-5s). Chi danh dau dong lech, khong danh dau ca nhom.
    by_name_all = defaultdict(list)
    for f in feats:
        by_name_all[norm(f["ten"])].append(f)
    for name, grp in by_name_all.items():
        if len({g["brand_id"] for g in grp}) < 2:
            continue
        secs = [g["t_cur"] for g in grp if g["t_cur"] > 0]
        if len(secs) < 2 or max(secs) / min(secs) < 10:
            continue
        med = median(secs)
        if med <= 0:
            continue
        cluster = [g for g in grp if med / 1.5 <= g["t_cur"] <= med * 1.5]
        suspects = []
        for g in grp:
            if g["t_cur"] <= 0:
                continue
            ratio = max(g["t_cur"] / med, med / g["t_cur"])
            if ratio >= 10 and not g["basis_suspect"]:
                g["basis_suspect"] = True
                g["suspect_reason"] = (
                    f"lech {fmt_num(ratio)}x so voi trung vi lien nhan {fmt_sec(med)}")
                suspects.append(g)
            elif ratio >= 10 and g["basis_suspect"]:
                suspects.append(g)
        if suspects and cluster:
            f0 = max(suspects, key=lambda x: x["t_cur"])
            suspect_groups.append(
                ((f0["brand_id"], f0["stage"], name, "lien-nhan"), cluster, suspects, med))
    n_basis_suspect = sum(1 for f in feats if f["basis_suspect"])

    # ---------- PATTERN LAYER ----------
    equipped = [f for f in feats if f["equip"] and not f["stale_old"] and not f["superseded"]]
    clean_pool = [f for f in feats if not f["stale_old"] and not f["basis_suspect"] and not f["superseded"]]

    def similar(f, pool, top=5, min_j=0.4, same_brand=None):
        scored = []
        for g in pool:
            if g is f:
                continue
            if same_brand is True and g["brand_id"] != f["brand_id"]:
                continue
            if same_brand is False and g["brand_id"] == f["brand_id"]:
                continue
            s = jaccard(f["toks"], g["toks"])
            if s >= min_j:
                scored.append((s, g))
        scored.sort(key=lambda x: -x[0])
        return scored[:top]

    # ---------- OUTPUT LAYER ----------
    recs = []

    def breakdown(f):
        # File CALF SS27 co 2 sheet "(sx)" va "(in)" ghi cung mot cong doan
        # voi cung gia tri: engine da gop khi tinh (trung binh), bang chi tiet
        # chi hien 1 dong cho moi (file, thoi gian, nguoi) de khong trong
        # nhu bi cong doi.
        rows = []
        seen = set()
        for e in sorted(f["latest_entries"], key=lambda x: x["file"]):
            row = {
                "file": e["file"], "ma_hang": f["ma_hang"],
                "colors": e["colors"],
                "thoi_gian": fmt_sec(e["t"]),
                "nguoi": fmt_num(e["nguoi"]),
            }
            k = (row["file"], row["ma_hang"], tuple(row["colors"]),
                 row["thoi_gian"], row["nguoi"])
            if k in seen:
                continue
            seen.add(k)
            rows.append(row)
        return rows[:40]

    def add(rtype, type_vi, f, score, score_note, suggestion, evidence,
            ref_equip=None, ma_list=None, color_list=None, bd=None):
        # Ma de xuat BEN VUNG theo khoa tu nhien (cung khoa gop trung o duoi):
        # hang va so thu tu sinh lai moi lan dong bo Drive, khoa nay khong doi
        # khi xep hang lai — link chon= gui TTKT va CSV giao viec khong tro
        # sang de xuat khac sau khi du lieu cap nhat.
        stable_key = "|".join([
            rtype, f["brand"], f["stage"], norm(f["ten"]), str(f.get("stt")),
        ])
        rec_id = "kz-" + hashlib.sha1(stable_key.encode("utf-8")).hexdigest()[:8]
        recs.append({
            "id": rec_id, "type": rtype, "type_vi": type_vi,
            "cong_doan": f["ten"], "brand": f["brand"], "stage": f["stage"],
            "stt": f.get("stt"), "ma_hang_chinh": f.get("ma_hang"),
            "score": round(score, 1), "score_note": score_note,
            "suggestion": suggestion, "evidence": evidence,
            "ref_equipment": ref_equip or [],
            "n_ghi_nhan": f["n_entries"],
            "ma_hang": ma_list or [f["ma_hang"]],
            "colors": color_list or f["colors"],
            "breakdown": bd or breakdown(f),
        })

    def trend_text(f):
        if f["first_date"] != f["latest_date"] and abs(f["t_first"] - f["t_cur"]) > 0.01:
            return (f" · xu hướng định mức: {fmt_sec(f['t_first'])} "
                    f"({f['first_date']}) → {fmt_sec(f['t_cur'])} ({f['latest_date']})")
        return ""

    def op_dim_text(f):
        grp = f["op_group"]
        mas = sorted({g["ma_hang"] for g in grp})
        cols = sorted({c for g in grp for c in g["colors"]})
        return (f"{len(mas)} mã hàng ({', '.join(mas[:3])}{'…' if len(mas) > 3 else ''}) · "
                f"{len(cols)} màu sắc · định mức hiện tại theo file mới nhất")

    SCORE_NOTE_V2 = ("Điểm ưu tiên = thời gian hiện tại (file mới nhất) × số mã hàng "
                     "cùng công đoạn/STT; số người là định mức trong file, chưa đo tại xưởng")

    # 0. Da cai tien: cung (brand, stage, stt, ma_hang), ten doi o file moi hon, nhanh hon
    improved_keys = set()
    by_slot = defaultdict(list)
    for f in feats:
        by_slot[(f["brand_id"], f["stage"], f["stt"], f["ma_hang"])].append(f)
    for slot, grp in by_slot.items():
        if len(grp) < 2:
            continue
        grp_sorted = sorted(grp, key=lambda x: x["latest_date"])
        newest = grp_sorted[-1]
        for old in grp_sorted[:-1]:
            if norm(old["ten"]) == norm(newest["ten"]):
                continue
            # Ten phai tuong tu (cung thao tac doi ten/mo rong pham vi);
            # tranh nham lan khi ban SS27 danh so lai STT khien o STT chua thao tac khac han.
            if jaccard(old["toks"], newest["toks"]) < 0.6:
                continue
            if newest["latest_date"] > old["latest_date"] and newest["t_cur"] < old["t_cur"]:
                improved_keys.add(id(old))
                note = "; ".join(newest["ghi_chu"])
                add("DA_CAI_TIEN", "Đã cải tiến trong định mức", newest,
                    (old["t_cur"] - newest["t_cur"]) * newest["n_ma_op"],
                    SCORE_NOTE_V2,
                    "Ghi nhận cải tiến đã vào định mức — kiểm tra thực tế tại chuyền có khớp không",
                    f"Mã {newest['ma_hang']} · STT {newest['stt']}: “{old['ten']}” "
                    f"{fmt_sec(old['t_cur'])} (file tới {old['latest_date']}) → "
                    f"“{newest['ten']}” {fmt_sec(newest['t_cur'])} (file {newest['latest_date']})"
                    + (f" · ghi chú: {note}" if note else ""))

    # 1. Giam lao dong: theo dinh muc hien tai, kem benchmark lien nhan
    for f in sorted([x for x in feats if not x["basis_suspect"] and not x["stale_old"] and not x["superseded"]],
                    key=lambda x: -(x["nguoi_cur"] * x["t_cur"]))[:12]:
        if f["nguoi_cur"] < 2 or id(f) in improved_keys:
            continue
        score = f["nguoi_cur"] * f["t_cur"] * f["n_ma_op"]
        ev = (f"{op_dim_text(f)} · mã {f['ma_hang']} (STT {f['stt']}): "
              f"{fmt_sec(f['t_cur'])}/lần · {fmt_num(f['nguoi_cur'])} người/lượt (định mức)"
              + trend_text(f))
        bench = similar(f, clean_pool, top=3, min_j=0.5, same_brand=False)
        bench = [(s, g) for s, g in bench if g["t_cur"] < f["t_cur"]]
        if bench:
            _, g = bench[0]
            ratio = f["t_cur"] / g["t_cur"] if g["t_cur"] else 0
            ev += (f" · đối chiếu: {g['brand']} làm “{g['ten'][:40]}” trong "
                   f"{fmt_sec(g['t_cur'])}/lần (chênh {fmt_num(ratio)}×) — "
                   f"cần xác nhận phạm vi thao tác có tương đương không")
        add("GIAM_NGUOI", "Giảm lao động", f, score, SCORE_NOTE_V2,
            "Bóc phạm vi thao tác thực tế, đối chiếu chuyền/mã làm nhanh hơn, rồi mới tính đồ gá hoặc bán tự động",
            ev)

    # 2. Thay thu cong bang may
    for f in feats:
        if f["equip"] or id(f) in improved_keys or f["basis_suspect"] or f["stale_old"] or f["superseded"]:
            continue
        sims = similar(f, equipped, top=3, min_j=0.25)
        if not sims:
            continue
        best_eq = sorted({e for _, g in sims for e in g["equip"]})[:3]
        if not best_eq:
            continue
        score = f["t_cur"] * f["n_ma_op"]
        ev = (f"{op_dim_text(f)} · mã {f['ma_hang']} (STT {f['stt']}): "
              f"{fmt_sec(f['t_cur'])}/lần · làm thủ công. Công đoạn tương tự đã dùng máy: "
              + "; ".join(f"“{g['ten'][:40]}” ({g['brand']})" for _, g in sims[:2])
              + trend_text(f))
        add("THAY_THU_CONG", "Thay thủ công bằng máy", f, score, SCORE_NOTE_V2,
            f"Trang bị {', '.join(best_eq)} cho công đoạn này", ev, best_eq)

    # 3. Cung ten nhieu dong STT/ma hang chenh nhau -> xac nhan pham vi truoc khi chuan hoa
    by_name = defaultdict(list)
    for f in feats:
        by_name[(f["brand_id"], f["stage"], norm(f["ten"]))].append(f)
    for key, grp in by_name.items():
        clean = [g for g in grp if not g["basis_suspect"] and not g["stale_old"] and not g["superseded"]]
        superseded_grp = [g for g in grp if g["superseded"] and not g["basis_suspect"]]
        suspects = [g for g in grp if g["basis_suspect"]]
        stale_grp = [g for g in grp if g["stale_old"] and not g["basis_suspect"]]
        vals = sorted({round(g["t_cur"], 3) for g in clean})
        if len(clean) < 2 or len(vals) < 2:
            continue
        mx, mn = max(vals), min(vals)
        if mn <= 0 or mx / mn < 2 or mx < 10:
            continue
        f0 = max(clean, key=lambda x: x["t_cur"])
        detail = "; ".join(
            f"STT {g['stt']} · {g['ma_hang']}: {fmt_sec(g['t_cur'])}"
            for g in sorted(clean, key=lambda x: -x["t_cur"])[:6])
        ev = (f"“{f0['ten']}” ({f0['brand']}) gồm {len(clean)} dòng STT/mã hàng khác nhau, "
              f"định mức hiện tại chênh {fmt_num(mx/mn)}× ({fmt_sec(mn)} – {fmt_sec(mx)}): {detail}")
        if suspects:
            ev += (" · Đã loại khỏi chênh lệch trên "
                   f"{len(suspects)} dòng nghi khác cơ số ("
                   + "; ".join(f"STT {g['stt']} · {g['ma_hang']}: {fmt_sec(g['t_cur'])}"
                               for g in suspects[:4])
                   + ") — xem đề xuất Nghi khác cơ số")
        if stale_grp:
            ev += (" · Đã loại khỏi chênh lệch trên "
                   f"{len(stale_grp)} dòng chỉ còn ở file cũ ("
                   + "; ".join(f"STT {g['stt']} · {g['ma_hang']}: {fmt_sec(g['t_cur'])}"
                               f" (file tới {g['latest_date']})"
                               for g in stale_grp[:4])
                   + ") — xem đề xuất Chỉ còn ở file cũ")
        if superseded_grp:
            ev += (" · Đã loại "
                   f"{len(superseded_grp)} dòng STT cũ của cùng thao tác (bản mới đánh số lại STT, "
                   "đại diện bởi dòng STT mới nhất ở trên)")
        score = mx * len({g["ma_hang"] for g in clean}) * 0.5
        add("CHUAN_HOA_THOI_GIAN", "Chuẩn hóa thời gian", f0, score, SCORE_NOTE_V2,
            "Cùng tên chưa chắc cùng thao tác: xác nhận phạm vi từng dòng STT/mã hàng, dòng nào thật sự cùng thao tác mới chuẩn hóa định mức",
            ev,
            ma_list=sorted({g["ma_hang"] for g in clean}),
            color_list=sorted({c for g in clean for c in g["colors"]}))

    # 4. Bat thuong: nhanh/cham bat thuong so voi nhom tuong tu (da loai truong hop da cai tien)
    for f in feats:
        if id(f) in improved_keys or f["t_cur"] < 30 or f["basis_suspect"] or f["stale_old"] or f["superseded"]:
            continue
        sims = [g for _, g in similar(f, clean_pool, top=10, min_j=0.4, same_brand=True)]
        sims = [g for g in sims if not (norm(g["ten"]) == norm(f["ten"]) and g["stt"] == f["stt"])]
        if len(sims) >= 3:
            med = sorted(g["t_cur"] for g in sims)[len(sims) // 2]
            if med > 0 and f["t_cur"] > 2.5 * med:
                ev = (f"{op_dim_text(f)} · mã {f['ma_hang']} (STT {f['stt']}): "
                      f"{fmt_sec(f['t_cur'])}/lần, gấp {fmt_num(f['t_cur']/med)} lần trung vị nhóm tương tự"
                      + trend_text(f))
                sugg = "Audit trực tiếp thao tác — thời gian vượt xa các công đoạn tương tự"
                cross = [g for _, g in similar(f, clean_pool, top=3, min_j=0.6, same_brand=False)]
                if cross:
                    g0 = min(cross, key=lambda g: g["t_cur"])
                    if g0["t_cur"] > 0 and f["t_cur"] / g0["t_cur"] >= 10:
                        ev += (f" · nhãn {g0['brand']} ghi {fmt_sec(g0['t_cur'])}/lần cho công đoạn cùng tên "
                               f"(chênh {fmt_num(f['t_cur']/g0['t_cur'])}×)")
                        sugg = ("Nghi khác cơ số tính (theo bàn/mẻ so với theo đôi): "
                                "xác nhận cơ số trong file định mức trước khi audit thao tác")
                add("BAT_THUONG", "Bất thường cần audit", f,
                    f["t_cur"] * f["n_ma_op"] * 0.6, SCORE_NOTE_V2, sugg, ev)

    # 5. Nghi khac co so theo dong thuan (v2.1): khong xep hang cai tien,
    #    de TTKT xac nhan co so va sua file dinh muc.
    for (bid, stage, _name, sig), cluster, suspects, cmed in suspect_groups:
        f0 = max(suspects, key=lambda x: x["t_cur"])
        multi_brand = len({g["brand_id"] for g in cluster + suspects}) > 1

        def line_txt(g, with_file=False):
            b = f"{g['brand']} · " if multi_brand else ""
            t = f" (file tới {g['latest_date']})" if with_file else ""
            return f"{b}STT {g['stt']} · {g['ma_hang']}: {fmt_sec(g['t_cur'])}{t}"

        cons = "; ".join(line_txt(g) for g in sorted(cluster, key=lambda x: x["t_cur"])[:5])
        susp = "; ".join(
            line_txt(g, with_file=True)
            for g in sorted(suspects, key=lambda x: -x["t_cur"]))
        sig_txt = (f" · cùng ghi chú “{'; '.join(f0['ghi_chu'])}”"
                   if f0["ghi_chu"] and sig != "lien-nhan" else
                   " · đối chiếu liên nhãn" if sig == "lien-nhan" else "")
        add("NGHI_CO_SO", "Nghi khác cơ số — cần TTKT xác nhận", f0,
            sum(g["t_cur"] for g in suspects) * 2, SCORE_NOTE_V2,
            "TTKT xác nhận cơ số tính của các dòng lệch (theo đôi hay theo mẻ/bàn) và sửa lại trong file định mức; chưa dùng các dòng này để tính lao động hay chuẩn hóa",
            f"“{f0['ten']}” ({f0['brand']} · {stage}){sig_txt}: {len(cluster)} dòng cùng chum quanh "
            f"{fmt_sec(cmed)}/lần ({cons}) nhưng {len(suspects)} dòng lệch ≥3×: {susp}. "
            f"Lệch cùng ghi chú/cùng khối lượng thường là khác cơ số tính hoặc số cũ chưa cập nhật, "
            f"không phải chênh lệch thao tác thật",
            ma_list=sorted({g["ma_hang"] for g in suspects + cluster}),
            color_list=sorted({c for g in suspects + cluster for c in g["colors"]}))

    # 5b. Dong chi con o file cu (v2.2): khong con trong file moi nhat cua ma.
    #     Khong xep hang cai tien; de TTKT xac nhan con dung/da doi ten/tach
    #     buoc. Dong da duoc giai thich boi DA_CAI_TIEN thi bo qua.
    stale_by_op = defaultdict(list)
    for f in feats:
        if f["stale_old"] and id(f) not in improved_keys:
            stale_by_op[(f["brand_id"], f["stage"], norm(f["ten"]))].append(f)
    for (bid, stage, _name), grp in stale_by_op.items():
        f0 = max(grp, key=lambda x: x["t_cur"])
        detail = "; ".join(
            f"STT {g['stt']} · {g['ma_hang']}: {fmt_sec(g['t_cur'])} "
            f"(file tới {g['latest_date']}, file mới nhất của mã {g['ma_latest_date']})"
            for g in sorted(grp, key=lambda x: -x["t_cur"])[:6])
        add("SO_CU_FILE_CU", "Chỉ còn ở file cũ — cần TTKT xác nhận", f0,
            sum(g["t_cur"] for g in grp) * 2, SCORE_NOTE_V2,
            "TTKT xác nhận: công đoạn còn chạy không, đã đổi tên/tách thành bước nào trong file mới nhất; nếu đã thay thế thì ghi nhận số mới, nếu còn chạy thì bổ sung vào file định mức mới nhất",
            f"“{f0['ten']}” ({f0['brand']} · {stage}): {detail}. Tên công đoạn không còn xuất hiện "
            f"trong file mới nhất của mã nên số này là định mức cũ đã bị thay thế, đổi tên hoặc tách bước — "
            f"chưa dùng để tính lao động hay xếp ưu tiên cho tới khi TTKT xác nhận",
            ma_list=sorted({g["ma_hang"] for g in grp}),
            color_list=sorted({c for g in grp for c in g["colors"]}))

    # Gop de xuat trung (cung loai + cong doan + STT, khac ma hang): giu ban diem cao nhat,
    # evidence cua ban giu lai da liet ke cac ma hang trong nhom.
    deduped = {}
    for r in recs:
        k = (r["type"], r["brand"], r["stage"], norm(r["cong_doan"]), r.get("stt"))
        if k not in deduped or r["score"] > deduped[k]["score"]:
            deduped[k] = r
    recs = list(deduped.values())
    recs.sort(key=lambda r: -r["score"])
    for i, r in enumerate(recs, 1):
        r["rank"] = i

    out = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "engine": "kaizen-neural-v2.3",
        "methodology": ("Đơn vị phân tích: công đoạn × STT × mã hàng; chỉ số hiện tại từ file "
                        "định mức mới nhất của từng mã (dòng chỉ xuất hiện trong file mới nhất của mã "
                        "vẫn là định mức hiện tại); loại khỏi xếp hạng các dòng thiếu căn cứ số, "
                        "cơ số tính theo mẻ không khớp, các dòng nghi khác cơ số theo đồng thuận "
                        "(cùng tên/cùng ghi chú mà lệch ≥3× so với chum ≥3 dòng còn lại), các dòng "
                        "chỉ còn ở file cũ (tên không còn trong file mới nhất của mã — số đã bị thay "
                        "thế/đổi tên/tách bước, chờ TTKT xác nhận), và các dòng STT cũ của cùng một "
                        "thao tác khi bản mới đánh số lại STT (cùng tên/cùng mã, đại diện bởi dòng "
                        "STT mới nhất). "
                        "Điểm số từ định mức trong file, chưa đo tại xưởng."),
        "stats": {
            "n_cong_doan": len(feats),
            "n_manual": sum(1 for f in feats if not f["equip"]),
            "n_recommendations": len(recs),
            "skipped_insufficient_data": skipped_insufficient,
            "skipped_batch_basis": skipped_basis,
            "basis_suspect": n_basis_suspect,
            "stale_old_file": n_stale_old,
            "superseded_renumbered": n_superseded,
        },
        "top_equipment": sorted({e for f in feats for e in f["equip"]})[:40],
        "recommendations": recs,
    }
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"kaizen v2.3: {len(feats)} sub-feats, {len(recs)} recommendations, "
          f"skipped insufficient={skipped_insufficient}, batch-basis={skipped_basis}, "
          f"basis-suspect={n_basis_suspect}, stale-old={n_stale_old}, "
          f"superseded-renumbered={n_superseded} -> {OUT}")


if __name__ == "__main__":
    main()
