/* PAINEL LOTERIAS — painel de resultados (ES5 para rodar em TVs antigas) */
(function () {
  'use strict';

  var CFG = window.PAINEL_CONFIG;
  var LISTA = [];
  function montarLista() {
    LISTA = [];
    CFG.colunas.forEach(function (c) { c.forEach(function (id) { if (id !== 'LOGO') { CFG.loterias[id].id = id; LISTA.push(CFG.loterias[id]); } }); });
  }
  montarLista();
  var IN_APP = location.hostname === 'app.local';
  var CACHE_KEY = 'camatti_resultados_v1';
  var W = 1366, H = 768, PAD = 1;
  var DIAS = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];

  var cache = lerCache();
  var cards = {};
  var estado = { ocupado: false, timer: null, proxima: null, ultimaOk: null, falhas: 0, carregadoEm: new Date() };
  try { var ok0 = +localStorage.getItem(CACHE_KEY + '_ok'); if (ok0) estado.ultimaOk = new Date(ok0); } catch (e) {}
  var stage, rodape, semNet, aviso, cortina, desloc = { x: 0, y: 0 };
  var CLIENTE = {};   // nome no centro, fontes etc. (config.js + o que a lotérica escolheu na TV)
  var nomeCentro = null;

  /* ---------------- utilidades ---------------- */
  function el(tag, cls, pai) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (pai) pai.appendChild(e);
    return e;
  }
  function lerCache() {
    try { return JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function salvarCache() {
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch (e) { /* sem espaço */ }
  }
  function limpa(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/\u0000/g, '').replace(/\s+/g, ' ').replace(/\s*\/\s*/g, '/').replace(/^\s+|\s+$/g, '');
  }
  // Federal: o bilhete tem 5 algarismos (dezena de milhar). A Caixa às vezes manda com um zero a mais à esquerda.
  function bilhete5(v) {
    var s = limpa(v).replace(/\D/g, '').slice(-5);
    while (s.length < 5) s = '0' + s;
    return s;
  }
  // Federal: cidade/UF onde saiu cada prêmio (posição 1 = 1º prêmio)
  function locais(lista) {
    var r = [];
    (lista || []).forEach(function (g, i) {
      var cid = limpa(g && g.municipio), uf = limpa(g && g.uf);
      if (!cid && !uf) return;
      var p = (parseInt(g.posicao, 10) || i + 1) - 1;
      if (!r[p]) r[p] = (cid + (cid && uf ? '/' : '') + uf).toUpperCase();
    });
    return r;
  }
  // Loteca: os 14 jogos, na ordem do volante
  function jogos(lista) {
    var gol = function (v) { return v === null || v === undefined || v === '' ? null : (parseInt(v, 10) || 0); };
    return (lista || []).slice().sort(function (a, b) { return (a.nuSequencial | 0) - (b.nuSequencial | 0); })
      .map(function (g, i) {
        return { n: (g.nuSequencial | 0) || i + 1, t1: limpa(g.nomeEquipeUm).toUpperCase(), t2: limpa(g.nomeEquipeDois).toUpperCase(),
                 g1: gol(g.nuGolEquipeUm), g2: gol(g.nuGolEquipeDois) };
      });
  }
  function numero(v) {
    if (typeof v === 'number') return v;
    var s = String(v || '0');
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    var n = parseFloat(s.replace(/[^\d.\-]/g, ''));
    return isNaN(n) ? 0 : n;
  }
  function milhar(n) {
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  function reais(v) {
    var c = Math.round(numero(v) * 100);
    var int = Math.floor(c / 100), dec = String(c % 100);
    if (dec.length < 2) dec = '0' + dec;
    return 'R$ ' + milhar(int) + ',' + dec;
  }
  function parseData(s) { // dd/mm/aaaa -> Date
    var m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(s || '');
    return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null;
  }
  function dataCurta(s) {
    var d = parseData(s);
    return d ? DIAS[d.getDay()] + ' ' + s.substr(0, 5) : (s || '');
  }
  function hhmm(d) {
    function z(n) { return (n < 10 ? '0' : '') + n; }
    return z(d.getHours()) + ':' + z(d.getMinutes());
  }
  function minutosDe(str) {
    var p = String(str).split(':');
    return (+p[0]) * 60 + (+p[1] || 0);
  }

  /* ---------------- rede ---------------- */
  function httpGet(url) {
    return new Promise(function (ok, falha) {
      var x = new XMLHttpRequest();
      // Dentro do app, o pedido passa pelo Android (sem bloqueio de CORS)
      var alvo = IN_APP ? '/proxy?u=' + encodeURIComponent(url) : url;
      x.open('GET', alvo, true);
      x.timeout = 20000;
      x.onload = function () {
        if (x.status >= 200 && x.status < 300) {
          try { ok(JSON.parse(x.responseText.replace(/^\uFEFF/, ''))); } catch (e) { falha(new Error('resposta inválida')); }
        } else falha(new Error('HTTP ' + x.status));
      };
      x.onerror = function () { falha(new Error('sem conexão')); };
      x.ontimeout = function () { falha(new Error('tempo esgotado')); };
      x.send();
    });
  }

  /* ---------------- conversão das fontes ---------------- */
  var LEITORES = {
    caixa: function (j) {
      return {
        concurso: j.numero | 0,
        data: j.dataApuracao || '',
        proxData: j.dataProximoConcurso || '',
        dezenas: j.listaDezenas || [],
        dezenas2: j.listaDezenasSegundoSorteio || [],
        ordem: j.dezenasSorteadasOrdemSorteio || [],
        trevos: j.trevosSorteados || [],
        extra: limpa(j.nomeTimeCoracaoMesSorte),
        faixas: (j.listaRateioPremio || []).map(function (f) {
          return { desc: f.descricaoFaixa, ganh: f.numeroDeGanhadores | 0, valor: numero(f.valorPremio) };
        }),
        acumulado: !!j.acumulado,
        estimativa: numero(j.valorEstimadoProximoConcurso),
        acumuladoProx: numero(j.valorAcumuladoProximoConcurso),
        locais: locais(j.listaMunicipioUFGanhadores),
        jogos: jogos(j.listaResultadoEquipeEsportiva)
      };
    },
    guidi: function (j) {
      var dz = j.dezenas || [], dz2 = j.dezenas2 || j.dezenasSegundoSorteio || [];
      if (j.loteria === 'duplasena' && dz.length === 12 && !dz2.length) { dz2 = dz.slice(6); dz = dz.slice(0, 6); }
      return {
        concurso: j.concurso | 0,
        data: j.data || '',
        proxData: j.dataProximoConcurso || '',
        dezenas: dz,
        dezenas2: dz2,
        ordem: j.dezenasOrdemSorteio || [],
        trevos: j.trevos || [],
        extra: limpa(j.timeCoracao || j.mesSorte),
        faixas: (j.premiacoes || []).map(function (f) {
          return { desc: f.descricao, ganh: f.ganhadores | 0, valor: numero(f.valorPremio) };
        }),
        acumulado: !!j.acumulou,
        estimativa: numero(j.valorEstimadoProximoConcurso),
        locais: locais(j.localGanhadores)
      };
    }
  };

  function rateioPendente(d) {
    if (d.semGanhador) return false;
    if (!d.faixas || !d.faixas.length) return true;
    for (var i = 0; i < d.faixas.length; i++) if (d.faixas[i].ganh > 0 || d.faixas[i].valor > 0) return false;
    return true;
  }
  function valido(d) { return d && d.concurso > 0 && (d.dezenas.length > 0 || d.ordem.length > 0 || (d.jogos && d.jogos.length > 0)); }

  // Ajustes por modalidade, para qualquer fonte de dados
  function normalizar(lot, d) {
    if (lot.id === 'loteca' && d.acumuladoProx > 0 && rateioPendente(d)) {
      // Loteca sem nenhum acertador (14 e 13): a Caixa publica as faixas zeradas e o prêmio
      // vai para o "acumulado próximo concurso". Não é rateio pendente: é ACUMULOU.
      d.semGanhador = true;
      d.acumulado = true;
    }
    if (lot.id === 'supersete') {
      // Super Sete: cada número é uma COLUNA (1ª a 7ª). A ordem certa é a do sorteio;
      // a lista "listaDezenas" pode vir em ordem crescente, o que embaralha as colunas.
      var ordem = (d.ordem && d.ordem.length === 7) ? d.ordem : d.dezenas;
      d.dezenas = ordem.map(function (v) { return String(parseInt(limpa(v), 10) || 0); });
    }
    return d;
  }

  /* ---------- resultado atrasado ---------- */
  function sorteioEsperado(d) {
    var dt = parseData(d && d.proxData);
    if (!dt) return null;
    var hs = CFG.horarioSorteio || { domingo: '11:00', semana: '21:00' };
    var m = minutosDe(dt.getDay() === 0 ? hs.domingo : hs.semana);
    dt.setHours(Math.floor(m / 60), m % 60, 0, 0);
    return dt;
  }
  function atrasado(d) {
    var e = sorteioEsperado(d);
    if (!e) return false;
    var passou = (Date.now() - e.getTime()) / 60000;
    return passou >= (CFG.atrasoMin || 60) && passou <= (CFG.atrasoMaxHoras || 72) * 60;
  }
  // Federal: a Caixa não informa a data do próximo sorteio, então o "atrasado" nunca disparava.
  // Sem essa data, a partir do dia seguinte ao último sorteio procura também o concurso seguinte pelo número
  // (a Caixa às vezes demora a trocar o "último resultado" mesmo com o concurso novo já publicado).
  function semDataProxima(d) {
    if (!d || parseData(d.proxData)) return false;
    var u = parseData(d.data);
    if (!u) return false;
    var dias = (Date.now() - u.getTime()) / 86400000;
    return dias >= 1 && dias <= 10;
  }
  function algumAtrasado() {
    for (var i = 0; i < LISTA.length; i++) { var c = cache[LISTA[i].id]; if (c && atrasado(c.d)) return true; }
    return false;
  }

  function pedir(f, url, lot) {
    var tentativa = function () {
      return httpGet(url).then(function (j) {
        var d = normalizar(lot, LEITORES[f.tipo](j));
        d.fonte = f.nome;
        return valido(d) ? d : null;
      });
    };
    // a Caixa às vezes falha na 1ª tentativa: tenta de novo uma vez
    var p = tentativa();
    if (f.tipo === 'caixa') p = p.then(null, function () {
      return new Promise(function (ok) { setTimeout(ok, 3000); }).then(tentativa);
    });
    return p.then(null, function () { return null; });
  }

  function buscarLoteria(lot, ref) {
    var atual = ref || (cache[lot.id] && cache[lot.id].d);
    var pedidos = [];
    CFG.fontes.forEach(function (f) {
      if (lot.somenteFontes && lot.somenteFontes.indexOf(f.tipo) < 0) return; // ex.: a API pública não tem Loteca
      pedidos.push(pedir(f, f.url.replace('{id}', lot.id), lot));
      // se o próximo concurso já devia ter saído, pede ele diretamente pelo número
      if (atual && f.urlConcurso && (atrasado(atual) || semDataProxima(atual))) {
        pedidos.push(pedir(f, f.urlConcurso.replace('{id}', lot.id).replace('{n}', atual.concurso + 1), lot));
      }
    });
    return Promise.all(pedidos).then(function (lista) {
      var melhor = null;
      lista.forEach(function (d) {
        if (!d) return;
        if (!melhor || d.concurso > melhor.concurso ||
            (d.concurso === melhor.concurso && rateioPendente(melhor) && !rateioPendente(d))) melhor = d;
      });
      // a cidade dos prêmios da Federal pode vir só em uma das fontes
      if (melhor && !(melhor.locais && melhor.locais.length)) lista.forEach(function (d) {
        if (d && d.concurso === melhor.concurso && d.locais && d.locais.length && !(melhor.locais && melhor.locais.length)) melhor.locais = d.locais;
      });
      // o "último resultado" que chegou já está velho (ex.: app acabou de abrir): procura o seguinte na hora
      if (melhor && !ref && (!atual || melhor.concurso > atual.concurso) && (atrasado(melhor) || semDataProxima(melhor)))
        return buscarLoteria(lot, melhor).then(function (d2) { return d2 && d2.concurso > melhor.concurso ? d2 : melhor; });
      return melhor;
    });
  }

  /* ---------------- desenho ---------------- */
  function escala() {
    var s = Math.min(window.innerWidth / W, window.innerHeight / H);
    var x = (window.innerWidth - W * s) / 2 + desloc.x * s, y = (window.innerHeight - H * s) / 2 + desloc.y * s;
    var t = 'translate(' + x + 'px,' + y + 'px) scale(' + s + ')';
    stage.style.webkitTransform = t;
    stage.style.transform = t;
    atualizarFoco();
  }

  /* ---------- geometria: a "máscara" desenhada sobre uma grade ---------- */
  var CAB = 30, PAD_T = 8, PAD_B = 9, PAD_X = 10, LOGO_H = 84;
  var ALTURA = { p: 19, rotulo: 16, dezenas: 36, trevos: 36, bilhete: 44 };
  var BARRA = { p: 14, dezenas: 30, trevos: 30, bilhete: 36 };

  function tipoBase(t) {
    if (t === 'flex') return 'flex';
    if (t.indexOf('rotulo:') === 0) return 'rotulo';
    if (t === 'dezenas' || t === 'dezenas2') return 'dezenas';
    if (t === 'trevos') return 'trevos';
    if (t === 'grade') return 'grade';
    if (/^bilhete\d$/.test(t)) return 'bilhete';
    return 'p';
  }
  function alturaLinha(lot, t) {
    var b = tipoBase(t);
    if (b === 'flex') return 0;
    if (b === 'grade') return gradeLinhas(lot) * 34 + 6;
    return ALTURA[b];
  }
  function gradeLinhas(lot) { return lot.id === 'lotomania' ? 4 : 3; }
  function alturaNatural(lot) {
    if (lot === 'LOGO') return LOGO_H;
    var h = CAB + PAD_T + PAD_B;
    lot.linhas.forEach(function (t) { h += alturaLinha(lot, t); });
    return h;
  }
  function clarear(hex, f) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    r = Math.round(r + (255 - r) * f); g = Math.round(g + (255 - g) * f); b = Math.round(b + (255 - b) * f);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function rgba(hex, a) {
    var n = parseInt(hex.slice(1), 16);
    return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  // trevo das Lotéricas ao lado do nome de cada loteria (desenho vetorial, pinta na cor do título)
  var TREVO = 'M112 113L35 113L29 112L21 110L14 105L7 99L3 92L2 88L0 83L0 74L2 65L6 57L9 53L13 50L17 47L22 45L30 42L42 41L42 33L43 28L44 23L47 18L50 12L54 8L59 5L63 3L68 1L73 0L76 0L82 0L90 2L95 5L99 7L105 13L108 18L110 22L113 31L113 35L113 42L112 42L98 42L98 41L97 34L96 28L94 24L90 20L85 17L80 16L75 16L70 17L66 19L63 22L59 28L58 31L57 36L57 50L56 53L53 56L50 57L32 58L27 59L23 62L19 67L16 73L16 78L16 82L17 85L20 90L24 94L29 96L34 97L112 97L113 98L113 99L113 111L113 112L112 113ZM206 113L199 113L198 112L197 111L197 98L199 97L206 97L210 96L215 94L219 90L223 85L224 80L224 75L223 69L220 65L218 63L215 60L212 59L206 57L191 57L188 56L186 55L184 53L183 50L182 34L182 30L180 26L176 21L173 18L168 16L164 15L160 16L157 16L154 17L150 19L148 22L145 25L143 31L142 35L142 112L141 113L128 113L127 112L127 34L127 30L130 21L133 15L138 9L145 5L149 3L154 1L158 0L164 0L169 0L173 1L180 5L185 8L188 11L192 16L195 21L197 26L198 30L198 41L198 42L210 42L216 44L220 46L225 48L229 51L232 55L235 60L239 68L240 76L240 80L239 86L236 94L233 98L230 102L223 107L216 111L211 112L206 113ZM81 240L74 240L68 238L61 236L56 232L52 229L49 225L45 218L42 209L42 198L30 197L25 196L20 194L15 191L11 188L8 185L5 180L2 175L0 168L0 160L1 154L3 147L7 141L13 135L18 132L25 129L31 127L41 127L42 127L43 141L42 142L41 142L33 143L27 144L22 148L18 152L17 156L16 161L16 166L17 169L18 172L21 176L24 179L28 181L32 182L35 182L50 183L52 183L54 185L56 187L57 190L58 207L59 210L60 214L63 218L68 222L73 224L78 224L82 224L85 223L91 219L95 214L97 208L97 205L98 128L99 127L112 127L113 127L113 204L112 214L110 219L107 223L104 228L101 231L96 234L92 237L87 238L81 240ZM167 240L159 240L151 238L143 234L137 229L132 222L129 215L127 210L127 205L127 198L128 197L141 197L142 198L143 206L144 212L148 217L150 220L153 222L157 223L162 224L167 224L171 222L174 220L177 218L179 215L181 211L183 205L183 191L183 189L184 186L186 184L189 183L192 182L207 182L211 181L216 178L221 174L224 168L224 165L224 161L223 156L221 151L217 147L213 144L207 143L128 142L127 141L127 127L128 127L205 127L212 128L220 131L226 134L232 139L235 145L238 151L240 157L240 165L239 172L237 177L234 182L230 186L227 190L221 193L216 196L211 197L207 198L198 198L198 208L197 214L194 221L191 226L186 231L180 235L174 238L167 240Z';
  function trevoSvg(cor) {
    return '<svg viewBox="0 0 240 240" width="23" height="23"><path fill="' + cor + '" d="' + TREVO + '"/></svg>';
  }

  function novaBarra(card, lot, tipo, x, y, w, h) {
    var raio = (h >= 40 ? 10 : h >= 25 ? 8 : h / 2) + 'px', glow = null;
    if (tipo === 'estimativa') { // moldura que pisca em volta do valor quando a loteria acumula
      glow = el('div', 'estim-glow', stage);
      glow.style.left = x + 'px'; glow.style.top = y + 'px';
      glow.style.width = w + 'px'; glow.style.height = h + 'px';
      glow.style.borderRadius = raio;
      var c = lot.brilho || '#ffd84d';
      glow.style.boxShadow = '0 0 0 3px ' + c + ', 0 0 10px 4px ' + c + ', 0 0 22px 8px ' + rgba(c, 0.85);
    }
    var div = el('div', 'slot', stage);
    div.style.left = x + 'px'; div.style.top = y + 'px';
    div.style.width = w + 'px'; div.style.height = h + 'px';
    div.style.borderRadius = raio;
    div.style.color = lot.texto;
    card.slots.push({ tipo: tipo, el: div, w: w, h: h, glow: glow });
  }


  function montarCard(lot, x, y, w, h) {
    var card = { lot: lot, slots: [] };
    var box = el('div', 'card', stage);
    box.style.left = x + 'px'; box.style.top = y + 'px';
    box.style.width = w + 'px'; box.style.height = h + 'px';
    box.style.background = lot.corpo;
    var cab = el('div', 'cab', box);
    cab.style.background = lot.cabecalho;
    var aba = el('div', 'aba', cab);
    aba.style.background = clarear(lot.cabecalho, 0.28);
    aba.innerHTML = trevoSvg(lot.tituloCor || '#ffffff');
    var tit = el('div', 'titulo', cab);
    tit.style.color = lot.tituloCor || '#ffffff';
    tit.appendChild(document.createTextNode(lot.nome));

    // espaço extra (se o card esticar) é dividido entre as linhas "flex"
    var nat = alturaNatural(lot), extra = Math.max(0, h - nat);
    var nflex = lot.linhas.filter(function (t) { return t === 'flex'; }).length;
    var nlin = lot.linhas.length - nflex;
    // parte da sobra vira um respiro maior entre as linhas (até +5 px cada); o resto vai para os "flex"
    var porLinha = nflex ? Math.min(5, (extra * 0.7) / nlin) : extra / nlin;
    var porFlex = nflex ? (extra - porLinha * nlin) / nflex : 0;

    var cy = y + CAB + PAD_T, ix = x + PAD_X, iw = w - 2 * PAD_X;
    lot.linhas.forEach(function (t) {
      var b = tipoBase(t), lh = alturaLinha(lot, t);
      if (b === 'flex') { cy += porFlex; return; }
      lh += porLinha;
      var bh = b === 'grade' ? alturaLinha(lot, t) - 6 : (BARRA[b] || 0);
      var by = Math.round(cy + (lh - bh) / 2);
      if (t === 'concurso|data') {
        var meio = Math.floor((iw - 6) / 2);
        novaBarra(card, lot, 'concurso', ix, by, meio, bh);
        novaBarra(card, lot, 'data', ix + iw - meio, by, meio, bh);
      } else if (b === 'rotulo') {
        var r = el('div', 'rotulo', stage);
        r.style.left = ix + 'px'; r.style.top = Math.round(cy) + 'px';
        r.style.width = iw + 'px'; r.style.height = lh + 'px'; r.style.lineHeight = lh + 'px';
        r.style.color = lot.tituloCor || '#ffffff';
        r.appendChild(document.createTextNode(t.substr(7)));
      } else if (b === 'bilhete') {
        var o = el('div', 'ordinal', stage);
        o.style.left = ix + 'px'; o.style.top = by + 'px'; o.style.height = bh + 'px'; o.style.lineHeight = bh + 'px';
        o.appendChild(document.createTextNode((+t.slice(-1) + 1) + 'º'));
        novaBarra(card, lot, t, ix + 46, by, iw - 46, bh);
      } else if (t === 'status' || t === 'status2') {
        var sw = Math.round(iw * 0.62);
        novaBarra(card, lot, t, ix + Math.round((iw - sw) / 2), by, sw, bh);
      } else if (b === 'trevos') {
        novaBarra(card, lot, t, ix + Math.round((iw - 96) / 2), by, 96, bh);
      } else if (b === 'grade') {
        var gw = Math.min(iw, 5 * 36 + 4);
        novaBarra(card, lot, t, ix + Math.round((iw - gw) / 2), by, gw, bh);
      } else {
        novaBarra(card, lot, t, ix, by, iw, bh);
      }
      cy += lh;
    });
    // brilho das loterias acumuladas: uma luz que passa pelo card + borda dourada pulsando
    card.box = box;
    var cor = lot.brilho || '#ffd84d'; // cor do brilho da acumulada (loterias amarelas usam outra cor)
    var borda = el('div', 'brilho-borda', box);
    borda.style.boxShadow = 'inset 0 0 0 3px ' + cor + ', inset 0 0 16px ' + rgba(cor, 0.75);
    var luz = el('div', 'brilho-luz', el('div', 'brilho', box));
    var atraso = (-(nCards++ * 1.3) % 7).toFixed(1) + 's'; // cada card brilha num momento diferente
    luz.style.webkitAnimationDelay = atraso; luz.style.animationDelay = atraso;
    cards[lot.id] = card;
  }
  var nCards = 0;

  /* ---------- bloco central: nome da lotérica + logo "loterias CAIXA" ---------- */
  function montarCentro(x, y, w, h) {
    var c = el('div', 'centro', stage);
    centroEl = c;
    c.style.left = x + 'px'; c.style.top = y + 'px'; c.style.width = w + 'px'; c.style.height = h + 'px';
    var linhas = String(CLIENTE.nome || '').split(/\n|\|/);
    var temSub = !!CLIENTE.subtitulo, temCaixa = CLIENTE.logoCaixa !== false;
    var sozinho = linhas.length === 1 && !temSub; // só a 1ª linha: o nome ganha o maior espaço possível
    var hNome = temCaixa ? (temSub ? 34 : (sozinho ? 50 : 42)) : (temSub ? 52 : h - 4);
    nomeCentro = { el: el('div', 'nome', c), h: hNome, linhas: linhas, sozinho: sozinho };
    if (CLIENTE.corNome) nomeCentro.el.style.color = CLIENTE.corNome;
    nomeCentro.el.style.height = hNome + 'px';
    if (temSub) {
      var sub = el('div', 'subtitulo', c);
      sub.appendChild(document.createTextNode(CLIENTE.subtitulo));
    }
    if (temCaixa) {
      // imagem em logo.css: mostra só a faixa "loterias CAIXA" (544x176; faixa em x 13–528, y 98–162)
      var lc = el('div', 'logo-caixa logo', c);
      var hc = h - hNome - (temSub ? 18 : 0) - 4, esc = Math.min(w / 515, hc / 64);
      lc.style.height = hc + 'px';
      lc.style.backgroundSize = (544 * esc) + 'px ' + (176 * esc) + 'px';
      lc.style.backgroundPosition = ((w - 515 * esc) / 2 - 13 * esc) + 'px ' + ((hc - 64 * esc) / 2 - 98 * esc) + 'px';
    }
    ajustarNome();
  }
  function escreverNome(linhas) {
    var e = nomeCentro.el;
    e.innerHTML = '';
    linhas.forEach(function (t, i) {
      if (i) el('br', null, e);
      e.appendChild(document.createTextNode(t));
    });
    e.style.lineHeight = (nomeCentro.h / linhas.length) + 'px';
  }
  // maior tamanho de letra que cabe na largura e na altura do espaço do nome
  function maiorLetra(linhas) {
    var e = nomeCentro.el;
    escreverNome(linhas);
    var cabe = function (t) {
      e.style.fontSize = t + 'px';
      return e.scrollWidth <= e.clientWidth + 0.5 && e.scrollHeight <= e.clientHeight + 0.5;
    };
    var min = 6, max = Math.floor(nomeCentro.h / linhas.length * 1.05);
    while (max - min > 0.5) { var meio = (min + max) / 2; if (cabe(meio)) min = meio; else max = meio; }
    return Math.floor(min * 2) / 2;
  }
  function ajustarNome() {
    if (!nomeCentro) return;
    var linhas = nomeCentro.linhas, melhor = linhas, tam = maiorLetra(linhas);
    // só a 1ª linha preenchida: se quebrar em 2 linhas deixar a letra maior, quebra sozinho
    var texto = linhas[0] || '', meio = texto.length / 2, corte = -1;
    if (nomeCentro.sozinho) {
      for (var i = 0; i < texto.length; i++) if (texto.charAt(i) === ' ' && (corte < 0 || Math.abs(i - meio) < Math.abs(corte - meio))) corte = i;
      if (corte > 0) {
        var duas = [texto.slice(0, corte), texto.slice(corte + 1)], t2 = maiorLetra(duas);
        if (t2 > tam * 1.08) { melhor = duas; tam = t2; }
      }
    }
    escreverNome(melhor);
    nomeCentro.el.style.fontSize = tam + 'px';
  }

  /* ---------- fontes personalizadas (Google Fonts, guardadas na TV) ---------- */
  var SISTEMA = ['sans-serif', 'serif', 'monospace', 'sans-serif-condensed'];
  function urlFonte(nome, pesos) {
    return 'https://fonts.googleapis.com/css2?family=' + encodeURIComponent(nome).replace(/%20/g, '+') +
      (pesos ? ':wght@' + pesos : '') + '&display=swap';
  }
  function baixarTexto(url, viaApp) {
    return new Promise(function (ok, falha) {
      var x = new XMLHttpRequest();
      x.open('GET', viaApp ? '/cache?u=' + encodeURIComponent(url) : url, true);
      x.timeout = 20000;
      x.onload = function () { x.status === 200 ? ok(x.responseText) : falha(new Error('HTTP ' + x.status)); };
      x.onerror = x.ontimeout = function () { falha(new Error('rede')); };
      x.send();
    });
  }
  // Baixa a fonte e só diz "pronta" (true) quando ela realmente carregou na tela.
  // No app: primeiro pela cópia guardada na TV; se falhar, direto do Google. false = não deu.
  var fontesPedidas = {};

  /* Fontes oficiais da Caixa. São proprietárias (CAIXA Std © dooType): o app NÃO guarda cópia delas
     no GitHub. A TV baixa do próprio site da Caixa (os mesmos arquivos que o site usa) e guarda na
     memória da TV para funcionar sem internet.
     - CAIXA Std: a fonte das Loterias (loterias.caixa.gov.br).
     - Caixa Display / Caixa Text: a fonte da marca nova da Caixa (Guia Básico, nov/2026).
     Cada peso: [arquivo, peso no CSS, estilo]. Só os pesos que o painel usa (400, 700, 800 e o itálico do nome). */
  var FONTES_CAIXA = {
    'CAIXA Std': { url: 'https://loterias.caixa.gov.br/Style%20Library/fonts/CAIXAStd-{p}.woff',
      pesos: [['Regular', '400'], ['Bold', '700'], ['ExtraBold', '800'], ['ExtraBoldItalic', '800', 'italic']] },
    'Caixa Display': { url: 'https://www.caixa.gov.br/Style%20Library/nm-fonts/CaixaDisplay/WOFF2/CaixaDisplay-{p}.woff2',
      pesos: [['Regular', '400'], ['Medium', '500'], ['Bold', '700'], ['ExtraBold', '800']] },
    'Caixa Text': { url: 'https://www.caixa.gov.br/Style%20Library/nm-fonts/CaixaText/WOFF2/CaixaText-{p}.woff2',
      pesos: [['Regular', '400'], ['Medium', '500'], ['Bold', '700'], ['ExtraBold', '800']] }
  };
  function baixarBinario(url) {
    return new Promise(function (ok, falha) {
      var x = new XMLHttpRequest();
      x.open('GET', IN_APP ? '/proxy?u=' + encodeURIComponent(url) : url, true);
      x.responseType = 'arraybuffer';
      x.timeout = 30000;
      x.onload = function () { x.status === 200 && x.response && x.response.byteLength > 1000 ? ok(x.response) : falha(new Error('HTTP ' + x.status)); };
      x.onerror = x.ontimeout = function () { falha(new Error('rede')); };
      x.send();
    });
  }
  function paraTexto(buf) {
    var b = new Uint8Array(buf), s = '';
    for (var i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192));
    return btoa(s);
  }
  function deTexto(t) {
    var s = atob(t), b = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b.buffer;
  }
  function carregarFonteCaixa(nome) {
    var def = FONTES_CAIXA[nome];
    if (!window.FontFace || !document.fonts || !document.fonts.add) return Promise.resolve(false);
    return Promise.all(def.pesos.map(function (p) {
      var url = def.url.replace('{p}', p[0]);
      var chave = 'fonte_' + nome.replace(/\W/g, '') + '_' + p[0], guardada = null;
      try { guardada = localStorage.getItem(chave); } catch (e) {}
      var dados = guardada ? Promise.resolve(deTexto(guardada)) : baixarBinario(url).then(function (buf) {
        try { localStorage.setItem(chave, paraTexto(buf)); } catch (e) {}
        return buf;
      });
      return dados.then(function (buf) {
        return new FontFace(nome, buf, { weight: p[1], style: p[2] || 'normal' }).load();
      }).then(function (f) { document.fonts.add(f); return true; }, function () {
        try { localStorage.removeItem(chave); } catch (e) {} // cópia estragada: baixa de novo na próxima vez
        return false;
      });
    })).then(function (r) {
      if (r.indexOf(true) < 0) throw new Error('fonte da Caixa não carregou');
      return true;
    });
  }

  function carregarFonte(nome) {
    if (!nome || SISTEMA.indexOf(nome) >= 0) return Promise.resolve(true);
    if (fontesPedidas[nome]) return fontesPedidas[nome];
    if (FONTES_CAIXA[nome]) {
      fontesPedidas[nome] = carregarFonteCaixa(nome).then(null, function () { delete fontesPedidas[nome]; return false; });
      return fontesPedidas[nome];
    }
    var tentar = function (viaApp) {
      // tenta com negrito; se a fonte não tiver esses pesos, pega a versão simples
      return baixarTexto(urlFonte(nome, '400;700'), viaApp).then(null, function () { return baixarTexto(urlFonte(nome), viaApp); })
        .then(function (css) {
          if (viaApp) css = css.replace(/url\((https:\/\/fonts\.gstatic\.com[^)]+)\)/g, function (m, u) {
            return 'url(/cache?u=' + encodeURIComponent(u) + ')';
          });
          var st = el('style', null, document.head);
          st.appendChild(document.createTextNode(css));
          if (!document.fonts || !document.fonts.load) return true;
          return document.fonts.load("20px '" + nome.replace(/'/g, '') + "'").then(function (f) {
            if (!f || !f.length) throw new Error('fonte não carregou');
            return true;
          });
        });
    };
    var p = tentar(IN_APP).then(null, function () { return IN_APP ? tentar(false) : Promise.reject(new Error('falhou')); })
      .then(null, function () { delete fontesPedidas[nome]; return false; }); // sem internet: fica a fonte padrão
    fontesPedidas[nome] = p;
    return p;
  }
  function familia(nome, reserva) {
    return nome ? "'" + nome.replace(/'/g, '') + "', " + reserva : reserva;
  }
  function aplicarFontes() {
    var base = "'Roboto Condensed', 'sans-serif-condensed', Roboto, Arial, sans-serif";
    var tit = "'Roboto', 'sans-serif', Arial, sans-serif";
    var css = '.stage, .stage .slot, .stage .bola { font-family: ' + familia(CLIENTE.fonte, base) + '; }\n' +
      '.stage .titulo, .stage .rotulo, .stage .ordinal { font-family: ' + familia(CLIENTE.fonteTitulos, tit) + '; }\n' +
      '.stage .centro .nome, .stage .centro .subtitulo { font-family: ' + familia(CLIENTE.fonteNome || CLIENTE.fonteTitulos, tit) + '; }\n';
    var st = el('style', null, document.head);
    st.appendChild(document.createTextNode(css));
    var nomes = [CLIENTE.fonte, CLIENTE.fonteTitulos, CLIENTE.fonteNome].filter(function (n, i, a) { return n && a.indexOf(n) === i; });
    return Promise.all(nomes.map(carregarFonte)).then(function () {
      var redesenhar = function () { desenharTudo(); ajustarNome(); };
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(redesenhar);
      setTimeout(redesenhar, 2500);
    });
  }

  /* ---------- fundo animado (escolhido nas configurações) ---------- */
  var fundoEl = null;
  function sorteio(i) { var x = Math.sin(i * 12.9898 + 1) * 43758.5453; return x - Math.floor(x); } // sempre igual
  function svgRaios(forte) {
    var s = '<svg viewBox="-100 -100 200 200" preserveAspectRatio="none"><defs><radialGradient id="gr' + (forte ? 'c' : '') + '">' +
      '<stop offset="0" stop-color="#fff" stop-opacity="' + (forte ? 0.6 : 0.5) + '"/><stop offset="0.6" stop-color="#fff" stop-opacity="' + (forte ? 0.2 : 0.16) + '"/>' +
      '<stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs><g fill="url(#gr' + (forte ? 'c' : '') + ')">';
    for (var i = 0; i < 18; i++) {
      var a1 = i * 20 * Math.PI / 180, a2 = (i * 20 + 9) * Math.PI / 180;
      s += '<path d="M0 0L' + (100 * Math.cos(a1)).toFixed(1) + ' ' + (100 * Math.sin(a1)).toFixed(1) +
        'L' + (100 * Math.cos(a2)).toFixed(1) + ' ' + (100 * Math.sin(a2)).toFixed(1) + 'Z"/>';
    }
    return s + '</g></svg>';
  }
  function desenharFundo(tipo) {
    fundoAtual = tipo;
    fundoEl.innerHTML = '';
    var i, b, t, dur;
    if (tipo === 'luzes') {
      for (i = 0; i < 3; i++) el('div', 'f-luz f-luz' + i, fundoEl);
      b = el('div', 'f-luz f-luz3', fundoEl); // uma luz que gira em volta do nome da lotérica, ligada às outras
      b.style.left = focoX + '%'; b.style.top = focoY + '%';
    }
    else if (tipo === 'bolhas') for (i = 0; i < 26; i++) {
      b = el('div', 'f-bola', fundoEl);
      t = 4 + sorteio(i) * 8; dur = 16 + sorteio(i + 50) * 18;
      b.style.width = t + 'vh'; b.style.height = t + 'vh';
      b.style.left = ((i + sorteio(i + 99)) / 26 * 98) + '%'; // espalhadas pela tela toda, centro incluído
      b.style.webkitAnimationDuration = b.style.animationDuration = dur.toFixed(1) + 's';
      b.style.webkitAnimationDelay = b.style.animationDelay = (-sorteio(i + 7) * dur).toFixed(1) + 's';
    }
    else if (tipo === 'raios') { // os raios saem de trás do nome da lotérica e vão até as bordas
      b = el('div', 'f-raios', fundoEl); b.innerHTML = svgRaios();
      b.style.left = focoX + '%'; b.style.top = focoY + '%';
    }
    else if (tipo === 'respirar') { // o clarão nasce atrás do nome e se espalha pela tela
      b = el('div', 'f-respira', fundoEl);
      b.style.background = 'radial-gradient(ellipse at ' + focoX.toFixed(1) + '% ' + focoY.toFixed(1) + '%, ' +
        'rgba(90, 210, 255, 0.85) 0%, rgba(90, 210, 255, 0.3) 45%, rgba(90, 210, 255, 0) 80%)';
    }
    else if (tipo === 'reflexo') el('div', 'f-reflexo', fundoEl);
  }

  /* "foco" do fundo = o centro do bloco do nome da lotérica, em % da tela */
  var focoX = 50, focoY = 50, centroEl = null;
  function atualizarFoco() {
    if (!centroEl || !fundoEl || !window.innerWidth) return;
    var r = centroEl.getBoundingClientRect();
    var x = (r.left + r.width / 2) / window.innerWidth * 100, y = (r.top + r.height / 2) / window.innerHeight * 100;
    if (Math.abs(x - focoX) < 2 && Math.abs(y - focoY) < 2) return; // o deslocamento contra marcas não redesenha
    focoX = x; focoY = y;
    if (fundoAtual) desenharFundo(fundoAtual);
  }

  // "Aleatório": sorteia um fundo e troca por outro a cada 10 minutos, apagando e acendendo devagar
  var FUNDOS = ['luzes', 'bolhas', 'raios', 'respirar', 'reflexo'], fundoAtual = '', tFundo = null, vezFundo = 0;
  window.trocarFundo = function (tipo) {
    if (!fundoEl) return;
    clearInterval(tFundo); tFundo = null;
    var vez = ++vezFundo;
    fundoEl.style.opacity = '1';
    tipo = tipo || 'luzes';
    if (tipo !== 'aleatorio') { desenharFundo(tipo); return; }
    desenharFundo(FUNDOS[Math.floor(Math.random() * FUNDOS.length)]);
    tFundo = setInterval(function () {
      var opcoes = FUNDOS.filter(function (f) { return f !== fundoAtual; });
      var novo = opcoes[Math.floor(Math.random() * opcoes.length)];
      fundoEl.style.opacity = '0';
      setTimeout(function () { if (vez !== vezFundo) return; desenharFundo(novo); fundoEl.style.opacity = '1'; }, 1600);
    }, 10 * 60000);
  };


  function montar() {
    fundoEl = el('div', 'fundo', document.body);
    window.trocarFundo(CLIENTE.fundo);
    stage = el('div', 'stage', document.body);
    var g = CFG.grade, cols = CFG.colunas;
    var cw = (W - 2 * g.margem - (cols.length - 1) * g.espaco) / cols.length;
    var y0 = g.topo, y1 = H - g.base;
    cols.forEach(function (col, ci) {
      var x = Math.round(g.margem + ci * (cw + g.espaco)), w = Math.round(cw);
      var itens = col.map(function (id) {
        if (id === 'LOGO') return 'LOGO';
        var l = CFG.loterias[id]; l.id = id; return l;
      });
      var y = y0;
      itens.forEach(function (lot, i) {
        var ultimo = i === itens.length - 1;
        var h = ultimo ? (y1 - y) : alturaNatural(lot);
        if (lot === 'LOGO') {
          montarCentro(x, y, w, h);
        } else {
          montarCard(lot, x, y, w, h);
        }
        y += h + g.espaco;
      });
    });
    rodape = el('div', 'rodape', stage);
    rodape.style.top = (H - g.base + 4) + 'px';
    if (!CFG.mostrarRodape) rodape.style.display = 'none';
    semNet = el('div', 'sem-net', stage); // aviso que só aparece quando a TV fica sem internet
    semNet.style.top = (H - g.base + 6) + 'px';
    semNet.style.right = g.margem + 'px';
    aviso = el('div', 'aviso', document.body);
    cortina = el('div', 'cortina', document.body);
  }

  function texto(div, t, h, cls) {
    div.innerHTML = '';
    var s = el('span', 'txt' + (cls ? ' ' + cls : ''), div);
    s.appendChild(document.createTextNode(t));
    div.style.fontSize = Math.round(h * 0.78) + 'px';
  }

  function bolas(div, lista, w, h, cor, colunas) {
    div.innerHTML = '';
    div.style.padding = '0';
    var n = lista.length;
    if (!n) return;
    var cols = colunas || n, linhas = Math.ceil(n / cols);
    var cw = w / cols, ch = h / linhas;
    var d = Math.floor(Math.min(cw - (colunas ? 4 : 3), ch - (colunas ? 5 : 4)));
    d = Math.min(d, 30);
    var box = el('div', 'bolas' + (colunas ? ' grade' : ''), div);
    lista.forEach(function (v) {
      var cel = el('div', 'cel', box);
      cel.style.width = cw + 'px'; cel.style.height = ch + 'px';
      var b = el('div', 'bola', cel);
      b.style.width = d + 'px'; b.style.height = d + 'px';
      b.style.lineHeight = d + 'px';
      b.style.fontSize = Math.round(d * 0.56) + 'px';
      b.style.background = cor;
      b.appendChild(document.createTextNode(limpa(v)));
    });
  }

  function linhaFaixa(div, lot, d, i, h) {
    div.innerHTML = '';
    div.style.fontSize = Math.round(h * 0.78) + 'px';
    var f = d.faixas[i];
    var linha = el('div', 'linha', div);
    var a = el('span', 'd', linha), b = el('span', 'g', linha), c = el('span', 'v', linha);
    a.appendChild(document.createTextNode((lot.rotulos && lot.rotulos[i]) || limpa(f && f.desc).toUpperCase()));
    if (!f || rateioPendente(d)) {
      b.appendChild(document.createTextNode('AGUARDANDO RATEIO'));
    } else if (f.ganh === 0) {
      b.appendChild(document.createTextNode('NÃO HOUVE GANHADOR'));
      b.className = 'g zero';
    } else {
      b.appendChild(document.createTextNode(f.ganh === 1 ? '1 GANHADOR' : milhar(f.ganh) + ' GANHADORES'));
      c.appendChild(document.createTextNode(reais(f.valor)));
    }
  }

  // Loteca: "1  PALMEIRAS  1 x 0  ESTUDIANTES  [1]" — a coluna que deu: 1, X (empate) ou 2
  function linhaJogo(div, lot, d, i, h) {
    div.innerHTML = '';
    div.style.fontSize = Math.round(h * 0.78) + 'px';
    var j = (d.jogos || [])[i];
    if (!j) return;
    var placar = j.g1 !== null && j.g2 !== null;
    var col = !placar ? '' : j.g1 > j.g2 ? '1' : j.g1 < j.g2 ? '2' : 'X';
    var linha = el('div', 'linha jogo', div);
    var n = el('span', 'n', linha), t1 = el('span', 't1', linha), pl = el('span', 'pl', linha);
    var t2 = el('span', 't2', linha), c = el('span', 'col', linha);
    n.appendChild(document.createTextNode(String(j.n)));
    t1.appendChild(document.createTextNode(j.t1));
    t2.appendChild(document.createTextNode(j.t2));
    if (col === '1') t1.className += ' venceu';
    if (col === '2') t2.className += ' venceu';
    pl.appendChild(document.createTextNode(placar ? j.g1 + ' x ' + j.g2 : '-'));
    if (col) { c.appendChild(document.createTextNode(col)); c.style.background = lot.bola; }
    else c.style.display = 'none';
  }

  function statusTexto(d, idx) {
    if (rateioPendente(d)) return { t: 'APURANDO PRÊMIOS...', c: 'pend' };
    var f = d.faixas[idx];
    if (!f || f.ganh === 0) return { t: 'ACUMULOU!', c: 'acum' };
    return { t: f.ganh === 1 ? '1 GANHADOR!' : milhar(f.ganh) + ' GANHADORES!', c: 'ganhou' };
  }

  function ajustar(div) {
    // diminui a letra até o texto caber na barra
    var tam = parseFloat(div.style.fontSize) || 10, guarda = 0;
    while (div.scrollWidth > div.clientWidth + 0.5 && tam > 5 && guarda++ < 40) {
      tam -= 0.5;
      div.style.fontSize = tam + 'px';
    }
  }

  function desenhar(lotId) {
    var card = cards[lotId], lot = card.lot, d = cache[lotId] && cache[lotId].d;
    var brilha = !!(d && d.acumulado && !rateioPendente(d) && CLIENTE.brilho !== false);
    card.box.className = 'card' + (brilha ? ' acumulada' : '') + (CLIENTE.reflexo !== false ? ' reflexo' : '');
    card.slots.forEach(function (s) {
      var div = s.el, tipo = s.tipo, m;
      div.className = 'slot';
      if (!d) { div.innerHTML = ''; if (tipo === 'concurso') texto(div, 'CARREGANDO...', s.h); return; }

      if (tipo === 'concurso') texto(div, 'CONCURSO ' + d.concurso, s.h, 'forte');
      else if (tipo === 'data') texto(div, d.data, s.h, 'forte');
      else if (tipo === 'proximo') {
        if (atrasado(d)) {
          texto(div, 'CONCURSO ' + (d.concurso + 1) + ': AGUARDANDO RESULTADO', s.h, 'forte');
          div.className = 'slot st-pend';
        } else texto(div, 'PRÓXIMO: ' + (d.proxData ? dataCurta(d.proxData) : 'CONCURSO ' + (d.concurso + 1)), s.h);
      }
      else if (tipo === 'dezenas') bolas(div, d.dezenas, s.w, s.h, lot.bola);
      else if (tipo === 'dezenas2') bolas(div, d.dezenas2, s.w, s.h, lot.bola);
      else if (tipo === 'grade') bolas(div, d.dezenas, s.w, s.h, lot.bola, lot.colunas || 5);
      else if (tipo === 'trevos') bolas(div, d.trevos, s.w, s.h, lot.trevo || lot.bola);
      else if (tipo === 'status' || tipo === 'status2') {
        var st = statusTexto(d, tipo === 'status2' ? 4 : 0);
        texto(div, st.t, s.h, 'forte');
        div.className = 'slot st-' + st.c + (brilha && st.c === 'acum' ? ' pulsa' : '');
      }
      else if ((m = /^faixa(\d+)$/.exec(tipo))) linhaFaixa(div, lot, d, +m[1], s.h);
      else if ((m = /^jogo(\d+)$/.exec(tipo))) linhaJogo(div, lot, d, +m[1], s.h);
      else if (tipo === 'time') texto(div, 'TIME DO CORAÇÃO: ' + (d.extra || '-'), s.h, 'forte');
      else if (tipo === 'mes') texto(div, 'MÊS DA SORTE: ' + (d.extra || '-').toUpperCase(), s.h, 'forte');
      else if ((m = /^bilhete(\d+)$/.exec(tipo))) {
        var bil = (d.ordem.length ? d.ordem : d.dezenas)[+m[1]] || '';
        texto(div, bil ? bilhete5(bil) : '', s.h * 1.05, 'bilhete');
        div.style.color = lot.bola;
      }
      else if ((m = /^premio(\d+)$/.exec(tipo))) {
        var fx = d.faixas[+m[1]], onde = (d.locais || [])[+m[1]] || '', valor = fx && fx.valor ? reais(fx.valor) : '';
        // cidade/UF onde saiu o prêmio no lugar de "1º PRÊMIO" (o número já aparece ao lado do bilhete)
        texto(div, onde && valor ? onde + ':  ' + valor : (onde || valor), s.h, 'forte');
      }
      else if (tipo === 'estimativa') {
        texto(div, d.estimativa > 0 ? 'ESTIMATIVA PRÓXIMO: ' + reais(d.estimativa)
          : 'PRÓXIMO SORTEIO: ' + (d.proxData ? dataCurta(d.proxData) : 'CONCURSO ' + (d.concurso + 1)), s.h, 'forte');
        if (s.glow) s.glow.style.display = brilha && d.estimativa > 0 ? 'block' : 'none'; // acumulada: moldura piscando
      }
      else if (tipo.indexOf('texto:') === 0) texto(div, tipo.substr(6), s.h, 'forte');

      if (tipo !== 'dezenas' && tipo !== 'dezenas2' && tipo !== 'grade' && tipo !== 'trevos') ajustar(div);
    });
  }

  function desenharTudo() { LISTA.forEach(function (l) { desenhar(l.id); }); atualizarRodape(); }

  function atualizarRodape() {
    if (!rodape) return;
    var t;
    if (estado.ultimaOk) {
      t = 'Atualizado ' + (estado.ultimaOk.toDateString() === new Date().toDateString() ? 'às ' :
        estado.ultimaOk.getDate() + '/' + (estado.ultimaOk.getMonth() + 1) + ' ') + hhmm(estado.ultimaOk);
    }
    else t = 'Buscando resultados...';
    if (estado.falhas > 0) t += '  •  ' + (estado.falhas >= LISTA.length ? 'SEM INTERNET' : estado.falhas + ' sem resposta') + ', exibindo últimos salvos';
    if (estado.proxima) t += '  •  próxima busca ' + hhmm(estado.proxima);
    rodape.innerHTML = '';
    rodape.appendChild(document.createTextNode(t));
    avisoSemInternet();
  }

  // Nenhuma loteria respondeu na última busca = a TV está sem internet. Some sozinho quando voltar.
  function avisoSemInternet() {
    if (!semNet) return;
    var sem = estado.falhas >= LISTA.length;
    semNet.style.display = sem ? 'block' : 'none';
    if (!sem) return;
    var u = estado.ultimaOk, desde = !u ? '' : ' · ' + (u.toDateString() === new Date().toDateString() ? '' :
      u.getDate() + '/' + (u.getMonth() + 1) + ' ') + hhmm(u);
    semNet.innerHTML = '';
    semNet.appendChild(document.createTextNode('sem internet' + desde));
  }

  function mostrarAviso(t) {
    aviso.innerHTML = '';
    aviso.appendChild(document.createTextNode(t));
    aviso.style.opacity = '1';
    clearTimeout(mostrarAviso.t);
    mostrarAviso.t = setTimeout(function () { aviso.style.opacity = '0'; }, 2500);
  }

  /* ---------------- ciclo de atualização ---------------- */
  function emPico() {
    var d = new Date(), m = d.getHours() * 60 + d.getMinutes(), dia = d.getDay();
    var lista = CFG.pico && CFG.pico.length !== undefined ? CFG.pico : [CFG.pico];
    for (var i = 0; i < lista.length; i++) {
      var p = lista[i];
      if (!p) continue;
      if (p.dias && p.dias.length && p.dias.indexOf(dia) < 0) continue;
      if (m >= minutosDe(p.inicio) && m <= minutosDe(p.fim)) return true;
    }
    return false;
  }

  function agendar() {
    clearTimeout(estado.timer);
    var min = (emPico() || algumAtrasado()) ? CFG.intervaloPicoMin : CFG.intervaloNormalMin;
    if (estado.falhas >= LISTA.length) min = Math.min(min, 2); // sem internet: tenta de novo a cada 2 min
    estado.proxima = new Date(Date.now() + min * 60000);
    estado.timer = setTimeout(atualizarTudo, min * 60000);
    atualizarRodape();
  }

  function atualizarTudo() {
    if (estado.ocupado) return;
    estado.ocupado = true;
    var falhas = 0, fila = LISTA.slice(), ativos = 0, PARALELO = 3;
    function terminou() {
      estado.ocupado = false;
      estado.falhas = falhas;
      if (falhas < LISTA.length) {
        estado.ultimaOk = new Date();
        try { localStorage.setItem(CACHE_KEY + '_ok', String(estado.ultimaOk.getTime())); } catch (e) {}
      }
      agendar();
    }
    function proxima() {
      if (!fila.length) { if (ativos === 0) terminou(); return; }
      var lot = fila.shift();
      ativos++;
      buscarLoteria(lot).then(function (d) {
        var atual = cache[lot.id] && cache[lot.id].d;
        if (!d) { falhas++; }
        else if (!atual || d.concurso > atual.concurso ||
                 (d.concurso === atual.concurso && JSON.stringify(d) !== JSON.stringify(atual))) {
          cache[lot.id] = { d: d, em: Date.now() };
          salvarCache();
        }
        desenhar(lot.id);
      }).then(null, function () { falhas++; }).then(function () { ativos--; proxima(); });
    }
    for (var k = 0; k < PARALELO; k++) proxima();
  }

  function verificarRecarga() {
    var agora = new Date();
    var alvo = minutosDe(CFG.recarregarDiariamenteAs || '05:00');
    var m = agora.getHours() * 60 + agora.getMinutes();
    if (agora.toDateString() !== estado.carregadoEm.toDateString() && m >= alvo) location.reload();
  }

  /* ---------------- proteção da tela ---------------- */
  var PASSOS = [[0, 0], [1, 1], [2, 0], [1, -1], [0, -2], [-1, -1], [-2, 0], [-1, 1], [0, 2]];
  var passo = 0;
  function deslocar() {
    var p = CFG.protecaoTela || {}, m = p.deslocamentoPx || 0;
    if (!m) return;
    passo = (passo + 1) % PASSOS.length;
    desloc.x = PASSOS[passo][0] * m / 2; desloc.y = PASSOS[passo][1] * m / 2;
    escala();
  }
  function verificarCortina() {
    var hor = CFG.protecaoTela && CFG.protecaoTela.telaPretaHorario;
    var ligar = false;
    if (hor && hor.de && hor.ate) {
      var d = new Date(), m = d.getHours() * 60 + d.getMinutes(), a = minutosDe(hor.de), b = minutosDe(hor.ate);
      ligar = a <= b ? (m >= a && m < b) : (m >= a || m < b);
    }
    cortina.style.display = ligar ? 'block' : 'none';
  }

  window.forceRefresh = function () {
    cortina.style.display = 'none';
    mostrarAviso('Atualizando resultados...');
    clearTimeout(estado.timer);
    atualizarTudo();
  };


  window.addEventListener('resize', escala);

  window.carregarFonte = carregarFonte; // usado pela tela de Configurações (prévia das fontes)

  /** Liga o painel. "cliente" = { nome, subtitulo, logoCaixa, fonte, fonteTitulos, fonteNome, corNome } */
  window.iniciarPainel = function (cliente) {
    if (stage) return;
    CLIENTE = cliente || CFG.cliente || {};
    // "Quadro da Federal" nas Configurações: a lotérica pode mostrar a Loteca no lugar da Federal
    if (CLIENTE.quadroFederal === 'loteca' && CFG.loterias.loteca) {
      CFG.colunas = CFG.colunas.map(function (c) { return c.map(function (id) { return id === 'federal' ? 'loteca' : id; }); });
      montarLista();
    }
    if (CLIENTE.telaPreta !== undefined) {
      CFG.protecaoTela = CFG.protecaoTela || {};
      CFG.protecaoTela.telaPretaHorario = CLIENTE.telaPreta;
    }
    montar();
    escala();
    aplicarFontes();
    desenharTudo();
    atualizarTudo();
    verificarCortina();
    setInterval(function () {
      atualizarRodape(); verificarRecarga(); verificarCortina();
      LISTA.forEach(function (l) { var c = cache[l.id]; if (c && c.d && c.d.proxData) desenhar(l.id); });
      // se algo ficou atrasado no meio de um intervalo longo, antecipa a próxima busca
      if (algumAtrasado() && estado.proxima && estado.proxima - Date.now() > CFG.intervaloPicoMin * 60000 && !estado.ocupado) {
        clearTimeout(estado.timer); atualizarTudo();
      }
    }, 60000);
    setInterval(deslocar, ((CFG.protecaoTela && CFG.protecaoTela.intervaloMin) || 4) * 60000);
  };

})();
