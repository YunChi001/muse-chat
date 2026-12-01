package com.yunchi.musechat

import androidx.core.content.FileProvider

// 独立子类，避免与其它插件声明的 androidx FileProvider 在清单合并时冲突。
class UpdateFileProvider : FileProvider()
