import argparse
import os
import sys
import time
import numpy as np
import pandas as pd
from PIL import Image, ImageFile

ImageFile.LOAD_TRUNCATED_IMAGES = True
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import Dataset, DataLoader, WeightedRandomSampler
from sklearn.metrics import accuracy_score, f1_score
from sklearn.model_selection import GroupShuffleSplit

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from model_def import (
    DEFAULT_CBM_TYPE2_CKPT,
    FINETUNED_CKPT_PATH,
    TEST_CSV_PATH,
    TRAIN_CSV_PATH,
    ConceptPredictor,
    EXTERNAL_DATA_DIR,
    LabelPredictor,
    ZipImageStore,
    extract_dataset3_records,
    extract_external_dataset_records,
    get_train_transform,
    get_val_transform,
    load_schema_from_metadata,
)


class FocalLoss(nn.Module):
    def __init__(self, gamma: float = 2.0, label_smoothing: float = 0.05):
        super().__init__()
        self.gamma = gamma
        self.label_smoothing = label_smoothing

    def forward(self, logits: torch.Tensor, targets: torch.Tensor) -> torch.Tensor:
        ce = F.cross_entropy(logits, targets, reduction="none", label_smoothing=self.label_smoothing)
        pt = torch.exp(-ce)
        return (((1.0 - pt) ** self.gamma) * ce).mean()


class HybridDermDataset(Dataset):
    """
    Combines DermaCon-IN (images in zip + 96 ground-truth concepts + main/sub labels)
    with DataSet3 Psoriasis/Vitiligo (images on disk + pseudo-concept teacher targets).
    """

    def __init__(
        self,
        samples: list,
        image_store: ZipImageStore,
        concept_cols: list,
        main_to_idx: dict,
        sub_to_idx: dict,
        transform,
    ):
        self.samples = samples
        self.store = image_store
        self.concept_cols = concept_cols
        self.main_to_idx = main_to_idx
        self.sub_to_idx = sub_to_idx
        self.transform = transform

    def __len__(self):
        return len(self.samples)

    def __getitem__(self, idx):
        rec = self.samples[idx]
        if rec["source"] == "dermacon":
            img = self.store.load_rgb(rec["image_name"])
        else:
            with Image.open(rec["path"]) as im:
                img = im.convert("RGB")

        x = self.transform(img)
        main_y = self.main_to_idx[rec["main_class"]]
        sub_y = self.sub_to_idx[rec["sub_class"]]
        concepts_vec = torch.tensor(rec["concepts"], dtype=torch.float32)
        has_gt_concepts = torch.tensor(1.0 if rec["source"] == "dermacon" else 0.0, dtype=torch.float32)
        return x, concepts_vec, has_gt_concepts, main_y, sub_y


class TeacherFrameDataset(Dataset):
    def __init__(self, records: list, transform):
        self.records = records
        self.transform = transform

    def __len__(self):
        return len(self.records)

    def __getitem__(self, idx):
        try:
            with Image.open(self.records[idx]["path"]) as im:
                return self.transform(im.convert("RGB"))
        except Exception:
            return torch.zeros((3, 512, 512), dtype=torch.float32)


