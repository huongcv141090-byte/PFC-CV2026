import { promises as fs } from "fs";
import path from "path";
import type { IndexData, BrandInfo, FileInfo, ImageMeta, StagesData, CongDoan } from "./data";

function dataPath(...parts: string[]) {
  return path.join(process.cwd(), "public", "data", ...parts);
}

let indexCache: IndexData | null = null;
let imagesCache: Record<string, ImageMeta> | null = null;
let stagesCache: StagesData | null = null;

export async function getIndex(): Promise<IndexData> {
  if (!indexCache) {
    indexCache = JSON.parse(await fs.readFile(dataPath("index.json"), "utf-8"));
  }
  return indexCache!;
}

export async function getImages(): Promise<Record<string, ImageMeta>> {
  if (!imagesCache) {
    imagesCache = JSON.parse(
      await fs.readFile(dataPath("images.json"), "utf-8")
    );
  }
  return imagesCache!;
}

export async function getBrand(brandId: string): Promise<BrandInfo | null> {
  const idx = await getIndex();
  return idx.brands.find((b) => b.id === brandId) ?? null;
}

export async function getFile(
  brandId: string,
  fileId: string
): Promise<{ brand: BrandInfo; file: FileInfo } | null> {
  const brand = await getBrand(brandId);
  if (!brand) return null;
  const file = brand.files.find((f) => f.id === fileId);
  if (!file) return null;
  return { brand, file };
}

export async function getStages(): Promise<StagesData> {
  if (!stagesCache) {
    stagesCache = JSON.parse(
      await fs.readFile(dataPath("stages.json"), "utf-8")
    );
  }
  return stagesCache!;
}

export async function getCongDoan(
  brandId: string,
  cdId: string
): Promise<CongDoan | null> {
  const stages = await getStages();
  const b = stages.brands[brandId];
  if (!b) return null;
  for (const st of Object.values(b.stages)) {
    const found = st.cong_doan.find((c) => c.id === cdId);
    if (found) return found;
  }
  return null;
}

export async function getFileNames(): Promise<Record<string, string>> {
  const index = await getIndex();
  const map: Record<string, string> = {};
  for (const b of index.brands) {
    for (const f of b.files) {
      map[`${b.id}/${f.id}`] = f.name;
    }
  }
  return map;
}

export interface SyncInfo {
  // Lan gan nhat co DU LIEU MOI duoc dong bo (chi doi khi co file moi)
  last_sync: string;
  // Lan gan nhat pipeline KIEM TRA Drive thanh cong (lay tu GitHub Actions API).
  // Phan biet "khong co file moi" (healthy) voi "pipeline da chet" (last_checked cu).
  last_checked?: string;
  source: string;
}

// Lan chay thanh cong gan nhat cua workflow drive-refresh (GitHub Actions API, repo public).
// Bang chung pipeline con song va da kiem tra Drive — lay thang tu lich su chay that,
// khong can workflow tu ghi heartbeat dinh ky.
async function fetchLastCheckedFromActions(): Promise<string | null> {
  try {
    const res = await fetch(
      "https://api.github.com/repos/huongcv141090-byte/PFC-CV2026/actions/workflows/drive-refresh.yml/runs?per_page=10",
      {
        headers: {
          Accept: "application/vnd.github+json",
          "User-Agent": "pfc-cv2026-web",
        },
        signal: AbortSignal.timeout(5000),
        next: { revalidate: 1800 },
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const runs: Array<{
      status: string;
      conclusion: string | null;
      updated_at: string;
    }> = data?.workflow_runs ?? [];
    const ok = runs.find(
      (r) => r.status === "completed" && r.conclusion === "success"
    );
    return ok?.updated_at ?? null;
  } catch {
    return null;
  }
}

export async function getSyncInfo(): Promise<SyncInfo | null> {
  let sync: SyncInfo;
  try {
    sync = JSON.parse(await fs.readFile(dataPath("sync.json"), "utf-8"));
  } catch {
    return null;
  }
  const apiChecked = await fetchLastCheckedFromActions();
  if (apiChecked) sync.last_checked = apiChecked;
  return sync;
}

export interface KaizenBreakdownRow {
  file: string;
  ma_hang: string;
  colors: string[];
  thoi_gian: string;
  nguoi: string;
}

export interface KaizenRecommendation {
  id: string;
  rank: number;
  type: string;
  type_vi: string;
  cong_doan: string;
  brand: string;
  stage: string;
  stt: number;
  ma_hang_chinh: string;
  score: number;
  score_note: string;
  suggestion: string;
  evidence: string;
  ref_equipment: string[];
  n_ghi_nhan: number;
  ma_hang: string[];
  colors: string[];
  breakdown: KaizenBreakdownRow[];
}

export interface KaizenData {
  generated_at: string;
  engine: string;
  methodology?: string;
  stats: {
    n_cong_doan: number;
    n_manual: number;
    n_recommendations: number;
    equipment_kb_tokens?: number;
    skipped_insufficient_data?: number;
    skipped_batch_basis?: number;
    basis_suspect?: number;
    stale_old_file?: number;
    superseded_renumbered?: number;
  };
  top_equipment: string[];
  recommendations: KaizenRecommendation[];
}

let kaizenCache: KaizenData | null = null;

export async function getKaizen(): Promise<KaizenData | null> {
  try {
    if (!kaizenCache) {
      kaizenCache = JSON.parse(await fs.readFile(dataPath("kaizen.json"), "utf-8"));
    }
    return kaizenCache!;
  } catch {
    return null;
  }
}
