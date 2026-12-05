from functools import lru_cache
from io import BytesIO
import os
from pathlib import Path
from typing import Literal

import joblib
import pandas as pd
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from openai import AuthenticationError, OpenAI, OpenAIError, RateLimitError
from pydantic import BaseModel, ConfigDict, Field, model_validator
from faster_whisper import WhisperModel

app = FastAPI()
BASE_DIR = Path(__file__).resolve().parent
MODEL_PATH = BASE_DIR / "Mental_Health_Education_Model.pkl"
SPEECH_MODEL_DIR = BASE_DIR / "speech_models"
MAX_AUDIO_BYTES = 5_000_000
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")


class PredictionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    Study_Hours: float = Field(ge=0, le=24, allow_inf_nan=False)
    Age: int = Field(ge=1, le=120)
    Avg_Daily_Usage_Hours: float = Field(ge=0, le=24, allow_inf_nan=False)
    Daily_Unlocks: int = Field(ge=0, le=1000)
    Sleep_Hours_Per_Night: float = Field(ge=0, le=24, allow_inf_nan=False)
    Physical_Activity_Hours: float = Field(ge=0, le=24, allow_inf_nan=False)
    Stress_Level: int = Field(ge=1, le=4)
    Gender: Literal["Female", "Male"]
    Country_Grouped: Literal["Australia", "Canada", "India", "UK", "USA", "Other"]
    Academic_Level: Literal["High School", "Undergraduate", "Graduate"]
    Purpose_Of_Use: Literal["Education", "Entertainment", "Networking", "News"]
    Most_Used_Platform: Literal[
        "Facebook", "Instagram", "KakaoTalk", "LINE", "LinkedIn", "Snapchat",
        "TikTok", "Twitter", "VKontakte", "WeChat", "WhatsApp", "YouTube",
    ]


class PredictionOutput(BaseModel):
    predicted_mental_health_score: float = Field(allow_inf_nan=False)


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=1500)


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    messages: list[ChatMessage] = Field(min_length=1, max_length=12)

    @model_validator(mode="after")
    def last_message_is_user(self):
        if self.messages[-1].role != "user":
            raise ValueError("The last message must be from the user")
        return self


class ChatResponse(BaseModel):
    reply: str


class TranscriptionResponse(BaseModel):
    text: str


CHAT_INSTRUCTIONS = (
    "You are Ava, a warm, concise wellbeing companion in a student app. "
    "Help users reflect on feelings and daily habits with practical, low-pressure suggestions. "
    "Do not diagnose, interpret the prediction score as a clinical result, or claim to be a therapist. "
    "For persistent or severe distress, suggest a qualified health professional or trusted person. "
    "If the user describes immediate danger or self-harm, encourage immediate local emergency help "
    "and contacting a trusted person. Do not provide an unverified helpline number. "
    "Keep replies under 140 words, ask at most one gentle follow-up question, and avoid judgment."
)


@lru_cache
def get_model():
    return joblib.load(MODEL_PATH)


@lru_cache
def get_speech_model():
    snapshots = SPEECH_MODEL_DIR / "models--Systran--faster-whisper-tiny" / "snapshots"
    local_model = next((path.parent for path in snapshots.glob("*/model.bin")), None)
    return WhisperModel(
        str(local_model or "tiny"), device="cpu", compute_type="int8",
        download_root=str(SPEECH_MODEL_DIR),
    )


