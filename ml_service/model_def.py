import os
import re
import io
import zipfile
from typing import Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from PIL import Image
import torch
import torch.nn as nn
import timm
from torchvision import transforms

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATAVERSE_DIR = os.path.join(BASE_DIR, "dataverse_files")
METADATA_DIR = os.path.join(DATAVERSE_DIR, "METADATA")
CHECKPOINTS_DIR = os.path.join(DATAVERSE_DIR, "checkpoints")
DATASET3_DIR = os.path.join(BASE_DIR, "DataSet3-20250719T111127Z-1-001", "DataSet3")
EXTERNAL_DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "external_datasets")

TRAIN_CSV_PATH = os.path.join(METADATA_DIR, "train_split-1.csv")
TEST_CSV_PATH = os.path.join(METADATA_DIR, "test_split-1.csv")
ZIP_PATHS = [
    os.path.join(DATAVERSE_DIR, "DATASET", "DATASET_0.zip"),
    os.path.join(DATAVERSE_DIR, "DATASET", "DATASET_1.zip"),
]

DEFAULT_CBM_TYPE2_CKPT = os.path.join(CHECKPOINTS_DIR, "CBM_SC_MC_type2.pth")
DEFAULT_CBM_MC_CKPT = os.path.join(CHECKPOINTS_DIR, "CBM_MC_best_model.pth")
FINETUNED_CKPT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "weights", "CBM_ByteMed_finetuned.pth")

# Canonical DermaCon-IN normalization stats
MEAN = [0.53749797, 0.45875554, 0.40382471]
STD = [0.21629889, 0.20366619, 0.20136241]

FALLBACK_MAIN_CLASSES = [
    "Infectious Disorders",
    "Inflammatory Disorders",
    "Keratanisation Disorders",
    "Neoplasms and tumors",
    "No Definite Diagnosis",
    "Other skin disorders",
    "Pigmentary Disorders",
    "Skin Appendages Disorders",
]

FALLBACK_SUB_CLASSES = [
    "Hair Disorders",
    "Infectious skin conditions -Bacterial",
    "Infectious skin conditions -Fungal",
    "Infectious skin conditions -Fungal + Infectious skin conditions -Bacterial",
    "Infectious skin conditions -Leprosy",
    "Infectious skin conditions -Parasitic",
    "Infectious skin conditions -Parasitic +  Infectious skin conditions -Bacterial",
    "Infectious skin conditions -Viral",
    "Inflammatory skin diseases (Eczema and Dermatitis)",
    "Inflammatory skin diseases (Other)",
    "Inflammatory skin diseases (Psoriasis and Lichenoid disorders)",
    "Inflammatory skin diseases + Infectious skin conditions -Bacterial",
    "Inflammatory skin diseases + Infectious skin conditions -Fungal",
    "Keratanisation Disorders",
    "Neoplasms and tumors",
    "No Definite Diagnosis",
    "Other skin disorders",
    "Pigmentary Disorders",
    "Sebacious Glands and Acneiform Disorders",
]


def load_schema_from_metadata(csv_path: str = TRAIN_CSV_PATH) -> Tuple[List[str], List[str], List[str]]:
    if os.path.exists(csv_path):
        df = pd.read_csv(csv_path)
        main_classes = sorted(df["Main_class"].dropna().unique().tolist())
        sub_classes = sorted(df["Sub_class"].dropna().unique().tolist())
        concepts = [c for c in df.columns if "Body_part" in c or "Descriptor" in c]
        return main_classes, sub_classes, concepts
    raise FileNotFoundError(f"Metadata CSV not found at {csv_path}")


def get_val_transform():
    return transforms.Compose([
        transforms.Resize((512, 512)),
        transforms.ToTensor(),
        transforms.Normalize(MEAN, STD),
    ])


