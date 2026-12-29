package net.localflix.share

import android.content.Context
import org.json.JSONObject
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.SocketTimeoutException
import java.net.URL

/** The LocalFlix computer this phone is paired with, and how to find one. See src/main/share.js. */
class Computer(context: Context) {
    private val prefs = context.getSharedPreferences("computer", Context.MODE_PRIVATE)
    val id get() = prefs.getString("id", "")!!
    val name get() = prefs.getString("name", "")!!
    val token get() = prefs.getString("token", "")!!
    val address get() = prefs.getString("address", "")!!
    val origin get() = "http://$address"
    val saved get() = token.isNotEmpty()

    fun forget() = prefs.edit().clear().apply()
    fun moved(address: String) = prefs.edit().putString("address", address).apply()

    /** Exchanges the code shown on the computer for this phone's own key. Throws with a message for the viewer. */
    fun pair(address: String, code: String, phone: String) {
        val r = request("http://$address/pair", JSONObject().put("code", code).put("name", phone).toString())
        prefs.edit().putString("id", r.getString("id")).putString("name", r.getString("name")).putString("token", r.getString("token")).putString("address", address).apply()
    }

    enum class Answer { READY, REFUSED, SILENT }

    fun check(at: String = address): Answer = try {
        val c = open("http://$at/hello")
        c.setRequestProperty("Cookie", "lfs=$token")
        when (c.responseCode) {
            200 -> if (JSONObject(c.inputStream.bufferedReader().readText()).optString("id") == id) Answer.READY else Answer.SILENT
            401 -> Answer.REFUSED
            else -> Answer.SILENT
        }
    } catch (_: Exception) { Answer.SILENT }

    private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply { connectTimeout = 4000; readTimeout = 6000; instanceFollowRedirects = false }

    private fun request(url: String, body: String): JSONObject {
        val c = try { open(url).apply { doOutput = true; outputStream.use { it.write(body.toByteArray()) }; responseCode } } catch (_: Exception) { throw Exception("No answer from this address. Check that LocalCast Share is switched on and both are in the same Wi-Fi.") }
        val text = (if (c.responseCode < 400) c.inputStream else c.errorStream)?.bufferedReader()?.readText().orEmpty()
        val json = try { JSONObject(text) } catch (_: Exception) { throw Exception("There is no LocalFlix at this address.") }
        if (c.responseCode >= 400) throw Exception(json.optString("error", "The computer refused the connection."))
        return json
    }

    companion object {
        private const val PORT = 8420
        private const val QUESTION = "localcast-share?"

        /** Asks the network who is there and reports every answer for about two seconds. */
        fun search(found: (id: String, name: String, address: String) -> Unit) {
            try {
                DatagramSocket().use { s ->
                    s.broadcast = true
                    s.soTimeout = 700
                    val everyone = NetworkInterface.getNetworkInterfaces().toList().filter { it.isUp && !it.isLoopback }.flatMap { it.interfaceAddresses }.mapNotNull { it.broadcast } + InetAddress.getByName("255.255.255.255")
                    repeat(3) {
                        for (to in everyone) try { s.send(DatagramPacket(QUESTION.toByteArray(), QUESTION.length, to, PORT)) } catch (_: Exception) { }
                        try {
                            while (true) {
                                val p = DatagramPacket(ByteArray(1024), 1024)
                                s.receive(p)
                                val j = try { JSONObject(String(p.data, 0, p.length)) } catch (_: Exception) { continue }
                                if (j.optString("app") == "localcast-share") found(j.optString("id"), j.optString("name"), "${p.address.hostAddress}:${j.optInt("port", PORT)}")
                            }
                        } catch (_: SocketTimeoutException) { }
                    }
                }
            } catch (_: Exception) { } // no network: the page keeps trying
        }
    }
}
