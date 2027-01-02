"use client";

import { useEffect, useMemo, useState } from "react";
import type { KaizenRecommendation } from "@/lib/data-server";
import KaizenAiAnalysis from "./KaizenAiAnalysis";
import KaizenExport, {
  KAIZEN_ASSIGNMENT_ID_ALIASES,
  buildKaizenProgressReport,
  migrateKaizenAssignmentAliases,
  buildKaizenReminder,
  kaizenOwnerKey,
  parseKaizenCsvAssignments,
  preferredKaizenOwnerName,
  type KaizenAssignment,
} from "./KaizenExport";
import type { KaizenAiSettings } from "./KaizenAiSettings";

const TYPE_TONE: Record<string, string> = {
  THAY_THU_CONG: "bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300",
  CHUAN_HOA_DUNG_CU: "bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300",
  GIAM_NGUOI: "bg-violet-100 dark:bg-violet-950/60 text-violet-700 dark:text-violet-300",
  CHUAN_HOA_THOI_GIAN: "bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300",
  BAT_THUONG: "bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-300",
  NGHI_CO_SO: "bg-sky-100 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300",
  DA_CAI_TIEN: "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300",
};

export default function KaizenList({
  recs,
  aiSettings,
}: {
  recs: KaizenRecommendation[];
  aiSettings: KaizenAiSettings | null;
}) {
  const [type, setType] = useState("all");
  const [brand, setBrand] = useState("all");
  const [model, setModel] = useState("all");
  const [stage, setStage] = useState("all");
  const [query, setQuery] = useState("");
  const [top, setTop] = useState("all");
  const [copied, setCopied] = useState(false);
  // Chọn tay từng đề xuất để giao việc: lọc/Top là theo nhóm, họp giao việc thường chốt lẻ từng mục.
  // Khóa theo MÃ đề xuất bền vững (không theo hạng): hạng đổi mỗi lần đồng bộ Drive/xếp hạng lại,
  // link chon= gửi TTKT phải trỏ đúng đề xuất đã chốt.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [onlySelected, setOnlySelected] = useState(false);
  // Phân công giao việc điền ngay trên web (người phụ trách / hạn / trạng thái) thay vì xuất CSV
  // rồi mới điền trong Excel, hay in phiếu rồi điền tay. Chỉ lưu trong trình duyệt của người giao
  // (localStorage theo mã kz- bền vững), KHÔNG đưa lên link chia sẻ để tránh lộ/nhầm khi gửi TTKT;
  // muốn gửi chính thức thì xuất CSV / in phiếu — hai đường đó đều mang theo phần đã điền.
  const [assignments, setAssignments] = useState<Record<string, KaizenAssignment>>({});
  const [assignmentsLoaded, setAssignmentsLoaded] = useState(false);
  const [bulkOwner, setBulkOwner] = useState("");
  const [bulkDeadline, setBulkDeadline] = useState("");
  // Lọc theo phân công (chưa giao / quá hạn / đến hạn / trạng thái): điền phân công xong
  // trước đây phải tích chọn từng thẻ mới thấy, họp rà soát không biết mục nào đang trễ.
  // Bộ lọc này CỐ Ý không đưa lên URL — dữ liệu phân công chỉ nằm trong trình duyệt người giao,
  // link gửi TTKT mà mang theo sẽ mở ra danh sách trống khó hiểu trên máy họ.
  const [assignFilter, setAssignFilter] = useState("all");
  const [backupMsg, setBackupMsg] = useState("");
  // Hoàn tác một bước cho các thao tác ghi đè hàng loạt (nạp CSV / khôi phục sao lưu /
  // gán nhanh): chọn nhầm file CSV cũ hay gán nhầm cả phần đã chọn là ghi đè người phụ
  // trách/hạn/trạng thái đã điền, mà dữ liệu chỉ nằm trong trình duyệt này nên không có
  // đường quay lại. Trước mỗi lần ghi đè, giữ lại bản chụp phân công hiện tại (cả trong
  // localStorage để tải lại trang vẫn hoàn tác được); bấm Hoàn tác là khôi phục đúng bản đó.
  const [undoSnapshot, setUndoSnapshot] = useState<{
    label: string;
    at: string;
    assignments: Record<string, KaizenAssignment>;
  } | null>(null);
  // Sắp xếp hiển thị: mặc định theo hạng ưu tiên; họp rà soát cần xem theo hạn
  // (quá hạn trước, hạn gần nhất trước) thay vì cuộn cả danh sách theo hạng.
  // Cũng không đưa lên URL vì thứ tự theo hạn phụ thuộc dữ liệu phân công cục bộ.
  const [sortMode, setSortMode] = useState("rank");
  // Lọc theo từng người phụ trách: thanh tiến độ cho tổng quan toàn cục, nhưng họp rà soát
  // còn cần biết ai đang ôm bao nhiêu việc, ai quá hạn nhiều nhất — trước đây chỉ gõ tay tên
  // vào ô tìm kiếm mới xem được phần của một người, không có bảng tải việc theo người.
  // Cũng không đưa lên URL vì phụ thuộc dữ liệu phân công cục bộ. "__no_owner__" = đã giao
  // (có hạn/trạng thái) nhưng chưa ghi người phụ trách.
  const [ownerFilter, setOwnerFilter] = useState("");
  // Sao chép bản nhắc việc (quá hạn + đến hạn 7 ngày) để dán vào nhóm chat TTKT,
  // thay vì gõ tay từng mục kèm hạn/link khi nhắc người phụ trách.
  const [reminderCopied, setReminderCopied] = useState(false);
  // Sao chép báo cáo tiến độ toàn cục (đã giao/xong %/theo người/quá hạn lâu nhất)
  // để dán vào nhóm quản lý / họp tuần, thay vì đọc thanh tiến độ rồi gõ tay lại.
  const [reportCopied, setReportCopied] = useState(false);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem("pfc-kaizen-assignments");
      if (raw) {
        // Bản cũ chưa có trường note (ghi chú/kết quả): bổ sung chuỗi rỗng khi nạp.
        const parsed = JSON.parse(raw) as Record<string, Partial<KaizenAssignment>>;
        // Đề xuất đổi mã kz- sau đồng bộ Drive (01/01/2027: 9 mục đổi mã hàng
        // chính/STT đại diện) thì phân công dưới mã cũ không gắn vào thẻ nào nữa
        // và biến mất lặng lẽ khỏi tiến độ/nhắc việc/CSV — chuyển sang mã mới
        // ngay khi nạp, chỉ điền trường trống, xung đột thì giữ mã cũ để banner
        // phân công mồ côi cảnh báo đối chiếu tay.
        const { next, migrated, conflicts } = migrateKaizenAssignmentAliases(
          Object.fromEntries(
            Object.entries(parsed).map(([id, a]) => [
              id,
              { owner: a?.owner ?? "", deadline: a?.deadline ?? "", status: a?.status ?? "", note: a?.note ?? "" },
            ])
          )
        );
        setAssignments(next);
        if (migrated > 0 || conflicts > 0)
          setBackupMsg(
            `Đã chuyển ${migrated} phân công từ mã đề xuất cũ sang mã mới sau đồng bộ Drive 01/01 (9 đề xuất đổi mã hàng chính/STT đại diện).` +
              (conflicts > 0
                ? ` ${conflicts} mục mã cũ ghi khác mã mới nên giữ nguyên để anh đối chiếu ở cảnh báo phân công mồ côi phía trên.`
                : "")
          );
      }
      const undoRaw = window.localStorage.getItem("pfc-kaizen-assignments-undo");
      if (undoRaw) {
        const snap = JSON.parse(undoRaw) as {
          label?: unknown;
          at?: unknown;
          assignments?: Record<string, KaizenAssignment>;
        };
        if (snap.assignments && typeof snap.assignments === "object") {
          setUndoSnapshot({
            label: typeof snap.label === "string" ? snap.label : "thao tác gần nhất",
            at: typeof snap.at === "string" ? snap.at : "",
            assignments: snap.assignments,
          });
        }
      }
    } catch {
      // localStorage hỏng/bị chặn: bỏ qua, trang vẫn dùng bình thường.
    }
    setAssignmentsLoaded(true);
  }, []);
  useEffect(() => {
    if (!assignmentsLoaded) return;
    try {
      window.localStorage.setItem("pfc-kaizen-assignments", JSON.stringify(assignments));
    } catch {
      // Hết quota/bị chặn: phần điền vẫn còn trong phiên này để xuất CSV/in phiếu.
    }
  }, [assignments, assignmentsLoaded]);
  const setAssignment = (id: string, patch: Partial<KaizenAssignment>) =>
    setAssignments((prev) => {
      const base: KaizenAssignment = prev[id] ?? { owner: "", deadline: "", status: "", note: "" };
      return { ...prev, [id]: { ...base, ...patch } };
    });
  // Áp dụng một lần ghi đè hàng loạt kèm bản chụp hoàn tác. Trả về số mục THẬT SỰ thay đổi
  // (so với phân công hiện tại) để thông báo không thổi phồng khi file nạp vào trùng nguyên
  // phần đã có; không đổi mục nào thì không ghi đè, không tạo bản chụp thừa.
  const applyBulkAssignments = (
    next: Record<string, KaizenAssignment>,
    label: string
  ): number => {
    const norm = (a?: KaizenAssignment) =>
      JSON.stringify({
        owner: a?.owner ?? "",
        deadline: a?.deadline ?? "",
        status: a?.status ?? "",
        note: a?.note ?? "",
      });
    const ids = new Set([...Object.keys(assignments), ...Object.keys(next)]);
    let changed = 0;
    ids.forEach((id) => {
      if (norm(assignments[id]) !== norm(next[id])) changed += 1;
    });
    if (changed === 0) return 0;
    const snapshot = {
      label,
      at: new Date().toISOString(),
      assignments,
    };
    setUndoSnapshot(snapshot);
    try {
      window.localStorage.setItem(
        "pfc-kaizen-assignments-undo",
        JSON.stringify(snapshot)
      );
    } catch {
      // Không lưu được bản chụp (quota/bị chặn): hoàn tác vẫn dùng được trong phiên này.
    }
    setAssignments(next);
    return changed;
  };
  const undoBulkAssignments = () => {
    if (!undoSnapshot) return;
    setAssignments(undoSnapshot.assignments);
    setBackupMsg(`Đã hoàn tác ${undoSnapshot.label} — phân công trở lại như trước thao tác đó.`);
    setUndoSnapshot(null);
    try {
      window.localStorage.removeItem("pfc-kaizen-assignments-undo");
    } catch {
      // Bỏ qua: bản chụp trong phiên đã xóa, trang vẫn dùng bình thường.
    }
  };

  // Sao lưu/khôi phục phân công: dữ liệu chỉ nằm trong localStorage của trình duyệt này —
  // đổi máy, đổi trình duyệt hay xóa dữ liệu duyệt web là mất toàn bộ người phụ trách/hạn/trạng thái.
  // File sao lưu khóa theo mã kz- bền vững nên khôi phục đúng đề xuất kể cả sau khi xếp hạng lại.
  const filledAssignments = Object.fromEntries(
    Object.entries(assignments).filter(([, a]) => a.owner.trim() || a.deadline || a.status || a.note?.trim())
  );
  const exportBackup = () => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
    const blob = new Blob(
      [
        JSON.stringify(
          {
            app: "pfc-kaizen-assignments",
            exported_at: now.toISOString(),
            assignments: filledAssignments,
          },
          null,
          2
        ),
      ],
      { type: "application/json" }
    );
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pfc-kaizen-phan-cong-${stamp}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMsg(`Đã sao lưu ${Object.keys(filledAssignments).length} phân công ra file.`);
  };
  const importBackup = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as {
        assignments?: Record<string, Partial<KaizenAssignment>>;
      } & Record<string, Partial<KaizenAssignment>>;
      const raw = parsed.assignments ?? parsed;
      const validIds = new Set(recs.map((r) => r.id));
      const statuses = ["", "Chưa xử lý", "Đang xử lý", "Đã xong", "Tạm dừng"];
      const clean: Record<string, KaizenAssignment> = {};
      let skipped = 0;
      Object.entries(raw).forEach(([rawId, a]) => {
        // File sao lưu xuất trước 01/01/2027 chứa mã kz- cũ của 9 đề xuất đã đổi
        // mã — ánh xạ sang mã mới thay vì bỏ qua như mục không khớp.
        const id = KAIZEN_ASSIGNMENT_ID_ALIASES[rawId] ?? rawId;
        if (!validIds.has(id) || !a || typeof a !== "object") {
          skipped += 1;
          return;
        }
        const owner = typeof a.owner === "string" ? a.owner : "";
        const deadline =
          typeof a.deadline === "string" && /^\d{4}-\d{2}-\d{2}$/.test(a.deadline)
            ? a.deadline
            : "";
        const status = typeof a.status === "string" && statuses.includes(a.status) ? a.status : "";
        const note = typeof a.note === "string" ? a.note : "";
        if (owner.trim() || deadline || status || note.trim()) clean[id] = { owner, deadline, status, note };
        else skipped += 1;
      });
      const n = Object.keys(clean).length;
      if (n === 0) {
        setBackupMsg("File không có phân công hợp lệ nào — không thay đổi gì.");
        return;
      }
      // Gộp: mục trong file ghi đè mục trùng mã, phần phân công ngoài file giữ nguyên.
      // Kèm bản chụp hoàn tác vì khôi phục nhầm file cũ sẽ ghi đè phần mới hơn trên web.
      const changed = applyBulkAssignments(
        { ...assignments, ...clean },
        "lần khôi phục từ file sao lưu"
      );
      setBackupMsg(
        changed === 0
          ? "File sao lưu trùng nguyên phần phân công đang có — không thay đổi gì."
          : `Đã khôi phục từ file: ${changed} mục thay đổi (file có ${n} mục hợp lệ${skipped > 0 ? `, bỏ qua ${skipped} mục không khớp` : ""}). Chọn nhầm file thì bấm Hoàn tác.`
      );
    } catch {
      setBackupMsg("Không đọc được file — hãy chọn đúng file sao lưu phân công (.json) đã tải từ trang này.");
    }
  };

  // Nạp phân công từ CSV TTKT gửi lại: TTKT điền Người phụ trách / Hạn / Trạng thái trong
  // Excel trên đúng file đã xuất từ trang này rồi gửi lại — gộp theo mã kz- bền vững,
  // ô trống trong file giữ nguyên phần đã điền trên web (không xóa), dòng mã lạ bị bỏ qua.
  const importCsv = async (file: File) => {
    try {
      const parsed = parseKaizenCsvAssignments(
        await file.text(),
        // CSV xuất trước 01/01/2027 chứa mã kz- cũ của 9 đề xuất đã đổi mã sau
        // đồng bộ Drive — nhận cả mã cũ rồi ánh xạ sang mã mới ở dưới, thay vì
        // bỏ qua lặng lẽ đúng những dòng TTKT đã điền.
        new Set([...recs.map((r) => r.id), ...Object.keys(KAIZEN_ASSIGNMENT_ID_ALIASES)])
      );
      if (!parsed) {
        setBackupMsg(
          "File không đúng định dạng CSV giao việc xuất từ trang này — không thay đổi gì."
        );
        return;
      }
      const n = Object.keys(parsed.updates).length;
      // Ô hạn/trạng thái có điền nhưng không đọc được phải báo rõ kèm ví dụ, không
      // bỏ qua lặng lẽ — nếu không, người giao tưởng phần đó đã lên web.
      const invalidNote = [
        parsed.invalidDeadlines.length > 0
          ? `⚠ ${parsed.invalidDeadlines.length} ô Hạn không đọc được (${parsed.invalidDeadlines.slice(0, 3).join("; ")}${parsed.invalidDeadlines.length > 3 ? "; …" : ""}) — phần hạn đó chưa lên web, sửa trong file rồi nạp lại`
          : "",
        parsed.invalidStatuses.length > 0
          ? `⚠ ${parsed.invalidStatuses.length} ô Trạng thái không nhận diện được (${parsed.invalidStatuses.slice(0, 3).join("; ")}${parsed.invalidStatuses.length > 3 ? "; …" : ""}) — dùng một trong: Chưa xử lý / Đang xử lý / Đã xong / Tạm dừng`
          : "",
        parsed.duplicateConflicts.length > 0
          ? `⚠ ${parsed.duplicateConflicts.length} chỗ trùng mã ghi khác nhau trong cùng file (${parsed.duplicateConflicts.slice(0, 3).join("; ")}${parsed.duplicateConflicts.length > 3 ? "; …" : ""}) — kiểm tra lại bản đúng trong file rồi nạp lại nếu cần`
          : "",
      ]
        .filter(Boolean)
        .join(". ");
      if (n === 0) {
        setBackupMsg(
          `CSV không có dòng phân công hợp lệ nào — không thay đổi gì.${invalidNote ? ` ${invalidNote}.` : ""}`
        );
        return;
      }
      const next = { ...assignments };
      // Ánh xạ mã cũ → mã mới; file chứa cả hai mã của cùng đề xuất thì dòng mã
      // mới thắng (áp mã cũ trước, mã mới sau).
      const remapped: Record<string, Partial<KaizenAssignment>> = {};
      Object.entries(parsed.updates)
        .sort(([a], [b]) => Number(b in KAIZEN_ASSIGNMENT_ID_ALIASES) - Number(a in KAIZEN_ASSIGNMENT_ID_ALIASES))
        .forEach(([rawId, patch]) => {
          const id = KAIZEN_ASSIGNMENT_ID_ALIASES[rawId] ?? rawId;
          remapped[id] = { ...remapped[id], ...patch };
        });
      Object.entries(remapped).forEach(([id, patch]) => {
        const base: KaizenAssignment = assignments[id] ?? {
          owner: "",
          deadline: "",
          status: "",
          note: "",
        };
        next[id] = { ...base, ...patch };
      });
      // Kèm bản chụp hoàn tác: nạp nhầm CSV cũ (TTKT gửi lại bản trước) sẽ ghi đè
      // người phụ trách/hạn/trạng thái mới hơn đang có trên web.
      const changed = applyBulkAssignments(next, "lần nạp phân công từ CSV");
      setBackupMsg(
        (changed === 0
          ? "CSV trùng nguyên phần phân công đang có — không thay đổi gì."
          : `Đã nạp từ CSV: ${changed} mục thay đổi (file có ${n} dòng phân công hợp lệ${parsed.skipped > 0 ? `, bỏ qua ${parsed.skipped} dòng không khớp/trống` : ""}). Ô trống trong file giữ nguyên phần đã điền trên web. Nạp nhầm file thì bấm Hoàn tác.`) +
          (invalidNote ? ` ${invalidNote}.` : "")
      );
    } catch {
      setBackupMsg("Không đọc được file — hãy chọn đúng file CSV giao việc đã xuất từ trang này.");
    }
  };

  const types = useMemo(() => Array.from(new Set(recs.map((r) => r.type_vi))), [recs]);
  const brands = useMemo(() => Array.from(new Set(recs.map((r) => r.brand))), [recs]);
  const models = useMemo(() => Array.from(new Set(recs.map((r) => r.ma_hang_chinh))), [recs]);
  const stages = useMemo(() => Array.from(new Set(recs.map((r) => r.stage))), [recs]);

  // Khôi phục bộ lọc từ URL (?brand=JILEON&ma=...&stage=GÒ&type=...&q=...&top=20) để link gửi TTKT mở đúng phần đã lọc.
  // Chỉ nhận giá trị có thật trong dữ liệu — link gõ sai không làm trang trống trơn khó hiểu.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get("type") && types.includes(p.get("type")!)) setType(p.get("type")!);
    if (p.get("brand") && brands.includes(p.get("brand")!)) setBrand(p.get("brand")!);
    if (p.get("ma") && models.includes(p.get("ma")!)) setModel(p.get("ma")!);
    if (p.get("stage") && stages.includes(p.get("stage")!)) setStage(p.get("stage")!);
    if (p.get("q")) setQuery(p.get("q")!);
    if (p.get("top") && ["10", "20", "50"].includes(p.get("top")!)) setTop(p.get("top")!);
    if (p.get("chon")) {
      const byId = new Map(recs.map((r) => [r.id, r.id]));
      const byRank = new Map(recs.map((r) => [String(r.rank), r.id]));
      // Link mới: chon=kz-837ce144,… (mã bền vững). Link cũ dạng chon=1,4,8 (theo hạng) vẫn mở được.
      const picked = p
        .get("chon")!
        .split(",")
        .map((v) => v.trim())
        .map((v) => byId.get(v) ?? byRank.get(v))
        .filter((v): v is string => Boolean(v));
      if (picked.length > 0) {
        setSelected(new Set(picked));
        // Link giao việc phải mở đúng phần đã chốt, không bắt TTKT tự tìm nút lọc lại.
        // chi=tat-ca là người gửi chủ động muốn hiện cả danh sách; link cũ không có chi
        // cũng mở thẳng phần đã chọn. Nút "Xem lại tất cả" vẫn đổi được ngay trên trang.
        if (p.get("chi") !== "tat-ca") setOnlySelected(true);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const p = new URLSearchParams();
    if (type !== "all") p.set("type", type);
    if (brand !== "all") p.set("brand", brand);
    if (model !== "all") p.set("ma", model);
    if (stage !== "all") p.set("stage", stage);
    if (query.trim()) p.set("q", query.trim());
    if (top !== "all") p.set("top", top);
    if (selected.size > 0) {
      p.set("chon", Array.from(selected).join(","));
      // Ghi rõ người gửi đang xem phần đã chọn hay cả danh sách, để link mở lại đúng khung cảnh đó.
      p.set("chi", onlySelected ? "da-chon" : "tat-ca");
    }
    const qs = p.toString();
    window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
  }, [type, brand, model, stage, query, top, selected, onlySelected]);
  const maxScore = useMemo(() => Math.max(1, ...recs.map((r) => r.score)), [recs]);

  // Phân loại phân công từng đề xuất theo ngày hôm nay (giờ máy người xem).
  // So sánh chuỗi YYYY-MM-DD trực tiếp được vì định dạng này xếp đúng thứ tự thời gian.
  const assignClass = useMemo(() => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const in7 = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7);
    const in7Str = `${in7.getFullYear()}-${pad(in7.getMonth() + 1)}-${pad(in7.getDate())}`;
    return (r: KaizenRecommendation) => {
      const a = assignments[r.id];
      const assigned = Boolean(a && (a.owner.trim() || a.deadline || a.status));
      const done = a?.status === "Đã xong";
      const overdue = Boolean(assigned && !done && a!.deadline && a!.deadline < today);
      const dueSoon = Boolean(
        assigned && !done && a!.deadline && a!.deadline >= today && a!.deadline <= in7Str
      );
      // Đã giao nhưng thiếu người phụ trách hoặc thiếu hạn (chưa xong): mục thiếu hạn
      // không bao giờ thành quá hạn/đến hạn nên lọt khỏi bản nhắc việc và mọi rà soát
      // theo hạn; mục thiếu người thì nhắc việc không biết nhắc ai. Gán nhanh để trống
      // người/hạn vẫn ghi trạng thái "Chưa xử lý" nên nhóm này có thật, không phải lý thuyết.
      const incomplete = Boolean(assigned && !done && (!a!.owner.trim() || !a!.deadline));
      return {
        assigned,
        overdue,
        dueSoon,
        incomplete,
        // Phần thiếu người/hạn chưa nằm trong nhóm quá hạn/đến hạn: cộng vào số mục
        // của bản nhắc việc mà không đếm trùng mục đã được nhắc ở hai nhóm kia.
        reminderExtra: incomplete && !overdue && !dueSoon,
        status: a?.status ?? "",
      };
    };
  }, [assignments]);
  const assignCounts = useMemo(() => {
    const c = { assigned: 0, unassigned: 0, overdue: 0, dueSoon: 0, incomplete: 0, reminderExtra: 0 };
    const byStatus: Record<string, number> = {};
    recs.forEach((r) => {
      const k = assignClass(r);
      if (k.assigned) c.assigned += 1;
      else c.unassigned += 1;
      if (k.overdue) c.overdue += 1;
      if (k.dueSoon) c.dueSoon += 1;
      if (k.incomplete) c.incomplete += 1;
      if (k.reminderExtra) c.reminderExtra += 1;
      if (k.status) byStatus[k.status] = (byStatus[k.status] ?? 0) + 1;
    });
    return { ...c, byStatus };
  }, [recs, assignClass]);
  // Tải việc theo người phụ trách: gom phần đã giao theo tên đã chuẩn hóa (không phân
  // biệt dấu/hoa-thường/khoảng trắng thừa — "Tuấn" trên web và "Tuan" trong CSV TTKT
  // là cùng một người, không tách thành hai chip), đếm tổng/đã xong/quá hạn từng
  // người; xếp người quá hạn nhiều nhất lên trước để họp rà soát xử lý đúng người
  // đang trễ nhất trước. Tên hiển thị ưu tiên biến thể có dấu.
  const ownerStats = useMemo(() => {
    const byOwner = new Map<
      string,
      { key: string; name: string; total: number; done: number; overdue: number }
    >();
    recs.forEach((r) => {
      const k = assignClass(r);
      if (!k.assigned) return;
      const owner = (assignments[r.id]?.owner ?? "").trim();
      const key = owner ? kaizenOwnerKey(owner) : "__no_owner__";
      const entry =
        byOwner.get(key) ??
        { key, name: owner || "Chưa ghi người phụ trách", total: 0, done: 0, overdue: 0 };
      if (owner) entry.name = preferredKaizenOwnerName(entry.name, owner);
      entry.total += 1;
      if (k.status === "Đã xong") entry.done += 1;
      if (k.overdue) entry.overdue += 1;
      byOwner.set(key, entry);
    });
    return Array.from(byOwner.values()).sort(
      (a, b) => b.overdue - a.overdue || b.total - a.total || a.name.localeCompare(b.name, "vi")
    );
  }, [recs, assignClass, assignments]);
  const matchOwner = (r: KaizenRecommendation) => {
    if (!ownerFilter) return true;
    if (!assignClass(r).assigned) return false;
    const owner = (assignments[r.id]?.owner ?? "").trim();
    return (owner ? kaizenOwnerKey(owner) : "__no_owner__") === ownerFilter;
  };
  const matchAssign = (r: KaizenRecommendation) => {
    if (assignFilter === "all") return true;
    const k = assignClass(r);
    if (assignFilter === "assigned") return k.assigned;
    if (assignFilter === "unassigned") return !k.assigned;
    if (assignFilter === "overdue") return k.overdue;
    if (assignFilter === "dueSoon") return k.dueSoon;
    if (assignFilter === "incomplete") return k.incomplete;
    return k.status === assignFilter;
  };

  const filtered = useMemo(() => {
    const norm = (v: string) =>
      v
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "D")
        .toLowerCase();
    const q = norm(query.trim());
    return recs.filter(
      (r) =>
        (!onlySelected || selected.has(r.id)) &&
        (type === "all" || r.type_vi === type) &&
        (brand === "all" || r.brand === brand) &&
        (model === "all" || r.ma_hang_chinh === model) &&
        (stage === "all" || r.stage === stage) &&
        matchAssign(r) &&
        matchOwner(r) &&
        (!q ||
          norm(
            `${r.id} ${r.cong_doan} ${r.ma_hang_chinh} ${r.stage} ${r.brand} ${r.type_vi} STT ${r.stt} ${r.ref_equipment.join(" ")} ${r.suggestion} ${assignments[r.id]?.owner ?? ""} ${assignments[r.id]?.status ?? ""} ${assignments[r.id]?.note ?? ""}`
          ).includes(q))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recs, type, brand, model, stage, query, onlySelected, selected, assignFilter, ownerFilter, assignments]);

  // Top ưu tiên trong phần đã lọc (recs đã xếp theo hạng): giao việc TTKT theo đợt 10/20/50 thay vì cả trăm đề xuất.
  // Sắp xếp theo hạn chỉ đổi thứ tự HIỂN THỊ của phần đã cắt Top (Top vẫn là ưu tiên theo hạng):
  // quá hạn trước → có hạn chưa xong (hạn gần nhất trước) → đã giao chưa ghi hạn → đã xong → chưa giao;
  // trong cùng nhóm, hạn sớm hơn trước, rồi tới hạng.
  const shown = useMemo(() => {
    const base =
      top === "all"
        ? filtered
        : [...filtered].sort((a, b) => a.rank - b.rank).slice(0, Number(top));
    if (sortMode !== "deadline") return base;
    const group = (r: KaizenRecommendation) => {
      const k = assignClass(r);
      const deadline = assignments[r.id]?.deadline ?? "";
      if (k.overdue) return 0;
      if (k.assigned && deadline && k.status !== "Đã xong") return 1;
      if (k.assigned && k.status !== "Đã xong") return 2;
      if (k.status === "Đã xong") return 3;
      return 4;
    };
    return [...base].sort((a, b) => {
      const ga = group(a);
      const gb = group(b);
      if (ga !== gb) return ga - gb;
      const da = assignments[a.id]?.deadline ?? "";
      const db = assignments[b.id]?.deadline ?? "";
      if (da && db && da !== db) return da < db ? -1 : 1;
      return a.rank - b.rank;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, top, sortMode, assignments]);

  const hasActiveFilter =
    type !== "all" || brand !== "all" || model !== "all" || stage !== "all" || query.trim() !== "" || top !== "all" || assignFilter !== "all" || sortMode !== "rank" || ownerFilter !== "";
  const resetFilters = () => {
    setType("all");
    setBrand("all");
    setModel("all");
    setStage("all");
    setQuery("");
    setTop("all");
    setAssignFilter("all");
    setSortMode("rank");
    setOwnerFilter("");
    setOnlySelected(false);
  };
  const toggleSelected = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      if (next.size === 0) setOnlySelected(false);
      return next;
    });
  const selectedRecs = useMemo(
    () => recs.filter((r) => selected.has(r.id)).sort((a, b) => a.rank - b.rank),
    [recs, selected]
  );
  // Chọn hàng loạt phần đang hiện: lọc + Top 20 xong trước đây vẫn phải tích tay 20 thẻ.
  // Nút cộng dồn vào phần đã chọn (không xóa phần chọn ngoài bộ lọc); đã chọn hết phần đang hiện thì nút thành bỏ chọn phần đó.
  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.id));
  const toggleShownSelected = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allShownSelected) shown.forEach((r) => next.delete(r.id));
      else shown.forEach((r) => next.add(r.id));
      if (next.size === 0) setOnlySelected(false);
      return next;
    });

  const doneCount = assignCounts.byStatus["Đã xong"] ?? 0;
  const donePct =
    assignCounts.assigned > 0
      ? Math.round((doneCount / assignCounts.assigned) * 100)
      : 0;
  // Tên người phụ trách đã dùng, để ô điền gợi ý chọn lại đúng cách viết cũ thay vì
  // sinh thêm biến thể (có dấu/không dấu) cho cùng một người.
  // Phân công mồ côi: đã điền nhưng mã kz- không còn thuộc đề xuất nào trên web
  // (đề xuất đổi mã/bị loại sau đồng bộ Drive mà không có trong bảng alias).
  // Phần này không hiện trên thẻ nào, không tính vào tiến độ/bản nhắc việc/CSV —
  // trước đây chỉ còn nằm trong trình duyệt + file sao lưu mà không ai biết để
  // gán lại, số sao lưu còn lệch với số đã giao trên thanh tiến độ.
  const orphanAssignments = assignmentsLoaded
    ? Object.entries(filledAssignments).filter(
        ([id]) => !recs.some((r) => r.id === id)
      )
    : [];
  const knownOwners = ownerStats
    .filter((o) => o.key !== "__no_owner__")
    .map((o) => o.name)
    .sort((a, b) => a.localeCompare(b, "vi"));

  return (
    <div>
      <datalist id="pfc-kaizen-owners">
        {knownOwners.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      {orphanAssignments.length > 0 && (
        <div className="mb-5 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-3 print:hidden">
          <p className="text-sm font-bold text-red-700 dark:text-red-300">
            ⚠ {orphanAssignments.length} phân công mồ côi — đề xuất đã đổi mã/bị loại sau đồng bộ
            Drive nên phần đã điền không còn gắn vào thẻ nào, không tính vào tiến độ, bản nhắc
            việc hay CSV xuất ra.
          </p>
          <ul className="mt-1.5 space-y-0.5 text-[11px] font-semibold text-red-700 dark:text-red-300">
            {orphanAssignments.map(([id, a]) => (
              <li key={id}>
                {id} · {a.owner.trim() || "chưa ghi người phụ trách"}
                {a.deadline ? ` · hạn ${a.deadline.split("-").reverse().join("/")}` : " · chưa ghi hạn"}
                {a.status ? ` · ${a.status}` : ""}
                {a.note?.trim() ? ` · 📝 ${a.note.trim()}` : ""}
              </li>
            ))}
          </ul>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-red-700 dark:text-red-300">
              Anh gán lại phần này lên thẻ đề xuất tương ứng hiện tại, xong bấm xóa phần mồ côi.
              Đừng xóa dữ liệu duyệt web trước khi gán lại — file sao lưu vẫn giữ phần này.
            </span>
            <button
              type="button"
              onClick={() => {
                const next = { ...assignments };
                orphanAssignments.forEach(([id]) => delete next[id]);
                const changed = applyBulkAssignments(next, "lần xóa phân công mồ côi");
                setBackupMsg(
                  changed === 0
                    ? "Không còn phân công mồ côi nào để xóa."
                    : `Đã xóa ${changed} phân công mồ côi. Xóa nhầm thì bấm Hoàn tác.`
                );
              }}
              className="text-[11px] font-semibold px-2.5 py-1 rounded-full border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 text-red-700 dark:text-red-300"
              title="Xóa các phân công không còn gắn vào đề xuất nào (kèm hoàn tác một bước)"
            >
              ✕ Xóa {orphanAssignments.length} phân công mồ côi
            </button>
          </div>
        </div>
      )}
      {assignmentsLoaded && assignCounts.assigned > 0 && (
        <div className="mb-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 print:hidden">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
              📋 Tiến độ giao việc: đã giao {assignCounts.assigned}/{recs.length} · đã xong{" "}
              {doneCount} ({donePct}% phần đã giao)
            </span>
            {[
              { key: "overdue", label: `⚠ Quá hạn (${assignCounts.overdue})`, danger: true },
              { key: "dueSoon", label: `Đến hạn trong 7 ngày (${assignCounts.dueSoon})` },
              ...(assignCounts.incomplete > 0
                ? [{ key: "incomplete", label: `⚠ Thiếu người/hạn (${assignCounts.incomplete})`, danger: true }]
                : []),
              { key: "Đang xử lý", label: `Đang xử lý (${assignCounts.byStatus["Đang xử lý"] ?? 0})` },
              { key: "unassigned", label: `Chưa phân công (${assignCounts.unassigned})` },
            ].map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() =>
                  setAssignFilter((cur) => (cur === chip.key ? "all" : chip.key))
                }
                title="Bấm để lọc đúng nhóm này, bấm lại để xem tất cả"
                className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
                  assignFilter === chip.key
                    ? "border-amber-400 bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                    : chip.danger && assignCounts.overdue > 0
                      ? "border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300"
                      : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                }`}
              >
                {chip.label}
              </button>
            ))}
            {(assignCounts.overdue > 0 || assignCounts.dueSoon > 0 || assignCounts.reminderExtra > 0) && (
              <button
                type="button"
                onClick={async () => {
                  const now = new Date();
                  const pad = (n: number) => String(n).padStart(2, "0");
                  const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
                  const text = buildKaizenReminder(recs, assignments, today);
                  if (!text) return;
                  try {
                    await navigator.clipboard.writeText(text);
                    setReminderCopied(true);
                    setTimeout(() => setReminderCopied(false), 2500);
                  } catch {
                    setBackupMsg(
                      "Trình duyệt không cho sao chép tự động — anh lọc Quá hạn / Đến hạn trong 7 ngày rồi xuất CSV để gửi TTKT nhé."
                    );
                  }
                }}
                title="Sao chép danh sách quá hạn + đến hạn trong 7 ngày + đã giao nhưng thiếu người/hạn (kèm người phụ trách, hạn, link từng mục) để dán vào nhóm chat TTKT"
                className="text-[11px] font-semibold px-2.5 py-1 rounded-full border border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300"
              >
                {reminderCopied
                  ? "✓ Đã sao chép bản nhắc việc"
                  : `📋 Sao chép bản nhắc việc (${assignCounts.overdue + assignCounts.dueSoon + assignCounts.reminderExtra})`}
              </button>
            )}
            <button
              type="button"
              onClick={async () => {
                const now = new Date();
                const pad = (n: number) => String(n).padStart(2, "0");
                const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
                const text = buildKaizenProgressReport(recs, assignments, today);
                if (!text) return;
                try {
                  await navigator.clipboard.writeText(text);
                  setReportCopied(true);
                  setTimeout(() => setReportCopied(false), 2500);
                } catch {
                  setBackupMsg(
                    "Trình duyệt không cho sao chép tự động — anh xuất CSV phần đã giao để gửi kèm báo cáo nhé."
                  );
                }
              }}
              title="Sao chép báo cáo tiến độ toàn cục (đã giao, đã xong %, theo người phụ trách, quá hạn lâu nhất) để dán vào nhóm quản lý / họp tuần"
              className="text-[11px] font-semibold px-2.5 py-1 rounded-full border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
            >
              {reportCopied ? "✓ Đã sao chép báo cáo tiến độ" : "📊 Sao chép báo cáo tiến độ"}
            </button>
          </div>
          <div
            className="mt-2 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
            title={`Đã xong ${doneCount}/${assignCounts.assigned} phần đã giao`}
          >
            <div
              className="h-full rounded-full bg-emerald-500"
              style={{ width: `${donePct}%` }}
            />
          </div>
          {ownerStats.length > 0 && (
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                👤 Theo người phụ trách:
              </span>
              {ownerStats.map((o) => (
                <button
                  key={o.key}
                  type="button"
                  onClick={() =>
                    setOwnerFilter((cur) => (cur === o.key ? "" : o.key))
                  }
                  title={`Bấm để chỉ xem phần việc của ${o.name}, bấm lại để xem tất cả`}
                  className={`text-[11px] font-semibold px-2.5 py-1 rounded-full border ${
                    ownerFilter === o.key
                      ? "border-amber-400 bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300"
                      : o.overdue > 0
                        ? "border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300"
                        : "border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
                  }`}
                >
                  {o.name}: {o.total} việc · xong {o.done}
                  {o.overdue > 0 ? ` · ⚠ quá hạn ${o.overdue}` : ""}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div className="flex gap-2 flex-wrap mb-5 print:hidden">
        <select
          value={type}
          onChange={(e) => setType(e.target.value)}
          className="border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
          aria-label="Loại đề xuất"
        >
          <option value="all">Tất cả loại ({recs.length})</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {t} ({recs.filter((r) => r.type_vi === t).length})
            </option>
          ))}
        </select>
        <select
          value={brand}
          onChange={(e) => setBrand(e.target.value)}
          className="border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
          aria-label="Nhãn hàng"
        >
          <option value="all">Tất cả nhãn hàng ({recs.length})</option>
          {brands.map((b) => (
            <option key={b} value={b}>
              {b} ({recs.filter((r) => r.brand === b).length})
            </option>
          ))}
        </select>
        <select
          value={model}
          onChange={(e) => setModel(e.target.value)}
          className="border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
          aria-label="Mã hàng"
        >
          <option value="all">Tất cả mã hàng</option>
          {models.map((m) => (
            <option key={m} value={m}>
              {m} ({recs.filter((r) => r.ma_hang_chinh === m).length})
            </option>
          ))}
        </select>
        <select
          value={stage}
          onChange={(e) => setStage(e.target.value)}
          className="border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
          aria-label="Công đoạn chính"
        >
          <option value="all">Tất cả công đoạn chính</option>
          {stages.map((st) => (
            <option key={st} value={st}>
              {st} ({recs.filter((r) => r.stage === st).length})
            </option>
          ))}
        </select>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm công đoạn / mã hàng / mã đề xuất kz-… / STT (không cần dấu)…"
          className="border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400 min-w-56"
          aria-label="Tìm công đoạn, mã hàng, nhãn hàng hoặc STT"
        />
        <select
          value={top}
          onChange={(e) => setTop(e.target.value)}
          className="border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
          aria-label="Số đề xuất ưu tiên nhất hiển thị"
        >
          <option value="all">Tất cả hạng</option>
          <option value="10">Top 10 ưu tiên</option>
          <option value="20">Top 20 ưu tiên</option>
          <option value="50">Top 50 ưu tiên</option>
        </select>
        <select
          value={assignFilter}
          onChange={(e) => setAssignFilter(e.target.value)}
          className="border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
          aria-label="Lọc theo phân công giao việc"
          title="Lọc theo phần phân công đã điền trên trình duyệt này (không nằm trong link chia sẻ)"
        >
          <option value="all">Tất cả phân công</option>
          <option value="unassigned">Chưa phân công ({assignCounts.unassigned})</option>
          <option value="assigned">Đã phân công ({assignCounts.assigned})</option>
          <option value="overdue">⚠ Quá hạn ({assignCounts.overdue})</option>
          <option value="dueSoon">Đến hạn trong 7 ngày ({assignCounts.dueSoon})</option>
          <option value="incomplete">⚠ Đã giao nhưng thiếu người/hạn ({assignCounts.incomplete})</option>
          {["Chưa xử lý", "Đang xử lý", "Đã xong", "Tạm dừng"].map((st) => (
            <option key={st} value={st}>
              {st} ({assignCounts.byStatus[st] ?? 0})
            </option>
          ))}
        </select>
        <select
          value={sortMode}
          onChange={(e) => setSortMode(e.target.value)}
          className="border border-slate-300 dark:border-slate-600 rounded-xl px-3 py-2 text-sm bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-400"
          aria-label="Thứ tự hiển thị đề xuất"
          title="Theo hạn: quá hạn lên đầu, rồi hạn gần nhất trước (Top vẫn cắt theo hạng ưu tiên, chỉ đổi thứ tự hiện)"
        >
          <option value="rank">Xếp theo hạng ưu tiên</option>
          <option value="deadline">Xếp theo hạn (quá hạn trước)</option>
        </select>
        <span className="text-xs text-slate-500 dark:text-slate-400 self-center ml-1">
          {top === "all"
            ? `${filtered.length} đề xuất`
            : `Hiện ${shown.length}/${filtered.length} đề xuất (top ${top})`}
        </span>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(window.location.href);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
          className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          {copied ? "✓ Đã sao chép link" : "🔗 Sao chép link bộ lọc"}
        </button>
        {shown.length > 0 && (
          <button
            type="button"
            onClick={() => window.print()}
            className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
            title="In đúng phần đang hiện thành phiếu giao việc giấy, kèm dòng trống Người phụ trách / Hạn / Trạng thái trên từng đề xuất"
          >
            🖨 In phiếu giao việc ({shown.length} đang hiện)
          </button>
        )}
        {shown.length > 0 && (
          <button
            type="button"
            onClick={toggleShownSelected}
            className="text-xs font-semibold px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-950/70"
            title="Cộng dồn phần đang hiện vào danh sách đã chọn để giao việc, không xóa phần đã chọn ngoài bộ lọc"
          >
            {allShownSelected
              ? `☐ Bỏ chọn ${shown.length} đề xuất đang hiện`
              : `☑ Chọn tất cả ${shown.length} đề xuất đang hiện`}
          </button>
        )}
        {hasActiveFilter && (
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            ✕ Xóa bộ lọc
          </button>
        )}
      </div>
      <div className="mb-5 print:hidden">
        <KaizenExport recs={shown} total={recs.length} assignments={assignments} />
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-2 print:hidden">
        <button
          type="button"
          onClick={exportBackup}
          disabled={Object.keys(filledAssignments).length === 0}
          className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40"
          title="Tải file sao lưu toàn bộ phân công đã điền trên trình duyệt này"
        >
          💾 Sao lưu phân công ({Object.keys(filledAssignments).length})
        </button>
        <label
          className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          title="Khôi phục phân công từ file sao lưu đã tải trước đây (gộp vào phần hiện có, mục trùng mã lấy theo file)"
        >
          📂 Khôi phục từ file sao lưu
          <input
            type="file"
            accept="application/json,.json"
            className="hidden"
            aria-label="Chọn file sao lưu phân công để khôi phục"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importBackup(f);
              e.target.value = "";
            }}
          />
        </label>
        <label
          className="text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          title="Nạp Người phụ trách / Hạn / Trạng thái / Ghi chú từ file CSV giao việc TTKT đã điền trong Excel và gửi lại (gộp theo mã kz-, ô trống giữ nguyên phần đã điền trên web; Excel tiếng Việt lưu CSV ngăn cột bằng dấu chấm phẩy vẫn nạp được)"
        >
          📥 Nạp phân công từ CSV TTKT gửi lại
          <input
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            aria-label="Chọn file CSV giao việc TTKT gửi lại để nạp phân công"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void importCsv(f);
              e.target.value = "";
            }}
          />
        </label>
        <span className="text-[11px] text-slate-500 dark:text-slate-400">
          Phân công chỉ lưu trên trình duyệt này — đổi máy hay xóa dữ liệu duyệt web là mất, nên
          thỉnh thoảng bấm Sao lưu giữ một bản. TTKT điền CSV gửi lại thì bấm Nạp để cập nhật,
          khỏi gõ tay lại từng thẻ.
        </span>
        {backupMsg && (
          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            {backupMsg}
          </span>
        )}
        {undoSnapshot && (
          <button
            type="button"
            onClick={undoBulkAssignments}
            className="text-xs font-semibold px-3 py-2 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-950/70"
            title="Khôi phục phân công về đúng trạng thái trước thao tác ghi đè hàng loạt gần nhất (nạp CSV / khôi phục sao lưu / gán nhanh)"
          >
            ↩ Hoàn tác {undoSnapshot.label}
            {undoSnapshot.at
              ? ` (${new Date(undoSnapshot.at).toLocaleString("vi-VN")})`
              : ""}
          </button>
        )}
      </div>
      {selected.size > 0 && (
        <div className="mb-5 rounded-xl border border-amber-300 print:hidden dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-amber-800 dark:text-amber-300">
              ☑ Đã chọn {selected.size} đề xuất (hạng{" "}
              {selectedRecs
                .slice(0, 20)
                .map((r) => r.rank)
                .join(", ")}
              {selectedRecs.length > 20
                ? ` … và ${selectedRecs.length - 20} hạng nữa`
                : ""}
              )
            </span>
            <button
              type="button"
              onClick={() => setOnlySelected((v) => !v)}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900"
            >
              {onlySelected ? "Xem lại tất cả" : "Chỉ xem phần đã chọn"}
            </button>
            <button
              type="button"
              onClick={() => {
                setSelected(new Set());
                setOnlySelected(false);
              }}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900"
            >
              ✕ Bỏ chọn hết
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-amber-800 dark:text-amber-300">
              Gán nhanh cho cả {selected.size} mục đã chọn:
            </span>
            <input
              value={bulkOwner}
              onChange={(e) => setBulkOwner(e.target.value)}
              placeholder="Người phụ trách"
              list="pfc-kaizen-owners"
              className="border border-amber-300 dark:border-amber-800 rounded-lg px-2 py-1.5 text-xs bg-white dark:bg-slate-900"
              aria-label="Người phụ trách gán nhanh cho phần đã chọn"
            />
            <input
              type="date"
              value={bulkDeadline}
              onChange={(e) => setBulkDeadline(e.target.value)}
              className="border border-amber-300 dark:border-amber-800 rounded-lg px-2 py-1.5 text-xs bg-white dark:bg-slate-900"
              aria-label="Hạn hoàn thành gán nhanh cho phần đã chọn"
            />
            <button
              type="button"
              disabled={!bulkOwner.trim() && !bulkDeadline}
              onClick={() => {
                const next = { ...assignments };
                selectedRecs.forEach((r) => {
                  next[r.id] = {
                    owner: bulkOwner.trim() || assignments[r.id]?.owner || "",
                    deadline: bulkDeadline || assignments[r.id]?.deadline || "",
                    status: assignments[r.id]?.status || "Chưa xử lý",
                    note: assignments[r.id]?.note || "",
                  };
                });
                // Gán nhanh ghi đè người phụ trách/hạn của cả phần đã chọn trong một lần
                // bấm — kèm bản chụp hoàn tác như nạp CSV/khôi phục.
                const changed = applyBulkAssignments(
                  next,
                  `lần gán nhanh cho ${selectedRecs.length} mục đã chọn`
                );
                setBackupMsg(
                  changed === 0
                    ? "Phần đã chọn đã đúng người phụ trách/hạn này rồi — không thay đổi gì."
                    : `Đã gán nhanh: ${changed} mục thay đổi. Gán nhầm thì bấm Hoàn tác.`
                );
              }}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 disabled:opacity-40"
            >
              Áp dụng cho phần đã chọn
            </button>
            <span className="text-[11px] text-amber-700 dark:text-amber-400">
              Phần phân công chỉ lưu trên trình duyệt này, không nằm trong link chia sẻ; xuất CSV/in phiếu sẽ mang theo.
            </span>
            {undoSnapshot && (
              <button
                type="button"
                onClick={undoBulkAssignments}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-slate-900 text-red-700 dark:text-red-300"
                title="Khôi phục phân công về đúng trạng thái trước thao tác ghi đè hàng loạt gần nhất"
              >
                ↩ Hoàn tác {undoSnapshot.label}
              </button>
            )}
          </div>
          <KaizenExport
            recs={selectedRecs}
            label={`Xuất CSV ${selected.size} đề xuất đã chọn (mở bằng Excel)`}
            note="Chỉ xuất đúng các đề xuất đã tích chọn, kèm cột Người phụ trách / Hạn hoàn thành / Trạng thái / Ghi chú - kết quả. Bấm Sao chép link bộ lọc để gửi TTKT: link mở thẳng đúng phần đã chọn, không lẫn cả danh sách."
            suffix="-da-chon"
            assignments={assignments}
          />
        </div>
      )}

      <div className="hidden print:block mb-4">
        <h2 className="text-lg font-bold">Phiếu giao việc kaizen PFC — {shown.length} đề xuất</h2>
        <p className="text-xs text-slate-600" suppressHydrationWarning>
          In ngày {new Date().toLocaleDateString("vi-VN")} · Số liệu là định mức trong file Excel,
          chưa đo tại xưởng · Điền Người phụ trách / Hạn hoàn thành / Trạng thái trên từng mục
        </p>
      </div>
      <div className="space-y-3">
        {shown.map((r) => (
          <article
            key={r.id}
            className={`bg-white dark:bg-slate-900 rounded-xl border p-4 shadow-sm print:shadow-none print:break-inside-avoid print:border-slate-300 ${
              selected.has(r.id)
                ? "border-amber-400 dark:border-amber-600 ring-1 ring-amber-300 dark:ring-amber-800"
                : "border-slate-200 dark:border-slate-700"
            }`}
          >
            <div className="flex items-start justify-between gap-3 mb-2">
              <div className="flex items-center gap-2 flex-wrap">
                <label
                  className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 cursor-pointer select-none print:hidden"
                  title="Tích để chọn đề xuất này giao việc cho TTKT"
                >
                  <input
                    type="checkbox"
                    checked={selected.has(r.id)}
                    onChange={() => toggleSelected(r.id)}
                    className="h-4 w-4 accent-amber-500"
                    aria-label={`Chọn đề xuất hạng ${r.rank} để giao việc`}
                  />
                  Chọn
                </label>
                <span className="text-xs font-bold text-slate-400 dark:text-slate-500 tabular-nums">
                  #{r.rank}
                </span>
                <span
                  className="text-[11px] text-slate-400 dark:text-slate-500 tabular-nums"
                  title="Mã đề xuất bền vững — không đổi khi xếp hạng lại, dùng để đối chiếu link giao việc và file CSV"
                >
                  {r.id}
                </span>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full ${TYPE_TONE[r.type] ?? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"}`}
                >
                  {r.type_vi}
                </span>
                <span className="text-[11px] text-slate-400 dark:text-slate-500">
                  {r.brand} · {r.stage} · {r.ma_hang_chinh} · STT {r.stt}
                </span>
              </div>
              <div
                className="flex items-center gap-2 shrink-0"
                title={r.score_note}
              >
                <div className="w-20 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 to-orange-500"
                    style={{ width: `${Math.min(100, (r.score / maxScore) * 100)}%` }}
                  />
                </div>
                <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400 tabular-nums">
                  {r.score.toFixed(0)}
                </span>
              </div>
            </div>
            <h3 className="font-bold text-slate-900 dark:text-slate-100">{r.cong_doan}</h3>
            <div className="flex flex-wrap gap-1.5 mt-2">
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                🏷️ Nhãn hàng: <b>{r.brand}</b>
              </span>
              <span
                className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                title={r.ma_hang.join(", ")}
              >
                📦 Mã hàng: <b>{r.ma_hang.length}</b>
                {r.ma_hang.length === 1 ? ` (${r.ma_hang[0]})` : ""}
              </span>
              <span
                className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                title={r.colors.join(", ")}
              >
                🎨 Màu sắc: <b>{r.colors.length}</b>
              </span>
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                📝 {r.n_ghi_nhan} lượt ghi nhận
              </span>
            </div>
            <p className="text-sm text-emerald-700 dark:text-emerald-400 mt-2">
              → {r.suggestion}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
              Bằng chứng: {r.evidence}
            </p>
            {r.ref_equipment.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-2">
                {r.ref_equipment.map((e) => (
                  <span
                    key={e}
                    className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                  >
                    🔧 {e}
                  </span>
                ))}
              </div>
            )}
            <details className="mt-2 print:hidden">
              <summary className="text-xs font-semibold text-sky-700 dark:text-sky-400 cursor-pointer hover:underline">
                Chi tiết {r.n_ghi_nhan} lượt ghi nhận theo mã hàng và màu sắc
              </summary>
              <div className="mt-2 overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-left">
                      <th className="px-2 py-1.5 font-semibold">Mã hàng</th>
                      <th className="px-2 py-1.5 font-semibold">Màu sắc</th>
                      <th className="px-2 py-1.5 font-semibold text-right">Thời gian/lần</th>
                      <th className="px-2 py-1.5 font-semibold text-right">Người/lượt</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.breakdown.map((b, i) => (
                      <tr
                        key={i}
                        className="border-t border-slate-100 dark:border-slate-800 text-slate-700 dark:text-slate-300"
                      >
                        <td className="px-2 py-1.5">{b.ma_hang}</td>
                        <td className="px-2 py-1.5 text-slate-500 dark:text-slate-400">
                          {b.colors.length > 0 ? b.colors.join(", ") : "—"}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{b.thoi_gian}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{b.nguoi}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <div className="print:hidden">
              <KaizenAiAnalysis rec={r} settings={aiSettings} />
            </div>
            {!selected.has(r.id) && (assignClass(r).assigned || assignments[r.id]?.note?.trim()) && (
              <p
                className={`print:hidden mt-3 text-[11px] font-semibold rounded-lg px-3 py-2 border ${
                  assignClass(r).overdue
                    ? "bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-700 dark:text-red-300"
                    : "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300"
                }`}
              >
                {assignClass(r).overdue
                  ? "⚠ Quá hạn · "
                  : assignClass(r).incomplete
                    ? "⚠ Thiếu người/hạn · "
                    : "Giao việc: "}
                {assignments[r.id]?.owner || "chưa ghi người phụ trách"}
                {assignments[r.id]?.deadline
                  ? ` · hạn ${assignments[r.id].deadline.split("-").reverse().join("/")}`
                  : assignClass(r).assigned
                    ? " · chưa ghi hạn"
                    : ""}
                {assignments[r.id]?.status ? ` · ${assignments[r.id].status}` : ""}
                {assignments[r.id]?.note?.trim() ? ` · 📝 ${assignments[r.id].note.trim()}` : ""}
              </p>
            )}
            {selected.has(r.id) && (
              <div className="print:hidden mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 px-3 py-2">
                <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300">Giao việc:</span>
                <input
                  value={assignments[r.id]?.owner ?? ""}
                  onChange={(e) => setAssignment(r.id, { owner: e.target.value })}
                  placeholder="Người phụ trách"
                  list="pfc-kaizen-owners"
                  className="border border-amber-300 dark:border-amber-800 rounded-lg px-2 py-1.5 text-xs bg-white dark:bg-slate-900 min-w-36"
                  aria-label={`Người phụ trách đề xuất hạng ${r.rank}`}
                />
                <input
                  type="date"
                  value={assignments[r.id]?.deadline ?? ""}
                  onChange={(e) => setAssignment(r.id, { deadline: e.target.value })}
                  className="border border-amber-300 dark:border-amber-800 rounded-lg px-2 py-1.5 text-xs bg-white dark:bg-slate-900"
                  aria-label={`Hạn hoàn thành đề xuất hạng ${r.rank}`}
                />
                <select
                  value={assignments[r.id]?.status ?? ""}
                  onChange={(e) => setAssignment(r.id, { status: e.target.value })}
                  className="border border-amber-300 dark:border-amber-800 rounded-lg px-2 py-1.5 text-xs bg-white dark:bg-slate-900"
                  aria-label={`Trạng thái đề xuất hạng ${r.rank}`}
                >
                  <option value="">Trạng thái…</option>
                  <option value="Chưa xử lý">Chưa xử lý</option>
                  <option value="Đang xử lý">Đang xử lý</option>
                  <option value="Đã xong">Đã xong</option>
                  <option value="Tạm dừng">Tạm dừng</option>
                </select>
                <input
                  value={assignments[r.id]?.note ?? ""}
                  onChange={(e) => setAssignment(r.id, { note: e.target.value })}
                  placeholder="Ghi chú / kết quả (phản hồi TTKT, lý do tạm dừng…)"
                  className="border border-amber-300 dark:border-amber-800 rounded-lg px-2 py-1.5 text-xs bg-white dark:bg-slate-900 flex-1 min-w-52"
                  aria-label={`Ghi chú kết quả đề xuất hạng ${r.rank}`}
                />
              </div>
            )}
            <p className="hidden print:block text-xs text-slate-700 mt-3">
              Người phụ trách: {assignments[r.id]?.owner || "______________________"}
              &nbsp;&nbsp; Hạn hoàn thành:{" "}
              {assignments[r.id]?.deadline
                ? assignments[r.id].deadline.split("-").reverse().join("/")
                : "____/____/________"}
              &nbsp;&nbsp; Trạng thái: {assignments[r.id]?.status || "______________________"}
              <br />
              Ghi chú / kết quả:{" "}
              {assignments[r.id]?.note?.trim() || "________________________________________"}
            </p>
          </article>
        ))}
        {filtered.length === 0 && (
          <div className="py-10 text-center print:hidden">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Không có đề xuất nào khớp bộ lọc.
            </p>
            <button
              type="button"
              onClick={resetFilters}
              className="mt-3 text-xs font-semibold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              ✕ Xóa bộ lọc, xem tất cả {recs.length} đề xuất
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
