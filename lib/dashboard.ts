import type { StagesData } from "./data";
import type { KaizenData, KaizenRecommendation } from "./data-server";

/**
 * Dashboard lãnh đạo — phương pháp v2.3 (khớp kaizen-engine.py, audit 2026-12-07):
 * - Đơn vị phân tích: công đoạn × STT × mã hàng (không gộp theo tên).
 * - Chỉ số hiện tại lấy từ file định mức mới nhất của từng mã hàng; dòng chỉ
 *   xuất hiện trong file mới nhất của mã vẫn là định mức hiện tại.
 * - Loại khỏi xếp hạng: dòng có dưới 2 giá trị số ngoài file mới nhất của mã
 *   (thiếu căn cứ), dòng cơ số tính theo mẻ không khớp (ghi chú
 *   "giây/khuôn", "/100 đôi"…), dòng nghi khác cơ số, dòng chỉ còn ở file cũ,
 *   và dòng STT cũ của cùng thao tác khi bản mới đánh số lại STT.
 * - Mọi con số là định mức trong file Excel, chưa đo tại xưởng.
 */

export interface LineMetric {
  ten: string;
  brandId: string;
  brandName: string;
  stage: string;
  stt: number | null;
  maHang: string;
  curSec: number; // định mức file mới nhất của mã hàng
  nguoi: number; // người/lượt theo định mức file (suy ra từ thời gian)
  hasThietBi: boolean;
  nNumeric: number;
  latestDate: number; // YYMMDD của file mới nhất
  basisSuspect: boolean; // nghi khác cơ số: lệch >=10x giữa các nhãn, hoặc lệch >=3x so với đồng thuận cùng tên/ghi chú (v2.1)
  staleOldFile: boolean; // chỉ còn ở file cũ: tên không còn trong file mới nhất của mã (v2.2)
  superseded: boolean; // STT cũ của cùng thao tác: bản mới đánh số lại STT, đại diện bởi dòng STT mới nhất (v2.3)
  maLatestDate: number; // YYMMDD file mới nhất của mã hàng
  noteSig: string; // chữ ký ghi chú của file mới nhất (kg/đôi hoặc ghi chú đã chuẩn hóa)
}

export interface BrandSummary {
  brandId: string;
  brandName: string;
  nLines: number;
  pctThietBi: number;
  avgSec: number;
  totalHours: number;
}

