# Mental Health Prediction

A student wellbeing dashboard built with FastAPI, a trained scikit-learn model, and a responsive HTML/CSS/JavaScript frontend. The `/predict` endpoint estimates a dataset mental health score from a student's routine. It is not a diagnosis.

## Run locally

```powershell
python -m pip install -r requirements.txt
python -m uvicorn main:app --reload
```

Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) for the dashboard or [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs) for the API.

The API loads `Mental_Health_Education_Model.pkl`. The training script and aggregate model report are included. Student-level data and notebook outputs are kept out of this public repository. To retrain, place your locally held `Student Social Media And Mental Health Impact.csv` in the project folder and run `python train_model.py`.

## Ava chat and voice input

Ava's AI chat needs a server-side API key. Set `NVIDIA_API_KEY` in your terminal before starting Uvicorn; see [CHAT_SETUP.md](CHAT_SETUP.md) for details. Never put an API key in frontend files or Git history.

The mic sends a short recording to `/transcribe`, where Faster-Whisper transcribes it locally. The speech model downloads on first use into `speech_models/`, which is ignored by Git. Review the transcript before sending it to Ava. Text-to-speech uses the browser's available voices.

## API

- `POST /predict` — validated student inputs and a predicted score.
- `POST /transcribe` — short audio upload and editable transcript.
- `GET /chat/status` and `POST /chat` — Ava availability and conversation.
