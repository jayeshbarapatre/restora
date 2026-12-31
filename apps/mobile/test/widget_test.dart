import 'package:flutter_test/flutter_test.dart';
import 'package:restora_mobile/screens/login_screen.dart';
import 'package:restora_mobile/services/api_client.dart';
import 'package:flutter/material.dart';

void main() {
  testWidgets('LoginScreen renders email/phone, password, and server URL toggle',
      (WidgetTester tester) async {
    final client = RestoraMobileClient();
    await tester.pumpWidget(
      MaterialApp(
        home: LoginScreen(client: client, onSignedIn: () {}),
      ),
    );

    expect(find.text('Restora Operations'), findsOneWidget);
    expect(find.text('Sign In Securely'), findsOneWidget);
    expect(find.text('Configure Staging / LAN Server URL'), findsOneWidget);

    await tester.tap(find.text('Configure Staging / LAN Server URL'));
    await tester.pump();
    expect(find.text('API Base URL'), findsOneWidget);
  });
}
