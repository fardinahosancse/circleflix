package net.localflix.share

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.view.Surface
import dev.jdtech.mpv.MPVLib
import dev.jdtech.mpv.MPVLib.MpvEndFileReason.MPV_END_FILE_REASON_ERROR
import dev.jdtech.mpv.MPVLib.MpvEvent.MPV_EVENT_FILE_LOADED
import dev.jdtech.mpv.MPVLib.MpvFormat.MPV_FORMAT_DOUBLE
import dev.jdtech.mpv.MPVLib.MpvFormat.MPV_FORMAT_FLAG
import dev.jdtech.mpv.MPVLib.MpvFormat.MPV_FORMAT_STRING
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.File

/** mpv on the phone, spoken to with the same messages as on the desktop (src/main/player.js, src/main/mpv.js). */
class Mpv(context: Context, private val origin: String, token: String, private val tell: (type: String, data: Any?) -> Unit) : MPVLib.EventObserver {
    private val main = Handler(Looper.getMainLooper())
    private val mpv = MPVLib.create(context) ?: throw IllegalStateException("The player could not start.")
    private var surface = false
    private var pendingLoad: (() -> Unit)? = null
    private var lastTime = 0L
    private var closed = false
    private val latest = mutableMapOf<String, Any>() // the viewer's settings; mpv reports only changes, but each video starts with a fresh page

    init {
        val home = File(context.filesDir, "mpv").apply { mkdirs() }
        val font = File(home, "subfont.ttf") // for subtitles without a font of their own
        if (!font.exists()) listOf("Roboto-Regular.ttf", "DroidSans.ttf").map { File("/system/fonts", it) }.firstOrNull { it.exists() }?.copyTo(font)
        for ((k, v) in listOf(
            "config" to "yes", "config-dir" to home.path, "load-scripts" to "no", "ytdl" to "no", "osc" to "no", "osd-level" to "0", "input-default-bindings" to "no",
            "vo" to "gpu", "gpu-context" to "android", "opengl-es" to "yes", "hwdec" to "mediacodec,mediacodec-copy", "ao" to "audiotrack,opensles",
            "idle" to "yes", "force-window" to "no", "keep-open" to "yes", "sub-auto" to "no", "audio-file-auto" to "no", "slang" to "", "subs-with-matching-audio" to "yes",
            "cache" to "yes", "demuxer-max-bytes" to "96MiB", "demuxer-max-back-bytes" to "32MiB", "demuxer-readahead-secs" to "120", "network-timeout" to "20",
            "http-header-fields" to "Cookie: lfs=$token",
        )) mpv.setOptionString(k, v)
        mpv.init()
        mpv.addObserver(this)
        DOUBLES.forEach { mpv.observeProperty(it, MPV_FORMAT_DOUBLE) }
        FLAGS.forEach { mpv.observeProperty(it, MPV_FORMAT_FLAG) }
        (TEXT + JSON).forEach { mpv.observeProperty(it, MPV_FORMAT_STRING) }
    }

    /* ---------- picture ---------- */
    fun attach(s: Surface) {
        mpv.attachSurface(s)
        mpv.setOptionString("force-window", "yes")
        mpv.setPropertyString("vo", "gpu")
        surface = true
        pendingLoad?.invoke()
        pendingLoad = null
    }
    fun resize(w: Int, h: Int) { mpv.setPropertyString("android-surface-size", "${w}x$h") }
    fun detach() {
        surface = false
        mpv.setPropertyString("vo", "null")
        mpv.setPropertyString("force-window", "no")
        mpv.detachSurface()
    }