def get_train_transform():
    # Minimal color jitter only on brightness/contrast; preserve hue/saturation for erythema & pigmentation accuracy
    return transforms.Compose([
        transforms.RandomResizedCrop(512, scale=(0.82, 1.0)),
        transforms.RandomHorizontalFlip(p=0.5),
        transforms.RandomVerticalFlip(p=0.2),
        transforms.RandomRotation(20),
        transforms.ColorJitter(brightness=0.08, contrast=0.08, saturation=0.0, hue=0.0),
        transforms.ToTensor(),
        transforms.Normalize(MEAN, STD),
    ])


class ZipImageStore:
    """Lazy thread-safe image reader across DATASET_0.zip, DATASET_1.zip, or extracted folders."""

    def __init__(self, zip_paths: Optional[List[str]] = None, extracted_dirs: Optional[List[str]] = None):
        self.zip_paths = zip_paths or ZIP_PATHS
        self.extracted_dirs = extracted_dirs or []
        self._lookup: Dict[str, Tuple[str, str]] = {}
        self._zips: Dict[str, zipfile.ZipFile] = {}
        self._build_index()

    def _build_index(self):
        for folder in self.extracted_dirs:
            if os.path.isdir(folder):
                for fname in os.listdir(folder):
                    if fname.lower().endswith((".jpg", ".jpeg", ".png")):
                        self._lookup[fname] = ("FILE", os.path.join(folder, fname))

        for zp in self.zip_paths:
            if os.path.exists(zp):
                with zipfile.ZipFile(zp, "r") as zf:
                    for member in zf.namelist():
                        if member.lower().endswith((".jpg", ".jpeg", ".png")):
                            base = os.path.basename(member)
                            if base not in self._lookup:
                                self._lookup[base] = (zp, member)

    def _get_zip(self, zp: str) -> zipfile.ZipFile:
        if zp not in self._zips:
            self._zips[zp] = zipfile.ZipFile(zp, "r")
        return self._zips[zp]

    def has_image(self, image_name: str) -> bool:
        return image_name in self._lookup

    def load_rgb(self, image_name: str) -> Image.Image:
        src, target = self._lookup[image_name]
        if src == "FILE":
            with Image.open(target) as img:
                return img.convert("RGB")
        zf = self._get_zip(src)
        raw = zf.read(target)
        with Image.open(io.BytesIO(raw)) as img:
            return img.convert("RGB")


class ConceptPredictor(nn.Module):
    def __init__(
        self,
        concept_dim: int = 96,
        pretrained: bool = False,
        model_name: str = "swin_base_patch4_window12_384",
        dropout_p: float = 0.4,
        drop_path_rate: float = 0.2,
    ):
        super().__init__()
        self.backbone = timm.create_model(
            model_name,
            pretrained=pretrained,
            num_classes=0,
            global_pool="avg",
            img_size=512,
            drop_path_rate=drop_path_rate,
        )
        in_dim = self.backbone.num_features
        self.fc = nn.Sequential(
            nn.Dropout(dropout_p),
            nn.Linear(in_dim, concept_dim, bias=True),
        )

    def forward(self, x: torch.Tensor):
        features = self.backbone(x)
        concept_logits = self.fc(features)
        return torch.sigmoid(concept_logits), concept_logits


class LabelPredictor(nn.Module):
    def __init__(self, in_dim: int = 96, num_classes: int = 8, dropout_p: float = 0.2):
        super().__init__()
        self.drop = nn.Dropout(dropout_p)
        self.fc = nn.Linear(in_dim, num_classes)

    def forward(self, concept_logits: torch.Tensor):
        return self.fc(self.drop(concept_logits))


def extract_dataset3_records(dataset3_dir: str = DATASET3_DIR) -> List[dict]:
    """Scans DataSet3 Psoriasis & Vitiligo and tags each frame with its video/patient stem group."""
    mapping = {
        "Psoriasis": ("Inflammatory Disorders", "Inflammatory skin diseases (Psoriasis and Lichenoid disorders)"),
        "Vitiligo": ("Pigmentary Disorders", "Pigmentary Disorders"),
    }
    records = []
    for folder, (main_cls, sub_cls) in mapping.items():
        folder_path = os.path.join(dataset3_dir, folder)
        if not os.path.isdir(folder_path):
            continue
        for fname in sorted(os.listdir(folder_path)):
            if not fname.lower().endswith((".jpg", ".jpeg", ".png")):
                continue
            stem = os.path.splitext(fname)[0]
            # Strip trailing _frame_<num> so adjacent video frames stay grouped together (no train/val leakage)
            video_group = f"{folder}::{re.sub(r'_frame_\\d+$', '', stem)}"
            records.append({
                "path": os.path.join(folder_path, fname),
                "image_name": fname,
                "main_class": main_cls,
                "sub_class": sub_cls,
                "video_group": video_group,
                "disease_folder": folder,
            })
    return records


