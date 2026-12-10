import base64
import io
import json
import os
import sys
import urllib.request
from contextlib import asynccontextmanager
from typing import Any, Dict, List, Optional

_IS_HF_SPACE = bool(os.environ.get("SPACE_ID"))
if _IS_HF_SPACE:
    # Force-disable Node SSR proxy so Gradio Server / Uvicorn cleanly owns port 7860 on HF Spaces
    os.environ["GRADIO_SSR_MODE"] = "false"
    try:
        # Must be imported before torch on Hugging Face ZeroGPU Spaces
        import spaces  # type: ignore
    except Exception:
        spaces = None
else:
    spaces = None

import numpy as np
from PIL import Image, ImageOps
import torch
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from model_def import (
    DEFAULT_CBM_TYPE2_CKPT,
    FINETUNED_CKPT_PATH,
    get_val_transform,
    load_cbm_bundle,
)


@asynccontextmanager
async def lifespan(application: FastAPI):
    try:
        state = get_model_state()
        print(f"[ByteMed ML] Loaded dermatology model cleanly: {state['checkpoint_path']} on {state['device']}")
    except Exception as exc:
        print(f"[ByteMed ML] Warning during model warmup: {exc}")
    yield


def _resolve_cors_origins() -> List[str]:
    raw = os.getenv("CORS_ORIGIN", "").strip()
    if raw and raw != "*":
        return [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    if os.getenv("NODE_ENV", "").lower() == "production" or os.getenv("BYTEMED_ENV", "").lower() == "production":
        return []
    return [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
        "http://localhost:5000",
        "http://127.0.0.1:5000",
    ]


_USING_GRADIO_SERVER = False
if _IS_HF_SPACE:
    try:
        from gradio import Server as _GradioServer

        app = _GradioServer(title="ByteMed Dermatology AI Inference API", version="1.1.0", lifespan=lifespan)
        _USING_GRADIO_SERVER = True
        print("[ByteMed ML] Initialized Gradio 6 Server mode for Hugging Face Spaces")
    except Exception as hf_srv_exc:
        print(f"[ByteMed ML] gradio.Server unavailable, falling back to FastAPI: {hf_srv_exc}")
        app = FastAPI(title="ByteMed Dermatology AI Inference API", version="1.1.0", lifespan=lifespan)
else:
    app = FastAPI(title="ByteMed Dermatology AI Inference API", version="1.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_resolve_cors_origins(),
    allow_methods=["*"],
    allow_headers=["*"],
)

# Condition knowledge profiles anchored to Main_class, Sub_class, and DermaCon-IN visual descriptors
CONDITION_KB = [
    {
        "id": "cond-fungal-tinea",
        "main_class": "Infectious Disorders",
        "sub_class": "Infectious skin conditions -Fungal",
        "name": "Fungal Dermatophyte Infection (Tinea / Ringworm)",
        "nameHi": "संभावित फंगल संक्रमण (दाद / टिनिया)",
        "shortExplanation": "Superficial dermatophyte skin infection commonly presenting as annular or scaly patches/plaques with active borders, often worsened by steroid creams.",
        "shortExplanationHi": "यह एक सामान्य फंगल त्वचा संक्रमण है जो गोल या पपड़ीदार खुजली वाले चकत्ते बनाता है (भारतीय मौसम और नमी में बहुत आम)।",
        "characteristics": [
            "Scaly borders with central clearing or pigmented plaque margins",
            "Frequently itchy and responsive to topical antifungals (avoid steroid monotherapy)",
            "Commonly occurs in warm folds (groin/axilla), trunk, limbs, or face",
        ],
        "concept_boosts": {"Descriptor_Scale": 0.65, "Descriptor_Erythema": 0.45, "Descriptor_Plaque": 0.45, "Descriptor_Patch": 0.40},
        "meta_locations": {"Arms", "Legs", "Hands", "Feet", "Back", "Chest", "Neck", "Other"},
        "meta_symptoms": {"itching": 0.14, "spreading": 0.10},
    },
    {
        "id": "cond-vitiligo",
        "main_class": "Pigmentary Disorders",
        "sub_class": "Pigmentary Disorders",
        "name": "Pigmentary Disorder / Possible Vitiligo",
        "nameHi": "रंजकता विकार / संभावित विटिलिगो (सफेद दाग)",
        "shortExplanation": "Autoimmune or acquired loss of epidermal melanocytes producing well-demarcated depigmented white patches or macules without heavy surface scaling.",
        "shortExplanationHi": "त्वचा में मेलेनिन की कमी से होने वाली स्थिति जिसमें साफ सीमाओं वाले सफेद धब्बे दिखाई देते हैं।",
        "characteristics": [
            "Well-demarcated hypopigmented or depigmented macules and patches",
            "Minimal or absent scaling compared to fungal infections",
            "Often visible around face, lips, hands, elbows, or symmetrical sites",
        ],
        "concept_boosts": {"Descriptor_White (Hypopigmentation)": 1.15, "Descriptor_Macule": 0.45, "Descriptor_Patch": 0.40},
        "meta_locations": {"Face", "Hands", "Arms", "Legs", "Neck", "Feet"},
        "meta_symptoms": {"itching": -0.05},
    },
    {
        "id": "cond-psoriasis",
        "main_class": "Inflammatory Disorders",
        "sub_class": "Inflammatory skin diseases (Psoriasis and Lichenoid disorders)",
        "name": "Psoriasiform / Lichenoid Inflammatory Plaque",
        "nameHi": "संभावित सोरायसिस या लाइकेनॉइड सूजन (Psoriasis)",
        "shortExplanation": "Chronic immune-mediated epidermal proliferation forming sharply demarcated plaques with silvery or greyish hyperkeratotic scaling.",
        "shortExplanationHi": "यह एक गैर-संक्रामक त्वचा स्थिति है जिसमें त्वचा पर उभरे हुए धब्बे और मोटी पपड़ी बन सकती है।",
        "characteristics": [
            "Well-defined thickened plaques with silvery-white or hyperkeratotic scaling",
            "Chronic course (> weeks/months) typically affecting scalp, elbows, knees, or back",
            "Negative fungal scraping differentiates from chronic tinea",
        ],
        "concept_boosts": {"Descriptor_Hyperkeratotic plaques": 0.90, "Descriptor_Plaque": 0.65, "Descriptor_Scale": 0.60, "Descriptor_Lichenification": 0.50, "Descriptor_Erythema": 0.35},
        "meta_locations": {"Scalp", "Back", "Arms", "Legs", "Hands", "Feet"},
        "meta_symptoms": {"chronic": 0.20, "itching": 0.08},
    },
    {
        "id": "cond-eczema",
        "main_class": "Inflammatory Disorders",
        "sub_class": "Inflammatory skin diseases (Eczema and Dermatitis)",
        "name": "Eczema / Contact Dermatitis",
        "nameHi": "संभावित एक्जिमा या कॉन्टैक्ट डर्मेटाइटिस",
        "shortExplanation": "Inflammatory barrier disruption causing dry, erythematous, itchy patches, lichenification, or localized allergic irritation.",
        "shortExplanationHi": "त्वचा की नमी कम होने या किसी एलर्जी/जलन के कारण सूखी, खुजलीदार और सूजन वाली त्वचा।",
        "characteristics": [
            "Dry scaly patches, excoriation marks from scratching, or thickened skin",
            "On darker skin tones may appear violaceous, dark brown, or hyperpigmented",
            "Triggered by barrier dryness, harsh soaps, fragrance, or environmental irritants",
        ],
        "concept_boosts": {"Descriptor_Erythema": 0.55, "Descriptor_Excoriation": 0.65, "Descriptor_Xerosis": 0.60, "Descriptor_Lichenification": 0.55, "Descriptor_Crust": 0.35},
        "meta_locations": {"Hands", "Arms", "Legs", "Face", "Neck", "Feet"},
        "meta_symptoms": {"itching": 0.16, "burning": 0.08},
    },
    {
        "id": "cond-acne",
        "main_class": "Skin Appendages Disorders",
        "sub_class": "Sebacious Glands and Acneiform Disorders",
        "name": "Acneiform / Follicular Inflammation",
        "nameHi": "एक्ने / मुंहासे या रोमछिद्र सूजन",
        "shortExplanation": "Follicular papules, comedones, and pustules commonly concentrated on face, forehead, cheeks, chest, or upper back.",
        "shortExplanationHi": "चेहरे, माथे या पीठ पर होने वाले दाने, कॉमेडोन्स (ब्लैक/व्हाइटहेड्स) और हल्की सूजन।",
        "characteristics": [
            "Visible papules, comedones, pustules, or nodular lesions around pilosebaceous units",
            "Predominantly facial, jawline, chest, or upper back distribution",
            "Benefit from gentle non-comedogenic cleanser and dermatologist regimen",
        ],
        "concept_boosts": {"Descriptor_Comedo": 1.1, "Descriptor_Pustule": 0.75, "Descriptor_Papule": 0.65, "Descriptor_Scar": 0.35},
        "meta_locations": {"Face", "Chest", "Back", "Neck"},
        "meta_symptoms": {"pain": 0.08, "redness": 0.10},
    },
    {
        "id": "cond-parasitic",
        "main_class": "Infectious Disorders",
        "sub_class": "Infectious skin conditions -Parasitic",
        "name": "Parasitic Infestation (e.g., Scabies)",
        "nameHi": "संभावित परजीवी संक्रमण (स्केबीज)",
        "shortExplanation": "Intensely pruritic papules, burrows, or crusted excoriations often worsening at night or in skin folds.",
        "shortExplanationHi": "तेज खुजली वाले छोटे दाने और खरोंच के निशान, जो अक्सर रात में बढ़ जाते हैं।",
        "characteristics": [
            "Intensely itchy papules or burrows between fingers, wrists, waist, or folds",
            "Often spreads among close household contacts",
            "Requires physician-prescribed topical antiparasitic guidance",
        ],
        "concept_boosts": {"Descriptor_Burrow": 1.2, "Descriptor_Excoriation": 0.65, "Descriptor_Papule": 0.45},
        "meta_locations": {"Hands", "Arms", "Legs", "Chest", "Back"},
        "meta_symptoms": {"itching": 0.22, "spreading": 0.12},
    },
    {
        "id": "cond-bacterial",
        "main_class": "Infectious Disorders",
        "sub_class": "Infectious skin conditions -Bacterial",
        "name": "Bacterial Skin Infection (Impetigo / Folliculitis)",
        "nameHi": "संभावित बैक्टीरियल त्वचा संक्रमण",
        "shortExplanation": "Honey-crusted erosions, localized pustules, warm erythematous swelling, or superinfected sores.",
        "shortExplanationHi": "पीली पपड़ी, दाने/मवाद या गर्म लाल सूजन वाले घाव जिनमें डॉक्टर द्वारा एंटीबायोटिक जांच जरूरी होती है।",
        "characteristics": [
            "Pustules, golden-yellow crusting, tenderness, or expanding localized warmth",
            "Watch for systemic fever or rapidly expanding red streaks",
            "Requires physician evaluation for targeted antibacterial therapy",
        ],
        "concept_boosts": {"Descriptor_Pustule": 0.90, "Descriptor_Crust": 0.80, "Descriptor_Abscess": 0.85, "Descriptor_Erythema": 0.40},
        "meta_locations": {"Face", "Legs", "Arms", "Hands", "Feet", "Back", "Other"},
        "meta_symptoms": {"pain": 0.16, "swelling": 0.14, "redness": 0.10},
    },
    {
        "id": "cond-viral",
        "main_class": "Infectious Disorders",
        "sub_class": "Infectious skin conditions -Viral",
        "name": "Viral Skin Condition (Herpes / Warts / Molluscum)",
        "nameHi": "संभावित वायरल त्वचा संक्रमण (हर्पीज / मस्से)",
        "shortExplanation": "Clustered painful/burning vesicles, umbilicated papules, or hyperkeratotic verrucous (warty) growths.",
        "shortExplanationHi": "गुच्छेदार जलन वाले छोटे छाले (वेसिकल्स) या उभरे हुए वायरल दाने/मस्से।",
        "characteristics": [
            "Clustered blisters on an erythematous base OR discrete rough verrucous papules",
            "May involve tingling, burning pain, or localized spread via autoinoculation",
            "Consult a doctor early — antivirals work best within 48-72 hours for herpes zoster/simplex",
        ],
        "concept_boosts": {"Descriptor_Vesicle": 1.0, "Descriptor_Warty": 0.85, "Descriptor_Umbilicated": 0.95, "Descriptor_Papule": 0.35},
        "meta_locations": {"Face", "Neck", "Chest", "Back", "Hands", "Arms"},
        "meta_symptoms": {"burning": 0.18, "pain": 0.14},
    },
    {
        "id": "cond-hair",
        "main_class": "Skin Appendages Disorders",
        "sub_class": "Hair Disorders",
        "name": "Hair & Scalp Follicular Disorder (Alopecia / Seborrhea)",
        "nameHi": "बालों व स्कैल्प से जुड़ी समस्या (एलोपेसिया / सेबोरिया)",
        "shortExplanation": "Localized hair thinning, patchy hair loss, perifollicular inflammation, or scaling along hair-bearing skin.",
        "shortExplanationHi": "स्कैल्प या बालों वाले हिस्से में पैच में बाल झड़ना, सूजन या पपड़ी बनना।",
        "characteristics": [
            "Concentrated along scalp, beard, or eyebrow zones",
            "Can be non-scarring (alopecia areata, telogen) or fungal/inflammatory tinea capitis",
            "Avoid steroid oils before dermoscopic check to preserve follicle health",
        ],
        "concept_boosts": {"Body_part_Head Scalp": 0.95, "Descriptor_Scale": 0.35, "Descriptor_Papule": 0.25},
        "meta_locations": {"Scalp", "Face"},
        "meta_symptoms": {"itching": 0.10},
    },
    {
        "id": "cond-leprosy",
        "main_class": "Infectious Disorders",
        "sub_class": "Infectious skin conditions -Leprosy",
        "name": "Hypopigmented Patch — Check Nerve Sensation (Doctor Screen)",
        "nameHi": "कम रंग वाला दाग — संवेदना जांच आवश्यक (डॉक्टर से दिखाएं)",
        "shortExplanation": "Pale or slightly erythematous macular/plaque patch that merits in-person testing of fine touch/temperature sensation.",
        "shortExplanationHi": "हल्का सफेद या लाल चपटा दाग जिसके लिए डॉक्टर द्वारा स्पर्श संवेदना (sensation) की जांच करानी चाहिए।",
        "characteristics": [
            "Flat or mildly raised hypopigmented patch persisting for weeks/months",
            "In-person clinical sensory check differentiates benign hypopigmentation from Hansen's",
            "Completely curable when diagnosed and treated promptly by a physician",
        ],
        "concept_boosts": {
            "Descriptor_White (Hypopigmentation)": 0.55,
            "Descriptor_Macule": 0.65,
            "Descriptor_Atrophy": 0.55,
            "Descriptor_Plaque": -0.60,
            "Descriptor_Scale": -0.50,
        },
        "require_subclass_when_missing": True,
        "meta_locations": {"Arms", "Legs", "Face", "Back", "Other"},
        "meta_symptoms": {"chronic": 0.15},
    },
    {
        "id": "cond-neoplasm",
        "main_class": "Neoplasms and tumors",
        "sub_class": "Neoplasms and tumors",
        "name": "Pigmented / Nodular Lesion (Priority Specialist Evaluation)",
        "nameHi": "उभरी हुई / गहरी गांठ या तिल (तुरंत डॉक्टर जांच सलाह)",
        "shortExplanation": "Discrete nodule, ulcerating growth, or changing pigmented lesion requiring prompt in-person dermoscopic inspection by a dermatologist.",
        "shortExplanationHi": "त्वचा पर बदलता हुआ गहरा दाग, गांठ या न भरने वाला घाव जिसके लिए विशेषज्ञ से सीधी जांच जरूरी है।",
        "characteristics": [
            "Localized nodule, pearly/warty growth, or non-healing ulcerated margin",
            "Dermoscopy / biopsy is the clinical gold standard to rule out malignancy",
            "Do not ignore asymmetry, border irregularity, rapid growth, or bleeding",
        ],
        "concept_boosts": {"Descriptor_Nodule": 0.90, "Descriptor_Ulcer": 0.90, "Descriptor_Exophytic/Fungating": 1.0, "Descriptor_Warty": 0.60, "Descriptor_Brown (Hyperpigmentation)": 0.45},
        "meta_locations": {"Face", "Neck", "Back", "Arms", "Legs", "Other"},
        "meta_symptoms": {"spreading": 0.10},
    },
    {
        "id": "cond-keratotic",
        "main_class": "Keratanisation Disorders",
        "sub_class": "Keratanisation Disorders",
        "name": "Keratinisation / Hyperkeratotic Condition",
        "nameHi": "केराटिनाइजेशन / मोटी खुरदरी त्वचा स्थिति",
        "shortExplanation": "Thickened stratum corneum, palmar-plantar fissuring, or chronic scaly keratosis affecting friction areas.",
        "shortExplanationHi": "हथेलियों या तलवों की त्वचा का अत्यधिक मोटा होना, दरारें पड़ना या खुरदरापन।",
        "characteristics": [
            "Hyperkeratotic thickening, painful skin fissures, and dense scaling",
            "Often concentrated on palms, soles, or extensor extremities",
            "Requires urea/salicylic barrier emollients evaluated by a physician",
        ],
        "concept_boosts": {"Descriptor_Hyperkeratotic plaques": 1.0, "Descriptor_Fissure": 0.95, "Descriptor_Scale": 0.50},
        "meta_locations": {"Hands", "Feet", "Legs", "Arms"},
        "meta_symptoms": {"pain": 0.12},
    },
]

_MODEL_STATE: Optional[Dict[str, Any]] = None
_AUTO_DOWNLOAD_ATTEMPTED: bool = False
DEFAULT_WEIGHTS_URL = os.environ.get(
    "BYTEMED_CKPT_URL",
    "https://huggingface.co/spaces/OmkarRaj/bytemed-ml/resolve/main/CBM_ByteMed_finetuned.pth",
)


def _is_valid_checkpoint(path: str) -> bool:
    """Checks that checkpoint exists and is a real binary model (>5 MB), not a Git LFS pointer."""
    try:
        return os.path.isfile(path) and os.path.getsize(path) > 5_000_000
    except OSError:
        return False


def _try_download_finetuned_weights() -> bool:
    """Attempts a one-time download of the hosted Swin-CBM checkpoint when missing locally."""
    global _AUTO_DOWNLOAD_ATTEMPTED
    if _AUTO_DOWNLOAD_ATTEMPTED:
        return False
    _AUTO_DOWNLOAD_ATTEMPTED = True

    if os.environ.get("BYTEMED_AUTO_DOWNLOAD_WEIGHTS", "true").lower() == "false":
        return False

    os.makedirs(os.path.dirname(FINETUNED_CKPT_PATH), exist_ok=True)
    part_path = FINETUNED_CKPT_PATH + ".part"
    try:
        print(f"[ByteMed ML] Local checkpoint not found; downloading Swin-CBM weights from {DEFAULT_WEIGHTS_URL}...")
        req = urllib.request.Request(
            DEFAULT_WEIGHTS_URL,
            headers={"User-Agent": "ByteMed-ML-Service/1.1"},
        )
        with urllib.request.urlopen(req, timeout=180) as resp, open(part_path, "wb") as out_f:
            while True:
                chunk = resp.read(1024 * 1024)
                if not chunk:
                    break
                out_f.write(chunk)
        if _is_valid_checkpoint(part_path):
            os.replace(part_path, FINETUNED_CKPT_PATH)
            print(f"[ByteMed ML] Downloaded Swin-CBM weights cleanly to {FINETUNED_CKPT_PATH}")
            return True
    except Exception as exc:
        print(f"[ByteMed ML] Automatic weight download unavailable: {exc}")
    finally:
        if os.path.exists(part_path):
            try:
                os.remove(part_path)
            except OSError:
                pass
    return False


ROOT_CKPT_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "CBM_ByteMed_finetuned.pth")


