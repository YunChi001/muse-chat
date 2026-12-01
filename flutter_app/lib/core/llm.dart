/// OpenAI 兼容的流式对话（DeepSeek / 硅基流动 / 任意兼容服务）。
library;

import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

class ProviderPreset {
  const ProviderPreset(this.id, this.name, this.baseUrl, this.models, this.keyUrl);
  final String id;
  final String name;
  final String baseUrl;
  final List<String> models;
  final String keyUrl;
}

const List<ProviderPreset> kPresets = [
  ProviderPreset('deepseek', 'DeepSeek', 'https://api.deepseek.com/v1', ['deepseek-chat', 'deepseek-reasoner'],
      'https://platform.deepseek.com/api_keys'),
  ProviderPreset('siliconflow', '硅基流动', 'https://api.siliconflow.cn/v1',
      ['deepseek-ai/DeepSeek-V3', 'deepseek-ai/DeepSeek-R1', 'Qwen/Qwen2.5-72B-Instruct'], 'https://cloud.siliconflow.cn/account/ak'),
  ProviderPreset('custom', '自定义', '', [], ''),
];

ProviderPreset presetById(String id) => kPresets.firstWhere((p) => p.id == id, orElse: () => kPresets.last);

class ChatMsg {
  const ChatMsg(this.role, this.content, {this.image});
  final String role;
  final String content;

  /// data:image/...;base64,... （多模态，可选）
  final String? image;

  Map<String, Object?> toJson() => image == null
      ? {'role': role, 'content': content}
      : {
          'role': role,
          'content': [
            {'type': 'text', 'text': content},
            {
              'type': 'image_url',
              'image_url': {'url': image}
            },
          ]
        };
}

class StreamDelta {
  const StreamDelta({this.content, this.reasoning});
  final String? content;
  final String? reasoning;
}

class LlmError implements Exception {
  LlmError(this.message, {this.status});
  final String message;
  final int? status;
  @override
  String toString() => message;
}

String friendlyError(int status, String body) {
  if (status == 401) return 'API Key 无效或已过期（401）';
  if (status == 402) return '账户余额不足（402）';
  if (status == 404) return '模型或地址不存在（404），检查 Base URL 和模型名';
  if (status == 429) return '请求太频繁或额度用完了（429）';
  if (status >= 500) return '服务商暂时出错（$status），稍后再试';
  final m = RegExp(r'"message"\s*:\s*"([^"]+)"').firstMatch(body);
  return '请求失败（$status）${m != null ? '：${m.group(1)}' : ''}';
}

/// 解析一行 SSE `data:`；返回 null 表示忽略，[StreamDelta] 为增量。抛出 [_Done] 结束。
StreamDelta? parseSseLine(String line) {
  final l = line.trim();
  if (!l.startsWith('data:')) return null;
  final data = l.substring(5).trim();
  if (data == '[DONE]') throw const SseDone();
  try {
    final j = jsonDecode(data);
    final choices = (j is Map ? j['choices'] : null) as List?;
    if (choices == null || choices.isEmpty) return null;
    final d = (choices.first as Map)['delta'] as Map?;
    if (d == null) return null;
    final c = d['content'];
    final r = d['reasoning_content'] ?? d['reasoning'];
    if (c == null && r == null) return null;
    return StreamDelta(content: c is String ? c : null, reasoning: r is String ? r : null);
  } catch (_) {
    return null;
  }
}

class SseDone implements Exception {
  const SseDone();
}

class OpenAiClient {
  OpenAiClient({required this.baseUrl, required this.apiKey, required this.model, http.Client? client})
      : _client = client ?? http.Client();
  final String baseUrl;
  final String apiKey;
  final String model;
  final http.Client _client;

  Uri get _url {
    var b = baseUrl.trim();
    while (b.endsWith('/')) {
      b = b.substring(0, b.length - 1);
    }
    if (b.endsWith('/chat/completions')) return Uri.parse(b);
    return Uri.parse('$b/chat/completions');
  }

  Stream<StreamDelta> stream(List<ChatMsg> messages, {double temperature = 0.9, int maxTokens = 1200}) async* {
    if (apiKey.trim().isEmpty) throw LlmError('还没有填写 API Key（设置 → 模型）');
    final req = http.Request('POST', _url)
      ..headers['Authorization'] = 'Bearer ${apiKey.trim()}'
      ..headers['Content-Type'] = 'application/json'
      ..headers['Accept'] = 'text/event-stream'
      ..body = jsonEncode({
        'model': model,
        'stream': true,
        'temperature': temperature,
        'max_tokens': maxTokens,
        'messages': [for (final m in messages) m.toJson()],
      });
    final res = await _client.send(req).timeout(const Duration(seconds: 40));
    if (res.statusCode != 200) {
      final body = await res.stream.bytesToString();
      throw LlmError(friendlyError(res.statusCode, body), status: res.statusCode);
    }
    final lines = res.stream.transform(utf8.decoder).transform(const LineSplitter());
    try {
      await for (final line in lines) {
        final d = parseSseLine(line);
        if (d != null) yield d;
      }
    } on SseDone {
      return;
    }
  }

  /// 非流式（记忆提取等后台任务）。
  Future<String> complete(List<ChatMsg> messages, {double temperature = 0.4}) async {
    final buf = StringBuffer();
    await for (final d in stream(messages, temperature: temperature)) {
      if (d.content != null) buf.write(d.content);
    }
    return buf.toString();
  }
}