# Maps common external dataset folders (SCIN, ISIC/HAM10000, DermNet, Fitzpatrick17k, Healthy) to canonical taxonomy
EXTERNAL_CLASS_ALIASES = {
    "fungal": ("Infectious Disorders", "Infectious skin conditions -Fungal"),
    "fungus": ("Infectious Disorders", "Infectious skin conditions -Fungal"),
    "onychomycosis": ("Infectious Disorders", "Infectious skin conditions -Fungal"),
    "coccidioidomycosis": ("Infectious Disorders", "Infectious skin conditions -Fungal"),
    "tinea": ("Infectious Disorders", "Infectious skin conditions -Fungal"),
    "ringworm": ("Infectious Disorders", "Infectious skin conditions -Fungal"),
    "candida": ("Infectious Disorders", "Infectious skin conditions -Fungal"),
    "candidiasis": ("Infectious Disorders", "Infectious skin conditions -Fungal"),
    "bacterial": ("Infectious Disorders", "Infectious skin conditions -Bacterial"),
    "impetigo": ("Infectious Disorders", "Infectious skin conditions -Bacterial"),
    "cellulitis": ("Infectious Disorders", "Infectious skin conditions -Bacterial"),
    "folliculitis": ("Infectious Disorders", "Infectious skin conditions -Bacterial"),
    "abscess": ("Infectious Disorders", "Infectious skin conditions -Bacterial"),
    "viral": ("Infectious Disorders", "Infectious skin conditions -Viral"),
    "herpes": ("Infectious Disorders", "Infectious skin conditions -Viral"),
    "warts": ("Infectious Disorders", "Infectious skin conditions -Viral"),
    "wart": ("Infectious Disorders", "Infectious skin conditions -Viral"),
    "condyloma": ("Infectious Disorders", "Infectious skin conditions -Viral"),
    "verruca": ("Infectious Disorders", "Infectious skin conditions -Viral"),
    "molluscum": ("Infectious Disorders", "Infectious skin conditions -Viral"),
    "scabies": ("Infectious Disorders", "Infectious skin conditions -Parasitic"),
    "parasitic": ("Infectious Disorders", "Infectious skin conditions -Parasitic"),
    "infestation": ("Infectious Disorders", "Infectious skin conditions -Parasitic"),
    "insect bite": ("Infectious Disorders", "Infectious skin conditions -Parasitic"),
    "bite": ("Infectious Disorders", "Infectious skin conditions -Parasitic"),
    "leprosy": ("Infectious Disorders", "Infectious skin conditions -Leprosy"),
    "psoriasis": ("Inflammatory Disorders", "Inflammatory skin diseases (Psoriasis and Lichenoid disorders)"),
    "lichen": ("Inflammatory Disorders", "Inflammatory skin diseases (Psoriasis and Lichenoid disorders)"),
    "eczema": ("Inflammatory Disorders", "Inflammatory skin diseases (Eczema and Dermatitis)"),
    "dermatitis": ("Inflammatory Disorders", "Inflammatory skin diseases (Eczema and Dermatitis)"),
    "poison ivy": ("Inflammatory Disorders", "Inflammatory skin diseases (Eczema and Dermatitis)"),
    "atopic": ("Inflammatory Disorders", "Inflammatory skin diseases (Eczema and Dermatitis)"),
    "urticaria": ("Inflammatory Disorders", "Inflammatory skin diseases (Other)"),
    "prurigo": ("Inflammatory Disorders", "Inflammatory skin diseases (Other)"),
    "exanthem": ("Inflammatory Disorders", "Inflammatory skin diseases (Other)"),
    "drug eruption": ("Inflammatory Disorders", "Inflammatory skin diseases (Other)"),
    "dermatomyositis": ("Inflammatory Disorders", "Inflammatory skin diseases (Other)"),
    "morphea": ("Inflammatory Disorders", "Inflammatory skin diseases (Other)"),
    "graft vs host": ("Inflammatory Disorders", "Inflammatory skin diseases (Other)"),
    "bullous": ("Inflammatory Disorders", "Inflammatory skin diseases (Other)"),
    "lupus": ("Other skin disorders", "Other skin disorders"),
    "systemic": ("Other skin disorders", "Other skin disorders"),
    "vasculitis": ("Other skin disorders", "Other skin disorders"),
    "keloid": ("Other skin disorders", "Other skin disorders"),
    "scar": ("Other skin disorders", "Other skin disorders"),
    "abrasion": ("Other skin disorders", "Other skin disorders"),
    "vitiligo": ("Pigmentary Disorders", "Pigmentary Disorders"),
    "pigment": ("Pigmentary Disorders", "Pigmentary Disorders"),
    "melasma": ("Pigmentary Disorders", "Pigmentary Disorders"),
    "lentigo": ("Pigmentary Disorders", "Pigmentary Disorders"),
    "acral melanotic macule": ("Pigmentary Disorders", "Pigmentary Disorders"),
    "post inflammatory": ("Pigmentary Disorders", "Pigmentary Disorders"),
    "acne": ("Skin Appendages Disorders", "Sebacious Glands and Acneiform Disorders"),
    "rosacea": ("Skin Appendages Disorders", "Sebacious Glands and Acneiform Disorders"),
    "hidradenitis": ("Skin Appendages Disorders", "Sebacious Glands and Acneiform Disorders"),
    "alopecia": ("Skin Appendages Disorders", "Hair Disorders"),
    "hair": ("Skin Appendages Disorders", "Hair Disorders"),
    "melanoma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "carcinoma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "sarcoma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "lymphoma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "mycosis fungoides": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "leukemia cutis": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "bcc": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "basal cell": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "squamous": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "scc": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "nevus": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "nevi": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "melanocytic": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "dermatofibroma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "neurofibroma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "acrochordon": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "angioma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "granuloma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "cyst": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "poroma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "lipoma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "syringoma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "trichilemmoma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "trichofolliculoma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "neuroma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "neurothekeoma": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "fibrous papule": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "blastic": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "neopla": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "neoplasm": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "tumor": ("Neoplasms and tumors", "Neoplasms and tumors"),
    "seborrheic": ("Keratanisation Disorders", "Keratanisation Disorders"),
    "actinic": ("Keratanisation Disorders", "Keratanisation Disorders"),
    "keratosis": ("Keratanisation Disorders", "Keratanisation Disorders"),
    "keratoses": ("Keratanisation Disorders", "Keratanisation Disorders"),
    "keratin": ("Keratanisation Disorders", "Keratanisation Disorders"),
    "ichthyosis": ("Keratanisation Disorders", "Keratanisation Disorders"),
    "acanthoma": ("Keratanisation Disorders", "Keratanisation Disorders"),
    "fibrokeratoma": ("Keratanisation Disorders", "Keratanisation Disorders"),
    "healthy": ("No Definite Diagnosis", "No Definite Diagnosis"),
    "normal": ("No Definite Diagnosis", "No Definite Diagnosis"),
}


