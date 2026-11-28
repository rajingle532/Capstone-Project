"""
ByteMed Startup Dataset Normalizer (`prepare_external_datasets.py`)

Converts downloaded public dermatology datasets (HAM10000 / ISIC, Fitzpatrick17k,
Google SCIN CSV/folders, or any labeled CSV + image directory) into clean,
auto-mapped class folders under `ml_service/external_datasets/` so
`finetune_cbm.py` ingests them automatically without duplicate bloat.

Usage examples:
  python prepare_external_datasets.py --preset ham10000 --csv path/HAM10000_metadata.csv --images-dir path/HAM10000_images --max-per-class 600
  python prepare_external_datasets.py --preset fitzpatrick17k --csv path/fitzpatrick17k.csv --images-dir path/fitz_imgs --max-per-class 500
  python prepare_external_datasets.py --preset csv --csv path/scin_labels.csv --images-dir path/scin_imgs --image-col image_path --label-col condition
"""

import argparse
import os
import shutil
import sys
from collections import defaultdict
import pandas as pd

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from model_def import EXTERNAL_DATA_DIR, load_schema_from_metadata, resolve_external_class

HAM10000_DX_MAP = {
    "mel": "melanoma",
    "bcc": "bcc",
    "akiec": "keratosis",
    "bkl": "keratosis",
    "df": "neoplasm",
    "nv": "nevus",
    "vasc": "neoplasm",
}


def find_image_file(images_dir: str, rel_or_stem: str) -> str:
    direct = os.path.join(images_dir, str(rel_or_stem))
    if os.path.isfile(direct):
        return direct
    stem = os.path.splitext(str(rel_or_stem))[0]
    for ext in (".jpg", ".jpeg", ".png", ".webp"):
        cand = os.path.join(images_dir, f"{stem}{ext}")
        if os.path.isfile(cand):
            return cand
    return ""


def normalize_from_folders(args):
    main_classes, sub_classes, _ = load_schema_from_metadata()
    valid_main, valid_sub = set(main_classes), set(sub_classes)
    per_folder_counts = defaultdict(int)
    copied = 0
    skipped_unmapped = 0

    for entry in sorted(os.listdir(args.images_dir)):
        src_dir = os.path.join(args.images_dir, entry)
        if not os.path.isdir(src_dir):
            continue
        mapped = resolve_external_class(entry, valid_main, valid_sub)
        if not mapped:
            print(f"  Warning: unmapped folder '{entry}' skipped", flush=True)
            skipped_unmapped += 1
            continue
        _, sub_cls = mapped
        safe_folder = "".join(c if c.isalnum() or c in ("-", "_") else "_" for c in entry.lower()).strip("_")
        target_dir = os.path.join(args.output_dir, f"{args.prefix}_{safe_folder[:42]}")
        os.makedirs(target_dir, exist_ok=True)
        files = sorted(f for f in os.listdir(src_dir) if f.lower().endswith((".jpg", ".jpeg", ".png", ".webp")))
        for fname in files:
            if args.max_per_class > 0 and per_folder_counts[entry] >= args.max_per_class:
                break
            src_file = os.path.join(src_dir, fname)
            dst_file = os.path.join(target_dir, f"{args.prefix}_{fname}")
            if not os.path.exists(dst_file):
                shutil.copy2(src_file, dst_file)
            per_folder_counts[entry] += 1
            copied += 1

    print(f"[ByteMed Dataset Prep - folders] Imported {copied} images from {len(per_folder_counts)} folders into {args.output_dir} (unmapped folders={skipped_unmapped})")


def normalize_from_csv(args):
    if args.preset == "folders":
        return normalize_from_folders(args)

    main_classes, sub_classes, _ = load_schema_from_metadata()
    valid_main, valid_sub = set(main_classes), set(sub_classes)

    df = pd.read_csv(args.csv)
    if args.preset == "ham10000":
        image_col = "image_id"
        label_col = "dx"
    elif args.preset == "ddi":
        image_col = args.image_col or "DDI_file"
        label_col = args.label_col or "disease"
    elif args.preset == "fitzpatrick17k":
        image_col = args.image_col or "md5hash"
        label_col = args.label_col or "label"
    else:
        if not args.image_col or not args.label_col:
            raise ValueError("Custom CSV preset requires --image-col and --label-col")
        image_col = args.image_col
        label_col = args.label_col

    if image_col not in df.columns or label_col not in df.columns:
        raise KeyError(f"Columns {image_col!r} / {label_col!r} not found in {args.csv}. Found: {list(df.columns)}")

    per_sub_counts = defaultdict(int)
    copied = 0
    skipped_unmapped = 0
    skipped_missing = 0
    skipped_cap = 0

    for _, row in df.iterrows():
        raw_label = str(row[label_col] or "").strip()
        if args.preset == "ham10000":
            raw_label = HAM10000_DX_MAP.get(raw_label.lower(), raw_label)

        mapped = resolve_external_class(raw_label, valid_main, valid_sub)
        if not mapped and args.preset == "ddi" and str(row.get("malignant", "")).lower() == "true":
            mapped = ("Neoplasms and tumors", "Neoplasms and tumors")
            raw_label = f"malignant_{raw_label}"
        if not mapped:
            skipped_unmapped += 1
            continue

        _, sub_cls = mapped
        if args.max_per_class > 0 and per_sub_counts[sub_cls] >= args.max_per_class:
            skipped_cap += 1
            continue

        src_path = find_image_file(args.images_dir, str(row[image_col]))
        if not src_path:
            skipped_missing += 1
            continue

        safe_folder = "".join(c if c.isalnum() or c in ("-", "_", " ") else "_" for c in raw_label.lower()).strip().replace(" ", "_")
        target_dir = os.path.join(args.output_dir, f"{args.preset}_{safe_folder[:42]}" if safe_folder else "other")
        os.makedirs(target_dir, exist_ok=True)
        dst_path = os.path.join(target_dir, f"{args.preset}_{os.path.basename(src_path)}")
        if not os.path.exists(dst_path):
            shutil.copy2(src_path, dst_path)
        per_sub_counts[sub_cls] += 1
        copied += 1

    print(f"[ByteMed Dataset Prep] Imported {copied} images into {args.output_dir}")
    print(f"  Skipped unmapped={skipped_unmapped}, missing_file={skipped_missing}, capped={skipped_cap}")
    for sub_cls, cnt in sorted(per_sub_counts.items(), key=lambda x: -x[1]):
        print(f"  - {sub_cls}: {cnt}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Prepare SCIN / DDI / DermNet / HAM10000 / Fitzpatrick17k datasets for ByteMed")
    parser.add_argument("--preset", choices=["ham10000", "fitzpatrick17k", "ddi", "folders", "csv"], required=True)
    parser.add_argument("--csv", default="")
    parser.add_argument("--images-dir", required=True)
    parser.add_argument("--image-col", default="")
    parser.add_argument("--label-col", default="")
    parser.add_argument("--prefix", default="dermnet")
    parser.add_argument("--output-dir", default=EXTERNAL_DATA_DIR)
    parser.add_argument("--max-per-class", type=int, default=600, help="Caps dominant classes to prevent imbalance")
    normalize_from_csv(parser.parse_args())
