"use client";

import type { KaizenRecommendation } from "@/lib/data-server";

const HEADERS = [
  "Hạng",
  "Mã đề xuất (bền vững, không đổi khi xếp hạng lại)",
  "Loại đề xuất",
  "Công đoạn",
  "Nhãn hàng",
  "Công đoạn chính",
  "Mã hàng",
  "STT",
  "Điểm ưu tiên",
  "Gợi ý cải tiến",
  "Bằng chứng (định mức trong file, chưa đo tại xưởng)",
  "Link mở đúng đề xuất trên web",
  "Người phụ trách",
  "Hạn hoàn thành",
  "Trạng thái",
];

function cell(v: string | number): string {
  return `"${String(v).replace(/"/g, '""')}"`;
}

export type KaizenAssignment = { owner: string; deadline: string; status: string };

export function kaizenCsv(
  recs: KaizenRecommendation[],
  assignments: Record<string, KaizenAssignment> = {},
): string {
  const rows = [...recs]
    .sort((a, b) => a.rank - b.rank)
    .map((r) =>
      [
        r.rank,
        r.id,
        r.type_vi,
        r.cong_doan,
        r.brand,
        r.stage,
        r.ma_hang_chinh,
        r.stt,
        r.score,
        r.suggestion,
        r.evidence,
        // Link canonical (không theo máy xuất file) để TTKT bấm từ Excel là mở đúng thẻ đã giao,
        // kể cả khi file được xuất từ bản chạy thử trên máy khác.
        `https://pfc-cv2026.vercel.app/kaizen?chon=${r.id}&chi=da-chon`,
        assignments[r.id]?.owner ?? "",
        assignments[r.id]?.deadline ?? "",
        assignments[r.id]?.status ?? "",
      ]
        .map(cell)
        .join(","),
    );
  // BOM để Excel đọc đúng tiếng Việt
  return "﻿" + [HEADERS.map(cell).join(","), ...rows].join("\r\n");
}

export default function KaizenExport({
  recs,
  total,
  label,
  note,
  suffix,
  assignments,
}: {
  recs: KaizenRecommendation[];
  total?: number;
  label?: string;
  note?: string;
  suffix?: string;
  assignments?: Record<string, KaizenAssignment>;
}) {
  const isFiltered = total !== undefined && recs.length < total;
  function download() {
    const blob = new Blob([kaizenCsv(recs, assignments)], {
      type: "text/csv;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(
      d.getDate(),
    ).padStart(2, "0")}`;
    a.href = url;
    // Gắn số lượng vào tên file: xuất nhiều đợt cùng ngày không ghi đè/nhầm lẫn nhau.
    a.download = `pfc-kaizen-${stamp}${suffix ?? (isFiltered ? "-da-loc" : "")}-${recs.length}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-wrap items-center gap-3 print:hidden">
      <button
        onClick={download}
        className="rounded-lg bg-amber-500 hover:bg-amber-600 text-white text-sm font-semibold px-4 py-2"
      >
        ⬇ {label ?? `Xuất CSV ${recs.length} đề xuất${isFiltered ? " đang lọc" : ""} (mở bằng Excel)`}
      </button>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {note ??
          "Xuất đúng phần đang lọc/tìm ở trên. Kèm 3 cột trống Người phụ trách / Hạn hoàn thành / Trạng thái để giao việc cho TTKT ngay trong file."}
      </p>
    </div>
  );
}
