# Plug-and-Play External Dermatology Datasets (`external_datasets/`)

Drop images from **SCIN**, **ISIC / HAM10000**, **DermNet**, **Fitzpatrick17k**, or anonymized doctor-verified cases into subfolders here, and run:

```bash
python finetune_cbm.py --extra-dir ./external_datasets
```

## Supported Auto-Mapped Folder Names
`model_def.py` (`resolve_external_class`) automatically maps `.jpg`, `.jpeg`, `.png`, and `.webp` files in folders matching any keyword below:

| Folder Name Examples | Mapped ByteMed `Sub_class` |
| --- | --- |
| `melanoma`, `bcc`, `scc`, `nevus`, `neoplasm`, `tumor` | Neoplasms and tumors |
| `fungal`, `tinea`, `ringworm`, `candidiasis` | Infectious skin conditions -Fungal |
| `bacterial`, `impetigo`, `cellulitis`, `folliculitis` | Infectious skin conditions -Bacterial |
| `viral`, `herpes`, `warts`, `molluscum` | Infectious skin conditions -Viral |
| `scabies`, `parasitic` | Infectious skin conditions -Parasitic |
| `leprosy` | Infectious skin conditions -Leprosy |
| `psoriasis`, `lichen` | Inflammatory skin diseases (Psoriasis and Lichenoid disorders) |
| `eczema`, `dermatitis`, `atopic` | Inflammatory skin diseases (Eczema and Dermatitis) |
| `urticaria` | Inflammatory skin diseases (Other) |
| `vitiligo`, `pigment`, `melasma` | Pigmentary Disorders |
| `acne`, `rosacea` | Sebacious Glands and Acneiform Disorders |
| `alopecia`, `hair` | Hair Disorders |
| `keratosis`, `keratin`, `ichthyosis` | Keratanisation Disorders |
| `healthy`, `normal` | No Definite Diagnosis |
