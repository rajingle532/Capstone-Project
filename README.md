# ByteMed — Community-First Doctor-Patient Telehealth Platform

> **Capstone Project** | Collaborative Group Project

ByteMed is a collaborative telehealth and physician response platform designed to connect patients seeking medical guidance with verified healthcare professionals. The system combines natural language patient inquiry intake, automated clinical categorization, AI emergency safety triage, version-controlled medical advice, and real-time telehealth video rooms.

---

## 🌟 Key Features

### 1. Frictionless Patient Query Intake
* **Single-Paragraph Natural Language Description**: Patients don't need to guess medical specialties or craft clinical titles. They simply describe their symptoms in plain language.
* **AI Clinical Routing & Categorization**: The backend automatically classifies symptoms into appropriate specialties (*Cardiology, Dermatology, Neurology, Pediatrics, Orthopedics, General*) and synthesizes a concise clinical summary title for doctors.
* **Real-Time Emergency Safety Triage**: Continuously scans for critical symptoms (*e.g., chest pain, stroke, unconsciousness, severe bleeding*) to immediately display emergency care guidance (911/112 direct links) without delaying life-saving treatment.
* **Diagnostic Attachments**: Support for symptom photos and lab reports.

### 2. Verified Physician Command Center & 8-Bit Plus Rank
* **8-Bit Plus Rank Contribution Model**: Translates the *Byte* concept into an 8-bit reputation system (Plus 1 `+` through Plus 8 `++++++++` Master Contributor), measuring peer contributions, patient helpfulness, and response quality without conflating reputation with clinical credentials.
* **Credential Verification Pipeline**: Multi-stage verification workflow (*Submitted → Under Board Review → Verified*).
* **Live Availability & Atomic Locking**: Doctors toggle live consultation availability with server-side atomic locking to prevent double-booking.

### 3. Version-Tracked Medical Advice
* **Immutable Revision Audit Log**: When doctors revise previous guidance, new versions (`v1.0`, `v2.0`) are recorded to maintain complete clinical auditability.
* **Patient Helpfulness Feedback**: Patients can submit star ratings to recognize helpful physician advice.

### 4. Interactive Telehealth Consultation Room
* **Real-time Video Feed**: WebRTC/media device stream with fallback animated avatar.
* **Live Clinical Notes Panel**: Integrated side drawer for documenting advice and prescription instructions during calls.
* **Safe Session Teardown**: Atomic reservation release upon consultation conclusion with post-call feedback modal.

### 5. Community Contribution Leaderboard
* Global ranking of verified physicians across specialty tiers, showing Plus Ranks, patient ratings, and live consultation availability.

---

## 🛠️ Tech Stack

* **Frontend**: React 19, Vite, Tailwind CSS v4, Lucide React, React Router 7, Axios, Socket.IO Client
* **Backend**: Node.js, Express 5, Socket.IO, MongoDB, Mongoose, JWT, BcryptJS
* **Dermatology ML Microservice**: PyTorch, `timm` Swin-CBM (`CBM_ByteMed_finetuned.pth`), FastAPI, Uvicorn
* **Architecture**: Modular Monolith with Event-driven Domain Design + Real-Time WebRTC/ML Inference

---

## 🚀 Getting Started

### Prerequisites
* [Node.js](https://nodejs.org/) (v18 or higher)
* [Python](https://www.python.org/) (3.10–3.12 with PyTorch + FastAPI + Uvicorn + `timm` installed)
* [MongoDB](https://www.mongodb.com/) (running locally on port 27017 or a MongoDB Atlas URI)

### Quick Launch (All 3 Services on Windows)
```powershell
# First-time setup on a new PC (installs deps, creates backend/.env, checks ML weights, seeds DB):
.\setup_bytemed.ps1

# Optionally pull weights directly from a teammate's laptop over LAN Wi-Fi or USB path:
# .\setup_bytemed.ps1 -WeightsUrl "http://<TEAMMATE-IP>:9000/CBM_ByteMed_finetuned.pth"
# .\setup_bytemed.ps1 -WeightsFile "E:\CBM_ByteMed_finetuned.pth"

# Launch ML API (:8000), Backend (:5000), and Frontend (:5173):
.\start_bytemed.ps1
```

### Production Containerized Launch (Docker Compose)
```bash
# Ensure ml_service/weights/CBM_ByteMed_finetuned.pth exists locally, then:
docker compose up -d --build
docker compose exec backend npm run seed
```
Optional WebRTC TURN relay credentials (`METERED_TURN_API_URL` or `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`) and LLM keys (`GEMINI_API_KEY`, `OPENAI_API_KEY`, `GROQ_API_KEY`) can be passed cleanly via host `.env` or environment variables (see `backend/.env.example`).

For step-by-step **HTTPS + Cross-Network WebRTC TURN** deployment (`Render + Vercel`, `Caddy HTTPS + Coturn VPS`, or two-phone HTTPS testing), see [DEPLOYMENT.md](./DEPLOYMENT.md).

### Manual Installation & Launch

1. **Clone the repository:**
   ```bash
   git clone https://github.com/rajingle532/Capstone-Project.git
   cd Capstone-Project
   ```

2. **Start Dermatology ML Model API (Port 8000):**
   ```bash
   pip install -r ml_service/requirements.txt  # or torch timm fastapi uvicorn pillow numpy pandas python-multipart
   # Place CBM_ByteMed_finetuned.pth in ml_service/weights/ (or set BYTEMED_CKPT_URL to auto-download on startup)
   python ml_service/app.py                    # Auto-loads ml_service/weights/CBM_ByteMed_finetuned.pth
   ```

3. **Setup Backend (Port 5000):**
   ```bash
   cd backend
   npm install
   npm run seed   # Seeds demo accounts, queries, and verified doctors
   npm start      # Starts backend server on http://localhost:5000
   ```

4. **Setup Frontend (Port 5173):**
   ```bash
   cd ../frontend
   npm install
   npm run dev    # Starts Vite dev server on http://localhost:5173
   ```

---

## 👥 Demo Credentials

| Role | Email | Password | Details |
| :--- | :--- | :--- | :--- |
| **Patient** | `patient.alice@bytemed.com` | `password123` | Patient account for asking queries |
| **Doctor (Master)** | `doctor.smith@bytemed.com` | `password123` | Dr. Eleanor Smith (Plus 8 Master, Live Available) |
| **Doctor (Pending)** | `doctor.pending@bytemed.com` | `password123` | Pending admin license verification flow |

---

## 📄 License
This project is developed for educational and academic capstone demonstration purposes.

