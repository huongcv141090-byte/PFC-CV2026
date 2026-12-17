import Link from "next/link";
import { getIndex, getKaizen, getStages } from "@/lib/data-server";
import { computeDashboard, fmtSec } from "@/lib/dashboard";

function Bar({ pct, tone }: { pct: number; tone: "amber" | "red" | "emerald" | "sky" }) {
  const bg =
    tone === "amber"
      ? "bg-gradient-to-r from-amber-400 to-orange-500"
      : tone === "red"
        ? "bg-gradient-to-r from-red-400 to-rose-500"
        : tone === "emerald"
          ? "bg-gradient-to-r from-emerald-400 to-teal-500"
          : "bg-gradient-to-r from-sky-400 to-blue-500";
  return (
    <div className="h-2.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
      <div className={`h-full rounded-full ${bg}`} style={{ width: `${Math.min(100, Math.max(2, pct))}%` }} />
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4 shadow-sm">
      <p className="text-[11px] uppercase tracking-wide text-slate-500 dark:text-slate-400">{label}</p>
      <p className="text-2xl font-extrabold mt-1 text-slate-900 dark:text-slate-100">{value}</p>
      {sub && <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{sub}</p>}
    </div>
  );
}

export default async function LeadershipDashboard() {
  const [stages, index, kaizen] = await Promise.all([getStages(), getIndex(), getKaizen()]);
  const fileMa = new Map<string, string>();
  for (const b of index.brands) {
    for (const f of b.files) fileMa.set(`${b.id}/${f.id}`, f.hinh_the || "");
  }
  const d = computeDashboard(stages, fileMa, kaizen);
  const maxBottle = d.bottlenecks[0]?.curSec ?? 1;

  return (
    <section className="rounded-2xl border border-amber-200 dark:border-amber-900/50 bg-gradient-to-b from-amber-50/60 to-transparent dark:from-amber-950/20 dark:to-transparent p-5 md:p-6">
      <div className="flex items-center justify-between flex-wrap gap-2 mb-1">
        <h2 className="text-xl font-bold text-slate-900 dark:text-slate-100">
          📊 Dashboard lãnh đạo
        </h2>
        <Link
          href="/cong-doan"
          className="text-sm font-medium text-amber-700 dark:text-amber-400 hover:underline"
        >
          Xem chi tiết công đoạn →
        </Link>
      </div>
      <p className="text-sm text-slate-600 dark:text-slate-400 mb-5">
        Nhìn nhanh điểm nổi bật, thắt nút và cơ hội kaizen từ dữ liệu định mức thời gian.
        Phương pháp v2.3: tính theo từng dòng công đoạn × STT × mã hàng, lấy định mức từ file
        mới nhất của từng mã; loại {d.kpis.skippedInsufficient} dòng thiếu căn cứ số và{" "}
        {d.kpis.skippedBatchBasis} dòng cơ số tính theo mẻ; {d.kpis.basisSuspect} dòng nghi
        khác cơ số (theo đồng thuận cùng tên/ghi chú hoặc lệch ≥10× liên nhãn),{" "}
        {d.kpis.staleOldFile} dòng chỉ còn ở file cũ (tên không còn trong file mới nhất của
        mã) và {d.kpis.supersededRenumbered} dòng STT cũ của cùng thao tác (bản mới đánh số
        lại STT) được gắn cờ và không tính vào tổng định mức. Mọi con số
        là định mức trong file Excel, chưa đo tại xưởng.
      </p>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Kpi
          label="Dòng công đoạn đủ căn cứ"
          value={String(d.kpis.totalLines)}
          sub={`công đoạn × STT × mã hàng, trên cả ${Object.keys(stages.brands).length} nhãn hàng`}
        />
        <Kpi
          label="Tỷ lệ thủ công"
          value={`${d.kpis.pctManual.toFixed(1)}%`}
          sub="dòng không dùng thiết bị theo file mới nhất — dư địa kaizen lớn"
        />
        <Kpi
          label="Định mức hiện tại lớn nhất"
          value={d.kpis.topBottleneck ? fmtSec(d.kpis.topBottleneck.curSec) : "—"}
          sub={
            d.kpis.topBottleneck
              ? `${d.kpis.topBottleneck.ten} · ${d.kpis.topBottleneck.maHang} · STT ${d.kpis.topBottleneck.stt ?? "—"}`
              : undefined
          }
        />
        <Kpi
          label="Tổng định mức hiện tại"
          value={`${d.kpis.totalHours.toFixed(1)} giờ`}
          sub="cộng thời gian file mới nhất của từng dòng đủ căn cứ"
        />
      </div>

      {/* Highlights */}
      <div className="mb-5 rounded-xl bg-amber-100/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 p-4">
        <p className="text-sm font-bold text-amber-900 dark:text-amber-200 mb-2">⭐ Điểm nổi bật</p>
        <ul className="space-y-1.5">
          {d.highlights.map((h, i) => (
            <li key={i} className="text-sm text-amber-900 dark:text-amber-100 flex gap-2">
              <span className="shrink-0">•</span>
              <span>{h}</span>
            </li>
          ))}
        </ul>
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        {/* Bottlenecks */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
          <p className="font-bold text-sm mb-1 text-slate-900 dark:text-slate-100">
            🔴 Định mức hiện tại tốn thời gian nhất
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Theo file định mức mới nhất của từng mã hàng — chưa đo tại xưởng
          </p>
          <div className="space-y-2.5">
            {d.bottlenecks.map((m) => (
              <div key={`${m.brandId}-${m.stage}-${m.ten}-${m.stt}-${m.maHang}`}>
                <div className="flex items-baseline justify-between gap-2 mb-1">
                  <span className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate" title={m.ten}>
                    {m.ten}
                    <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                      {m.brandName} · {m.maHang} · STT {m.stt ?? "—"}
                    </span>
                    {!m.hasThietBi && (
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-medium">
                        thủ công
                      </span>
                    )}
                    {m.basisSuspect && (
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300 font-medium">
                        nghi khác cơ số — cần TTKT xác nhận
                      </span>
                    )}
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap tabular-nums">
                    {fmtSec(m.curSec)}
                  </span>
                </div>
                <Bar pct={(m.curSec / maxBottle) * 100} tone={m.hasThietBi ? "amber" : "red"} />
              </div>
            ))}
          </div>
        </div>

        {/* Kaizen */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
          <p className="font-bold text-sm mb-1 text-slate-900 dark:text-slate-100">
            💡 Ưu tiên Kaizen hàng đầu (engine v2.3)
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Xếp hạng theo điểm ưu tiên từ định mức hiện tại — chi tiết tại trang Kaizen
          </p>
          <div className="space-y-2.5">
            {d.kaizenTop.map((r) => (
              <div
                key={r.id}
                className="rounded-lg border border-slate-200 dark:border-slate-700 p-3"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200" title={r.cong_doan}>
                    #{r.rank} {r.cong_doan}
                    <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                      {r.brand} · {r.stage} · {r.ma_hang_chinh} · STT {r.stt}
                    </span>
                  </span>
                  <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
                    {r.type_vi}
                  </span>
                </div>
                <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">
                  → {r.suggestion}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        {/* Brand comparison */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
          <p className="font-bold text-sm mb-3 text-slate-900 dark:text-slate-100">
            ⚖️ So sánh nhãn hàng
          </p>
          <div className="space-y-3">
            {d.brands.map((b) => (
              <div key={b.brandId}>
                <div className="flex items-baseline justify-between mb-1">
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {b.brandName}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {b.nLines} dòng đủ căn cứ · trung bình định mức hiện tại {fmtSec(b.avgSec)}/lần · {b.pctThietBi.toFixed(1)}% có thiết bị
                  </span>
                </div>
                <Bar pct={b.pctThietBi} tone="emerald" />
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2">
            Thanh = tỷ lệ dòng công đoạn có dùng thiết bị (theo file mới nhất từng mã)
          </p>
        </div>

        {/* Standardize */}
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 p-4">
          <p className="font-bold text-sm mb-1 text-slate-900 dark:text-slate-100">
            📏 Chênh lệch cần chuẩn hóa
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
            Cùng tên nhưng định mức hiện tại khác nhau giữa các dòng STT/mã hàng — cùng tên
            chưa chắc cùng thao tác
          </p>
          {d.standardize.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Không phát hiện chênh lệch lớn — định mức khá đồng đều.
            </p>
          ) : (
            <div className="space-y-2.5">
              {d.standardize.map((r) => (
                <div key={r.id}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs text-slate-700 dark:text-slate-300 truncate" title={r.cong_doan}>
                      {r.cong_doan}
                      <span className="ml-1.5 text-[10px] text-slate-400">
                        {r.brand} · {r.stage} · {r.ma_hang_chinh} · STT {r.stt}
                      </span>
                    </span>
                    <span className="text-[11px] font-medium text-sky-700 dark:text-sky-400 whitespace-nowrap">
                      {r.n_ghi_nhan} lượt ghi nhận
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 line-clamp-2">
                    {r.evidence}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
