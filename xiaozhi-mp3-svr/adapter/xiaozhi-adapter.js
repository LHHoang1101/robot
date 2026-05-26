/**
 * Xiaozhi Adapter - TƯƠNG THÍCH VỚI CODE ESP32 GỐC
 * Trả về RELATIVE PATH thay vì FULL URL (ESP32 tự ghép base_url)
 */

const express = require('express');
const axios = require('axios');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 5006;
const MP3_API_URL = process.env.MP3_API_URL || 'http://mp3-api:5555';
const LOCAL_MUSIC_DIR = path.join(__dirname, 'local_music');
const LOCAL_SONGS_FILE = path.join(LOCAL_MUSIC_DIR, 'song.json');

// CACHE ĐƠN GIẢN
const audioCache = new Map(); // {songId: Buffer}
const CACHE_MAX_SIZE = 10;
function normalizeText(text) {
    return (text || '')
        .toString()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^\w\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

function loadLocalSongs() {
    try {
        if (!fs.existsSync(LOCAL_SONGS_FILE)) {
            console.log('⚠️ No local song.json found');
            return [];
        }

        const raw = fs.readFileSync(LOCAL_SONGS_FILE, 'utf8');
        return JSON.parse(raw);
    } catch (err) {
        console.error('❌ Failed to load local songs:', err.message);
        return [];
    }
}

function findLocalSong(query) {
    const songs = loadLocalSongs();
    const q = normalizeText(query);
    console.log('LOCAL query normalized:', q);
console.log('LOCAL songs loaded:', songs);

    if (!q) return null;

    for (const song of songs) {
        const title = normalizeText(song.title);
        const artist = normalizeText(song.artist);
        const keywords = (song.keywords || []).map(normalizeText);

        if (
            title.includes(q) ||
            q.includes(title) ||
            artist.includes(q) ||
            q.includes(artist) ||
            keywords.some(k => k.includes(q) || q.includes(k))
        ) {
            const filePath = path.join(LOCAL_MUSIC_DIR, song.file);

            if (!fs.existsSync(filePath)) {
                console.error('❌ Local file not found:', filePath);
                return null;
            }

            return song;
        }
    }

    return null;
}
function stripId3v2(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 10) {
        return buffer;
    }

    // ID3 header = 49 44 33
    if (buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) {
        const tagSize =
            ((buffer[6] & 0x7f) << 21) |
            ((buffer[7] & 0x7f) << 14) |
            ((buffer[8] & 0x7f) << 7) |
            (buffer[9] & 0x7f);

        const totalSkip = 10 + tagSize;

        console.log(`Strip ID3v2 tag: ${totalSkip} bytes`);

        if (totalSkip > 0 && totalSkip < buffer.length) {
            return buffer.slice(totalSkip);
        }
    }

    return buffer;
}

