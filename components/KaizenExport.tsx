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
  "Ghi chú / kết quả",
];

function cell(v: string | number): string {
  return `"${String(v).replace(/"/g, '""')}"`;
}

// note = ghi chú/kết quả: phản hồi TTKT, lý do tạm dừng, kết quả đã thử — trước đây
// phân công chỉ có người/hạn/trạng thái nên phần phản hồi này không có chỗ ghi, cả trên
// web lẫn trong CSV gửi TTKT, họp rà soát chỉ thấy trạng thái mà không biết vì sao.
export type KaizenAssignment = { owner: string; deadline: string; status: string; note: string };

// Khóa nhận diện người phụ trách: cùng một người rất dễ bị gõ khác nhau giữa các
// nguồn — trên web gõ "Tuấn", TTKT điền CSV không dấu thành "Tuan", gán nhanh gõ
// "TUẤN" hay thừa khoảng trắng. Nếu gom tải việc theo đúng chuỗi gốc thì một người
// bị tách thành hai ba chip "theo người phụ trách", lọc theo một chip sót phần việc
// ghi ở biến thể kia, báo cáo tiến độ cũng tách đôi. Chuẩn hóa bỏ dấu/hoa-thường/
// khoảng trắng thừa để gom về một người; tên hiển thị ưu tiên biến thể có dấu.
export function kaizenOwnerKey(owner: string): string {
  return owner
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

// Đồng bộ Drive 01/01/2027 đổi mã hàng chính/STT đại diện của 9 đề xuất (cùng công
// đoạn, nhãn hàng, công đoạn chính, loại, hạng và điểm — chỉ khác mã đại diện) nên
// mã kz- của chúng đổi theo. Phân công đã điền dưới mã cũ thành "mồ côi": không gắn
// vào thẻ nào nữa nên biến mất khỏi tiến độ/bản nhắc việc/CSV mà không ai biết, và
// CSV xuất trước 01/01 TTKT gửi lại cũng bị bỏ qua đúng 9 dòng đó. Bảng alias này
// ánh xạ mã cũ → mã mới (đối chiếu từng cặp theo hạng + công đoạn) để chuyển phân
// công sang thẻ mới và nhận lại file cũ. Lần đổi mã sau này không có trong bảng sẽ
// được banner phân công mồ côi trên trang cảnh báo thay vì mất lặng lẽ.
export const KAIZEN_ASSIGNMENT_ID_ALIASES: Record<string, string> = {
  "kz-549bbd06": "kz-8ffee0f4", // hạng 21 Dán đế
  "kz-65cad910": "kz-7073f15e", // hạng 26 Ép đế
  "kz-88e04aa2": "kz-97a6ba11", // hạng 28 Dán gót +quét keo
  "kz-ecf4ad66": "kz-ae098bca", // hạng 35 Vệ sinh mặt giày,bím đế
  "kz-2eca7365": "kz-72954b2d", // hạng 64 Ép 2 chiều
  "kz-615565e0": "kz-075c4876", // hạng 88 Cán cao su + cắt tấm
  "kz-f403b70d": "kz-dd0f630f", // hạng 91 Bỏ chống ẩm + bỏ giày vào bịch
  "kz-ca8b911c": "kz-0e8e818c", // hạng 92 Cột đầu bịch + dán tem lên bịch
  "kz-c94c67e1": "kz-f0ac2db7", // hạng 163 Kiểm ,ghi đơn
};

// Chuyển phân công dưới mã cũ sang mã mới: chỉ điền vào trường còn trống của thẻ
// mới (không ghi đè phần người giao đã điền lại sau khi đổi mã); trường nào hai mã
// ghi khác nhau thì giữ nguyên mã cũ làm phân công mồ côi để người giao tự đối
// chiếu qua banner cảnh báo, không tự ý chọn một bản.
export function migrateKaizenAssignmentAliases(
  assignments: Record<string, KaizenAssignment>,
): { next: Record<string, KaizenAssignment>; migrated: number; conflicts: number } {
  const next = { ...assignments };
  let migrated = 0;
  let conflicts = 0;
  Object.entries(KAIZEN_ASSIGNMENT_ID_ALIASES).forEach(([oldId, newId]) => {
    const old = next[oldId];
    if (!old || !(old.owner.trim() || old.deadline || old.status || old.note.trim())) return;
    const cur: KaizenAssignment = next[newId] ?? { owner: "", deadline: "", status: "", note: "" };
    const fields = ["owner", "deadline", "status", "note"] as const;
    if (fields.some((f) => old[f].trim() && cur[f].trim() && old[f].trim() !== cur[f].trim())) {
      conflicts += 1;
      return;
    }
    next[newId] = {
      owner: cur.owner.trim() ? cur.owner : old.owner,
      deadline: cur.deadline || old.deadline,
      status: cur.status || old.status,
      note: cur.note.trim() ? cur.note : old.note,
    };
    delete next[oldId];
    migrated += 1;
  });
  return { next, migrated, conflicts };
}

export function preferredKaizenOwnerName(current: string, candidate: string): string {
  const clean = candidate.trim().replace(/\s+/g, " ");
  if (!current) return clean;
  if (!clean) return current;
  // Ưu tiên biến thể có dấu tiếng Việt (đọc đúng tên trong họp/báo cáo) hơn bản
  // không dấu; cùng mức thì giữ tên đang hiển thị để không nhảy qua lại.
  const diacritics = (v: string) => (v.match(/[^\x00-\x7F]/g) ?? []).length;
  return diacritics(clean) > diacritics(current) ? clean : current;
}

// Chiều ngược của vòng giao việc: TTKT nhận CSV, điền Người phụ trách / Hạn / Trạng thái
// trong Excel rồi gửi file lại — trước đây muốn cập nhật lên web phải gõ tay lại từng thẻ.
// Hàm này đọc đúng file CSV đã xuất từ trang này (khóa theo mã kz- bền vững) và trả về
// phần cập nhật để gộp vào phân công hiện có. Ô trống trong CSV nghĩa là "không đổi"
// (không xóa phần đã điền trên web); hạn chấp nhận cả YYYY-MM-DD lẫn DD/MM/YYYY vì
// Excel ở máy TTKT có thể tự đổi định dạng ngày khi lưu lại.
export function parseKaizenCsvAssignments(
  text: string,
  validIds: Set<string>,
): {
  updates: Record<string, Partial<KaizenAssignment>>;
  skipped: number;
  // Ô có điền nhưng không đọc được (hạn sai ngày kiểu 31/02/2027, trạng thái gõ lạ):
  // trước đây các trường này bị bỏ qua lặng lẽ, trang vẫn báo nạp thành công nên
  // người giao tưởng hạn/trạng thái đã lên web. Trả về để giao diện báo rõ.
  invalidDeadlines: string[];
  invalidStatuses: string[];
  // Cùng một mã kz- xuất hiện nhiều dòng với giá trị khác nhau (TTKT sao chép dòng
  // rồi sửa một bản): dòng sau thắng từng trường, nhưng phải báo rõ để người giao
  // kiểm tra bản nào đúng thay vì âm thầm lấy dòng sau.
  duplicateConflicts: string[];
} | null {
  const norm = (v: string) =>
    v
      .replace(/^\uFEFF/, "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/đ/g, "d")
      .replace(/Đ/g, "D")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  const src = text.replace(/^\uFEFF/, "");
  // Excel theo vùng tiếng Việt dùng dấu chấm phẩy làm dấu phân cách cột (dấu phẩy là
  // dấu thập phân), nên TTKT mở CSV, điền rồi Lưu thành CSV là file quay về ngăn cột
  // bằng ";" thay vì "," — bộ đọc chỉ nhận dấu phẩy sẽ báo "không đúng định dạng" dù
  // file hoàn toàn đúng. Tự nhận dấu phân cách từ dòng tiêu đề: đếm , ; và tab NẰM
  // NGOÀI ngoặc kép (tiêu đề cột mã đề xuất có dấu phẩy trong ngoặc kép, không tính).
  const detectDelimiter = (): string => {
    const counts: Record<string, number> = { ",": 0, ";": 0, "\t": 0 };
    let quoted = false;
    for (let i = 0; i < src.length; i += 1) {
      const ch = src[i];
      if (ch === '"') {
        if (quoted && src[i + 1] === '"') i += 1;
        else quoted = !quoted;
      } else if (!quoted && (ch === "\n" || ch === "\r")) break;
      else if (!quoted && ch in counts) counts[ch] += 1;
    }
    return counts[";"] > counts[","] && counts[";"] >= counts["\t"]
      ? ";"
      : counts["\t"] > counts[","]
        ? "\t"
        : ",";
  };
  const delimiter = detectDelimiter();
  // Tách CSV đúng chuẩn: ô bọc ngoặc kép chứa dấu phân cách/xuống dòng, "" là một ngoặc kép.
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i += 1;
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  if (rows.length < 2) return null;

  const headers = rows[0].map(norm);
  const col = (prefix: string) => headers.findIndex((h) => h.startsWith(prefix));
  const idCol = col("ma de xuat");
  const ownerCol = col("nguoi phu trach");
  const deadlineCol = col("han hoan thanh");
  const statusCol = col("trang thai");
  const noteCol = col("ghi chu");
  if (idCol < 0 || (ownerCol < 0 && deadlineCol < 0 && statusCol < 0 && noteCol < 0)) return null;

  const parseDeadline = (v: string): string => {
    const s = v.trim();
    let y = 0;
    let m = 0;
    let d = 0;
    // Excel có thể xuất thêm giờ (20/01/2027 0:00) hoặc năm 2 số (20/01/27)
    // tùy định dạng ô ở máy TTKT — nhận cả hai, năm 2 số hiểu là 20xx.
    const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/);
    const vn = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4}|\d{2})(?: \d{1,2}:\d{2}(?::\d{2})?)?$/);
    if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    else if (vn)
      [d, m, y] = [
        Number(vn[1]),
        Number(vn[2]),
        vn[3].length === 2 ? 2000 + Number(vn[3]) : Number(vn[3]),
      ];
    else return "";
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d)
      return "";
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${y}-${pad(m)}-${pad(d)}`;
  };
  const STATUS_MAP: Record<string, string> = {
    "chua xu ly": "Chưa xử lý",
    "chua lam": "Chưa xử lý",
    "dang xu ly": "Đang xử lý",
    "dang lam": "Đang xử lý",
    "dang thuc hien": "Đang xử lý",
    "da xong": "Đã xong",
    xong: "Đã xong",
    "hoan thanh": "Đã xong",
    "da hoan thanh": "Đã xong",
    "hoan tat": "Đã xong",
    "tam dung": "Tạm dừng",
  };

  const updates: Record<string, Partial<KaizenAssignment>> = {};
  const invalidDeadlines: string[] = [];
  const invalidStatuses: string[] = [];
  const duplicateConflicts: string[] = [];
  const FIELD_LABEL: Record<keyof KaizenAssignment, string> = {
    owner: "Người phụ trách",
    deadline: "Hạn",
    status: "Trạng thái",
    note: "Ghi chú",
  };
  let skipped = 0;
  rows.slice(1).forEach((cells) => {
    const id = (cells[idCol] ?? "").trim();
    if (!validIds.has(id)) {
      skipped += 1;
      return;
    }
    const patch: Partial<KaizenAssignment> = {};
    const owner = ownerCol >= 0 ? (cells[ownerCol] ?? "").trim().replace(/\s+/g, " ") : "";
    if (owner) patch.owner = owner;
    const deadlineRaw = deadlineCol >= 0 ? (cells[deadlineCol] ?? "").trim() : "";
    const deadline = deadlineRaw ? parseDeadline(deadlineRaw) : "";
    if (deadline) patch.deadline = deadline;
    else if (deadlineRaw) invalidDeadlines.push(`${id}: "${deadlineRaw}"`);
    const statusRaw = statusCol >= 0 ? (cells[statusCol] ?? "").trim() : "";
    const status = statusRaw ? (STATUS_MAP[norm(statusRaw)] ?? "") : "";
    if (status) patch.status = status;
    else if (statusRaw) invalidStatuses.push(`${id}: "${statusRaw}"`);
    const note = noteCol >= 0 ? (cells[noteCol] ?? "").trim() : "";
    if (note) patch.note = note;
    if (Object.keys(patch).length === 0) {
      skipped += 1;
      return;
    }
    // Mã trùng trong cùng file: dòng sau ghi đè từng trường, trường trống không xóa
    // dòng trước — nhưng trường nào hai dòng ghi khác nhau thì ghi lại xung đột để
    // giao diện báo rõ (dòng sau đang thắng), tránh giao nhầm người/hạn lặng lẽ.
    const prev = updates[id];
    if (prev) {
      (Object.keys(patch) as (keyof KaizenAssignment)[]).forEach((k) => {
        if (prev[k] && patch[k] && prev[k] !== patch[k])
          duplicateConflicts.push(
            `${id}: ${FIELD_LABEL[k]} "${prev[k]}" ≠ "${patch[k]}" (đang lấy dòng sau)`
          );
      });
    }
    updates[id] = { ...prev, ...patch };
  });
  return { updates, skipped, invalidDeadlines, invalidStatuses, duplicateConflicts };
}

// Bản nhắc việc để dán vào nhóm chat TTKT (Bitrix/Zalo): thanh tiến độ trên web cho
// thấy mục quá hạn/đến hạn, nhưng muốn nhắc người phụ trách vẫn phải gõ tay từng mục
// kèm hạn và link. Hàm này gom các nhóm cần nhắc — quá hạn trước, rồi đến hạn
// trong 7 ngày, cuối cùng là đã giao nhưng thiếu người phụ trách/thiếu hạn (mục thiếu
// hạn không bao giờ thành quá hạn nên trước đây lọt khỏi mọi bản nhắc; mục đã nằm ở
// hai nhóm đầu không lặp lại) — xếp theo hạn gần nhất, mỗi dòng kèm người phụ trách, hạng, công đoạn,
// mã hàng/STT, trạng thái, mã kz- và link mở đúng thẻ. Mục đã xong không nhắc.
// today dạng YYYY-MM-DD (giờ máy người xem) để so sánh chuỗi trực tiếp.
export function buildKaizenReminder(
  recs: KaizenRecommendation[],
  assignments: Record<string, KaizenAssignment>,
  today: string,
): string {
  const [ty, tm, td] = today.split("-").map(Number);
  const in7 = new Date(Date.UTC(ty, tm - 1, td + 7));
  const pad = (n: number) => String(n).padStart(2, "0");
  const in7Str = `${in7.getUTCFullYear()}-${pad(in7.getUTCMonth() + 1)}-${pad(in7.getUTCDate())}`;
  const fmt = (iso: string) => iso.split("-").reverse().join("/");
  const line = (r: KaizenRecommendation) => {
    const a = assignments[r.id];
    const owner = a.owner.trim() || "chưa ghi người phụ trách";
    const status = a.status ? ` · ${a.status}` : "";
    return `- Hạn ${fmt(a.deadline)} · ${owner} · hạng ${r.rank}: ${r.cong_doan} (${r.brand} · ${r.ma_hang_chinh} · STT ${r.stt})${status} · ${r.id}\n  https://pfc-cv2026.vercel.app/kaizen?chon=${r.id}&chi=da-chon`;
  };
  const due = recs
    .filter((r) => {
      const a = assignments[r.id];
      return a && a.deadline && a.status !== "Đã xong" && a.deadline <= in7Str;
    })
    .sort(
      (a, b) =>
        assignments[a.id].deadline.localeCompare(assignments[b.id].deadline) ||
        a.rank - b.rank,
    );
  const overdue = due.filter((r) => assignments[r.id].deadline < today);
  const dueSoon = due.filter((r) => assignments[r.id].deadline >= today);
  const dueIds = new Set(due.map((r) => r.id));
  const incomplete = recs
    .filter((r) => {
      const a = assignments[r.id];
      const assigned = Boolean(a && (a.owner.trim() || a.deadline || a.status));
      return (
        assigned &&
        a!.status !== "Đã xong" &&
        (!a!.owner.trim() || !a!.deadline) &&
        !dueIds.has(r.id)
      );
    })
    .sort((a, b) => a.rank - b.rank);
  if (due.length === 0 && incomplete.length === 0) return "";
  const incompleteLine = (r: KaizenRecommendation) => {
    const a = assignments[r.id];
    const missing = [
      a.owner.trim() ? "" : "thiếu người phụ trách",
      a.deadline ? "" : "thiếu hạn",
    ]
      .filter(Boolean)
      .join(" + ");
    const owner = a.owner.trim() || "chưa ghi người phụ trách";
    const deadline = a.deadline ? `Hạn ${fmt(a.deadline)}` : "chưa ghi hạn";
    const status = a.status ? ` · ${a.status}` : "";
    return `- ⚠ ${missing} · ${deadline} · ${owner} · hạng ${r.rank}: ${r.cong_doan} (${r.brand} · ${r.ma_hang_chinh} · STT ${r.stt})${status} · ${r.id}\n  https://pfc-cv2026.vercel.app/kaizen?chon=${r.id}&chi=da-chon`;
  };
  const parts = [`Nhắc việc kaizen PFC (ngày ${fmt(today)}):`];
  if (overdue.length > 0)
    parts.push(`⚠ Quá hạn (${overdue.length}):`, ...overdue.map(line));
  if (dueSoon.length > 0)
    parts.push(`Đến hạn trong 7 ngày (${dueSoon.length}):`, ...dueSoon.map(line));
  if (incomplete.length > 0)
    parts.push(
      `⚠ Đã giao nhưng thiếu người/hạn (${incomplete.length}) — bổ sung giúp em, mục thiếu hạn sẽ không bao giờ báo quá hạn:`,
      ...incomplete.map(incompleteLine),
    );
  parts.push("Anh/chị phụ trách cập nhật trạng thái + ghi chú kết quả giúp em nhé.");
  return parts.join("\n");
}

