# ALEX

ALEX este o aplicație Android separată, construită cu o interfață HTML/CSS/JavaScript într-un WebView Android minimal.

## Structură

- `app/src/main/assets/` — interfața și logica JavaScript.
- `app/src/main/java/ro/alex/assistant/MainActivity.java` — gazda Android WebView.
- `app/build.gradle` — configurația modulului Android.

## Identitate

- Nume: ALEX
- Application ID: `ro.alex.assistant`
- Versiune inițială: `0.1.0`

## Stadiu

Prototip UI local. Nu este încă legat la un serviciu AI, la voce sau la gateway-ul Termux. Nu conține chei sau tokenuri.

## Compilare

Deschide directorul `ALEX/` ca proiect Gradle Android într-un mediu cu Android SDK și Gradle compatibil.
