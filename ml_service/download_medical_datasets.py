"""
ByteMed Automated Gold-Standard Dataset Fetcher (`download_medical_datasets.py`)

Downloads curated, balanced medical-grade dermatology images directly from:
  1. ISIC Archive Open API v2 (PAD-UFES-20 smartphone lesions + HAM10000 dermoscopy)
     -> fixes Neoplasms (Melanoma/BCC/Nevus) and Keratanisation (Seborrheic/Actinic Keratosis)
  2. Google SCIN on Hugging Face (`google/scin`, quality-verified dermatologist labels)
     -> adds diverse real smartphone photos across Eczema, Psoriasis, Fungal, Acne, Urticaria, Viral, Bacterial

Saves clean, patient-grouped images directly into `ml_service/external_datasets/<folder>/`
with strict per-class caps and resumable skip checks.
"""

import argparse
import ast
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor, as_completed
import io
import json
import os
import re
import sys
import urllib.parse
import urllib.request

import pandas as pd
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from model_def import EXTERNAL_DATA_DIR, load_schema_from_metadata, resolve_external_class

ISIC_API = "https://api.isic-archive.com/api/v2/images/search/"
SCIN_BASE = "https://huggingface.co/datasets/google/scin/resolve/main/data"


def sanitize_folder(name: str) -> str:
    clean = re.sub(r"[^a-zA-Z0-9_-]+", "_", name.strip().lower()).strip("_")
    return clean[:48] or "other"


def save_resized_jpeg(raw_bytes: bytes, out_path: str, max_side: int = 768) -> bool:
    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            rgb = img.convert("RGB")
            w, h = rgb.size
            if max(w, h) > max_side:
                scale = max_side / float(max(w, h))
                rgb = rgb.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
            os.makedirs(os.path.dirname(out_path), exist_ok=True)
            rgb.save(out_path, format="JPEG", quality=92)
        return True
    except Exception:
        return False


def download_url_bytes(url: str, timeout: int = 20) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "ByteMed-DatasetBuilder/1.0"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def fetch_isic_collections(out_dir: str, valid_main: set, valid_sub: set, max_per_bucket: int = 350):
    """Downloads balanced clinical (PAD-UFES-20) + dermoscopic (HAM10000) lesions from ISIC Archive v2."""
    print("\n=== Fetching ISIC Archive (PAD-UFES-20 coll=406 + HAM10000 coll=212) ===", flush=True)
    # Collection 406 = PAD-UFES-20 (smartphone skin lesions: BCC, ACK, SEK, MEL, NEV, SCC)
    # Collection 212 = HAM10000 (10,015 dermoscopy lesions)
    collections = [(406, 2200), (212, 3500)]
    target_buckets = {
        "melanoma": max_per_bucket,
        "bcc": max_per_bucket,
        "keratosis": max_per_bucket,
        "nevus": max_per_bucket,
        "scc": max_per_bucket,
    }
    bucket_counts = defaultdict(int)
    jobs = []

    def classify_isic(meta_clinical: dict) -> str:
        text = " ".join(
            str(meta_clinical.get(k) or "")
            for k in ("diagnosis_3", "diagnosis_2", "diagnosis_1")
        ).lower()
        if "melanoma" in text and "non-melanoma" not in text:
            return "melanoma"
        if "basal cell" in text or "bcc" in text:
            return "bcc"
        if "squamous" in text or "scc" in text:
            return "scc"
        if "keratosis" in text or "keratoses" in text or "bowen" in text:
            return "keratosis"
        if "nevus" in text or "nevi" in text or "melanocytic" in text:
            return "nevus"
        return ""

    for coll_id, scan_limit in collections:
        cursor = None
        scanned = 0
        while scanned < scan_limit:
            params = {"collections": str(coll_id), "limit": "100"}
            if cursor:
                params["cursor"] = cursor
            url = f"{ISIC_API}?{urllib.parse.urlencode(params)}"
            try:
                data = json.loads(download_url_bytes(url, timeout=20).decode("utf-8"))
            except Exception as exc:
                print(f"  Warning ISIC page coll={coll_id}: {exc}", flush=True)
                break

            results = data.get("results") or []
            if not results:
                break

            for item in results:
                scanned += 1
                clinical = (item.get("metadata") or {}).get("clinical") or {}
                bucket = classify_isic(clinical)
                if not bucket or bucket_counts[bucket] >= target_buckets[bucket]:
                    continue
                if not resolve_external_class(bucket, valid_main, valid_sub):
                    continue

                files = item.get("files") or {}
                img_url = (files.get("full") or files.get("thumbnail_256") or {}).get("url")
                if not img_url:
                    continue

                isic_id = item.get("isic_id", f"img_{scanned}")
                lesion_id = str(clinical.get("lesion_id") or isic_id).replace("_", "-")
                out_path = os.path.join(out_dir, f"isic_{bucket}", f"isic_{lesion_id}_{isic_id}.jpg")
                bucket_counts[bucket] += 1
                if not os.path.exists(out_path):
                    jobs.append((img_url, out_path, bucket))

            next_url = data.get("next")
            if not next_url or all(bucket_counts[b] >= target_buckets[b] for b in target_buckets):
                break
            parsed = urllib.parse.urlparse(next_url)
            q = urllib.parse.parse_qs(parsed.query)
            cursor = (q.get("cursor") or [None])[0]
            if not cursor:
                break

    saved = 0
    if jobs:
        print(f"  Downloading {len(jobs)} curated ISIC images across {dict(bucket_counts)}...", flush=True)
        with ThreadPoolExecutor(max_workers=8) as pool:
            futs = [pool.submit(lambda u, p: save_resized_jpeg(download_url_bytes(u), p), u, p) for u, p, _ in jobs]
            for fut in as_completed(futs):
                try:
                    if fut.result():
                        saved += 1
                except Exception:
                    pass
    print(f"  ISIC Complete -> newly saved: {saved} | total bucket quotas: {dict(bucket_counts)}", flush=True)