def get_model_state() -> Dict[str, Any]:
    global _MODEL_STATE
    if _MODEL_STATE is None:
        # On Hugging Face ZeroGPU Spaces, keep model execution on CPU inside the web process so
        # API requests never hit ZeroGPU CUDA main-process init blocks or X-IP-Token rate limits.
        force_cpu = _IS_HF_SPACE or os.environ.get("BYTEMED_FORCE_CPU", "").lower() == "true"
        device = torch.device("cpu") if force_cpu else torch.device("cuda" if torch.cuda.is_available() else "cpu")
        if _is_valid_checkpoint(FINETUNED_CKPT_PATH):
            ckpt = FINETUNED_CKPT_PATH
        elif _is_valid_checkpoint(ROOT_CKPT_PATH):
            ckpt = ROOT_CKPT_PATH
        elif _is_valid_checkpoint(DEFAULT_CBM_TYPE2_CKPT):
            ckpt = DEFAULT_CBM_TYPE2_CKPT
        elif _try_download_finetuned_weights() and _is_valid_checkpoint(FINETUNED_CKPT_PATH):
            ckpt = FINETUNED_CKPT_PATH
        else:
            raise FileNotFoundError(
                "No valid Swin-CBM checkpoint found locally. Place CBM_ByteMed_finetuned.pth at "
                f"{FINETUNED_CKPT_PATH} (or CBM_SC_MC_type2.pth at {DEFAULT_CBM_TYPE2_CKPT}), "
                f"or set BYTEMED_CKPT_URL / publish release asset at {DEFAULT_WEIGHTS_URL}."
            )
        _MODEL_STATE = load_cbm_bundle(ckpt, device)
        _MODEL_STATE["device"] = device
        _MODEL_STATE["transform"] = get_val_transform()
    return _MODEL_STATE


