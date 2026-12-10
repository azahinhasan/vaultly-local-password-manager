package expo.modules.vaultlyautofill

import java.io.IOException
import java.io.InputStream
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.util.Timer
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.concurrent.schedule
import kotlin.concurrent.thread

/**
 * A tiny HTTP server for browser sync on the local network. It only moves
 * bytes: every request is handed to JS (which decrypts, checks and answers),
 * and the answer is written back. Bodies are end-to-end encrypted by JS, so
 * plain HTTP is fine here.
 */
class SyncServer(private val onRequest: (id: String, path: String, body: String) -> Unit) {
  private var server: ServerSocket? = null
  private val waiting = ConcurrentHashMap<String, Socket>()
  private val timer = Timer(true)

  val isRunning get() = server?.isClosed == false

  @Synchronized
  fun start(port: Int) {
    if (isRunning) return
    val socket = ServerSocket().apply {
      reuseAddress = true
      bind(InetSocketAddress(port))
    }
    server = socket
    thread(isDaemon = true, name = "vaultly-sync") {
      while (!socket.isClosed) {
        val client = try { socket.accept() } catch (e: IOException) { break }
        thread(isDaemon = true) { read(client) }
      }
    }
  }

  @Synchronized
  fun stop() {
    server?.close()
    server = null
    waiting.values.forEach { runCatching { it.close() } }
    waiting.clear()
  }

  fun respond(id: String, status: Int, body: String) {
    val client = waiting.remove(id) ?: return
    write(client, status, body)
  }

  private fun read(client: Socket) {
    try {
      client.soTimeout = 10_000
      val input = client.getInputStream().buffered()
      val request = readLine(input)?.split(" ") ?: return client.close()
      var length = 0
      while (true) {
        val line = readLine(input) ?: break
        if (line.isEmpty()) break
        val colon = line.indexOf(':')
        if (colon > 0 && line.substring(0, colon).trim().equals("Content-Length", ignoreCase = true)) {
          length = line.substring(colon + 1).trim().toIntOrNull() ?: 0
        }
      }
      if (request.size < 2 || request[0] != "POST" || length !in 0..MAX_BODY) {
        return write(client, 400, "{\"error\":\"bad request\"}")
      }
      val body = ByteArray(length)
      var read = 0
      while (read < length) {
        val n = input.read(body, read, length - read)
        if (n < 0) break
        read += n
      }
      val id = UUID.randomUUID().toString()
      waiting[id] = client
      // JS didn't answer in time (e.g. the app was closed): don't leave the browser hanging.
      timer.schedule(20_000) { respond(id, 503, "{\"error\":\"phone busy\"}") }
      onRequest(id, request[1], String(body, 0, read, Charsets.UTF_8))
    } catch (e: Exception) {
      runCatching { client.close() }
    }
  }

  private fun readLine(input: InputStream): String? {
    val bytes = StringBuilder()
    while (bytes.length < 8_192) {
      val b = input.read()
      if (b < 0) return if (bytes.isEmpty()) null else bytes.toString()
      if (b == '\n'.code) return bytes.toString().trimEnd('\r')
      bytes.append(b.toChar())
    }
    return null
  }

  private fun write(client: Socket, status: Int, body: String) {
    try {
      val bytes = body.toByteArray(Charsets.UTF_8)
      client.getOutputStream().apply {
        write(
          ("HTTP/1.1 $status OK\r\nContent-Type: application/json\r\n" +
            "Content-Length: ${bytes.size}\r\nConnection: close\r\n\r\n").toByteArray(Charsets.UTF_8)
        )
        write(bytes)
        flush()
      }
    } catch (_: Exception) {
    } finally {
      runCatching { client.close() }
    }
  }

  companion object {
    private const val MAX_BODY = 20 * 1024 * 1024

    /** The phone's Wi-Fi address (e.g. 192.168.1.5), or null when not on a local network. */
    fun localAddress(): String? =
      NetworkInterface.getNetworkInterfaces().toList()
        .filter { it.isUp && !it.isLoopback }
        .sortedByDescending { it.name.startsWith("wlan") }
        .flatMap { it.inetAddresses.toList() }
        .firstOrNull { it is Inet4Address && it.isSiteLocalAddress }
        ?.hostAddress
  }
}
