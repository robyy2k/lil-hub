#!/bin/bash
# Deploy do servidor de login do Lil Hub — rodar UMA vez, logado na
# Cloudflare. Os valores dos segredos são digitados no prompt do
# wrangler e nunca ficam em arquivo, chat ou histórico.
#
# ANTES de rodar: no Google Cloud Console (projeto lil-hub),
# crie/adicione um segredo novo em cada cliente e deixe a tela
# aberta para capturar o valor direto para o prompt abaixo:
#   - cliente TVs e dispositivos -> GOOGLE_CLIENT_SECRET
#   - cliente Desktop "Lil Hub PC" -> GOOGLE_DESKTOP_CLIENT_SECRET
# Depois do deploy, apague os segredos antigos/intermediários
# no console. Nunca cole segredo em arquivo, chat ou commit.
set -e
cd "$(dirname "$0")"
command -v wrangler >/dev/null || { echo "Instale: npm install -g wrangler"; exit 1; }
wrangler whoami >/dev/null 2>&1 || wrangler login
echo "Se o wrangler perguntar se pode criar o Worker lil-hub-login"
echo "(primeiro secret, antes do primeiro deploy), responda sim:"
echo "ele cria um placeholder e o deploy no fim substitui."
echo "1/4 Client ID público do cliente OAuth de TVs (projeto lil-hub):"
wrangler secret put GOOGLE_CLIENT_ID
echo "2/4 Segredo NOVO do cliente de TVs, capturado na hora do console:"
wrangler secret put GOOGLE_CLIENT_SECRET
echo "3/4 Segredo do cliente Desktop Lil Hub PC, capturado na hora"
echo "    do console direto para este prompt (nunca em arquivo/chat):"
wrangler secret put GOOGLE_DESKTOP_CLIENT_SECRET
echo "4/4 BROKER_KEY: invente 32+ caracteres aleatórios:"
wrangler secret put BROKER_KEY
wrangler deploy
echo
echo "Pronto. Agora, nesta ordem:"
echo "1. Apague os segredos antigos/intermediários no Google Cloud Console."
echo "2. Pegue a URL acima e coloque em googleAuthBrokerUrl (https)"
echo "   e googleDesktopExchange: true em pc/firebase-config.json,"
echo "   assets/firebase-config.json e no segredo"
echo "   LILHUB_FIREBASE_CONFIG_JSON do GitHub Actions"
echo "   (sem nenhum client_secret nesses lugares)."
echo "3. Recompile, instale e teste Entrar com Google no PC e no projetor."