app.get('/stream_pcm', async (req, res) => {
    try {
        const { song, artist = '' } = req.query;

        if (!song) {
            return res.status(400).json({ error: 'Missing song parameter' });
        }

        console.log(`🔍 Searching: "${song}" by "${artist}"`);
        const localSong = findLocalSong(song);

if (localSong) {
    console.log(`✅ Found LOCAL song: ${localSong.title} - ${localSong.artist}`);

    return res.json({
        title: localSong.title,
        artist: localSong.artist || 'Local',
        audio_url: `/local_audio?file=${encodeURIComponent(localSong.file)}`,
        lyric_url: '',
        thumbnail: '',
        duration: localSong.duration || 0,
        language: 'local'
    });
}

        const searchQuery = artist ? `${song} ${artist}` : song;
        const searchUrl = `${MP3_API_URL}/api/search?q=${encodeURIComponent(searchQuery)}`;
        
        const searchResponse = await axios.get(searchUrl, {
            timeout: 15000,
            headers: { 'User-Agent': 'Xiaozhi-Adapter/1.0' }
        });

        let songs = [];
        if (searchResponse.data.err === 0 && 
            searchResponse.data.data && 
            Array.isArray(searchResponse.data.data.songs)) {
            songs = searchResponse.data.data.songs;
        }

        if (songs.length === 0) {
            return res.status(404).json({
                error: 'Song not found',
                title: song,
                artist: artist || 'Unknown'
            });
        }

        // Lấy bài đầu tiên
        const topSongs = songs.slice(0, 1);
        console.log(`✅ Found ${topSongs.length} songs`);

        // ===== PRE-DOWNLOAD AUDIO =====
        const results = [];
        for (const songItem of topSongs) {
            const songId = songItem.encodeId;
            
            if (!songId) {
                console.log(`⚠️ Skipping song without ID: ${songItem.title}`);
                continue;
            }
            
            console.log(`🎵 Processing: ${songItem.title} (ID: ${songId})`);

            // Pre-download nếu chưa có trong cache
            if (!audioCache.has(songId)) {
                console.log(`⬇️ Pre-downloading audio for ${songId}...`);
                try {
                    const streamUrl = `${MP3_API_URL}/api/song/stream?id=${songId}`;
                    const audioResponse = await axios({
                        method: 'GET',
                        url: streamUrl,
                        responseType: 'arraybuffer',
                        maxRedirects: 5,
                        timeout: 120000,
                        headers: { 'User-Agent': 'Xiaozhi-Adapter/1.0' }
                    });

                    let audioBuffer = Buffer.from(audioResponse.data);
                    audioBuffer = stripId3v2(audioBuffer);
                    console.log(`✅ Downloaded ${audioBuffer.length} bytes`);

                    // Lưu vào cache
                    audioCache.set(songId, audioBuffer);

                    // Giới hạn cache size
                    if (audioCache.size > CACHE_MAX_SIZE) {
                        const firstKey = audioCache.keys().next().value;
                        audioCache.delete(firstKey);
                        console.log(`🗑️ Removed ${firstKey} from cache`);
                    }
                } catch (error) {
                    console.error(`❌ Failed to pre-download ${songId}: ${error.message}`);
                    continue;
                }
            } else {
                console.log(`✅ Using cached audio for ${songId}`);
            }

            // ===== QUAN TRỌNG: TRẢ VỀ RELATIVE PATH (ESP32 TỰ GHÉP BASE_URL) =====
            results.push({
                title: songItem.title || song,
                artist: songItem.artistsNames || artist || 'Unknown',
                // ✅ RELATIVE PATH - ESP32 sẽ tự ghép với base_url
                audio_url: `/proxy_audio?id=${songId}`,
                lyric_url: `/proxy_lyric?id=${songId}`,
                thumbnail: songItem.thumbnail || songItem.thumbnailM || '',
                duration: songItem.duration || 0,
                language: 'unknown'
            });
        }

        if (results.length === 0) {
            return res.status(500).json({ error: 'Failed to process any songs' });
        }

        // ===== FORMAT RESPONSE ĐƠN GIẢN - ESP32 GỐC CHỈ XỬ LÝ 1 BÀI =====
        const response = results[0];

        console.log(`✅ Returning song with RELATIVE paths`);
        console.log(`   Audio: ${response.audio_url}`);
        console.log(`   Lyric: ${response.lyric_url}`);
        
        res.json(response);

    } catch (error) {
        console.error('❌ Error:', error.message);
        res.status(500).json({ error: 'Internal server error' });
    }
});
app.get('/local_audio', (req, res) => {
    try {
        const { file } = req.query;

        if (!file) {
            return res.status(400).json({ error: 'Missing file parameter' });
        }

        const safeFile = path.basename(file);
        const filePath = path.join(LOCAL_MUSIC_DIR, safeFile);

        if (!fs.existsSync(filePath)) {
            return res.status(404).json({ error: 'Local audio file not found' });
        }

        console.log(`🎵 Serving LOCAL audio: ${safeFile}`);

        let audioBuffer = fs.readFileSync(filePath);
audioBuffer = stripId3v2(audioBuffer);

res.status(200);
res.set({
    'Content-Type': 'audio/mpeg',
    'Content-Length': audioBuffer.length,
    'Cache-Control': 'public, max-age=86400',
    'Accept-Ranges': 'none'
});

res.send(audioBuffer);
    } catch (error) {
        console.error('❌ Local audio error:', error.message);
        res.status(500).json({ error: 'Failed to serve local audio' });
    }
});
// ===== PROXY AUDIO TỪ CACHE =====
app.get('/proxy_audio', async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) {
            return res.status(400).send('Missing id parameter');
        }

        console.log(`🎵 Serving audio for song ID: ${id}`);

        // Lấy từ cache
        if (audioCache.has(id)) {
            const audioBuffer = audioCache.get(id);
            console.log(`✅ Serving ${audioBuffer.length} bytes from cache`);

            res.set({
                'Content-Type': 'audio/mpeg',
                'Content-Length': audioBuffer.length,
                'Accept-Ranges': 'bytes',
                'Cache-Control': 'public, max-age=86400'
            });

            res.send(audioBuffer);
        } else {
            // Nếu không có trong cache, download mới
            console.log(`⚠️ Not in cache, downloading...`);
            const streamUrl = `${MP3_API_URL}/api/song/stream?id=${id}`;
            
            const audioResponse = await axios({
                method: 'GET',
                url: streamUrl,
                responseType: 'arraybuffer',
                timeout: 120000
            });

            const audioBuffer = Buffer.from(audioResponse.data);
            audioCache.set(id, audioBuffer);

            res.set({
                'Content-Type': 'audio/mpeg',
                'Content-Length': audioBuffer.length,
                'Accept-Ranges': 'bytes'
            });

            res.send(audioBuffer);
        }

    } catch (error) {
        console.error('❌ Proxy audio error:', error.message);
        res.status(500).send('Failed to proxy audio');
    }
});