def parse_weighted_label(raw_val) -> tuple:
    if raw_val is None:
        return "", 0.0
    obj = raw_val
    if isinstance(raw_val, str):
        try:
            obj = ast.literal_eval(raw_val)
        except Exception:
            try:
                obj = json.loads(raw_val)
            except Exception:
                return "", 0.0
    if not isinstance(obj, dict) or not obj:
        return "", 0.0
    best_lbl, best_w = max(obj.items(), key=lambda kv: float(kv[1] or 0.0))
    return str(best_lbl), float(best_w or 0.0)


def fetch_scin_shards(out_dir: str, valid_main: set, valid_sub: set, max_shards: int = 4, max_per_sub: int = 350):
    """Downloads Google SCIN parquet shards, keeps sufficient-quality clinician labels, extracts images cleanly."""
    print(f"\n=== Fetching Google SCIN Shards (0..{max_shards - 1}) ===", flush=True)
    sub_counts = defaultdict(int)
    folder_counts = defaultdict(int)
    extracted = 0

    for shard_idx in range(max_shards):
        shard_name = f"train-{shard_idx:05d}-of-00026.parquet"
        url = f"{SCIN_BASE}/{shard_name}"
        print(f"  Streaming SCIN shard {shard_name}...", flush=True)
        try:
            raw_pq = download_url_bytes(url, timeout=90)
            df = pd.read_parquet(io.BytesIO(raw_pq))
        except Exception as exc:
            print(f"  Warning failed shard {shard_name}: {exc}", flush=True)
            continue

        for _, row in df.iterrows():
            grad1 = str(row.get("dermatologist_gradable_for_skin_condition_1") or "")
            if "NOT_SUFFICIENT" in grad1:
                continue

            top_cond, weight = parse_weighted_label(row.get("weighted_skin_condition_label"))
            if not top_cond or weight < 0.34:
                continue

            mapped = resolve_external_class(top_cond, valid_main, valid_sub)
            if not mapped:
                continue

            _, sub_cls = mapped
            if sub_counts[sub_cls] >= max_per_sub:
                continue

            case_id = str(row.get("case_id") or "").replace("_", "-")
            folder_name = f"scin_{sanitize_folder(top_cond)}"

            saved_case = False
            for idx_col, col in enumerate(("image_1_path", "image_2_path"), start=1):
                img_obj = row.get(col)
                if isinstance(img_obj, dict) and img_obj.get("bytes"):
                    out_path = os.path.join(out_dir, folder_name, f"scin_{case_id}_v{idx_col}.jpg")
                    if os.path.exists(out_path) or save_resized_jpeg(img_obj["bytes"], out_path):
                        extracted += 1
                        sub_counts[sub_cls] += 1
                        folder_counts[folder_name] += 1
                        saved_case = True
                        break  # Save 1 crisp primary image per case to avoid overweighting duplicates

            if not saved_case:
                continue

        print(f"  After shard {shard_idx}: {extracted} SCIN images mapped across {len(sub_counts)} diseases", flush=True)
        if len(sub_counts) >= 8 and all(v >= max_per_sub for v in sub_counts.values()):
            break

    print(f"  SCIN Complete -> extracted: {extracted} | breakdown by ByteMed class: {dict(sub_counts)}", flush=True)


def main():
    parser = argparse.ArgumentParser(description="Download curated ISIC + Google SCIN datasets into ml_service/external_datasets")
    parser.add_argument("--output-dir", default=EXTERNAL_DATA_DIR)
    parser.add_argument("--isic-per-class", type=int, default=350)
    parser.add_argument("--scin-shards", type=int, default=4, help="Number of SCIN shards (~490MB stream each; 26 total)")
    parser.add_argument("--scin-per-class", type=int, default=350)
    parser.add_argument("--skip-isic", action="store_true")
    parser.add_argument("--skip-scin", action="store_true")
    args = parser.parse_args()

    main_classes, sub_classes, _ = load_schema_from_metadata()
    valid_main, valid_sub = set(main_classes), set(sub_classes)
    os.makedirs(args.output_dir, exist_ok=True)

    if not args.skip_isic:
        fetch_isic_collections(args.output_dir, valid_main, valid_sub, max_per_bucket=args.isic_per_class)
    if not args.skip_scin:
        fetch_scin_shards(args.output_dir, valid_main, valid_sub, max_shards=args.scin_shards, max_per_sub=args.scin_per_class)

    print(f"\n[Done] External medical datasets stored cleanly under: {args.output_dir}", flush=True)


if __name__ == "__main__":
    main()
