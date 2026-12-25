# ALEX — contract de integrare (propunere)

Acest document definește limitele și contractele propuse. Rutele de mai jos sunt specificații, nu endpointuri deja implementate sau publicate.

## 1. Arhitectura

`ALEX Android → ALEX Cloudflare Worker → OpenAI API`

`ALEX Android → ALEX Cloudflare Worker → termux-bridge-gateway existent → agent Termux/Ubuntu`

Worker-ul ALEX este singurul punct public de integrare. Aplicația nu comunică direct cu OpenAI sau cu agentul Termux.

GitHub rămâne sursa codului. Nu este un serviciu runtime.

## 2. OpenAI / conversații

Endpoint propus: `POST /v1/chat`

Cerere propusă:
```json
{
  "message": "Salut, ALEX.",
  "history": [
    { "role": "user", "content": "Bună." },
    { "role": "assistant", "content": "Bună! Cu ce te pot ajuta?" }
  ],
  "client_request_id": "UUID"
}
```

Răspuns propus:
```json
{
  "request_id": "UUID",
  "reply": "Bună! Sunt aici."
}
```

Worker-ul validează tipurile, dimensiunile și numărul mesajelor din istoric, aplică limite de rată și transmite cererea către OpenAI Responses API. Worker-ul nu acceptă nume de model, URL-uri sau instrucțiuni de sistem arbitrare de la client.

## 3. Termux — numai stare în prima etapă

Endpoint propus: `POST /v1/termux/status`

Cererea nu primește comenzi, căi de fișiere, hosturi sau URL-uri furnizate de client. Worker-ul folosește exclusiv integrarea diagnostică deja configurată cu gateway-ul existent și returnează un răspuns filtrat, de exemplu:

```json
{
  "service": "Termux Bridge",
  "status": "online",
  "mode": "read-only",
  "command_execution": false
}
```

Acest endpoint nu autorizează citirea arbitrară de fișiere, shell, scriere, deploy sau operațiuni administrative. Orice capabilitate nouă necesită analiză separată, allowlist și aprobare explicită.

## 4. Autentificare și secrete

- Cheia OpenAI există numai ca secret Cloudflare Worker.
- Tokenul de diagnostic/gateway rămâne numai între serviciile server-side; nu ajunge în APK sau în JavaScript.
- APK-ul nu conține un secret comun permanent.
- Înainte de activarea endpointurilor se proiectează o asociere a dispozitivului și credențiale revocabile, cu stocare protejată prin Android Keystore.
- Transportul de rețea autentificat va fi implementat nativ Android; interfața WebView nu va primi cheia OpenAI sau tokenul gateway.
- Nu se stochează credențiale în localStorage, în fișierele assets sau în repository.

## 5. Transport WebView

Interfața locală este încărcată prin WebViewAssetLoader la originea HTTPS locală `https://appassets.androidplatform.net`.

În stadiul actual, Content Security Policy conține `connect-src 'none'`, deci UI nu poate iniția conexiuni de rețea. Această restricție se modifică numai când endpointul Worker și transportul nativ autentificat sunt implementate și testate.

Nu se adaugă un JavaScript bridge generic. Dacă va fi necesară comunicarea WebView–Android, se va expune numai o interfață îngustă, cu origin allowlist și validare strictă.

## 6. Cloudflare — minimul necesar

La început se folosește un singur Worker ALEX și secretul OpenAI. Nu se activează preventiv KV, R2, Queues sau Workflows.

D1 se adaugă numai dacă este justificată memoria persistentă/sincronizată ori stocarea aprobărilor ALEX. Baza de date de aprobări a gateway-ului existent rămâne separată până la o analiză de migrare.

## 7. ChatGPT și MCP

Folosirea OpenAI API de către ALEX nu conectează automat aplicația ChatGPT, istoricul ChatGPT sau abonamentul ChatGPT al utilizatorului.

O integrare MCP pentru accesul ChatGPT la instrumentele ALEX/gateway se tratează ca etapă separată, cu server MCP, autentificare și aprobări. Nu este necesară pentru primul prototip.

## 8. Stadiu și criterii înainte de activare

În acest moment:
- UI locală și WebViewAssetLoader sunt în repository;
- conectivitatea de rețea din UI este blocată intenționat;
- Worker-ul ALEX nu este creat;
- endpointurile din acest document nu sunt implementate;
- nu s-a modificat gateway-ul Termux;
- nu s-a făcut deploy sau modificare Production.

Înainte de activare: compilare APK, testare navigare WebView, testare CSP, definirea autentificării dispozitivului, implementarea Worker-ului și testarea izolată a fiecărui endpoint.