def check_image_quality(pil_img: Image.Image) -> Dict[str, Any]:
    """Computes objective focus sharpness (edge energy) & exposure metrics without OpenCV."""
    w, h = pil_img.size
    gray = np.asarray(pil_img.convert("L").resize((256, 256)), dtype=np.float32)
    dx = np.diff(gray, axis=1)
    dy = np.diff(gray, axis=0)
    edge_var = float(0.5 * (np.var(dx) + np.var(dy)))
    mean_lum = float(np.mean(gray))

    reasons = []
    if w < 120 or h < 120:
        reasons.append("Resolution too low (<120px)")
    if edge_var < 18.0:
        reasons.append(f"Image appears blurry or flat (sharpness={edge_var:.1f})")
    if mean_lum < 22.0:
        reasons.append("Image is severely underexposed / too dark")
    elif mean_lum > 242.0:
        reasons.append("Image is severely overexposed / washed out")

    quality = "Unclear" if len(reasons) > 0 else ("Fair" if edge_var < 45.0 else "Good")
    return {
        "imageQuality": quality,
        "blurScore": round(edge_var, 2),
        "brightness": round(mean_lum, 1),
        "reasons": reasons,
    }


def map_concepts_to_abnormalities(concept_probs: Dict[str, float]) -> List[dict]:
    def group_status(keys: List[str], name: str, name_hi: str, desc_pos: str, desc_neg: str):
        scores = [(k.replace("Descriptor_", ""), concept_probs.get(k, 0.0)) for k in keys]
        best_name, best_p = max(scores, key=lambda x: x[1])
        status = "Detected" if best_p >= 0.38 else ("Possible" if best_p >= 0.20 else "Not Observed")
        explanation = (
            f"{desc_pos} (CBM Visual Cue: {best_name} = {round(best_p * 100)}%)"
            if status != "Not Observed"
            else desc_neg
        )
        return {
            "id": f"abn-{name.lower().replace(' ', '-')}",
            "name": name,
            "nameHi": name_hi,
            "status": status,
            "explanation": explanation,
        }

    return [
        group_status(
            ["Descriptor_Erythema", "Descriptor_Telangiectasia", "Descriptor_Salmon"],
            "Redness",
            "लालिमा / सूजन रंग (Redness)",
            "Erythematous or darkened inflammatory tone detected along lesion surface.",
            "Strong erythema signal was not observed by the concept model.",
        ),
        group_status(
            ["Descriptor_Scale", "Descriptor_Hyperkeratotic plaques", "Descriptor_Xerosis", "Descriptor_Lichenification", "Descriptor_Crust"],
            "Scaling",
            "पपड़ी / सूखापन (Scaling)",
            "Surface scaling, dry flaking, or thickened hyperkeratotic texture detected.",
            "Significant epidermal scaling signal was not observed.",
        ),
        group_status(
            ["Descriptor_Pigmented", "Descriptor_Brown (Hyperpigmentation)", "Descriptor_White (Hypopigmentation)", "Descriptor_Gray", "Descriptor_Purpura/Petechiae"],
            "Skin discolouration",
            "त्वचा के रंग में बदलाव (Discolouration)",
            "Localized hyperpigmentation or hypopigmentation contrast relative to surrounding skin.",
            "Marked pigment shift was not strongly detected.",
        ),
        group_status(
            ["Descriptor_Edema", "Descriptor_Wheal", "Descriptor_Induration", "Descriptor_Abscess"],
            "Swelling",
            "सूजन / उभार (Swelling)",
            "Edematous elevation or indurated plaque thickening signal observed.",
            "Pronounced soft-tissue swelling cue was not observed.",
        ),
        group_status(
            ["Descriptor_Vesicle", "Descriptor_Bulla", "Descriptor_Pustule", "Descriptor_Erosion"],
            "Blisters",
            "छाले / फफोले (Blisters)",
            "Fluid-filled vesicular, pustular, or superficial erosive visual pattern observed.",
            "No vesicular or blistering morphology detected.",
        ),
        group_status(
            ["Descriptor_Plaque", "Descriptor_Papule", "Descriptor_Patch", "Descriptor_Nodule", "Descriptor_Macule", "Descriptor_Ulcer"],
            "Lesions",
            "घाव / धब्बे (Lesions)",
            "Discrete papular, plaque-like, macular, or nodular skin border identified.",
            "Discrete well-bounded lesion outline appears subtle.",
        ),
    ]


