import type { StagesData } from "./data";
import type { KaizenData, KaizenRecommendation } from "./data-server";

/**
 * Dashboard lãnh đạo — phương pháp v2 (khớp kaizen-engine.py, audit 2026-12-07):
 * - Đơn vị phân tích: công đoạn × STT × mã hàng (không gộp theo tên).
 * - Chỉ số hiện tại lấy từ file định mức mới nhất của từng mã hàng.
 * - Loại khỏi xếp hạng: dòng có dưới 2 giá trị số (thiếu căn cứ) và dòng
 *   cơ số tính theo mẻ không khớp (ghi chú "giây/khuôn", "/100 đôi"…).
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
  basisSuspect: boolean; // cùng tên lệch >=10x giữa các nhãn -> nghi khác cơ số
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

  const lines: LineMetric[] = [];
  let skippedInsufficient = 0;
  let skippedBatchBasis = 0;
  for (const sub of Array.from(subs.values())) {
    const numeric = sub.entries.filter((e) => e.t > 0);
    if (numeric.length < 2) {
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
    });
  }

  // Nghi khác cơ số: cùng tên công đoạn, định mức hiện tại lệch >=10 lần giữa các nhãn
  const byName = new Map<string, LineMetric[]>();
  for (const l of lines) {
    const k = norm(l.ten);
    const arr = byName.get(k) ?? [];
    arr.push(l);
    byName.set(k, arr);
  }
  for (const arr of Array.from(byName.values())) {
    const brands = new Set(arr.map((l) => l.brandId));
    if (brands.size < 2) continue;
    const secs = arr.map((l) => l.curSec).filter((s) => s > 0);
    if (secs.length >= 2 && Math.max(...secs) / Math.min(...secs) >= 10) {
      arr.forEach((l) => (l.basisSuspect = true));
    }
  }

  const brands: BrandSummary[] = Object.entries(stages.brands).map(([bid, b]) => {
    const bl = lines.filter((l) => l.brandId === bid);
    const withTb = bl.filter((l) => l.hasThietBi).length;
    const tot = bl.reduce((s, l) => s + l.curSec, 0);
    return {
      brandId: bid,
      brandName: b.name,
      nLines: bl.length,
      pctThietBi: bl.length ? (withTb / bl.length) * 100 : 0,
      avgSec: bl.length ? tot / bl.length : 0,
      totalHours: tot / 3600,
    };
  });

  const bottlenecks = [...lines].sort((a, b) => b.curSec - a.curSec).slice(0, 8);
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
      `Ưu tiên kaizen số 1 theo engine v2: “${kaizenTop[0].cong_doan}” (${kaizenTop[0].brand} · ${kaizenTop[0].stage}) — ${kaizenTop[0].suggestion}`
    );
  }
  if (bestMech && brands.length > 1) {
    highlights.push(
      `${bestMech.brandName} có tỷ lệ dòng dùng thiết bị cao nhất (${bestMech.pctThietBi.toFixed(1)}%) — mô hình để nhân rộng sang nhãn còn lại`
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
