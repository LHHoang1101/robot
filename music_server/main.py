from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse
from urllib.parse import quote
import os

app = FastAPI()

MUSIC_DIR = "music"

SONGS = {
    "happy": {
        "title": "Happy Music",
        "artist": "local",
        "file": "1_convert.mp3"
    },
    "lofi": {
        "title": "Lofi Music",
        "artist": "local",
        "file": "lofi.mp3"
    },
    "demo": {
        "title": "Demo Music",
        "artist": "local",
        "file": "2_convert.mp3"
    },
    "relax": {
        "title": "Relax Music",
        "artist": "local",
        "file": "relax.mp3"
    }
}

SONG_ALIASES = {
    "happy": "happy",
    "nhac vui": "happy",
    "nhạc vui": "happy",
    "vui": "happy",
    "vui ve": "happy",
    "vui vẻ": "happy",
    "phat nhac vui": "happy",
    "phát nhạc vui": "happy",

    "lofi": "lofi",
    "nhac lofi": "lofi",
    "nhạc lofi": "lofi",
    "chill": "lofi",
    "nhac chill": "lofi",
    "nhạc chill": "lofi",
    "phat nhac chill": "lofi",
    "phát nhạc chill": "lofi",

    "demo": "demo",
    "bai demo": "demo",
    "bài demo": "demo",
    "nhac demo": "demo",
    "nhạc demo": "demo",
    "phat bai demo": "demo",
    "phát bài demo": "demo",

    "relax": "relax",
    "thu gian": "relax",
    "thư giãn": "relax",
    "nhac thu gian": "relax",
    "nhạc thư giãn": "relax",
    "phat nhac thu gian": "relax",
    "phát nhạc thư giãn": "relax",

    "music": "happy",
    "nhac": "happy",
    "nhạc": "happy",
    "bai hat": "happy",
    "bài hát": "happy",
    "phat nhac": "happy",
    "phát nhạc": "happy",
}


def normalize_song_name(song: str) -> str:
    key = song.lower().strip()
    return SONG_ALIASES.get(key, key)


def get_base_url(request: Request) -> str:
    # ESP32 truy cập bằng IP máy tính, ví dụ http://192.168.1.10:5005
    return str(request.base_url).rstrip("/")


@app.get("/")
def home():
    return {
        "message": "Music server is running",
        "songs": list(SONGS.keys()),
        "test": "/stream_pcm?song=happy"
    }


@app.get("/stream_pcm")
def stream_pcm(request: Request, song: str = "happy", artist: str = ""):
    key = normalize_song_name(song)

    if key not in SONGS:
        key = "happy"

    info = SONGS[key]
    base_url = get_base_url(request)

    audio_url = f"http://172.20.10.2:5005/audio/{quote(info['file'])}"

    return {
        "artist": info["artist"],
        "title": info["title"],
        "audio_url": audio_url,
        "lyric_url": ""
    }


@app.get("/audio/{filename}")
def get_audio(filename: str):
    path = os.path.join(MUSIC_DIR, filename)

    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail=f"Audio not found: {filename}")

    return FileResponse(
        path,
        media_type="audio/mpeg",
        headers={
            "Content-Disposition": "inline",
            "Accept-Ranges": "bytes"
        }
    )


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=5005)