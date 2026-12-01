import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'glass/glass.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setEnabledSystemUIMode(SystemUiMode.edgeToEdge);
  await GlassShaders.load();
  final glass = GlassController();
  glass.setBackground(kBuiltinBackgrounds.first);
  runApp(GlassScope(controller: glass, child: const MuseApp()));
}

class MuseApp extends StatelessWidget {
  const MuseApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: '星瞳 Muse',
      debugShowCheckedModeBanner: false,
      home: const GlassBackdrop(child: _Demo()),
    );
  }
}

class _Demo extends StatelessWidget {
  const _Demo();
  @override
  Widget build(BuildContext context) {
    return GlassScrollSignal(
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(16, 60, 16, 40),
        itemCount: 30,
        itemBuilder: (c, i) => Padding(
          padding: const EdgeInsets.only(bottom: 14),
          child: GlassPanel(
            padding: const EdgeInsets.all(18),
            child: Text('玻璃卡片 $i', style: TextStyle(color: glassFg(c), fontSize: 16)),
          ),
        ),
      ),
    );
  }
}