def resolve_external_class(folder_name: str, valid_main: set, valid_sub: set) -> Optional[Tuple[str, str]]:
    """Resolves a folder or CSV label name to an exact (Main_class, Sub_class) pair."""
    clean = folder_name.strip()
    if clean in valid_sub:
        for alias_main, alias_sub in EXTERNAL_CLASS_ALIASES.values():
            if alias_sub == clean and alias_main in valid_main:
                return alias_main, alias_sub
    low = clean.lower().replace("-", " ").replace("_", " ")
    for key, (main_cls, sub_cls) in EXTERNAL_CLASS_ALIASES.items():
        if key in low and main_cls in valid_main and sub_cls in valid_sub:
            return main_cls, sub_cls
    return None


def extract_external_dataset_records(
    extra_dir: str = EXTERNAL_DATA_DIR,
    valid_main: Optional[set] = None,
    valid_sub: Optional[set] = None,
) -> List[dict]:
    """Scans plug-and-play external class folders (e.g., ISIC, SCIN, DermNet, Healthy) for hybrid training."""
    if not extra_dir or not os.path.isdir(extra_dir):
        return []
    m_set = valid_main or set(FALLBACK_MAIN_CLASSES)
    s_set = valid_sub or set(FALLBACK_SUB_CLASSES)
    records = []
    for root, _, files in os.walk(extra_dir):
        folder_name = os.path.basename(root)
        if root == extra_dir:
            continue
        mapped = resolve_external_class(folder_name, m_set, s_set)
        if not mapped:
            continue
        main_cls, sub_cls = mapped
        for fname in sorted(files):
            if not fname.lower().endswith((".jpg", ".jpeg", ".png", ".webp")):
                continue
            stem = os.path.splitext(fname)[0]
            # Group by SCIN case_id / ISIC lesion_id / frame stem so zero patient leakage across train/val
            m_case = re.match(r"^(scin_[^_]+|isic_[^_]+)", stem)
            if m_case:
                group_key = f"ext::{folder_name}::{m_case.group(1)}"
            else:
                group_key = f"ext::{folder_name}::{re.sub(r'(_frame_\\d+|_aug_\\d+)$', '', stem)}"
            records.append({
                "path": os.path.join(root, fname),
                "image_name": fname,
                "main_class": main_cls,
                "sub_class": sub_cls,
                "video_group": group_key,
                "disease_folder": folder_name,
            })
    return records