// Báo cáo tiến độ để dán vào nhóm quản lý / họp tuần: bản nhắc việc chỉ gồm mục
// quá hạn + đến hạn (để nhắc người phụ trách), còn báo cáo lên cấp trên cần bức tranh
// toàn cục — đã giao bao nhiêu, xong bao nhiêu %, ai đang ôm việc và trễ nhất ở đâu.
// Trước đây muốn báo cáo phải đọc thanh tiến độ rồi gõ tay lại từng số, dễ chép sai.
// Số liệu tính ĐÚNG theo cùng định nghĩa với thanh tiến độ trên web (đã giao = có
// người phụ trách/hạn/trạng thái; quá hạn/đến hạn loại mục đã xong) để bản dán ra
// không lệch với số anh nhìn thấy trên trang. today dạng YYYY-MM-DD.
export function buildKaizenProgressReport(
  recs: KaizenRecommendation[],
  assignments: Record<string, KaizenAssignment>,
  today: string,
): string {
  const [ty, tm, td] = today.split("-").map(Number);
  const in7 = new Date(Date.UTC(ty, tm - 1, td + 7));
  const pad = (n: number) => String(n).padStart(2, "0");
  const in7Str = `${in7.getUTCFullYear()}-${pad(in7.getUTCMonth() + 1)}-${pad(in7.getUTCDate())}`;
  const fmt = (iso: string) => iso.split("-").reverse().join("/");
  let assigned = 0;
  let overdue = 0;
  let dueSoon = 0;
  let incomplete = 0;
  const byStatus: Record<string, number> = {};
  const byOwner = new Map<
    string,
    { name: string; total: number; done: number; overdue: number }
  >();
  const overdueRecs: KaizenRecommendation[] = [];
  recs.forEach((r) => {
    const a = assignments[r.id];
    const isAssigned = Boolean(a && (a.owner.trim() || a.deadline || a.status));
    if (!isAssigned || !a) return;
    assigned += 1;
    if (a.status !== "Đã xong" && (!a.owner.trim() || !a.deadline)) incomplete += 1;
    if (a.status) byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
    const isOverdue = a.status !== "Đã xong" && Boolean(a.deadline) && a.deadline < today;
    if (isOverdue) {
      overdue += 1;
      overdueRecs.push(r);
    } else if (
      a.status !== "Đã xong" &&
      a.deadline &&
      a.deadline >= today &&
      a.deadline <= in7Str
    )
      dueSoon += 1;
    const owner = a.owner.trim();
    const key = owner ? kaizenOwnerKey(owner) : "__no_owner__";
    const entry =
      byOwner.get(key) ??
      { name: owner || "Chưa ghi người phụ trách", total: 0, done: 0, overdue: 0 };
    if (owner) entry.name = preferredKaizenOwnerName(entry.name, owner);
    entry.total += 1;
    if (a.status === "Đã xong") entry.done += 1;
    if (isOverdue) entry.overdue += 1;
    byOwner.set(key, entry);
  });
  if (assigned === 0) return "";
  const done = byStatus["Đã xong"] ?? 0;
  const donePct = Math.round((done / assigned) * 100);
  const parts = [
    `Báo cáo tiến độ kaizen PFC (ngày ${fmt(today)}):`,
    `- Đã giao: ${assigned}/${recs.length} đề xuất · Đã xong: ${done} (${donePct}% phần đã giao)`,
    `- Đang xử lý: ${byStatus["Đang xử lý"] ?? 0} · Chưa xử lý: ${byStatus["Chưa xử lý"] ?? 0} · Tạm dừng: ${byStatus["Tạm dừng"] ?? 0}`,
    `- ⚠ Quá hạn: ${overdue} · Đến hạn trong 7 ngày: ${dueSoon}${incomplete > 0 ? ` · ⚠ Thiếu người/hạn: ${incomplete}` : ""} · Chưa phân công: ${recs.length - assigned}`,
    "Theo người phụ trách:",
    ...Array.from(byOwner.values())
      .sort(
        (a, b) =>
          b.overdue - a.overdue || b.total - a.total || a.name.localeCompare(b.name, "vi"),
      )
      .map(
        (o) =>
          `- ${o.name}: ${o.total} việc · xong ${o.done}${o.overdue > 0 ? ` · ⚠ quá hạn ${o.overdue}` : ""}`,
      ),
  ];
  if (overdueRecs.length > 0) {
    const top = [...overdueRecs]
      .sort(
        (a, b) =>
          assignments[a.id].deadline.localeCompare(assignments[b.id].deadline) ||
          a.rank - b.rank,
      )
      .slice(0, 5);
    parts.push(
      `Quá hạn lâu nhất (${top.length}/${overdueRecs.length}):`,
      ...top.map((r) => {
        const a = assignments[r.id];
        const owner = a.owner.trim() || "chưa ghi người phụ trách";
        return `- Hạn ${fmt(a.deadline)} · ${owner} · hạng ${r.rank}: ${r.cong_doan} (${r.brand} · ${r.ma_hang_chinh} · STT ${r.stt}) · ${r.id}\n  https://pfc-cv2026.vercel.app/kaizen?chon=${r.id}&chi=da-chon`;
      }),
    );
  }
  return parts.join("\n");
}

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
        assignments[r.id]?.note ?? "",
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
          "Xuất đúng phần đang lọc/tìm ở trên. Kèm cột Người phụ trách / Hạn hoàn thành / Trạng thái / Ghi chú - kết quả để giao việc và nhận phản hồi TTKT ngay trong file."}
      </p>
    </div>
  );
}
