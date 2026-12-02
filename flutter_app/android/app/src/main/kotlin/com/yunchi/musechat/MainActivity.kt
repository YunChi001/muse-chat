package com.yunchi.musechat

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.Display
import android.provider.Settings
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale
import androidx.core.content.FileProvider
import com.ryanheise.audioservice.AudioServiceActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File

// 继承 AudioServiceActivity：系统媒体会话（通知栏 / 锁屏 / ColorOS 流体云）由 audio_service 托管。
class MainActivity : AudioServiceActivity() {
    // 「另存为」：系统文件选择器（ACTION_CREATE_DOCUMENT）选好位置后把临时文件拷过去
    private var pendingSave: Pair<File, MethodChannel.Result>? = null

    @Deprecated("FlutterActivity 仍走 onActivityResult")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != 7302) return
        val p = pendingSave ?: return
        pendingSave = null
        val uri = data?.data
        if (resultCode != RESULT_OK || uri == null) {
            p.second.success(false)
            return
        }
        try {
            contentResolver.openOutputStream(uri)?.use { out -> p.first.inputStream().use { it.copyTo(out) } }
            p.second.success(true)
        } catch (e: Exception) {
            p.second.error("SAVE", e.message ?: "写入失败", null)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        requestMaxRefreshRate()
    }

    override fun onResume() {
        super.onResume()
        // ColorOS 等系统对未声明偏好的第三方应用常按 60Hz 跑；每次回前台都重新声明一次。
        requestMaxRefreshRate()
    }

    private fun currentDisplay(): Display? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) display
        else @Suppress("DEPRECATION") windowManager.defaultDisplay

    /// 选与当前分辨率相同、刷新率最高的显示模式，写进窗口属性（等同 flutter_displaymode 的 setHighRefreshRate）。
    private fun requestMaxRefreshRate() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        try {
            val d = currentDisplay() ?: return
            val cur = d.mode
            val best = d.supportedModes
                .filter { it.physicalWidth == cur.physicalWidth && it.physicalHeight == cur.physicalHeight }
                .maxByOrNull { it.refreshRate } ?: return
            val lp = window.attributes
            if (lp.preferredDisplayModeId != best.modeId || lp.preferredRefreshRate != best.refreshRate) {
                lp.preferredDisplayModeId = best.modeId
                lp.preferredRefreshRate = best.refreshRate
                window.attributes = lp
            }
        } catch (_: Exception) {
        }
    }

    // 通话页朗读：系统 TextToSpeech（中文）。speak 在读完 / 出错 / 被 stop 时才返回。
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private val ttsPending = HashMap<String, MethodChannel.Result>()

    private fun ensureTts(then: (Boolean) -> Unit) {
        if (tts != null) { then(ttsReady); return }
        tts = TextToSpeech(this) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            if (ttsReady) {
                tts?.language = Locale.SIMPLIFIED_CHINESE
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(id: String?) {}
                    override fun onDone(id: String?) { finishUtterance(id, true) }
                    @Deprecated("old api")
                    override fun onError(id: String?) { finishUtterance(id, false) }
                    override fun onStop(id: String?, interrupted: Boolean) { finishUtterance(id, false) }
                })
            }
            then(ttsReady)
        }
    }

    private fun finishUtterance(id: String?, ok: Boolean) {
        val r = synchronized(ttsPending) { ttsPending.remove(id ?: "") } ?: return
        runOnUiThread { r.success(ok) }
    }

    override fun onDestroy() {
        tts?.shutdown()
        tts = null
        super.onDestroy()
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "musechat/tts").setMethodCallHandler { call, result ->
            when (call.method) {
                "speak" -> ensureTts { ok ->
                    if (!ok) {
                        result.success(false)
                    } else {
                        val id = "u" + System.nanoTime()
                        synchronized(ttsPending) { ttsPending[id] = result }
                        tts?.setSpeechRate(((call.argument<Number>("rate") ?: 1.0).toFloat()))
                        tts?.setPitch(1.05f)
                        val r = tts?.speak(call.argument<String>("text") ?: "", TextToSpeech.QUEUE_FLUSH, null, id)
                        if (r != TextToSpeech.SUCCESS) finishUtterance(id, false)
                    }
                }
                "stop" -> {
                    tts?.stop()
                    val all = synchronized(ttsPending) { val c = ttsPending.values.toList(); ttsPending.clear(); c }
                    all.forEach { it.success(false) }
                    result.success(true)
                }
                else -> result.notImplemented()
            }
        }
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "musechat/files").setMethodCallHandler { call, result ->
            when (call.method) {
                "saveAs" -> {
                    val path = call.argument<String>("path")
                    val f = if (path != null) File(path) else null
                    if (f == null || !f.exists()) {
                        result.error("NO_FILE", "文件不存在", null)
                    } else {
                        pendingSave?.second?.success(false)
                        pendingSave = Pair(f, result)
                        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
                            .addCategory(Intent.CATEGORY_OPENABLE)
                            .setType(call.argument<String>("mime") ?: "application/json")
                            .putExtra(Intent.EXTRA_TITLE, call.argument<String>("name") ?: f.name)
                        try {
                            @Suppress("DEPRECATION")
                            startActivityForResult(intent, 7302)
                        } catch (e: Exception) {
                            pendingSave = null
                            result.error("SAVE", e.message ?: "无法打开文件选择器", null)
                        }
                    }
                }
                else -> result.notImplemented()
            }
        }
        // 系统通知：提醒 / 定时消息
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "musechat/notify").setMethodCallHandler { call, result ->
            try {
                when (call.method) {
                    "requestPermission" -> {
                        if (Build.VERSION.SDK_INT >= 33 && !Notifier.canPost(this)) {
                            requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS), 7301)
                        }
                        result.success(Notifier.canPost(this))
                    }
                    "show" -> {
                        Notifier.show(this, call.argument<Int>("id") ?: 0, call.argument<String>("title") ?: "", call.argument<String>("body") ?: "")
                        result.success(true)
                    }
                    "schedule" -> {
                        val at = (call.argument<Number>("at") ?: 0).toLong()
                        Notifier.schedule(this, call.argument<Int>("id") ?: 0, at, call.argument<String>("title") ?: "", call.argument<String>("body") ?: "")
                        result.success(true)
                    }
                    "cancel" -> {
                        Notifier.cancel(this, call.argument<Int>("id") ?: 0)
                        result.success(true)
                    }
                    else -> result.notImplemented()
                }
            } catch (e: Exception) {
                result.error("NOTIFY", e.message ?: e.javaClass.simpleName, null)
            }
        }
        // 性能诊断：屏幕刷新模式
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "musechat/perf").setMethodCallHandler { call, result ->
            try {
                when (call.method) {
                    "requestMaxRefreshRate" -> {
                        requestMaxRefreshRate()
                        result.success(true)
                    }
                    "display" -> {
                        val d = currentDisplay()
                        if (d == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
                            result.success(null)
                        } else {
                            result.success(
                                mapOf(
                                    "refreshRate" to d.refreshRate.toDouble(),
                                    "modeId" to d.mode.modeId,
                                    "preferredModeId" to window.attributes.preferredDisplayModeId,
                                    "modes" to d.supportedModes.map {
                                        "#${it.modeId} ${it.physicalWidth}×${it.physicalHeight}@${"%.0f".format(it.refreshRate)}Hz"
                                    },
                                )
                            )
                        }
                    }
                    else -> result.notImplemented()
                }
            } catch (e: Exception) {
                result.error("PERF", e.message ?: e.javaClass.simpleName, null)
            }
        }
        // 自更新：安装权限检查 / 跳设置 / 调起系统安装器 / 浏览器兜底
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "musechat/updater").setMethodCallHandler { call, result ->
            try {
                when (call.method) {
                    "apkPath" -> {
                        // 增量更新：本机已装 APK 路径，bspatch 拿它当旧包合成新包
                        result.success(applicationInfo.sourceDir)
                    }
                    "canInstall" -> {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            result.success(packageManager.canRequestPackageInstalls())
                        } else {
                            result.success(true)
                        }
                    }
                    "openInstallSettings" -> {
                        val intent = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName"))
                        } else {
                            Intent(Settings.ACTION_SECURITY_SETTINGS)
                        }
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        try {
                            startActivity(intent)
                        } catch (e: ActivityNotFoundException) {
                            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                        }
                        result.success(true)
                    }
                    "install" -> {
                        val path = call.argument<String>("path")
                        val file = if (path != null) File(path) else null
                        if (file == null || !file.exists()) {
                            result.error("NO_FILE", "安装包不存在", null)
                        } else {
                            val uri = FileProvider.getUriForFile(this, "$packageName.update_provider", file)
                            val intent = Intent(Intent.ACTION_VIEW)
                                .setDataAndType(uri, "application/vnd.android.package-archive")
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                            startActivity(intent)
                            result.success(true)
                        }
                    }
                    "openUrl" -> {
                        val url = call.argument<String>("url")
                        if (url.isNullOrEmpty()) {
                            result.success(false)
                        } else {
                            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
                            result.success(true)
                        }
                    }
                    else -> result.notImplemented()
                }
            } catch (e: Exception) {
                result.error("UPDATER", e.message ?: e.javaClass.simpleName, null)
            }
        }
    }
}