def score_conditions_multimodal(
    main_probs: Dict[str, float],
    sub_probs: Dict[str, float],
    concept_probs: Dict[str, float],
    patient_info: Dict[str, Any],
) -> List[dict]:
    location = str(patient_info.get("location") or "")
    duration = str(patient_info.get("duration") or "").lower()
    is_chronic = any(k in duration for k in ["month", "year", "chronic", "weeks"])

    scored = []
    for prof in CONDITION_KB:
        if not sub_probs and prof.get("require_subclass_when_missing"):
            continue
        # Base score from Vision Model probabilities (with compound sub-class fallback blending)
        base_vision = 0.65 * main_probs.get(prof["main_class"], 0.0)
        if sub_probs:
            sub_target = prof["sub_class"]
            sub_val = sub_probs.get(sub_target, 0.0)
            # Also capture compound DermaCon-IN multi-infection labels (e.g. 'Inflammatory + Bacterial')
            for sk, sv in sub_probs.items():
                if sk != sub_target and sub_target in sk:
                    sub_val += 0.5 * sv
            base_vision = 0.35 * main_probs.get(prof["main_class"], 0.0) + 0.55 * min(1.0, sub_val)

        # Clinical Visual Concept Alignment (96-dim CBM layer)
        concept_score = 0.0
        for cname, weight in prof["concept_boosts"].items():
            concept_score += weight * concept_probs.get(cname, 0.0)
        concept_score = min(0.45, concept_score * 0.25)

        # Patient Questionnaire Metadata Fusion
        meta_score = 0.0
        if location and location in prof["meta_locations"]:
            meta_score += 0.06
        sym_map = {
            "itching": patient_info.get("hasItching") == "yes",
            "pain": patient_info.get("hasPain") == "yes",
            "swelling": patient_info.get("hasSwelling") == "yes",
            "redness": patient_info.get("hasRedness") == "yes",
            "burning": patient_info.get("hasBurning") == "yes",
            "spreading": patient_info.get("isSpreading") == "yes",
            "chronic": is_chronic,
        }
        for key, delta in prof["meta_symptoms"].items():
            if sym_map.get(key):
                meta_score += delta

        raw_score = max(0.01, base_vision + concept_score + meta_score)
        scored.append((prof, raw_score, base_vision, concept_score, meta_score))

    scored.sort(key=lambda x: x[1], reverse=True)
    top_candidates = scored[:3]
    total = sum(item[1] for item in top_candidates) or 1.0

    results = []
    for rank_idx, (prof, raw_score, base_v, c_score, m_score) in enumerate(top_candidates):
        norm_pct = round((raw_score / total) * 100)
        top_main_conf = main_probs.get(prof["main_class"], 0.0)
        if (rank_idx == 0 and (norm_pct >= 45 or top_main_conf >= 0.45)):
            conf_label = "High Signal"
        elif norm_pct >= 28 or top_main_conf >= 0.25:
            conf_label = "Moderate Signal"
        else:
            conf_label = "Low Signal"

        results.append({
            "id": prof["id"],
            "name": prof["name"],
            "nameHi": prof["nameHi"],
            "shortExplanation": prof["shortExplanation"],
            "shortExplanationHi": prof["shortExplanationHi"],
            "confidenceLabel": conf_label,
            "confidenceScoreText": f"CBM AI Signal: {norm_pct}% match ({prof['main_class']})",
            "commonCharacteristics": prof["characteristics"],
            "isDemo": False,
        })

    return results


