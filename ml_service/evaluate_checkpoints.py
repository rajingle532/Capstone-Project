import argparse
import json
import os
import sys
import numpy as np
import pandas as pd
import torch
from torch.utils.data import Dataset, DataLoader
from sklearn.metrics import accuracy_score, f1_score, recall_score, roc_auc_score

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from model_def import (
    DEFAULT_CBM_TYPE2_CKPT,
    TEST_CSV_PATH,
    ZipImageStore,
    get_val_transform,
    load_cbm_bundle,
)


class ZipEvalDataset(Dataset):
    def __init__(self, df: pd.DataFrame, image_store: ZipImageStore, main_to_idx: dict, transform):
        self.df = df.reset_index(drop=True)
        self.store = image_store
        self.main_to_idx = main_to_idx
        self.transform = transform

    def __len__(self):
        return len(self.df)

    def __getitem__(self, idx):
        row = self.df.iloc[idx]
        img = self.store.load_rgb(row["Image_name"])
        x = self.transform(img)
        y = self.main_to_idx[row["Main_class"]]
        return x, y, str(row.get("Fitzpatrick", "Unknown")), str(row.get("Monk_skin_tone", "Unknown"))


def evaluate_checkpoint(ckpt_path: str, max_samples: int = 0, batch_size: int = 16):
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Loading checkpoint: {ckpt_path} on {device}")
    bundle = load_cbm_bundle(ckpt_path, device)
    concept_model = bundle["concept_model"]
    label_model = bundle["label_model"]
    sublabel_model = bundle["sublabel_model"]
    main_classes = bundle["main_classes"]
    sub_classes = bundle["sub_classes"]
    temperature = bundle["temperature"]

    main_to_idx = {c: i for i, c in enumerate(main_classes)}
    sub_to_idx = {c: i for i, c in enumerate(sub_classes)}
    df = pd.read_csv(TEST_CSV_PATH)
    df = df[df["Main_class"].isin(main_to_idx)].reset_index(drop=True)
    if max_samples > 0:
        df = df.iloc[:max_samples].reset_index(drop=True)

    store = ZipImageStore()
    ds = ZipEvalDataset(df, store, main_to_idx, get_val_transform())
    loader = DataLoader(ds, batch_size=batch_size, shuffle=False, num_workers=0)

    all_probs, all_preds, all_targets = [], [], []
    all_sub_preds, all_sub_targets = [], []
    all_fst, all_mst = [], []

    use_amp = device.type == "cuda"
    with torch.no_grad():
        for step, (imgs, targets, fsts, msts) in enumerate(loader):
            imgs = imgs.to(device)
            with torch.amp.autocast("cuda", enabled=use_amp):
                _, concept_logits = concept_model(imgs)
                if label_model.fc.in_features == len(main_classes) or label_model.fc.in_features != concept_logits.shape[1]:
                    raise ValueError("Use CBM_MC or CBM_SC_MC_type2 checkpoint for 96->8 direct concept evaluation")
                logits = label_model(concept_logits) / max(temperature, 1e-3)
                probs = torch.softmax(logits, dim=1)
                if sublabel_model is not None:
                    sub_logits = sublabel_model(concept_logits) / max(temperature, 1e-3)
                    all_sub_preds.extend(torch.argmax(sub_logits, dim=1).cpu().tolist())

            all_probs.append(probs.cpu().numpy())
            all_preds.extend(torch.argmax(probs, dim=1).cpu().tolist())
            all_targets.extend(targets.tolist())
            all_fst.extend(list(fsts))
            all_mst.extend(list(msts))
            if (step + 1) % 10 == 0 or (step + 1) == len(loader):
                print(f"  Evaluated {min((step + 1) * batch_size, len(ds))}/{len(ds)} images...")

    if sublabel_model is not None and "Sub_class" in df.columns:
        all_sub_targets = [sub_to_idx.get(str(s), -1) for s in df["Sub_class"].tolist()]

    probs_np = np.concatenate(all_probs, axis=0)
    targets_np = np.array(all_targets)
    preds_np = np.array(all_preds)

    acc = accuracy_score(targets_np, preds_np)
    macro_f1 = f1_score(targets_np, preds_np, average="macro", zero_division=0)
    weighted_f1 = f1_score(targets_np, preds_np, average="weighted", zero_division=0)

    per_class_recall = {}
    recalls = recall_score(targets_np, preds_np, labels=list(range(len(main_classes))), average=None, zero_division=0)
    for cls_name, rec in zip(main_classes, recalls):
        per_class_recall[cls_name] = round(float(rec), 4)

    try:
        one_hot = np.eye(len(main_classes))[targets_np]
        macro_auc = float(roc_auc_score(one_hot, probs_np, multi_class="ovr", average="macro"))
    except Exception:
        macro_auc = None

    # Subgroup fairness across Fitzpatrick & Monk Skin Tone
    fst_metrics = {}
    for fst in sorted(set(all_fst)):
        mask = np.array([f == fst for f in all_fst])
        if mask.sum() >= 5:
            fst_metrics[fst] = {
                "count": int(mask.sum()),
                "accuracy": round(float(accuracy_score(targets_np[mask], preds_np[mask])), 4),
            }

    mst_metrics = {}
    for mst in sorted(set(all_mst)):
        mask = np.array([m == mst for m in all_mst])
        if mask.sum() >= 5:
            mst_metrics[mst] = {
                "count": int(mask.sum()),
                "accuracy": round(float(accuracy_score(targets_np[mask], preds_np[mask])), 4),
            }

    sub_acc = None
    sub_wf1 = None
    if sublabel_model is not None and len(all_sub_preds) == len(all_sub_targets) and len(all_sub_targets) > 0:
        valid_pairs = [(t, p) for t, p in zip(all_sub_targets, all_sub_preds) if t >= 0]
        if valid_pairs:
            vt, vp = zip(*valid_pairs)
            sub_acc = round(float(accuracy_score(vt, vp)), 4)
            sub_wf1 = round(float(f1_score(vt, vp, average="weighted", zero_division=0)), 4)

    report = {
        "checkpoint": os.path.basename(ckpt_path),
        "samplesEvaluated": len(targets_np),
        "hasSubClassHead": sublabel_model is not None,
        "temperature": temperature,
        "overallAccuracy": round(float(acc), 4),
        "macroF1": round(float(macro_f1), 4),
        "weightedF1": round(float(weighted_f1), 4),
        "macroAUROC": round(macro_auc, 4) if macro_auc is not None else None,
        "subClassAccuracy": sub_acc,
        "subClassWeightedF1": sub_wf1,
        "perClassRecall": per_class_recall,
        "fitzpatrickFairness": fst_metrics,
        "monkSkinToneFairness": mst_metrics,
    }

    out_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "benchmark_report.json")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2)

    print(json.dumps(report, indent=2))
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Evaluate ByteMed CBM Dermatology Checkpoints")
    parser.add_argument("--checkpoint", default=DEFAULT_CBM_TYPE2_CKPT)
    parser.add_argument("--max-samples", type=int, default=0, help="0 = full 1,051 test_split-1.csv")
    parser.add_argument("--batch-size", type=int, default=16)
    args = parser.parse_args()
    evaluate_checkpoint(args.checkpoint, max_samples=args.max_samples, batch_size=args.batch_size)