function num(x: unknown): number {
  const v = typeof x === "number" ? x : parseFloat(String(x ?? ""));
  return Number.isFinite(v) ? v : 0;
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function fileDate(fileId: string): number {
  const base = fileId.split("/").pop() ?? "";
  const m = base.match(/^(\d{6})-/);
  return m ? parseInt(m[1], 10) : 0;
}

const EQUIP_ABBR: Record<string, string> = {
  tc: "Thủ công",
  "1k": "Máy may 1 kim",
  "vắt sổ": "Máy vắt sổ",
  "lập trình": "Máy may lập trình",
};

function entryEquip(f: { dung_cu?: unknown; thiet_bi?: unknown }): Set<string> {
  const equip = new Set<string>();
  const add = (raw: unknown) => {
    const n = String(raw ?? "").trim();
    if (n) equip.add(EQUIP_ABBR[n.toLowerCase()] ?? n);
  };
  if (Array.isArray(f.dung_cu)) f.dung_cu.forEach(add);
  else if (typeof f.dung_cu === "string") add(f.dung_cu);
  add(f.thiet_bi);
  equip.delete("Thủ công");
  return equip;
}

const BATCH_BASIS_HINTS = ["giây/khuôn", "giay/khuon", "/100 đôi", "/100 doi"];

export interface DashboardData {
  brands: BrandSummary[];
  bottlenecks: LineMetric[];
  kaizenTop: KaizenRecommendation[];
  standardize: KaizenRecommendation[];
  kpis: {
    totalLines: number;
    skippedInsufficient: number;
    skippedBatchBasis: number;
    basisSuspect: number;
    staleOldFile: number;
    supersededRenumbered: number;
    pctManual: number;
    topBottleneck: LineMetric | null;
    totalHours: number;
  };
  highlights: string[];
}

export function computeDashboard(
  stages: StagesData,
  fileMa: Map<string, string>,
  kaizen: KaizenData | null
): DashboardData {
  // Gom theo (nhãn, công đoạn sản xuất, tên, STT, mã hàng) — như engine v2
  interface Sub {
    brandId: string;
    brandName: string;
    stage: string;
    ten: string;
    stt: number | null;
    maHang: string;
    entries: {
      date: number;
      t: number;
      nguoi: number;
      ghiChu: string;
      equip: Set<string>;
    }[];
  }
  const subs = new Map<string, Sub>();
  for (const [bid, b] of Object.entries(stages.brands)) {
    for (const st of Object.values(b.stages)) {
      for (const cd of st.cong_doan) {
        for (const f of cd.files) {
          const ma = fileMa.get(f.file) || "—";
          const stt = typeof f.stt === "number" ? f.stt : null;
          const key = [bid, st.stage, cd.ten, String(stt), ma].join("|");
          let sub = subs.get(key);
          if (!sub) {
            sub = {
              brandId: bid, brandName: b.name, stage: st.stage,
              ten: cd.ten, stt, maHang: ma, entries: [],
            };
            subs.set(key, sub);
          }
          sub.entries.push({
            date: fileDate(f.file),
            t: num(f.thoi_gian_s),
            nguoi: num(f.nguoi),
            ghiChu: String(f.ghi_chu ?? ""),
            equip: entryEquip(f),
          });
        }
      }
    }
  }

  // Guard v2.2 (khớp kaizen-engine.py): dòng chỉ còn ở file cũ. File mới
  // nhất của từng mã hàng quyết định "hiện tại"; tên công đoạn không còn
  // xuất hiện trong file đó thì số là định mức cũ đã bị thay thế/đổi tên/
  // tách bước — không tính vào tổng định mức và thắt nút, chờ TTKT xác nhận.
  const maLatestDate = new Map<string, number>();
  for (const sub of Array.from(subs.values())) {
    const k = `${sub.brandId}|${sub.maHang}`;
    for (const e of sub.entries) {
      if (e.date > (maLatestDate.get(k) ?? 0)) maLatestDate.set(k, e.date);
    }
  }
  const latestTens = new Map<string, Set<string>>();
  for (const sub of Array.from(subs.values())) {
    const k = `${sub.brandId}|${sub.maHang}`;
    if (sub.entries.some((e) => e.date === maLatestDate.get(k))) {
      const tk = `${k}|${sub.stage}`;
      const set = latestTens.get(tk) ?? new Set<string>();
      set.add(norm(sub.ten));
      latestTens.set(tk, set);
    }
  }

  const lines: LineMetric[] = [];
  let skippedInsufficient = 0;
  let skippedBatchBasis = 0;
  for (const sub of Array.from(subs.values())) {
    const numeric = sub.entries.filter((e) => e.t > 0);
    // Dòng chỉ có 1 giá trị số nhưng nằm trong file mới nhất của mã là định
    // mức hiện tại (vd SS27 đánh số lại STT, mã chỉ có 1 file SS27).
    const singleLatest =
      numeric.length === 1 &&
      numeric[0].date === (maLatestDate.get(`${sub.brandId}|${sub.maHang}`) ?? 0);
    if (numeric.length < 2 && !singleLatest) {
      skippedInsufficient += 1;
      continue;
    }
    const maxDate = Math.max(...numeric.map((e) => e.date));
    const latest = numeric.filter((e) => e.date === maxDate);
    const batch = latest.some((e) =>
      BATCH_BASIS_HINTS.some(
        (h) => e.ghiChu.toLowerCase().includes(h) || norm(e.ghiChu).includes(h)
      )
    );
    if (batch) {
      skippedBatchBasis += 1;
      continue;
    }
    const equip = new Set<string>();
    latest.forEach((e) => e.equip.forEach((x) => equip.add(x)));
    const noteTxt = norm(
      Array.from(new Set(latest.map((e) => e.ghiChu).filter(Boolean))).join("; ")
    );
    const kg = noteTxt.match(/(\d+(?:[.,]\d+)?)\s*kg/);
    lines.push({
      ten: sub.ten,
      brandId: sub.brandId,
      brandName: sub.brandName,
      stage: sub.stage,
      stt: sub.stt,
      maHang: sub.maHang,
      curSec: latest.reduce((s, e) => s + e.t, 0) / latest.length,
      nguoi: Math.max(0, ...latest.map((e) => e.nguoi)),
      hasThietBi: equip.size > 0,
      nNumeric: numeric.length,
      latestDate: maxDate,
      basisSuspect: false,
      staleOldFile:
        maxDate < (maLatestDate.get(`${sub.brandId}|${sub.maHang}`) ?? maxDate) &&
        !(latestTens.get(`${sub.brandId}|${sub.maHang}|${sub.stage}`)?.has(norm(sub.ten)) ?? false),
      superseded: false,
      maLatestDate: maLatestDate.get(`${sub.brandId}|${sub.maHang}`) ?? maxDate,
      noteSig: kg ? `kg:${kg[1].replace(",", ".")}` : noteTxt,
    });
  }

  // Guard v2.3 (khớp kaizen-engine.py): dòng STT cũ của cùng một thao tác.
  // Cùng (nhãn, công đoạn sản xuất, tên, mã hàng) nhưng khác STT: dòng có
  // file mới nhất cũ hơn là bản cũ khi bản mới đánh số lại STT (vd Vệ sinh
  // CALF STT87 ở file cũ → STT85 ở SS27). Guard v2.2 không bắt được vì tên
  // vẫn còn trong file mới nhất. Dòng cùng tên cùng mã cùng ngày file mới
  // nhất (thao tác lặp ở 2 vị trí trong cùng file) thì giữ cả hai.
  const sameOpLatest = new Map<string, number>();
  for (const l of lines) {
    const k = [l.brandId, l.stage, norm(l.ten), l.maHang].join("|");
    sameOpLatest.set(k, Math.max(sameOpLatest.get(k) ?? 0, l.latestDate));
  }
  for (const l of lines) {
    const k = [l.brandId, l.stage, norm(l.ten), l.maHang].join("|");
    l.superseded = l.latestDate < (sameOpLatest.get(k) ?? l.latestDate);
  }
  const supersededCount = lines.filter((l) => l.superseded).length;

  // Nghi khác cơ số: cùng tên công đoạn, định mức hiện tại lệch >=10 lần giữa các nhãn
  const byName = new Map<string, LineMetric[]>();
  for (const l of lines) {
    const k = norm(l.ten);
    const arr = byName.get(k) ?? [];
    arr.push(l);
    byName.set(k, arr);
  }
  const medianOf = (vals: number[]): number => {
    const s = [...vals].sort((a, b) => a - b);
    const n = s.length;
    return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
  };
  for (const arr of Array.from(byName.values())) {
    const brands = new Set(arr.map((l) => l.brandId));
    if (brands.size < 2) continue;
    const secs = arr.map((l) => l.curSec).filter((s) => s > 0);
    if (secs.length < 2 || Math.max(...secs) / Math.min(...secs) < 10) continue;
    // Chỉ gắn cờ dòng lệch >=10x so với trung vị liên nhãn (vd Quét keo bàn
    // JILEON 385s so với ADIDAS/TERRA 3,6-5s), không gắn cờ cả nhóm.
    const med = medianOf(secs);
    if (med <= 0) continue;
    arr.forEach((l) => {
      if (l.curSec > 0 && Math.max(l.curSec / med, med / l.curSec) >= 10) {
        l.basisSuspect = true;
      }
    });
  }

  // Guard v2.1 (khớp kaizen-engine.py): nghi khác cơ số theo đồng thuận.
  // Trong nhóm cùng (nhãn, công đoạn sản xuất, tên, chữ ký ghi chú), nếu >=3
  // dòng chum quanh trung vị (lệch <=1,5x) mà một dòng lệch >=3x và là thiểu
  // số thì dòng đó nghi khác cơ số. Nhóm không ghi chú chỉ đánh dấu khi dòng
  // lệch trùng STT với một dòng đồng thuận ở mã khác (cùng tên chưa chắc
  // cùng thao tác — bài học engine v1).
  const byCons = new Map<string, LineMetric[]>();
  for (const l of lines) {
    const k = [l.brandId, l.stage, norm(l.ten), l.noteSig].join("|");
    const arr = byCons.get(k) ?? [];
    arr.push(l);
    byCons.set(k, arr);
  }
  for (const [k, grp] of Array.from(byCons.entries())) {
    if (grp.length < 4) continue;
    const med = medianOf(grp.map((g) => g.curSec));
    if (med <= 0) continue;
    const cluster = grp.filter((g) => g.curSec >= med / 1.5 && g.curSec <= med * 1.5);
    if (cluster.length < 3) continue;
    const cmed = medianOf(cluster.map((g) => g.curSec));
    const sig = k.split("|")[3] ?? "";
    const candidates = grp.filter((g) => {
      if (cluster.includes(g) || g.curSec <= 0) return false;
      const ratio = Math.max(g.curSec / cmed, cmed / g.curSec);
      if (ratio < 3) return false;
      if (
        sig === "" &&
        !cluster.some((c) => c.stt === g.stt && c.maHang !== g.maHang)
      )
        return false;
      return true;
    });
    if (!candidates.length || candidates.length >= cluster.length) continue;
    candidates.forEach((g) => (g.basisSuspect = true));
  }
  const basisSuspectCount = lines.filter((l) => l.basisSuspect).length;
  const staleOldFileCount = lines.filter((l) => l.staleOldFile).length;

  const brands: BrandSummary[] = Object.entries(stages.brands).map(([bid, b]) => {
    const bl = lines.filter((l) => l.brandId === bid);
    const withTb = bl.filter((l) => l.hasThietBi).length;
    // Tổng định mức chỉ cộng dòng đủ căn cứ cơ số; dòng nghi khác cơ số,
    // dòng chỉ còn ở file cũ và dòng STT cũ của cùng thao tác (đã có dòng
    // STT mới nhất đại diện) không vào tổng giờ/trung bình.
    const tot = bl
      .filter((l) => !l.basisSuspect && !l.staleOldFile && !l.superseded)
      .reduce((s, l) => s + l.curSec, 0);
    const nClean = bl.filter(
      (l) => !l.basisSuspect && !l.staleOldFile && !l.superseded
    ).length;
    return {
      brandId: bid,
      brandName: b.name,
      nLines: bl.length,
      pctThietBi: bl.length ? (withTb / bl.length) * 100 : 0,
      avgSec: nClean ? tot / nClean : 0,
      totalHours: tot / 3600,
    };
  });

  // Thắt nút chỉ xét dòng còn trong file mới nhất của mã; dòng chỉ còn ở
  // file cũ và dòng STT cũ của cùng thao tác không phải định mức hiện tại.
  const bottlenecks = lines
    .filter((l) => !l.staleOldFile && !l.superseded)
    .sort((a, b) => b.curSec - a.curSec)
    .slice(0, 8);
  const topBottleneck = bottlenecks[0] ?? null;
  const manual = lines.filter((l) => !l.hasThietBi).length;
  const pctManual = lines.length ? (manual / lines.length) * 100 : 0;
  const totalHours = brands.reduce((s, x) => s + x.totalHours, 0);

  const recs = kaizen?.recommendations ?? [];
  const kaizenTop = recs.slice(0, 6);
  const standardize = recs
    .filter((r) => r.type_vi === "Chuẩn hóa thời gian")
    .slice(0, 5);

  const bestMech = [...brands].sort((a, b) => b.pctThietBi - a.pctThietBi)[0];
  const highlights: string[] = [
    `${pctManual.toFixed(1)}% dòng công đoạn (× STT × mã hàng) làm thủ công theo định mức hiện tại — dư địa cơ giới hóa còn rất lớn`,
  ];
  if (topBottleneck) {
    highlights.push(
      `Định mức hiện tại lớn nhất: “${topBottleneck.ten}” — ${fmtSec(topBottleneck.curSec)}/lần (${topBottleneck.brandName} · ${topBottleneck.maHang} · STT ${topBottleneck.stt ?? "—"}), số trong file mới nhất, chưa đo tại xưởng`
    );
  }
  if (kaizenTop[0]) {
    highlights.push(
      `Ưu tiên kaizen số 1 theo engine v2.3: “${kaizenTop[0].cong_doan}” (${kaizenTop[0].brand} · ${kaizenTop[0].stage} · ${kaizenTop[0].ma_hang_chinh} · STT ${kaizenTop[0].stt}) — ${kaizenTop[0].suggestion}`
    );
  }
  if (bestMech && brands.length > 1) {
    highlights.push(
      `${bestMech.brandName} có tỷ lệ dòng dùng thiết bị cao nhất (${bestMech.pctThietBi.toFixed(1)}%) — mô hình để nhân rộng sang nhãn còn lại`
    );
  }
  if (staleOldFileCount > 0) {
    highlights.push(
      `${staleOldFileCount} dòng chỉ còn ở file cũ (tên không còn trong file mới nhất của mã) đã loại khỏi tổng định mức và xếp hạng — chờ TTKT xác nhận còn dùng hay đã thay thế`
    );
  }
  if (supersededCount > 0) {
    highlights.push(
      `${supersededCount} dòng STT cũ của cùng thao tác (bản mới đánh số lại STT) đã loại khỏi tổng định mức và xếp hạng — mỗi thao tác chỉ tính một lần theo dòng STT mới nhất`
    );
  }
  if (standardize.length) {
    highlights.push(
      `${recs.filter((r) => r.type_vi === "Chuẩn hóa thời gian").length} nhóm cùng tên có định mức chênh nhau giữa các dòng STT/mã hàng — cùng tên chưa chắc cùng thao tác, cần xác nhận phạm vi từng dòng trước khi chuẩn hóa`
    );
  }

  return {
    brands,
    bottlenecks,
    kaizenTop,
    standardize,
    kpis: {
      totalLines: lines.length,
      skippedInsufficient,
      skippedBatchBasis,
      basisSuspect: basisSuspectCount,
      staleOldFile: staleOldFileCount,
      supersededRenumbered: supersededCount,
      pctManual,
      topBottleneck,
      totalHours,
    },
    highlights,
  };
}

export function fmtSec(s: number): string {
  if (s >= 3600) return `${(s / 3600).toFixed(1)} giờ`;
  if (s >= 60) return `${(s / 60).toFixed(1)} phút`;
  return `${s.toFixed(s < 10 ? 1 : 0)} giây`;
}