    /* ---------- commands from the page ---------- */
    fun handle(m: JSONObject) {
        when (m.getString("op")) {
            "load" -> {
                val url = own(m.getString("url")) ?: return tell("error", "This address cannot be played.")
                val load = {
                    val props = m.getJSONObject("props")
                    for (k in props.keys()) if (k in PROPS || k == "alang" || k == "slang") mpv.setPropertyString(k, text(props.get(k)))
                    mpv.setPropertyBoolean("pause", false)
                    mpv.command(arrayOf("loadfile", url, "replace", "-1", "start=%.2f".format(java.util.Locale.ROOT, m.optDouble("start", 0.0).coerceAtLeast(0.0))))
                    latest.forEach { (name, value) -> tell("prop", JSONObject().put("name", name).put("data", value)) }
                }
                if (surface) load() else pendingLoad = load // hardware decoding needs the picture area first
            }
            "set" -> if (m.getString("name") in PROPS) mpv.setPropertyString(m.getString("name"), text(m.get("value")))
            "command" -> { val a = m.getJSONArray("args"); val args = Array(a.length()) { a.getString(it) }; if (args.firstOrNull() in COMMANDS) mpv.command(args) }
            "sub" -> own(m.getString("url"))?.let { mpv.command(arrayOf("sub-add", it, if (m.optBoolean("select")) "select" else "auto", m.optString("title"), m.optString("lang"))) }
            "stop" -> { pendingLoad = null; mpv.command(arrayOf("stop")) }
        }
    }
    fun pause() = mpv.setPropertyBoolean("pause", true)

    // Only videos and subtitles of the paired computer.
    private fun own(url: String) = if (url.startsWith("/media/") && url.none { it <= ' ' }) origin + url else null
    private fun text(v: Any?): String = when (v) { true -> "yes"; false -> "no"; else -> v.toString() }

    fun close() { closed = true; mpv.removeObserver(this); mpv.destroy() }

    /* ---------- news from mpv, on its own thread ---------- */
    private fun prop(name: String, value: Any?) {
        if (name == "time-pos" && value != null) { // changes on every frame; ten updates a second are plenty
            val now = System.currentTimeMillis()
            if (now - lastTime < 100) return
            lastTime = now
        }
        val data = value ?: JSONObject.NULL
        main.post { if (name in PROPS) latest[name] = data }
        send("prop", JSONObject().put("name", name).put("data", data))
    }
    private fun send(type: String, data: Any?) { main.post { if (!closed) tell(type, data) } }

    override fun event(eventId: Int) { if (eventId == MPV_EVENT_FILE_LOADED) send("loaded", JSONObject()) }
    override fun eventEndFile(reason: Int, error: Int) { if (reason == MPV_END_FILE_REASON_ERROR) send("error", "This video could not be played. Check that the computer is still on and the file is still there, then try again.") }
    override fun eventProperty(property: String) = prop(property, null)
    override fun eventProperty(property: String, value: Long) = prop(property, value)
    override fun eventProperty(property: String, value: Double) = prop(property, if (value.isFinite()) value else null)
    override fun eventProperty(property: String, value: Boolean) = prop(property, value)
    override fun eventProperty(property: String, value: String) = prop(property, when {
        property in JSON -> try { JSONTokener(value).nextValue() } catch (_: Exception) { JSONArray() }
        value == "no" -> false // as the desktop's mpv reports it
        else -> value.toLongOrNull() ?: value
    })

    companion object {
        // The page may only do what a player needs; mpv also has commands that run programs or write files.
        private val PROPS = setOf("pause", "volume", "mute", "speed", "aid", "sid", "secondary-sid", "chapter", "sub-delay", "audio-delay", "sub-scale", "sub-pos",
            "sub-color", "sub-border-style", "panscan", "video-aspect-override", "video-rotate", "deinterlace", "brightness", "contrast", "saturation", "gamma",
            "ab-loop-a", "ab-loop-b", "loop-file", "af", "sub-ass-override", "sub-speed", "sub-outline-size", "sub-shadow-offset", "sub-margin-y")
        private val COMMANDS = setOf("seek", "frame-step", "frame-back-step", "sub-step", "stop")

        private val DOUBLES = listOf("time-pos", "duration", "volume", "speed", "chapter", "demuxer-cache-time", "cache-speed", "sub-delay", "audio-delay", "sub-scale", "sub-pos", "panscan",
            "video-rotate", "brightness", "contrast", "saturation", "gamma", "container-fps", "frame-drop-count", "video-bitrate", "ab-loop-a", "ab-loop-b", "sub-speed", "sub-outline-size")
        private val FLAGS = listOf("pause", "mute", "seeking", "paused-for-cache", "eof-reached", "seekable")
        private val TEXT = listOf("aid", "sid", "secondary-sid", "sub-color", "video-aspect-override", "deinterlace", "loop-file", "hwdec-current", "video-codec", "audio-codec-name", "media-title")
        private val JSON = listOf("track-list", "chapter-list", "video-params", "af")
    }
}
