package com.yunchi.musechat

import com.ryanheise.audioservice.AudioServiceActivity

// 继承 AudioServiceActivity：系统媒体会话（通知栏 / 锁屏 / ColorOS 流体云）由 audio_service 托管。
class MainActivity : AudioServiceActivity()
