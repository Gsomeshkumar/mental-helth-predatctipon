# Enable the AI chat with an NVIDIA API key

The prediction model and Ava chat are separate. Ava uses a hosted language model. The API key stays on the FastAPI server; visitors never need to enter it in the web page.

1. Get a key from the [NVIDIA model page](https://build.nvidia.com/nvidia/nemotron-3.5-lightning-30b-a3b/build). NVIDIA offers a free endpoint for prototyping, subject to its usage terms and limits.
2. In PowerShell, set the key for the current terminal session. Replace the placeholder with your own key:

   ```powershell
   $env:NVIDIA_API_KEY = "YOUR_NVIDIA_API_KEY"
   ```

3. From this project folder, start the server in the **same terminal**:

   ```powershell
   & "$env:LOCALAPPDATA\Programs\Python\Python312\python.exe" -m uvicorn main:app --reload
   ```

4. Open `http://127.0.0.1:8000/` and select **Ask Ava**. The default NVIDIA model is `nvidia/nemotron-3.5-lightning-30b-a3b`.

If a server is already running, stop it and start it from the terminal where you set the key. `http://127.0.0.1:8000/chat/status` should then show `"available": true` and `"provider": "nvidia"`.

Optional: set `$env:NVIDIA_CHAT_MODEL` to another NVIDIA text model that supports chat completions. Groq and OpenAI still work with `$env:GROQ_API_KEY` and `$env:OPENAI_API_KEY`. If multiple keys are set, the app uses NVIDIA first, then Groq, then OpenAI.

Chat messages are sent to the configured AI service when users press Send. This app keeps conversation history only in the current browser tab. Do not put a key in `index.html`, JavaScript, or a committed file. If a key has been pasted into a chat or otherwise shared, revoke it and create a new one before deploying the site.

In Ava's chat, **Voice on** reads the latest message and future replies aloud. **Listen** replays an individual reply, and **Stop speaking** stops playback. Speech uses the browser's available voices and does not require another API key. If voice controls say unavailable, try a browser or device with speech synthesis support.

The character artwork in `static/ava-idle.png` and `static/ava-speaking.png` is based on the supplied avatar image. The mouth alternates between the two frames while speech is playing; this is a visual talking effect, not phoneme-level lip sync.

The microphone button in Ava's message box records up to 20 seconds and sends the recording to this FastAPI server for local transcription with Faster-Whisper. Select the mic, allow browser microphone access, speak, select it again to stop, and review the transcript before pressing **Send**. Voice input stops when the chat closes or the tab is hidden. The speech model downloads into `speech_models/` on first use if it is not already present; this needs an internet connection once. The browser does not use its own speech recognition service, and no separate speech-to-text API key is required.
