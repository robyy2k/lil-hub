'use strict';
/* Notas da versao (PC): dados simples, um objeto por
   versao. Pra proxima versao, troca version/title/items
   aqui (e so aqui): a tela de primeira abertura apos
   atualizar e o resumo curto do aviso de atualizacao leem
   daqui. Icone e nome de icone desenhado do app.js
   (film, note, check, download, sliders...), sem emoji.
   Sem DOM, sem rede e sem segredo. */
(function (root) {
  const PATCH_NOTES = {
    version: '2.0.45',
    title: 'O que mudou no Lil Hub',
    subtitle: 'Novidades desta atualização',
    items: [
      { icon: 'check',
        title: 'Fontes mais rápidas e firmes',
        text: 'A busca de fontes agora espera o tempo '
          + 'certo, tenta de novo sozinha e coloca as '
          + 'melhores primeiro. Menos tela parada, '
          + 'mais filme tocando.' },
      { icon: 'sliders',
        title: 'Personalizado por qualidade',
        text: 'Escolha 4K, 1080p, 720p ou 480p com '
          + 'dublado PT-BR e legendado separados. '
          + 'Se uma fonte falhar, ele tenta só fontes '
          + 'da mesma qualidade e do mesmo idioma.' },
      { icon: 'note',
        title: 'Efeitos na capa',
        text: 'A capa voltou contida e em alta qualidade, '
          + 'com efeito de movimento à sua escolha em '
          + 'Ajustes > Música > Efeito da capa: Suave, '
          + 'Flutuar, Zoom respirando, Pulso no ritmo, '
          + 'Parallax leve, Brilho varrendo, Inclinar 3D '
          + 'leve ou Desligado.' },
      { icon: 'film',
        title: 'Clássicos e desenhos antigos',
        text: 'Nova fileira no Lil Cine com clássicos '
          + 'e desenhos antigos de domínio público. '
          + 'Áudio em português só aparece quando '
          + 'confirmado.' },
      { icon: 'check',
        title: 'Correções de filme e música',
        text: 'Filme que baixava mas não tocava, '
          + 'música demorando pra começar e troca de '
          + 'faixa com áudio antigo: corrigidos.' },
      { icon: 'download',
        title: 'Aviso de atualização mais curto',
        text: 'O aviso de versão nova mostra só um '
          + 'resumo rápido. O resto você vê aqui, '
          + 'depois de atualizar.' },
    ],
  };
  const api = { PATCH_NOTES };
  if (typeof module !== 'undefined' && module.exports)
    module.exports = api;
  root.LilPatchNotes = api;
})(typeof window !== 'undefined' ? window : globalThis);