def _norm01(arr: np.ndarray) -> np.ndarray:
    lo = float(arr.min())
    hi = float(arr.max())
    if hi - lo < 1e-6:
        return np.zeros_like(arr, dtype=np.float32)
    return ((arr - lo) / (hi - lo)).astype(np.float32)


def generate_cbm_saliency_overlay(
    spatial_feats: torch.Tensor,
    concept_model: torch.nn.Module,
    label_model: torch.nn.Module,
    top_class_idx: int,
    orig_size: tuple,
) -> Optional[str]:
    """
    Computes an explainable Concept-Bottleneck Class Activation Map (CBM-CAM)
    over the Swin Transformer spatial feature grid and encodes a transparent
    RGBA heatmap overlay PNG matching the original image aspect ratio.
    """
    try:
        if spatial_feats.ndim != 3:
            return None

        linear_concept = next(
            (m for m in concept_model.fc.modules() if isinstance(m, torch.nn.Linear)),
            None,
        )
        energy_np = spatial_feats.norm(dim=-1).detach().cpu().numpy()

        if linear_concept is not None and hasattr(label_model, "fc"):
            w_label = label_model.fc.weight[top_class_idx].detach()
            cam_vec = torch.matmul(w_label, linear_concept.weight.detach())
            cls_np = torch.relu(torch.matmul(spatial_feats, cam_vec)).detach().cpu().numpy()
            heat_grid = 0.72 * _norm01(cls_np) + 0.28 * _norm01(energy_np)
        else:
            heat_grid = _norm01(energy_np)

        heat_grid = np.power(np.clip(_norm01(heat_grid), 0.0, 1.0), 1.35)

        orig_w, orig_h = max(1, int(orig_size[0])), max(1, int(orig_size[1]))
        scale = min(1.0, 360.0 / float(max(orig_w, orig_h)))
        out_w = max(64, int(round(orig_w * scale)))
        out_h = max(64, int(round(orig_h * scale)))

        heat_img = Image.fromarray((heat_grid * 255.0).astype(np.uint8), mode="L").resize(
            (out_w, out_h), Image.Resampling.BICUBIC
        )
        h = np.asarray(heat_img, dtype=np.float32) / 255.0

        # Smooth perceptually clear cyan -> amber -> crimson clinical heatmap colormap
        r = np.clip((h - 0.30) / 0.40, 0.0, 1.0) * 255.0
        g = np.where(
            h < 0.55,
            np.clip(h / 0.55, 0.0, 1.0) * 210.0,
            np.clip(1.0 - (h - 0.55) / 0.45, 0.0, 1.0) * 210.0,
        )
        b = np.clip(1.0 - (h - 0.15) / 0.45, 0.0, 1.0) * 220.0
        alpha = np.where(h < 0.18, 0.0, np.clip((h - 0.18) / 0.82, 0.0, 1.0) * 172.0)

        rgba = np.stack([r, g, b, alpha], axis=-1).astype(np.uint8)
        overlay = Image.fromarray(rgba, mode="RGBA")
        buf = io.BytesIO()
        overlay.save(buf, format="PNG", optimize=True)
        return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
    except Exception:
        return None