@app.post("/transcribe", response_model=TranscriptionResponse)
def transcribe(audio: UploadFile = File(...)) -> TranscriptionResponse:
    if (audio.content_type or "").split(";", 1)[0] not in {"audio/webm", "audio/ogg", "audio/mp4", "audio/wav", "audio/x-wav", "audio/flac"}:
        raise HTTPException(status_code=415, detail="Unsupported audio format.")
    contents = audio.file.read(MAX_AUDIO_BYTES + 1)
    if not contents:
        raise HTTPException(status_code=422, detail="The recording is empty. Try again.")
    if len(contents) > MAX_AUDIO_BYTES:
        raise HTTPException(status_code=413, detail="The recording is too long. Try a shorter message.")
    try:
        model = get_speech_model()
    except Exception as exc:
        raise HTTPException(status_code=503, detail="Speech model is unavailable. Try again later.") from exc
    try:
        segments, _ = model.transcribe(
            BytesIO(contents), beam_size=2, vad_filter=True,
            condition_on_previous_text=False,
        )
        text = " ".join(segment.text.strip() for segment in segments).strip()
    except Exception as exc:
        raise HTTPException(status_code=422, detail="Could not read this recording. Try again.") from exc
    if not text:
        raise HTTPException(status_code=422, detail="No speech was heard. Try again.")
    return TranscriptionResponse(text=text[:1500])


@app.get("/", include_in_schema=False)
def greet():
    return FileResponse(BASE_DIR / "index.html")


@app.post("/predict", response_model=PredictionOutput)
def predict(data: PredictionInput) -> PredictionOutput:
    model = get_model()
    features = pd.DataFrame(
        [data.model_dump()],
        columns=model.feature_names_in_,
    )
    score = float(model.predict(features)[0])
    return PredictionOutput(predicted_mental_health_score=round(score, 2))


def get_chat_provider():
    for provider, variable in (
        ("nvidia", "NVIDIA_API_KEY"),
        ("groq", "GROQ_API_KEY"),
        ("openai", "OPENAI_API_KEY"),
    ):
        key = os.getenv(variable)
        if key:
            return provider, key
    return None, None


@app.get("/chat/status")
def chat_status():
    provider, _ = get_chat_provider()
    return {"available": provider is not None, "provider": provider}


@app.post("/chat", response_model=ChatResponse)
def chat(data: ChatRequest) -> ChatResponse:
    provider, api_key = get_chat_provider()
    if not api_key:
        raise HTTPException(status_code=503, detail="AI chat is not configured yet.")
    try:
        base_urls = {
            "nvidia": "https://integrate.api.nvidia.com/v1",
            "groq": "https://api.groq.com/openai/v1",
            "openai": "https://api.openai.com/v1",
        }
        client = OpenAI(api_key=api_key, base_url=base_urls[provider], timeout=25.0, max_retries=1)
        messages = [message.model_dump() for message in data.messages]
        if provider == "nvidia":
            nvidia_model = os.getenv("NVIDIA_CHAT_MODEL", "nvidia/nemotron-3.5-lightning-30b-a3b")
            nvidia_options = (
                {"extra_body": {"chat_template_kwargs": {"enable_thinking": False}}}
                if nvidia_model == "nvidia/nemotron-3.5-lightning-30b-a3b" else {}
            )
            completion = client.chat.completions.create(
                model=nvidia_model,
                messages=[{"role": "system", "content": CHAT_INSTRUCTIONS}, *messages],
                max_tokens=512,
                stream=False,
                **nvidia_options,
            )
            reply = (
                (completion.choices[0].message.content or "").strip()
                if completion.choices else ""
            )
        else:
            response = client.responses.create(
                model=(
                    os.getenv("GROQ_CHAT_MODEL", "openai/gpt-oss-20b")
                    if provider == "groq" else os.getenv("OPENAI_CHAT_MODEL", "gpt-6-luna")
                ),
                instructions=CHAT_INSTRUCTIONS,
                input=messages,
                reasoning={"effort": "low"},
                max_output_tokens=400,
                store=False,
            )
            reply = response.output_text.strip()
        if not reply:
            raise HTTPException(status_code=502, detail="The AI service returned an empty reply.")
        return ChatResponse(reply=reply)
    except AuthenticationError as exc:
        raise HTTPException(status_code=503, detail="The AI service rejected its server API key.") from exc
    except RateLimitError as exc:
        raise HTTPException(status_code=429, detail="The AI service usage limit was reached. Try again later.") from exc
    except OpenAIError as exc:
        raise HTTPException(status_code=502, detail="The AI service is unavailable. Please try again.") from exc
