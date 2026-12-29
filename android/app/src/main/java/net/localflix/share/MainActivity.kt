package net.localflix.share

import android.annotation.SuppressLint
import android.app.Activity
import android.content.pm.ApplicationInfo
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.KeyEvent
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import org.json.JSONObject
import kotlin.concurrent.thread

private const val CONNECT = "file:///android_asset/connect.html"

/**
 * Three layers, like the desktop's windows: the LocalFlix pages, mpv's picture, and the player's controls.
 * Pages come from the computer; this app adds finding it, pairing, and playing with mpv.
 */
class MainActivity : Activity() {
    private lateinit var computer: Computer
    private lateinit var root: FrameLayout
    private lateinit var pages: WebView
    private lateinit var picture: SurfaceView
    private var controls: WebView? = null
    private var controlsReady = false
    private var session: String? = null
    private var mpv: Mpv? = null
    private var playing = false
    private var searching = false
    private var alive = true
    private var light = false
    private var tv = false // set up for a remote control instead of touch
    private lateinit var focus: AudioFocusRequest

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        computer = Computer(this)
        // A debug build can be started as on a TV: am start … --ez tv true
        tv = packageManager.hasSystemFeature("android.software.leanback") || (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0 && intent.getBooleanExtra("tv", false))
        if (tv) requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE
        volumeControlStream = AudioManager.STREAM_MUSIC
        focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MOVIE).build())
            .setOnAudioFocusChangeListener { if (it == AudioManager.AUDIOFOCUS_LOSS || it == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) mpv?.pause() }.build()

        root = FrameLayout(this)
        pages = webView()
        picture = SurfaceView(this).apply { visibility = View.GONE; holder.addCallback(surface) }
        root.addView(pages, MATCH_PARENT, MATCH_PARENT)
        root.addView(picture, MATCH_PARENT, MATCH_PARENT)
        setContentView(root)
        // The pages stay clear of the system bars and the keyboard; the player uses the whole screen.
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        root.setOnApplyWindowInsetsListener { _, insets ->
            if (!playing) {
                val m = pages.layoutParams as FrameLayout.LayoutParams
                if (Build.VERSION.SDK_INT >= 30) {
                    val i = insets.getInsets(android.view.WindowInsets.Type.systemBars() or android.view.WindowInsets.Type.displayCutout() or android.view.WindowInsets.Type.ime())
                    m.setMargins(i.left, i.top, i.right, i.bottom)
                } else @Suppress("DEPRECATION") m.setMargins(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
                pages.layoutParams = m
            }
            insets
        }
        if (Build.VERSION.SDK_INT >= 33) onBackInvokedDispatcher.registerOnBackInvokedCallback(android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT) { back() }
        connect()
    }

    /* ---------- the computer ---------- */
    private fun connect() {
        if (!computer.saved) { pages.loadUrl(CONNECT); return }
        thread {
            val answer = computer.check()
            runOnUiThread {
                if (!alive) return@runOnUiThread
                when (answer) {
                    Computer.Answer.READY -> openPages()
                    Computer.Answer.REFUSED -> forget()
                    Computer.Answer.SILENT -> pages.loadUrl(CONNECT) // the page starts a search
                }
            }
        }
    }

    private fun openPages() {
        val cookies = CookieManager.getInstance()
        cookies.removeAllCookies {
            cookies.setCookie(computer.origin, "lfs=${computer.token}; Path=/; HttpOnly; SameSite=Strict") { pages.loadUrl("${computer.origin}/index.html") }
        }
    }

    private fun forget() {
        computer.forget()
        closePlayer()
        CookieManager.getInstance().removeAllCookies(null)
        mpv?.close(); mpv = null // it holds the old key
        controls?.let { root.removeView(it); it.destroy() }
        controls = null; controlsReady = false
        pages.loadUrl(CONNECT)
        pages.clearHistory()
    }

    private val searchPageOpen get() = pages.url == CONNECT
    private fun search() {
        if (searching) return
        searching = true
        thread {
            while (alive && searching) {
                // The saved computer first: it may be back, or have a new address.
                if (computer.saved && computer.check() == Computer.Answer.READY) { runOnUiThread { searching = false; if (alive && searchPageOpen) openPages() }; break }
                Computer.search { id, name, address ->
                    if (computer.saved && id == computer.id && computer.check(address) == Computer.Answer.READY) computer.moved(address)
                    val c = JSONObject().put("name", name).put("address", address)
                    runOnUiThread { if (alive && searchPageOpen) pages.evaluateJavascript("computer($c)", null) }
                }
                Thread.sleep(1500)
                runOnUiThread { if (!searchPageOpen) searching = false }
            }
        }
    }

    /* ---------- web pages ---------- */
    @SuppressLint("SetJavaScriptEnabled")
    private fun webView() = WebView(this).apply {
        setBackgroundColor(Color.parseColor("#0b0c0e"))
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.allowContentAccess = false
        settings.textZoom = 100
        settings.useWideViewPort = tv // the pages choose their own width there
        settings.loadWithOverviewMode = tv
        isVerticalScrollBarEnabled = false
        overScrollMode = View.OVER_SCROLL_NEVER
        addJavascriptInterface(Bridge(), "LocalCast")
        webViewClient = object : WebViewClient() {
            // Only this app's page and the paired computer.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = !(request.url.toString() == CONNECT || (computer.saved && request.url.toString().startsWith("${computer.origin}/")))
            override fun onPageFinished(view: WebView, url: String) { if (view === controls && url.startsWith(computer.origin)) { controlsReady = true; startSession() } }
            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) { if (request.isForMainFrame && view === pages) view.loadUrl(CONNECT) else if (request.isForMainFrame) closePlayer() }
        }
    }

    private fun emit(view: WebView?, type: String, data: Any?) { view?.evaluateJavascript("window.lfEmit && lfEmit(${JSONObject.quote(type)}, ${data ?: "null"})", null) }
    private fun tell(type: String, data: Any?) = emit(controls, "player", JSONObject().put("type", type).put("data", data ?: JSONObject.NULL))

    /** What the pages may ask of the phone. Called on a WebView thread. */
    private inner class Bridge {
        @JavascriptInterface fun savedName() = computer.name
        @JavascriptInterface fun tv() = tv
        @JavascriptInterface fun version() = packageManager.getPackageInfo(packageName, 0).versionName ?: ""
        @JavascriptInterface fun search() = runOnUiThread { this@MainActivity.search() }
        @JavascriptInterface fun pair(address: String, code: String) {
            thread {
                try {
                    val phone = Settings.Global.getString(contentResolver, Settings.Global.DEVICE_NAME) ?: "${Build.MANUFACTURER} ${Build.MODEL}"
                    computer.pair(address, code, phone)
                    runOnUiThread { searching = false; if (alive) openPages() }
                } catch (e: Exception) { runOnUiThread { if (alive) pages.evaluateJavascript("error(${JSONObject.quote(e.message ?: "Not a valid address.")})", null) } }
            }
        }
        @JavascriptInterface fun disconnect() = runOnUiThread { forget() }
        @JavascriptInterface fun lost() = runOnUiThread { if (computer.saved) forget() }
        @JavascriptInterface fun theme(name: String) = runOnUiThread { light = name == "light"; bars() }
        @JavascriptInterface fun openPlayer(data: String) = runOnUiThread { this@MainActivity.openPlayer(data) }
        @JavascriptInterface fun closePlayer() = runOnUiThread { this@MainActivity.closePlayer() }
        @JavascriptInterface fun mpv(message: String) = runOnUiThread { if (playing) mpv?.handle(JSONObject(message)) }
    }

    /* ---------- player ---------- */
    private val surface = object : SurfaceHolder.Callback {
        override fun surfaceCreated(h: SurfaceHolder) { mpv?.attach(h.surface) }
        override fun surfaceChanged(h: SurfaceHolder, format: Int, w: Int, height: Int) { mpv?.resize(w, height) }
        override fun surfaceDestroyed(h: SurfaceHolder) { mpv?.detach() }
    }

    private fun openPlayer(data: String) {
        session = data
        playing = true
        if (mpv == null) mpv = Mpv(applicationContext, computer.origin, computer.token, ::tell)
        if (!tv) requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        getSystemService(AudioManager::class.java).requestAudioFocus(focus)
        picture.visibility = View.VISIBLE
        val c = controls ?: webView().also {
            it.setBackgroundColor(Color.TRANSPARENT)
            controls = it
            root.addView(it, MATCH_PARENT, MATCH_PARENT)
            it.loadUrl("${computer.origin}/player.html")
        }
        c.visibility = View.VISIBLE
        pages.visibility = View.INVISIBLE
        c.requestFocus() // the keys of a remote control go there
        bars()
        startSession()
    }

    private fun startSession() {
        val s = session ?: return
        if (!controlsReady) return
        session = null
        tell("window", JSONObject().put("pip", false).put("fullscreen", true))
        emit(controls, "player", JSONObject().put("type", "session").put("data", JSONObject(s)))
    }

    private fun closePlayer() {
        if (!playing) return
        playing = false
        session = null
        pages.visibility = View.VISIBLE
        pages.requestFocus()
        controls?.visibility = View.GONE
        picture.visibility = View.GONE
        if (!tv) requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        getSystemService(AudioManager::class.java).abandonAudioFocusRequest(focus)
        bars()
        emit(pages, "player:closed", null)
    }

    @Suppress("DEPRECATION")
    private fun bars() {
        val base = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        window.decorView.systemUiVisibility = base or when {
            playing -> View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            light -> View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            else -> 0
        }
        root.setBackgroundColor(if (light && !playing) Color.WHITE else Color.parseColor("#0b0c0e"))
        root.requestApplyInsets()
    }

    /* ---------- phone ---------- */
    override fun dispatchKeyEvent(e: KeyEvent): Boolean {
        if (!playing) return super.dispatchKeyEvent(e)
        val action = when (e.keyCode) {
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE, KeyEvent.KEYCODE_MEDIA_PLAY, KeyEvent.KEYCODE_MEDIA_PAUSE -> "toggle"
            KeyEvent.KEYCODE_MEDIA_REWIND -> "back"
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD -> "fwd"
            KeyEvent.KEYCODE_MEDIA_NEXT -> "next"
            KeyEvent.KEYCODE_MEDIA_PREVIOUS -> "prev"
            KeyEvent.KEYCODE_MEDIA_STOP -> "close"
            KeyEvent.KEYCODE_CAPTIONS -> "subs"
            else -> null
        } ?: return super.dispatchKeyEvent(e)
        if (e.action == KeyEvent.ACTION_DOWN) tell("key", action)
        return true
    }
    private fun back() {
        val view = if (playing) controls else pages
        view?.evaluateJavascript("window.lfBack ? lfBack() : false") { if (it != "true") { if (playing) closePlayer() else moveTaskToBack(true) } }
    }
    @Deprecated("Used before Android 13") @SuppressLint("GestureBackNavigation") override fun onBackPressed() = back()
    override fun onWindowFocusChanged(hasFocus: Boolean) { super.onWindowFocusChanged(hasFocus); if (hasFocus && playing) bars() }
    override fun onStop() { super.onStop(); mpv?.pause() }
    override fun onDestroy() {
        alive = false
        mpv?.close(); mpv = null
        controls?.destroy(); pages.destroy()
        super.onDestroy()
    }
}