def build_teacher_concepts_for_ds3(
    ds3_records: list,
    teacher_concept_model: nn.Module,
    device: torch.device,
    transform,
    batch_size: int = 32,
    num_workers: int = 0,
    teacher_cache: str = "",
    base_ckpt_tag: str = "",
):
    """Generates frozen teacher soft concept probabilities for supplementary frames with optional cache."""
    if not ds3_records:
        return np.zeros((0, 96), dtype=np.float32)

    if teacher_cache and os.path.exists(teacher_cache):
        try:
            cached = np.load(teacher_cache, allow_pickle=False)
            if int(cached["num_records"]) == len(ds3_records) and str(cached["base_ckpt"]) == str(base_ckpt_tag):
                print(f"[Teacher Cache] Loaded cached concept targets from {teacher_cache} ({len(ds3_records)} frames).", flush=True)
                return cached["probs"].astype(np.float32)
        except Exception as exc:
            print(f"[Teacher Cache] Ignoring stale cache ({exc}); regenerating...", flush=True)

    partial_cache = f"{teacher_cache}.part.npz" if teacher_cache else ""
    probs_out = []
    start_idx = 0
    if partial_cache and os.path.exists(partial_cache):
        try:
            part = np.load(partial_cache, allow_pickle=False)
            if int(part["num_records"]) == len(ds3_records) and str(part["base_ckpt"]) == str(base_ckpt_tag):
                prev_probs = part["probs"].astype(np.float32)
                if 0 < prev_probs.shape[0] < len(ds3_records):
                    probs_out.append(prev_probs)
                    start_idx = int(prev_probs.shape[0])
                    print(f"[Teacher Cache] Resuming partial targets from {start_idx}/{len(ds3_records)} frames...", flush=True)
        except Exception:
            start_idx = 0

    teacher_concept_model.eval()
    rem_records = ds3_records[start_idx:]
    ds = TeacherFrameDataset(rem_records, transform)
    loader = DataLoader(
        ds,
        batch_size=batch_size,
        shuffle=False,
        num_workers=num_workers,
        pin_memory=(device.type == "cuda"),
    )
    use_amp = device.type == "cuda"
    processed = start_idx
    last_flush = start_idx
    t0 = time.time()
    with torch.no_grad():
        for batch_t in loader:
            batch_t = batch_t.to(device, non_blocking=True)
            with torch.amp.autocast("cuda", enabled=use_amp):
                c_probs, _ = teacher_concept_model(batch_t)
            probs_out.append(c_probs.cpu().numpy())
            processed += batch_t.size(0)
            if processed % 1000 < batch_size or processed == len(ds3_records):
                print(f"  [Teacher Targets] {processed}/{len(ds3_records)} frames ({time.time() - t0:.1f}s)", flush=True)
            if partial_cache and (processed - last_flush >= 500) and processed < len(ds3_records):
                try:
                    os.makedirs(os.path.dirname(os.path.abspath(partial_cache)), exist_ok=True)
                    snap = np.concatenate(probs_out, axis=0)
                    np.savez(partial_cache, probs=snap, num_records=len(ds3_records), base_ckpt=str(base_ckpt_tag))
                    last_flush = processed
                    print(f"  [Teacher Cache] Saved intermediate snapshot at {processed}/{len(ds3_records)}", flush=True)
                except Exception:
                    pass

    out = np.concatenate(probs_out, axis=0) if probs_out else np.zeros((0, 96), dtype=np.float32)
    if teacher_cache:
        try:
            os.makedirs(os.path.dirname(os.path.abspath(teacher_cache)), exist_ok=True)
            np.savez_compressed(teacher_cache, probs=out, num_records=len(ds3_records), base_ckpt=str(base_ckpt_tag))
            print(f"[Teacher Cache] Saved concept targets to {teacher_cache}", flush=True)
            if partial_cache and os.path.exists(partial_cache):
                os.remove(partial_cache)
        except Exception as exc:
            print(f"  Warning: could not save teacher cache: {exc}", flush=True)
    return out


def fit_temperature(val_logits: torch.Tensor, val_targets: torch.Tensor) -> float:
    temp = nn.Parameter(torch.ones(1))
    opt = torch.optim.LBFGS([temp], lr=0.05, max_iter=50)
    nll = nn.CrossEntropyLoss()

    def closure():
        opt.zero_grad()
        loss = nll(val_logits / torch.clamp(temp, min=0.5, max=5.0), val_targets)
        loss.backward()
        return loss

    opt.step(closure)
    return round(float(torch.clamp(temp.detach(), min=0.5, max=5.0).item()), 4)