@app.get("/health")
def health():
    try:
        state = get_model_state()
    except FileNotFoundError as exc:
        return {
            "status": "OFFLINE",
            "error": str(exc),
            "expectedPaths": [FINETUNED_CKPT_PATH, DEFAULT_CBM_TYPE2_CKPT],
            "downloadUrl": DEFAULT_WEIGHTS_URL,
        }
    except Exception as exc:
        return {
            "status": "OFFLINE",
            "error": f"{type(exc).__name__}: {exc}",
        }
    return {
        "status": "ONLINE",
        "modelCheckpoint": os.path.basename(state["checkpoint_path"]),
        "device": str(state["device"]),
        "mainClasses": len(state["main_classes"]),
        "conceptDimensions": len(state["concepts"]),
        "hasSubClassHead": state["sublabel_model"] is not None,
    }


@app.post("/v1/derm/assess")
async def assess_skin_image(
    file: UploadFile = File(...),
    patientInfo: str = Form("{}"),
):
    try:
        raw_bytes = await file.read()
        with Image.open(io.BytesIO(raw_bytes)) as im:
            pil_img = im.convert("RGB")
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid or corrupted image file uploaded.")

    try:
        p_info = json.loads(patientInfo) if patientInfo else {}
    except Exception:
        p_info = {}

    try:
        state = get_model_state()
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    device = state["device"]
    quality = check_image_quality(pil_img)

    # 2-View TTA on CUDA GPU; fast 1-view inference on CPU (~1.3s vs ~2.7s) unless BYTEMED_CPU_TTA=true
    x_orig = state["transform"](pil_img)
    use_tta = device.type == "cuda" or os.environ.get("BYTEMED_CPU_TTA", "false").lower() == "true"
    if use_tta:
        x_flip = state["transform"](ImageOps.mirror(pil_img))
        x_batch = torch.stack([x_orig, x_flip], dim=0).to(device)
    else:
        x_batch = x_orig.unsqueeze(0).to(device)

    with torch.no_grad():
        backbone = state["concept_model"].backbone
        spatial_feats_batch = backbone.forward_features(x_batch)
        pooled_feats_batch = backbone.forward_head(spatial_feats_batch)
        c_logits_batch = state["concept_model"].fc(pooled_feats_batch)
        c_probs_batch = torch.sigmoid(c_logits_batch)
        c_probs_t = c_probs_batch.mean(dim=0, keepdim=True)
        c_logits_t = c_logits_batch.mean(dim=0, keepdim=True)

        main_logits_batch = state["label_model"](c_logits_batch) / max(state["temperature"], 1e-3)
        main_probs_t = torch.softmax(main_logits_batch.mean(dim=0, keepdim=True), dim=1)[0]

        top_main_idx = int(torch.argmax(main_probs_t).item())
        saliency_map_url = generate_cbm_saliency_overlay(
            spatial_feats_batch[0],
            state["concept_model"],
            state["label_model"],
            top_main_idx,
            pil_img.size,
        )

        sub_probs: Dict[str, float] = {}
        if state["sublabel_model"] is not None:
            sub_logits_batch = state["sublabel_model"](c_logits_batch) / max(state["temperature"], 1e-3)
            sub_probs_t = torch.softmax(sub_logits_batch.mean(dim=0, keepdim=True), dim=1)[0]
            sub_probs = {
                cls_name: float(sub_probs_t[i].item())
                for i, cls_name in enumerate(state["sub_classes"])
            }

    main_probs = {
        cls_name: float(main_probs_t[i].item())
        for i, cls_name in enumerate(state["main_classes"])
    }
    concept_probs = {
        cname: float(c_probs_t[0, i].item())
        for i, cname in enumerate(state["concepts"])
    }

    top_concepts = sorted(
        [(k, round(v, 3)) for k, v in concept_probs.items()],
        key=lambda item: item[1],
        reverse=True,
    )[:5]

    max_main_prob = max(main_probs.values()) if main_probs else 0.0
    emergency_flags = p_info.get("emergencyFlags") or []
    has_emergency = len(emergency_flags) > 0
    neoplasm_risk = main_probs.get("Neoplasms and tumors", 0.0) >= 0.15

    # OOD / Blur Uncertainty Abstention
    is_inconclusive = quality["imageQuality"] == "Unclear" or max_main_prob < 0.30
    reliability_status = "Unable to assess reliably" if is_inconclusive else "Real AI Vision Assessment (Swin-CBM)"

    uncertainty_warning = None
    if is_inconclusive:
        reasons_txt = "; ".join(quality["reasons"]) if quality["reasons"] else f"Low model confidence ({round(max_main_prob * 100)}%)"
        uncertainty_warning = (
            f"Safety Abstention Triggered: {reasons_txt}. Please retake a sharp daylight photograph 15–20 cm away or forward directly to a ByteMed physician."
        )

    possible_conditions = (
        []
        if is_inconclusive
        else score_conditions_multimodal(main_probs, sub_probs, concept_probs, p_info)
    )
    abnormalities = map_concepts_to_abnormalities(concept_probs)

    if has_emergency:
        next_steps = [
            "Seek immediate in-person emergency care or visit the nearest hospital ER.",
            "Call 112 / 108 / 911 if you have trouble breathing, facial swelling, or severe spreading pain.",
            "Do not wait for asynchronous image triage during acute systemic symptoms.",
        ]
    elif neoplasm_risk:
        next_steps = [
            "Priority Dermatologist Review Recommended: Visual patterns indicate a discrete lesion warranting in-person dermoscopy.",
            "Send this assessment directly to ByteMed verified dermatologists cleanly below.",
            "Monitor asymmetry, border changes, bleeding, or rapid diameter growth.",
        ]
    elif is_inconclusive:
        next_steps = [
            "Retake the photo in bright natural daylight without heavy zoom or filters.",
            "Ensure the affected skin region fills ~60% of the frame in crisp focus.",
            "Forward your photograph to a ByteMed dermatologist for direct visual review.",
        ]
    else:
        next_steps = [
            "Forward this AI assessment + photo to a verified ByteMed physician for treatment advice.",
            "Avoid unprescribed topical steroid creams before diagnosis (steroids can worsen fungal tinea).",
            "Monitor lesion borders, pain, fever, or spread over 48–72 hours.",
        ]

    model_id = os.path.basename(state["checkpoint_path"])
    return {
        "status": "Inconclusive" if is_inconclusive else "Completed",
        "isDemoData": False,
        "analysisSource": "REAL_ML",
        "modelName": f"Swin-CBM ({model_id})",
        "isEmergencyOverride": has_emergency or neoplasm_risk,
        "emergencyReasons": emergency_flags if has_emergency else (["Possible pigmented/nodular growth signal detected"] if neoplasm_risk else []),
        "imageQuality": quality["imageQuality"],
        "reliabilityStatus": reliability_status,
        "uncertaintyWarning": uncertainty_warning,
        "possibleConditions": possible_conditions,
        "abnormalities": abnormalities,
        "recommendedNextSteps": next_steps,
        "mainClassProbabilities": {k: round(v, 4) for k, v in sorted(main_probs.items(), key=lambda x: x[1], reverse=True)[:4]},
        "topConcepts": [{"name": k, "probability": v} for k, v in top_concepts],
        "saliencyMapUrl": saliency_map_url,
        "disclaimer": (
            f"REAL AI VISION PRE-SCREEN ({model_id}): Outputs reflect Swin Transformer + 96-Concept Bottleneck predictions combined with your symptom answers. This is clinical decision support and NOT a confirmed diagnosis."
        ),
    }