def load_cbm_bundle(checkpoint_path: str, device: torch.device):
    """Loads either original DermaCon-IN checkpoint or fine-tuned ByteMed bundle."""
    ck = torch.load(checkpoint_path, map_location=device, weights_only=False)

    if "main_classes" in ck and "sub_classes" in ck and "concepts" in ck:
        main_classes = ck["main_classes"]
        sub_classes = ck["sub_classes"]
        concepts = ck["concepts"]
    else:
        main_classes, sub_classes, concepts = load_schema_from_metadata()
        main_classes = ck.get("main_classes", main_classes)
        sub_classes = ck.get("sub_classes", sub_classes)
        concepts = ck.get("concepts", concepts)

    concept_dim = ck["concept_model"]["fc.1.weight"].shape[0]
    num_main = ck["label_model"]["fc.weight"].shape[0]
    label_in_dim = ck["label_model"]["fc.weight"].shape[1]

    concept_model = ConceptPredictor(concept_dim=concept_dim, pretrained=False).to(device)
    concept_model.load_state_dict(ck["concept_model"])
    concept_model.eval()

    label_model = LabelPredictor(in_dim=label_in_dim, num_classes=num_main).to(device)
    label_model.load_state_dict(ck["label_model"])
    label_model.eval()

    sublabel_model = None
    if "sublabel_model" in ck and ck["sublabel_model"] is not None:
        num_sub = ck["sublabel_model"]["fc.weight"].shape[0]
        sublabel_model = LabelPredictor(in_dim=concept_dim, num_classes=num_sub).to(device)
        sublabel_model.load_state_dict(ck["sublabel_model"])
        sublabel_model.eval()

    temperature = float(ck.get("temperature", 1.0))

    return {
        "concept_model": concept_model,
        "label_model": label_model,
        "sublabel_model": sublabel_model,
        "main_classes": main_classes,
        "sub_classes": sub_classes,
        "concepts": concepts,
        "temperature": temperature,
        "checkpoint_path": checkpoint_path,
        "metadata": ck.get("metrics", {}),
    }