def run_finetune(args):
    torch.manual_seed(42)
    np.random.seed(42)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"[ByteMed Finetune] Device: {device} | Base checkpoint: {args.base_checkpoint}", flush=True)
    if device.type != "cuda" and not args.allow_cpu:
        print(
            "[ByteMed Finetune ERROR] No CUDA GPU detected! Running Swin-Base 512x512 on CPU takes many hours and times out.\n"
            "Fix: In Colab -> Runtime -> Change runtime type -> T4 GPU (or use ByteMed_Kaggle_Finetune.ipynb on Kaggle GPU P100/T4).\n"
            "Pass --allow-cpu only if you intentionally want a small CPU test.",
            flush=True,
        )
        sys.exit(2)
    workers = args.num_workers if args.num_workers >= 0 else (0 if os.name == "nt" else 2)
    teacher_bs = args.teacher_batch_size
    if device.type == "cuda":
        vram_gb = torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
        print(f"[ByteMed Finetune] GPU: {torch.cuda.get_device_name(0)} ({vram_gb:.2f} GB VRAM) | workers={workers}", flush=True)
        if vram_gb < 6.0:
            if args.batch_size > 4:
                scale = max(1, args.batch_size // 4)
                args.batch_size = 4
                args.grad_accum = args.grad_accum * scale
            if teacher_bs <= 0:
                teacher_bs = 12
            print(f"[ByteMed Finetune] Auto-tuned for <=6GB GPU: batch_size={args.batch_size}, grad_accum={args.grad_accum}, teacher_batch={teacher_bs}", flush=True)
    if teacher_bs <= 0:
        teacher_bs = 32 if device.type == "cuda" else 16

    main_classes, sub_classes, concept_cols = load_schema_from_metadata()
    main_to_idx = {c: i for i, c in enumerate(main_classes)}
    sub_to_idx = {c: i for i, c in enumerate(sub_classes)}
    store = ZipImageStore()

    ck = torch.load(args.base_checkpoint, map_location=device, weights_only=False)
    concept_model = ConceptPredictor(concept_dim=len(concept_cols), pretrained=False).to(device)
    concept_model.load_state_dict(ck["concept_model"])

    label_model = LabelPredictor(in_dim=len(concept_cols), num_classes=len(main_classes)).to(device)
    label_model.load_state_dict(ck["label_model"])

    sublabel_model = LabelPredictor(in_dim=len(concept_cols), num_classes=len(sub_classes)).to(device)
    if "sublabel_model" in ck and ck["sublabel_model"] is not None:
        sublabel_model.load_state_dict(ck["sublabel_model"])

    # Prepare DermaCon-IN splits
    df_train = pd.read_csv(TRAIN_CSV_PATH)
    df_val = pd.read_csv(TEST_CSV_PATH)

    train_samples = []
    for _, row in df_train.iterrows():
        if row["Main_class"] in main_to_idx and row["Sub_class"] in sub_to_idx:
            train_samples.append({
                "source": "dermacon",
                "image_name": row["Image_name"],
                "main_class": row["Main_class"],
                "sub_class": row["Sub_class"],
                "concepts": row[concept_cols].values.astype(np.float32),
                "group_weight": 1.0,
            })

    val_samples = []
    for _, row in df_val.iterrows():
        if row["Main_class"] in main_to_idx and row["Sub_class"] in sub_to_idx:
            val_samples.append({
                "source": "dermacon",
                "image_name": row["Image_name"],
                "main_class": row["Main_class"],
                "sub_class": row["Sub_class"],
                "concepts": row[concept_cols].values.astype(np.float32),
                "group_weight": 1.0,
            })

    # Prepare video-group-split DataSet3 + Plug-and-Play External Datasets (ISIC/SCIN/DermNet/Healthy)
    ds3_raw = extract_dataset3_records()
    if args.max_ds3 and ds3_raw:
        # Take balanced sample across both Psoriasis and Vitiligo when capping for quick runs
        pso = [r for r in ds3_raw if r["disease_folder"] == "Psoriasis"][: max(1, args.max_ds3 // 2)]
        vit = [r for r in ds3_raw if r["disease_folder"] == "Vitiligo"][: max(1, args.max_ds3 // 2)]
        ds3_raw = pso + vit

    ext_raw = extract_external_dataset_records(
        extra_dir=args.extra_dir,
        valid_main=set(main_classes),
        valid_sub=set(sub_classes),
    )
    if ext_raw:
        print(f"[ByteMed Finetune] Discovered {len(ext_raw)} external images in {args.extra_dir}", flush=True)

    unlabeled_concept_records = ds3_raw + ext_raw
    if unlabeled_concept_records:
        groups = [r["video_group"] for r in unlabeled_concept_records]
        if len(set(groups)) >= 2:
            gss = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
            tr_idx, va_idx = next(gss.split(unlabeled_concept_records, groups=groups))
        else:
            tr_idx = list(range(len(unlabeled_concept_records)))
            va_idx = []

        # Freeze a snapshot of concept_model to distill pseudo-concepts for DataSet3 & external images
        print(f"Generating frozen teacher concept targets for {len(unlabeled_concept_records)} supplementary frames...", flush=True)
        teacher_concepts = build_teacher_concepts_for_ds3(
            unlabeled_concept_records,
            concept_model,
            device,
            get_val_transform(),
            batch_size=teacher_bs,
            num_workers=workers,
            teacher_cache=args.teacher_cache,
            base_ckpt_tag=os.path.basename(args.base_checkpoint),
        )
        group_counts = pd.Series(groups).value_counts().to_dict()

        for i in tr_idx:
            r = dict(unlabeled_concept_records[i])
            r["concepts"] = teacher_concepts[i]
            r["source"] = "external"
            r["group_weight"] = 1.0 / np.sqrt(max(1, group_counts[r["video_group"]]))
            train_samples.append(r)

        ext_val_records = []
        for i in va_idx:
            r = dict(unlabeled_concept_records[i])
            r["concepts"] = teacher_concepts[i]
            r["source"] = "external"
            r["group_weight"] = 1.0
            ext_val_records.append(r)

        if args.max_val_ext > 0 and len(ext_val_records) > args.max_val_ext:
            # Deterministic balanced subsample across subclasses for fast local validation epochs
            by_sub = {}
            for r in ext_val_records:
                by_sub.setdefault(r["sub_class"], []).append(r)
            sampled_ext_val = []
            sub_keys = sorted(by_sub.keys())
            idx_pos = {k: 0 for k in sub_keys}
            while len(sampled_ext_val) < args.max_val_ext:
                progressed = False
                for k in sub_keys:
                    if idx_pos[k] < len(by_sub[k]):
                        sampled_ext_val.append(by_sub[k][idx_pos[k]])
                        idx_pos[k] += 1
                        progressed = True
                        if len(sampled_ext_val) >= args.max_val_ext:
                            break
                if not progressed:
                    break
            print(f"[ByteMed Finetune] Balanced external val subset: {len(sampled_ext_val)}/{len(ext_val_records)} frames (+ {len(val_samples)} DermaCon val).", flush=True)
            val_samples.extend(sampled_ext_val)
        else:
            val_samples.extend(ext_val_records)

    # Smoothed inverse-sqrt class weights (protects rare 40-img Neoplasms without wild oversampling)
    sub_series = pd.Series([s["sub_class"] for s in train_samples])
    sub_counts = sub_series.value_counts().to_dict()
    sample_weights = []
    for s in train_samples:
        cls_w = min(8.0, float(np.sqrt(len(train_samples) / max(1, sub_counts[s["sub_class"]]))))
        sample_weights.append(cls_w * s["group_weight"])

    sampler = WeightedRandomSampler(
        weights=torch.as_tensor(sample_weights, dtype=torch.double),
        num_samples=min(len(train_samples), args.max_samples_per_epoch or len(train_samples)),
        replacement=True,
    )

    train_ds = HybridDermDataset(train_samples, store, concept_cols, main_to_idx, sub_to_idx, get_train_transform())
    val_ds = HybridDermDataset(val_samples, store, concept_cols, main_to_idx, sub_to_idx, get_val_transform())

    loader_kwargs = {
        "num_workers": workers,
        "pin_memory": (device.type == "cuda"),
        "persistent_workers": (workers > 0),
    }
    train_loader = DataLoader(train_ds, batch_size=args.batch_size, sampler=sampler, **loader_kwargs)
    val_bs = max(args.batch_size, 8) if (device.type != "cuda" or torch.cuda.get_device_properties(0).total_memory >= 6 * (1024 ** 3)) else 8
    val_loader = DataLoader(val_ds, batch_size=val_bs, shuffle=False, **loader_kwargs)

    criterion_main = FocalLoss(gamma=2.0, label_smoothing=0.05)
    criterion_sub = FocalLoss(gamma=2.0, label_smoothing=0.05)
    criterion_concept_gt = nn.BCEWithLogitsLoss(reduction="none")

    scaler = torch.amp.GradScaler("cuda", enabled=(device.type == "cuda"))
    best_val_score = -1.0
    best_state = None
    best_temp = 1.0
    no_improve_epochs = 0
    start_epoch = 1
    resume_path = f"{args.output}.resume.pth"
    resumed_ckpt = None

    total_epochs = args.stage1_epochs + args.stage2_epochs

    def configure_stage(is_stage2: bool):
        if not is_stage2:
            for p in concept_model.backbone.parameters():
                p.requires_grad = False
            opt = torch.optim.AdamW(
                list(concept_model.fc.parameters()) + list(label_model.parameters()) + list(sublabel_model.parameters()),
                lr=3e-4,
                weight_decay=2e-2,
            )
            sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=max(1, args.stage1_epochs))
            return opt, sched
        if device.type == "cuda" and hasattr(concept_model.backbone, "set_grad_checkpointing"):
            concept_model.backbone.set_grad_checkpointing(True)
        for name, p in concept_model.backbone.named_parameters():
            p.requires_grad = name.startswith("layers.3") or name.startswith("norm")
        opt = torch.optim.AdamW(
            [
                {"params": [p for p in concept_model.backbone.parameters() if p.requires_grad], "lr": 1e-5},
                {"params": list(concept_model.fc.parameters()) + list(label_model.parameters()) + list(sublabel_model.parameters()), "lr": 8e-5},
            ],
            weight_decay=5e-2,
        )
        sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=max(1, args.stage2_epochs))
        return opt, sched

    if args.resume and os.path.exists(resume_path):
        try:
            resumed_ckpt = torch.load(resume_path, map_location=device, weights_only=False)
            last_ep = int(resumed_ckpt.get("epoch", 0))
            if (
                int(resumed_ckpt.get("stage1_epochs", -1)) == args.stage1_epochs
                and int(resumed_ckpt.get("stage2_epochs", -1)) == args.stage2_epochs
            ):
                concept_model.load_state_dict(resumed_ckpt["concept_model"])
                label_model.load_state_dict(resumed_ckpt["label_model"])
                if "sublabel_model" in resumed_ckpt:
                    sublabel_model.load_state_dict(resumed_ckpt["sublabel_model"])
                best_val_score = float(resumed_ckpt.get("best_val_score", -1.0))
                best_temp = float(resumed_ckpt.get("best_temp", 1.0))
                no_improve_epochs = int(resumed_ckpt.get("no_improve_epochs", 0))
                if os.path.exists(args.output):
                    best_state = torch.load(args.output, map_location="cpu", weights_only=False)
                start_epoch = last_ep + 1
                print(f"[ByteMed Resume] Resuming from epoch {start_epoch}/{total_epochs} (best_val_score={best_val_score:.4f})", flush=True)
            else:
                print("[ByteMed Resume] Schedule changed; starting fresh epochs.", flush=True)
                resumed_ckpt = None
        except Exception as exc:
            print(f"[ByteMed Resume] Could not load {resume_path} ({exc}); starting fresh.", flush=True)
            resumed_ckpt = None

    if start_epoch > total_epochs:
        print(f"Training already finished through epoch {total_epochs}! Best checkpoint: {args.output}", flush=True)
        return

    optimizer = None
    scheduler = None

    for epoch in range(start_epoch, total_epochs + 1):
        in_stage2 = epoch > args.stage1_epochs
        if epoch == 1 or (resumed_ckpt is not None and optimizer is None and not in_stage2):
            optimizer, scheduler = configure_stage(False)
            if resumed_ckpt is not None and "optimizer" in resumed_ckpt:
                optimizer.load_state_dict(resumed_ckpt["optimizer"])
                scheduler.load_state_dict(resumed_ckpt["scheduler"])
                if "scaler" in resumed_ckpt and scaler.is_enabled():
                    scaler.load_state_dict(resumed_ckpt["scaler"])
                resumed_ckpt = None
            print("\n=== Stage 1: Backbone Frozen — Anti-Overfit Head Re-Alignment ===")
        elif epoch == args.stage1_epochs + 1 or (resumed_ckpt is not None and optimizer is None and in_stage2):
            optimizer, scheduler = configure_stage(True)
            if resumed_ckpt is not None and "optimizer" in resumed_ckpt and epoch > args.stage1_epochs + 1:
                optimizer.load_state_dict(resumed_ckpt["optimizer"])
                scheduler.load_state_dict(resumed_ckpt["scheduler"])
                if "scaler" in resumed_ckpt and scaler.is_enabled():
                    scaler.load_state_dict(resumed_ckpt["scaler"])
            resumed_ckpt = None
            print("\n=== Stage 2: Unfreezing Last Swin Stage (MixUp + Weight Decay 0.05 + Early Stopping) ===")

        concept_model.train()
        label_model.train()
        sublabel_model.train()
        optimizer.zero_grad()

        running_loss = 0.0
        train_preds_list, train_targets_list = [], []
        steps_done = 0
        did_opt_step = False
        epoch_t0 = time.time()
        total_steps = args.max_batches if args.max_batches > 0 else len(train_loader)
        for step, (imgs, c_targets, has_gt, main_y, sub_y) in enumerate(train_loader):
            imgs = imgs.to(device, non_blocking=True)
            c_targets = c_targets.to(device, non_blocking=True)
            has_gt = has_gt.to(device, non_blocking=True).unsqueeze(1)
            main_y = main_y.to(device, non_blocking=True)
            sub_y = sub_y.to(device, non_blocking=True)

            # Anti-Overfitting Stage-2 Input MixUp (alpha=0.2) prevents memorizing individual frames
            use_mixup = in_stage2 and imgs.size(0) > 1 and args.mixup_alpha > 0 and np.random.rand() < 0.5
            if use_mixup:
                lam = float(np.random.beta(args.mixup_alpha, args.mixup_alpha))
                perm = torch.randperm(imgs.size(0), device=device)
                imgs_in = lam * imgs + (1.0 - lam) * imgs[perm]
            else:
                lam = 1.0
                perm = None
                imgs_in = imgs

            with torch.amp.autocast("cuda", enabled=(device.type == "cuda")):
                c_probs, c_logits = concept_model(imgs_in)
                main_logits = label_model(c_logits)
                sub_logits = sublabel_model(c_logits)

                if use_mixup and perm is not None:
                    l_main = lam * criterion_main(main_logits, main_y) + (1.0 - lam) * criterion_main(main_logits, main_y[perm])
                    l_sub = lam * criterion_sub(sub_logits, sub_y) + (1.0 - lam) * criterion_sub(sub_logits, sub_y[perm])
                    c_mix = lam * c_targets + (1.0 - lam) * c_targets[perm]
                    h_mix = lam * has_gt + (1.0 - lam) * has_gt[perm]
                    bce_loss = (criterion_concept_gt(c_logits, c_mix) * h_mix).mean()
                    teacher_mse = (F.mse_loss(c_probs, c_mix, reduction="none") * (1.0 - h_mix)).mean()
                else:
                    l_main = criterion_main(main_logits, main_y)
                    l_sub = criterion_sub(sub_logits, sub_y)
                    bce_loss = (criterion_concept_gt(c_logits, c_targets) * has_gt).mean()
                    teacher_mse = (F.mse_loss(c_probs, c_targets, reduction="none") * (1.0 - has_gt)).mean()

                loss = (l_main + 0.8 * l_sub + bce_loss + 0.35 * teacher_mse) / max(1, args.grad_accum)

            scaler.scale(loss).backward()
            running_loss += float(loss.item()) * max(1, args.grad_accum)
            steps_done += 1
            train_preds_list.extend(torch.argmax(main_logits.detach(), dim=1).cpu().tolist())
            train_targets_list.extend(main_y.detach().cpu().tolist())

            if (step + 1) % args.grad_accum == 0 or (step + 1) == len(train_loader):
                scaler.unscale_(optimizer)
                torch.nn.utils.clip_grad_norm_(
                    list(concept_model.parameters()) + list(label_model.parameters()) + list(sublabel_model.parameters()),
                    max_norm=1.0,
                )
                scale_before = scaler.get_scale() if scaler.is_enabled() else 1.0
                scaler.step(optimizer)
                scaler.update()
                scale_after = scaler.get_scale() if scaler.is_enabled() else 1.0
                optimizer.zero_grad()
                if not scaler.is_enabled() or scale_after >= scale_before:
                    did_opt_step = True

            if (step + 1) % 100 == 0 or (step + 1) == total_steps:
                elapsed = time.time() - epoch_t0
                print(
                    f"  [Epoch {epoch}/{total_epochs} | {'S2' if in_stage2 else 'S1'}] Step {step + 1}/{total_steps} | Loss: {running_loss / max(1, steps_done):.4f} | {elapsed:.0f}s",
                    flush=True,
                )

            if args.max_batches and (step + 1) >= args.max_batches:
                break

        if did_opt_step:
            scheduler.step()

        # Validation
        if device.type == "cuda":
            torch.cuda.empty_cache()
        concept_model.eval()
        label_model.eval()
        sublabel_model.eval()
        val_main_logits, val_main_targets, val_sub_preds, val_sub_targets = [], [], [], []
        with torch.no_grad():
            for v_step, (imgs, _, _, main_y, sub_y) in enumerate(val_loader):
                imgs = imgs.to(device)
                with torch.amp.autocast("cuda", enabled=(device.type == "cuda")):
                    _, c_logits = concept_model(imgs)
                    m_logits = label_model(c_logits)
                    s_logits = sublabel_model(c_logits)
                val_main_logits.append(m_logits.float().cpu())
                val_main_targets.extend(main_y.tolist())
                val_sub_preds.extend(torch.argmax(s_logits, dim=1).cpu().tolist())
                val_sub_targets.extend(sub_y.tolist())
                if args.max_batches and (v_step + 1) >= args.max_batches:
                    break

        logits_cat = torch.cat(val_main_logits, dim=0)
        targets_t = torch.tensor(val_main_targets, dtype=torch.long)
        preds_main = torch.argmax(logits_cat, dim=1).numpy()

        train_acc = accuracy_score(train_targets_list, train_preds_list) if train_targets_list else 0.0
        main_macro_f1 = f1_score(val_main_targets, preds_main, average="macro", zero_division=0)
        main_acc = accuracy_score(val_main_targets, preds_main)
        overfit_gap = round((train_acc - main_acc) * 100, 1)
        sub_f1 = f1_score(val_sub_targets, val_sub_preds, average="weighted", zero_division=0)
        combined_score = 0.6 * main_macro_f1 + 0.4 * sub_f1

        print(
            f"Epoch {epoch}/{total_epochs} ({'S2' if in_stage2 else 'S1'}) | "
            f"Loss: {running_loss / max(1, steps_done):.4f} | TrainAcc: {train_acc:.3f} | "
            f"ValAcc: {main_acc:.3f} (Gap: {overfit_gap:+.1f}%) | "
            f"Main MacroF1: {main_macro_f1:.4f} | Sub WeightedF1: {sub_f1:.4f}",
            flush=True,
        )

        if combined_score > best_val_score:
            best_val_score = combined_score
            no_improve_epochs = 0
            best_temp = fit_temperature(logits_cat, targets_t)
            best_state = {
                "concept_model": {k: v.cpu() for k, v in concept_model.state_dict().items()},
                "label_model": {k: v.cpu() for k, v in label_model.state_dict().items()},
                "sublabel_model": {k: v.cpu() for k, v in sublabel_model.state_dict().items()},
                "main_classes": main_classes,
                "sub_classes": sub_classes,
                "concepts": concept_cols,
                "temperature": best_temp,
                "metrics": {
                    "mainAccuracy": round(float(main_acc), 4),
                    "mainMacroF1": round(float(main_macro_f1), 4),
                    "subWeightedF1": round(float(sub_f1), 4),
                    "overfitGapPct": overfit_gap,
                    "epoch": epoch,
                },
            }
            # Immediately flush best checkpoint to disk & optional Drive backup so Colab disconnects never lose progress
            os.makedirs(os.path.dirname(args.output), exist_ok=True)
            torch.save(best_state, args.output)
            print(f"  -> Saved new best checkpoint ({args.output}, Score={best_val_score:.4f}, Temp={best_temp})", flush=True)
            if args.backup_path:
                try:
                    os.makedirs(os.path.dirname(args.backup_path), exist_ok=True)
                    torch.save(best_state, args.backup_path)
                    print(f"  -> Backed up checkpoint to {args.backup_path}", flush=True)
                except Exception as exc:
                    print(f"  Warning: backup save failed: {exc}", flush=True)
        else:
            no_improve_epochs += 1

        # Always save crash-safe epoch resume state
        try:
            os.makedirs(os.path.dirname(os.path.abspath(resume_path)), exist_ok=True)
            torch.save(
                {
                    "epoch": epoch,
                    "stage1_epochs": args.stage1_epochs,
                    "stage2_epochs": args.stage2_epochs,
                    "concept_model": {k: v.cpu() for k, v in concept_model.state_dict().items()},
                    "label_model": {k: v.cpu() for k, v in label_model.state_dict().items()},
                    "sublabel_model": {k: v.cpu() for k, v in sublabel_model.state_dict().items()},
                    "optimizer": optimizer.state_dict(),
                    "scheduler": scheduler.state_dict(),
                    "scaler": scaler.state_dict() if scaler.is_enabled() else None,
                    "best_val_score": best_val_score,
                    "best_temp": best_temp,
                    "no_improve_epochs": no_improve_epochs,
                },
                resume_path,
            )
        except Exception as exc:
            print(f"  Warning: resume snapshot save failed: {exc}", flush=True)

        if in_stage2 and no_improve_epochs >= args.patience:
            print(f"Early stopping triggered after {args.patience} epochs without validation improvement (prevents overfitting).")
            break

    if best_state is not None:
        print(f"\nFinished training! Best ByteMed checkpoint saved at -> {args.output} (Temp={best_temp}, Score={best_val_score:.4f})", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Fine-tune ByteMed Swin-CBM on DermaCon-IN + DataSet3")
    parser.add_argument("--base-checkpoint", default=DEFAULT_CBM_TYPE2_CKPT)
    parser.add_argument("--output", default=FINETUNED_CKPT_PATH)
    parser.add_argument("--stage1-epochs", type=int, default=4)
    parser.add_argument("--stage2-epochs", type=int, default=8)
    parser.add_argument("--batch-size", type=int, default=4)
    parser.add_argument("--grad-accum", type=int, default=8)
    parser.add_argument("--mixup-alpha", type=float, default=0.2)
    parser.add_argument("--patience", type=int, default=3)
    parser.add_argument("--max-batches", type=int, default=0, help="For smoke tests only (>0 caps batches/epoch)")
    parser.add_argument("--max-samples-per-epoch", type=int, default=0)
    parser.add_argument("--max-val-ext", type=int, default=0, help="Optional balanced cap on external/DS3 val frames per epoch (DermaCon val stays 100%)")
    parser.add_argument("--max-ds3", type=int, default=0)
    parser.add_argument("--extra-dir", default=EXTERNAL_DATA_DIR, help="Optional folder of class subfolders (ISIC/SCIN/DermNet/Healthy)")
    parser.add_argument("--backup-path", default="", help="Optional mirror save path (e.g., Google Drive output checkpoint)")
    parser.add_argument("--teacher-cache", default="", help="Optional .npz cache path to avoid recomputing teacher targets")
    parser.add_argument("--teacher-batch-size", type=int, default=0, help="Override frozen teacher batch size (0 = auto by VRAM)")
    parser.add_argument("--num-workers", type=int, default=-1, help="DataLoader workers (-1 = auto: 2 on Linux, 0 on Windows)")
    parser.add_argument("--resume", action="store_true", help="Resume from <output>.resume.pth if present")
    parser.add_argument("--allow-cpu", action="store_true", help="Allow slow CPU fallback (disabled by default to catch dropped GPUs fast)")
    run_finetune(parser.parse_args())
