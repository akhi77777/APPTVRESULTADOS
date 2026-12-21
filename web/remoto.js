/*
 * PAINEL EXTERNO — a TV conversa com o painel de controle (Firebase Realtime Database).
 * - A TV entra sozinha com um login anônimo (sem senha) e ganha um código de 8 letras.
 * - O dono digita esse código no painel para ligar a TV à conta dele.
 * - A TV manda o estado (ligada, versão, internet, concursos) e, se o app tiver, uma foto da tela.
 * - A TV aplica as configurações e os comandos mandados pelo painel.
 * Tudo é opcional: sem internet ou sem painel, a TV funciona normalmente.
 * ES5 para rodar em TVs antigas.
 */
(function () {
  'use strict';

  var FB = {
    apiKey: 'AIzaSyCHMWutPHdje0-L7WiAzIkWwUUiLaNO5Pw', // chave pública do app web (não é segredo; a segurança está nas regras do banco)
    db: 'https://painel-loterias-default-rtdb.firebaseio.com'
  };
  var LS = 'painel_remoto_v1';          // login anônimo e código desta TV
  var KEY_CLIENTE = 'painel_cliente_v1'; // mesmas configurações da tela de Configurações
  var CAMPOS = ['nome', 'subtitulo', 'fonte', 'fonteTitulos', 'fonteNome', 'logoCaixa', 'quadroFederal',
    'brilho', 'reflexo', 'fundo', 'telaPreta'];
  var app = window.AppTV || null;

  var eu = ler() || {};
  var info = { ligada: false, nome: '', conectado: false };

  function ler() { try { return JSON.parse(localStorage.getItem(LS) || 'null'); } catch (e) { return null; } }
  function gravar() { try { localStorage.setItem(LS, JSON.stringify(eu)); } catch (e) {} }

  /* ---------------- rede ---------------- */
  function req(metodo, url, corpo, tipo, cb) {
    var x = new XMLHttpRequest();
    x.open(metodo, url, true);
    x.timeout = 20000;
    if (corpo !== null) x.setRequestHeader('Content-Type', tipo || 'application/json');
    x.onload = function () {
      var d = null;
      try { d = x.responseText ? JSON.parse(x.responseText) : null; } catch (e) {}
      if (x.status >= 200 && x.status < 300) cb(null, d);
      else cb(new Error('HTTP ' + x.status), d);
    };
    x.onerror = x.ontimeout = function () { cb(new Error('rede')); };
    x.send(corpo === null ? null : (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)));
  }

  /* ---------------- login anônimo (sem senha) ---------------- */
  function token(cb) {
    if (eu.idToken && eu.exp && Date.now() < eu.exp - 120000) return cb(null, eu.idToken);
    if (eu.refresh) {
      req('POST', 'https://securetoken.googleapis.com/v1/token?key=' + FB.apiKey,
        'grant_type=refresh_token&refresh_token=' + encodeURIComponent(eu.refresh),
        'application/x-www-form-urlencoded', function (err, d) {
          if (err || !d || !d.id_token) {
            // conta apagada ou chave inválida: começa de novo
            if (d && d.error) { eu = {}; gravar(); return token(cb); }
            return cb(err || new Error('token'));
          }
          eu.idToken = d.id_token; eu.refresh = d.refresh_token; eu.uid = d.user_id;
          eu.exp = Date.now() + (+d.expires_in || 3600) * 1000;
          gravar(); cb(null, eu.idToken);
        });
      return;
    }
    req('POST', 'https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=' + FB.apiKey,
      { returnSecureToken: true }, null, function (err, d) {
        if (err || !d || !d.idToken) return cb(err || new Error('signUp'));
        eu = { uid: d.localId, idToken: d.idToken, refresh: d.refreshToken, exp: Date.now() + (+d.expiresIn || 3600) * 1000 };
        gravar(); cb(null, eu.idToken);
      });
  }

  function banco(metodo, caminho, corpo, cb) {
    token(function (err, t) {
      if (err) return cb && cb(err);
      req(metodo, FB.db + '/' + caminho + '.json?auth=' + encodeURIComponent(t), corpo, null, function (e, d) {
        info.conectado = !e;
        if (e && /HTTP 401/.test(e.message)) { eu.exp = 0; gravar(); } // token vencido: renova na próxima
        if (cb) cb(e, d);
      });
    });
  }

  /* ---------------- código para ligar a TV ao painel ---------------- */
  var LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O e 1/I, para não confundir
  function novoCodigo() {
    var s = '';
    for (var i = 0; i < 8; i++) s += LETRAS.charAt(Math.floor(Math.random() * LETRAS.length));
    return s;
  }
  function garantirCodigo(cb) {
    if (!eu.codigo) { eu.codigo = novoCodigo(); gravar(); }
    banco('GET', 'codigos/' + eu.codigo, null, function (err, dono) {
      if (err) return cb && cb(err);
      if (dono === eu.uid) return cb && cb(null);
      if (dono) { eu.codigo = novoCodigo(); gravar(); return garantirCodigo(cb); } // código já usado por outra TV
      banco('PUT', 'codigos/' + eu.codigo, JSON.stringify(eu.uid), function (e2) {
        if (e2) return cb && cb(e2);
        banco('PUT', 'tvs/' + eu.uid + '/codigo', JSON.stringify(eu.codigo), cb);
      });
    });
  }
  function codigoBonito() { return eu.codigo ? eu.codigo.slice(0, 4) + '-' + eu.codigo.slice(4) : ''; }

  /* ---------------- cidade aproximada (pela internet, sem GPS) ---------------- */
  // Uma vez por dia a TV pergunta a um serviço gratuito de onde vem a conexão. Só guarda cidade, estado,
  // coordenadas aproximadas e o provedor (o número de IP não é enviado ao painel).
  var IN_APP = location.hostname === 'app.local';
  function viaApp(url) { return IN_APP ? '/proxy?u=' + encodeURIComponent(url) : url; }
  var FONTES_LOCAL = [
    { url: 'https://ipwho.is/?lang=pt-BR', ler: function (d) {
      return d && d.success !== false && d.city ? { cidade: d.city, uf: d.region_code || d.region || '', pais: d.country_code || '',
        lat: d.latitude, lon: d.longitude, provedor: (d.connection && (d.connection.isp || d.connection.org)) || '' } : null; } },
    { url: 'https://ipapi.co/json/', ler: function (d) {
      return d && !d.error && d.city ? { cidade: d.city, uf: d.region_code || d.region || '', pais: d.country_code || '',
        lat: d.latitude, lon: d.longitude, provedor: d.org || '' } : null; } }
  ];
  function descobrirLocal(i) {
    i = i || 0;
    if (i >= FONTES_LOCAL.length) return;
    if (eu.local && eu.local.ts && Date.now() - eu.local.ts < 24 * 3600000) return; // já sabe (vale por 1 dia)
    req('GET', viaApp(FONTES_LOCAL[i].url), null, null, function (err, d) {
      var l = err ? null : FONTES_LOCAL[i].ler(d);
      if (!l) return descobrirLocal(i + 1);
      l.ts = Date.now();
      eu.local = l; gravar();
      enviarEstado();
    });
  }

  /* ---------------- estado e foto ---------------- */
  function versaoApp() { try { return app && app.versao ? app.versao() : ''; } catch (e) { return ''; } }
  function enviarEstado() {
    var p = window.estadoPainel ? window.estadoPainel() : {};
    var cli = {};
    CAMPOS.forEach(function (k) { if (p.cliente && p.cliente[k] !== undefined) cli[k] = p.cliente[k]; });
    banco('PUT', 'tvs/' + eu.uid + '/estado', {
      visto: { '.sv': 'timestamp' },
      versaoApp: versaoApp() || 'navegador',
      semInternet: !!p.semInternet,
      ultimaOk: p.ultimaOk || null,
      concursos: p.concursos || {},
      cliente: cli,
      local: eu.local || null,
      tela: (window.screen ? screen.width + 'x' + screen.height : '')
    });
  }
  // o app (APK 1.0.23+) tira a foto e devolve em window.fotoPronta(img)
  window.fotoPronta = function (img) {
    if (eu.uid && img && img.length > 1000 && img.length < 290000)
      banco('PUT', 'tvs/' + eu.uid + '/foto', { img: img, ts: { '.sv': 'timestamp' } });
  };
  function enviarFoto() {
    if (app && app.pedirFotoTela) { try { app.pedirFotoTela(); } catch (e) {} }
  }

  /* ---------------- configurações e comandos vindos do painel ---------------- */
  function aplicarConfig(cfg) {
    if (!cfg || !cfg.ts || cfg.ts <= (eu.configTs || 0)) return;
    var atual = null;
    try { atual = JSON.parse(localStorage.getItem(KEY_CLIENTE) || 'null'); } catch (e) {}
    atual = atual || {};
    var mudou = false;
    CAMPOS.forEach(function (k) {
      if (cfg.cliente && cfg.cliente.hasOwnProperty(k) && JSON.stringify(atual[k]) !== JSON.stringify(cfg.cliente[k])) {
        atual[k] = cfg.cliente[k]; mudou = true;
      }
    });
    eu.configTs = cfg.ts; gravar();
    if (mudou) {
      try { localStorage.setItem(KEY_CLIENTE, JSON.stringify(atual)); } catch (e) {}
      setTimeout(function () { location.reload(); }, 300);
    }
  }
  function executar(cmd) {
    if (!cmd || !cmd.ts || cmd.ts <= (eu.comandoTs || 0)) return;
    eu.comandoTs = cmd.ts; gravar();
    banco('PUT', 'tvs/' + eu.uid + '/comandoFeito', JSON.stringify(cmd.ts), function () {
      if (cmd.tipo === 'atualizar' && window.forceRefresh) window.forceRefresh();
      else if (cmd.tipo === 'recarregar') location.reload();
      else if (cmd.tipo === 'procurarAtualizacao' && app && app.procurarAtualizacao) { try { app.procurarAtualizacao(); } catch (e) {} }
      else if (cmd.tipo === 'foto') enviarFoto();
      setTimeout(enviarEstado, 3000);
    });
  }

  /* ---------------- ciclo ---------------- */
  var voltas = 0;
  function ciclo() {
    voltas++;
    if (voltas % 4 === 1) enviarEstado();  // sinal de vida a cada ~2 min (com ou sem dono)
    banco('GET', 'tvs/' + eu.uid + '/dono', null, function (err, dono) {
      if (err) return;
      info.ligada = !!dono;
      if (!dono) {
        if (voltas % 10 === 1) garantirCodigo(); // sem dono: mantém o código válido (a cada ~5 min)
        return;
      }
      banco('GET', 'tvs/' + eu.uid + '/nome', null, function (e, n) { if (!e) info.nome = n || ''; });
      banco('GET', 'tvs/' + eu.uid + '/config', null, function (e, c) { if (!e) aplicarConfig(c); });
      banco('GET', 'tvs/' + eu.uid + '/comando', null, function (e, c) { if (!e) executar(c); });
      if (voltas % 10 === 2) enviarFoto();   // a cada ~5 min
      if (voltas % 120 === 3) descobrirLocal(); // confere a cidade (no máximo 1 vez por dia)
    });
  }

  function iniciar() {
    token(function (err) {
      if (err) { setTimeout(iniciar, 120000); return; } // sem internet: tenta de novo em 2 min
      garantirCodigo(function () {
        enviarEstado();
        descobrirLocal();
        ciclo();
        setInterval(ciclo, 30000);
      });
    });
  }

  /* ---------------- linha na tela de Configurações ---------------- */
  window.remotoInfo = function () {
    if (!eu.uid) return 'Painel externo: conectando…';
    if (info.ligada) return 'Painel externo: TV ligada' + (info.nome ? ' como "' + info.nome + '"' : '') + ' ✓';
    return 'Painel externo: código desta TV ' + codigoBonito() + ' (digite no painel para ligar)';
  };
  // mostra a linha quando a tela de Configurações abre (sem mexer no configuracoes.js)
  function linhaConfig() {
    var cx = document.querySelector('.cfg-caixa');
    if (!cx || cx.querySelector('.cfg-remoto')) return;
    var d = document.createElement('div');
    d.className = 'cfg-dica cfg-remoto';
    d.style.color = info.ligada ? '' : '#ffd54a'; // sem painel: destaca o código
    d.style.fontWeight = 'bold';
    d.appendChild(document.createTextNode(window.remotoInfo()));
    // logo no topo da tela (embaixo do título), para não ficar escondida no fim da lista
    var sub = cx.querySelector('.cfg-sub');
    if (sub && sub.nextSibling) cx.insertBefore(d, sub.nextSibling); else cx.appendChild(d);
  }
  if (window.MutationObserver) new MutationObserver(linhaConfig).observe(document.body, { childList: true });

  setTimeout(iniciar, 5000); // deixa o painel abrir primeiro
})();
