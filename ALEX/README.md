# ALEX

ALEX este o aplicație Android separată, construită cu HTML/CSS/JavaScript într-un WebView Android minimal.

## Identitate

- Nume: ALEX
- Application ID: `ro.alex.assistant`
- Versiune inițială: `0.1.0`
- Ramură Git: `alex-app`

## Structură

- `app/src/main/assets/` — interfața și logica JavaScript.
- `app/src/main/java/ro/alex/assistant/MainActivity.java` — gazda Android WebView.
- `app/build.gradle` — configurația modulului Android.

## Securitate implementată

- Resursele locale sunt încărcate prin AndroidX WebViewAssetLoader pe o origine HTTPS locală.
- Accesul WebView la `file://` și `content://` este dezactivat.
- Navigarea către domenii externe este blocată.
- Traficul HTTP necriptat este dezactivat la nivelul aplicației.
- Content Security Policy blochează momentan toate conexiunile de rețea din interfața HTML.
- Nu există JavaScript bridge nativ și nu există chei API sau tokenuri în aplicație.

Dependența AndroidX WebKit este `1.15.0`, pentru a păstra compatibilitatea cu `minSdk 23`.

## Integrare planificată

Vezi [INTEGRATION.md](INTEGRATION.md) pentru contractul propus între ALEX, Worker-ul ALEX, OpenAI și gateway-ul Termux existent.

## Stadiu

Prototip UI local, cu WebView securizat. Conexiunile AI, voce și Termux nu sunt încă implementate. Nu a fost făcut niciun deploy Cloudflare și nicio modificare în Production.

## Compilare

Deschide directorul `ALEX/` ca proiect Gradle Android într-un mediu cu Android SDK și Gradle compatibil.