@app.get("/", response_class=HTMLResponse)
def root_status_page():
    return """
    <!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>ByteMed Swin-CBM Dermatology Inference API</title>
        <style>
          body { font-family: system-ui, sans-serif; max-width: 720px; margin: 48px auto; padding: 0 20px; color: #0f172a; background: #f8fafc; }
          .card { background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px; box-shadow: 0 4px 16px rgba(15, 23, 42, 0.05); }
          .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; background: #dcfce7; color: #166534; font-weight: 600; font-size: 12px; }
          code { background: #f1f5f9; padding: 2px 6px; border-radius: 6px; font-size: 13px; }
        </style>
      </head>
      <body>
        <div class="card">
          <span class="badge">ByteMed Swin-CBM Online</span>
          <h1>ByteMed Dermatology AI Inference API</h1>
          <p>FastAPI + Swin-Tiny 96-Concept Bottleneck inference engine is active.</p>
          <ul>
            <li>Health Check: <a href="/health"><code>GET /health</code></a></li>
            <li>Assessment API: <code>POST /v1/derm/assess</code></li>
            <li>OpenAPI Docs: <a href="/docs"><code>GET /docs</code></a></li>
          </ul>
        </div>
      </body>
    </html>
    """


if _IS_HF_SPACE and spaces is not None and os.environ.get("SPACES_ZERO_GPU", "").lower() in ("1", "true"):
    @spaces.GPU(duration=60)
    def _hf_zerogpu_ready() -> str:
        return "zerogpu-ready"


if _USING_GRADIO_SERVER:
    @app.api(name="health_status")
    def _gradio_health_api() -> Dict[str, Any]:
        return health()


if __name__ == "__main__":
    default_port = "7860" if _IS_HF_SPACE else "8000"
    target_port = int(os.environ.get("PORT", os.environ.get("ML_PORT", default_port)))
    if _USING_GRADIO_SERVER:
        app.launch(server_name="0.0.0.0", server_port=target_port)
    else:
        import uvicorn
        uvicorn.run(app, host="0.0.0.0", port=target_port)
