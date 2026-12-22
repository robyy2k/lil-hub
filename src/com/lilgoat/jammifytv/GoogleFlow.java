package com.lilgoat.jammifytv;

/**
 * Escolha do fluxo "Continuar com Google", logica pura sem
 * Android pra rodar em harness.
 *
 * Celular: Credential Manager; config invalida e erro claro
 * na tela (sem cair em codigo de TV em silencio).
 * TV/projetor: Credential Manager onde houver; sem seletor,
 * conta ou provedor, fallback codigo/QR do broker se
 * configurado, senao QR de entrar pelo celular. Nao existe
 * mais trava de manutencao por falta de broker.
 */
final class GoogleFlow {
    private GoogleFlow() {}

    static final int NATIVE = 0;    // Credential Manager
    static final int BROKER = 1;    // codigo google.com/device + QR
    static final int QR_PHONE = 2;  // entrar pelo celular (QR local)
    static final int CONFIG_ERROR = 3;
    static final int CANCELLED = 4; // pessoa cancelou: nao forca QR

    static int initial(boolean phone, boolean webClientIdOk,
            boolean brokerOk) {
        if (phone) return webClientIdOk ? NATIVE : CONFIG_ERROR;
        if (webClientIdOk) return NATIVE;
        return brokerOk ? BROKER : QR_PHONE;
    }
    // Depois do Credential Manager falhar na TV.
    static int afterNativeError(boolean cancelled,
            boolean brokerOk) {
        if (cancelled) return CANCELLED;
        return brokerOk ? BROKER : QR_PHONE;
    }
    static boolean webClientIdOk(String id) {
        return id != null && id.matches(
            "[0-9]+-[0-9a-z]+\\.apps\\.googleusercontent\\.com");
    }
    static boolean brokerOk(String url) {
        return url != null && url.startsWith("https://");
    }
}
