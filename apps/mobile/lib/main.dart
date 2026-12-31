import 'package:flutter/material.dart';
import 'screens/home_shell.dart';
import 'screens/login_screen.dart';
import 'services/api_client.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const RestoraApp());
}

class RestoraApp extends StatefulWidget {
  const RestoraApp({super.key});

  @override
  State<RestoraApp> createState() => _RestoraAppState();
}

class _RestoraAppState extends State<RestoraApp> {
  final RestoraMobileClient _client = RestoraMobileClient();
  bool _booting = true;

  @override
  void initState() {
    super.initState();
    _client.init().whenComplete(() {
      if (mounted) setState(() => _booting = false);
    });
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Restora',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(0xFFC2410C)),
        useMaterial3: true,
      ),
      home: _booting
          ? const Scaffold(body: Center(child: CircularProgressIndicator()))
          : _client.isAuthenticated
              ? HomeShell(
                  client: _client,
                  onSignedOut: () => setState(() {}),
                )
              : LoginScreen(
                  client: _client,
                  onSignedIn: () => setState(() {}),
                ),
    );
  }
}