// ===== PROXY LYRIC =====
app.get('/proxy_lyric', async (req, res) => {
    try {
        const { id } = req.query;
        if (!id) {
            return res.status(400).send('Missing id parameter');
        }

        console.log(`📝 Serving lyric for song ID: ${id}`);

        const lyricUrl = `${MP3_API_URL}/api/lyric?id=${id}`;
        const response = await axios.get(lyricUrl, { timeout: 10000 });

        if (response.data && response.data.err === 0 && response.data.data) {
            const lyricData = response.data.data;
            
            if (lyricData.file) {
                const lyricContent = await axios.get(lyricData.file);
                res.set('Content-Type', 'text/plain; charset=utf-8');
                res.send(lyricContent.data);
            } else if (Array.isArray(lyricData.sentences)) {
                let lrcContent = '';
                lyricData.sentences.forEach(s => {
                    const words = s.words || [];
                    words.forEach(w => {
                        const time = w.startTime || 0;
                        const minutes = Math.floor(time / 60000);
                        const seconds = Math.floor((time % 60000) / 1000);
                        const ms = Math.floor((time % 1000) / 10);
                        lrcContent += `[${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(ms).padStart(2, '0')}]${w.data}\n`;
                    });
                });
                res.set('Content-Type', 'text/plain; charset=utf-8');
                res.send(lrcContent);
            } else {
                res.status(404).send('Lyric not found');
            }
        } else {
            res.status(404).send('Lyric not found');
        }

    } catch (error) {
        console.error('❌ Proxy lyric error:', error.message);
        res.status(404).send('Lyric not found');
    }
});

app.get('/health', (req, res) => {
    res.json({ 
        status: 'ok',
        cache_size: audioCache.size,
        cached_songs: Array.from(audioCache.keys())
    });
});

app.listen(PORT, () => {
    console.log('='.repeat(60));
    console.log(`🎵 Xiaozhi Adapter (ESP32 COMPATIBLE) on port ${PORT}`);
    console.log(`🔗 MP3 API: ${MP3_API_URL}`);
    console.log(`💾 Cache enabled (max ${CACHE_MAX_SIZE} songs)`);
    console.log(`✅ Returns RELATIVE PATHS (ESP32 auto-builds full URL)`);
    console.log('='.repeat(60));
});