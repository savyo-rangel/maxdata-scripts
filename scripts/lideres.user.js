// ==UserScript==
// @name         MaxData | Pedidos de desmarque e relatos (líderes)
// @namespace    maxdata-lideres-local
// @version      1.4.1
// @author       Caio Cesar, Savyo Rangel - T&D
// @updateURL    https://savyo-rangel.github.io/maxdata-scripts/scripts/lideres.user.js
// @downloadURL  https://savyo-rangel.github.io/maxdata-scripts/scripts/lideres.user.js
// @description  Mostra no painel os pedidos de desmarque (prioridade AGUARDANDO RETORNO) de todas as equipes, com som, e os atendimentos há mais de 30 min sem relato.
// @match        https://painel.maxdata.com.br/*
// @run-at       document-start
// @sandbox      JavaScript
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      externo.maxdatasistema.com.br
// ==/UserScript==
(() => {
  "use strict";
  const pagina = "undefined" != typeof unsafeWindow ? unsafeWindow : window;
  if (pagina.__maxdataSupervisaoV3) return;
  pagina.__maxdataSupervisaoV3 = !0;
  const CONFIG = Object.freeze({
    intervaloMinutos: 30,
    toleranciaMinutos: 10,
    avisoMarcadoDepoisDeFecharMin: 10,
    urlMaxAtendimento: "http://externo.maxdatasistema.com.br",
    atualizarRelatosMinutos: 2,
    esperaEntreBuscasMs: 1500,
    toleranciaAusenciaMs: 3e4,
    diasHistorico: 3,
    reforcoPedidoMin: 5,
    equipesLider: [ "MAX-ATACADO/DISTRIBUIÇÃO - MURILLO", "MAX-AUTOCENTER/POSTO - HERICK", "MAX-FARMA/AGRO - DAVI", "MAX-GOIÂNIA", "MAX-IMPERATRIZ", "MAX-VAREJO/FOOD - THENEDS" ],
    maxEncerradosNaTela: 150,
    padroesAutomaticos: [ /capturou este atendimento/i, /^Mudou (a|o|as|os) /i, /transferiu (este|o) atendimento/i, /^Atendimento (transferido|finalizado|encerrado|reaberto)/i, /^Tempo de atendimento:/i, /^Agendou para:/i ],
    atalhosAnotacao: [ "Cobrei o relato do analista", "Analista informou o andamento", "Cliente aguardando retorno", "Escalado ao suporte" ]
  }), I_MS = 6e4 * CONFIG.intervaloMinutos, ehAguardandoRetorno = v => "4" === String(v ?? "").trim() || /^AGUARDANDO\s+RETORNO$/i.test(String(v ?? "").replace(/\s+/g, " ").trim()), LIMITE_MS = 6e4 * (CONFIG.intervaloMinutos + CONFIG.toleranciaMinutos), urlOS = os => `${CONFIG.urlMaxAtendimento}/Atendimentos/Atendimento/${encodeURIComponent(os)}`;
  let falhaGravacao = !1;
  function ler(chave, padrao) {
    try {
      const v = GM_getValue(chave, null);
      return null == v ? padrao : "string" == typeof v ? JSON.parse(v) : v;
    } catch (e) {
      return console.error("[Supervisão] Erro lendo", chave, e), padrao;
    }
  }
  function gravar(chave, valor) {
    try {
      return GM_setValue(chave, JSON.stringify(valor)), falhaGravacao = !1, !0;
    } catch (e) {
      return falhaGravacao = !0, console.error("[Supervisão] Erro gravando", chave, e), 
      !1;
    }
  }
  let ativos = ler("maxdata-supervisao-v3-ativos", {});
  ativos && "object" == typeof ativos && !Array.isArray(ativos) || (ativos = {});
  let encerrados = ler("maxdata-supervisao-v3-encerrados", []);
  Array.isArray(encerrados) || (encerrados = []);
  const prefs = Object.assign({
    recolhido: !1
  }, ler("maxdata-supervisao-v3-prefs", {}));
  let ultimaGravacaoAtivos = 0;
  function salvarAtivos() {
    return ultimaGravacaoAtivos = Date.now(), gravar("maxdata-supervisao-v3-ativos", ativos);
  }
  function salvarEncerrados() {
    return gravar("maxdata-supervisao-v3-encerrados", encerrados);
  }
  function salvarPrefs() {
    gravar("maxdata-supervisao-v3-prefs", prefs);
  }
  function podarHistorico() {
    const limite = Date.now() - 864e5 * CONFIG.diasHistorico, antes = encerrados.length;
    encerrados = encerrados.filter(r => (r.fim || r.encerradoEm || 0) >= limite), encerrados.length !== antes && salvarEncerrados();
  }
  podarHistorico();
  for (const r of encerrados) "nao-atende" === r.saida && (r.saida = "cancelado");
  function normalizarNomePessoa(n) {
    return String(n ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/^\d+\s*-\s*/, "").replace(/\s+/g, " ").trim().toUpperCase();
  }
  const codigosAnalistas = ler("maxdata-supervisao-codigos-analistas", {}), semSufixo = n => n.replace(/\s+-\s+[A-Z]{2,4}$/, "");
  function registrarCodigo(autor) {
    const mm = /^\s*(\d+)\s*-\s*(.+)$/.exec(String(autor || ""));
    if (!mm) return;
    const n = normalizarNomePessoa(mm[2]), atual = codigosAnalistas[n];
    atual !== mm[1] && "?" !== atual && (codigosAnalistas[n] = atual ? "?" : mm[1], 
    gravar("maxdata-supervisao-codigos-analistas", codigosAnalistas));
  }
  function codigoPessoa(nome) {
    const mm = /^\s*(\d+)\s*-/.exec(String(nome || ""));
    if (mm) return mm[1];
    const n = normalizarNomePessoa(nome), c = codigosAnalistas[n] ?? codigosAnalistas[semSufixo(n)];
    return c && "?" !== c ? c : null;
  }
  const nomeAmbiguo = n => "?" === codigosAnalistas[n] || "?" === codigosAnalistas[semSufixo(n)];
  function identidade(a, b) {
    const x = normalizarNomePessoa(a), y = normalizarNomePessoa(b);
    if (!x || !y) return "nao";
    const ca = codigoPessoa(a), cb = codigoPessoa(b);
    return ca && cb ? ca === cb ? "sim" : "nao" : x === y || semSufixo(x) === semSufixo(y) ? nomeAmbiguo(x) || nomeAmbiguo(y) ? "duvida" : "sim" : function nomeParecido(a, b) {
      const x = semSufixo(normalizarNomePessoa(a)), y = semSufixo(normalizarNomePessoa(b));
      return !!x && !!y && x !== y && (x.startsWith(y + " ") || y.startsWith(x + " "));
    }(a, b) ? "duvida" : "nao";
  }
  const mesmaPessoa = (a, b) => "sim" === identidade(a, b), equipeDoAnalista = ler("maxdata-supervisao-equipe-analista", {});
  for (const r of [ ...Object.values(ativos), ...encerrados ]) r.analista && null != r.analistaEquipeId && (equipeDoAnalista[normalizarNomePessoa(r.analista)] ??= String(r.analistaEquipeId));
  let equipeAnalistaMudou = !1;
  function registrarEquipeAnalista(nome, codigo) {
    const n = normalizarNomePessoa(nome);
    n && null != codigo && equipeDoAnalista[n] !== String(codigo) && (equipeDoAnalista[n] = String(codigo), 
    equipeAnalistaMudou = !0);
  }
  function codigoEquipeDe(nome) {
    const n = normalizarNomePessoa(nome);
    if (!n) return null;
    if (equipeDoAnalista[n]) return equipeDoAnalista[n];
    if (equipeDoAnalista[semSufixo(n)]) return equipeDoAnalista[semSufixo(n)];
    const achado = Object.keys(equipeDoAnalista).find(k => semSufixo(k) === semSufixo(n) || codigoPessoa(k) && codigoPessoa(k) === codigoPessoa(nome));
    return achado ? equipeDoAnalista[achado] : null;
  }
  const CHAVE_COLETA = "maxdata-supervisao-coleta", coleta = ler(CHAVE_COLETA, {
    ultimo: 0,
    lacunas: []
  }), migracao = ler("maxdata-supervisao-migracao", {});
  if (!migracao.v1) {
    for (const r of [ ...Object.values(ativos), ...encerrados ]) r.removidoEm && !r.excluidoAnalise && (r.excluidoAnalise = {
      em: r.removidoEm,
      motivo: "Removido da lista antes da versão 1.0 (na época, remover também tirava do relatório)",
      anterior: !0
    }), delete r.semLeituraFinal;
    migracao.v1 = Date.now(), gravar("maxdata-supervisao-migracao", migracao), salvarAtivos(), 
    salvarEncerrados();
  }
  let filtroPainel = null;
  filtroPainel && !Array.isArray(filtroPainel.nomes) && (filtroPainel = null);
  const normalizarNome = s => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim().toUpperCase(), chaveEquipe = s => normalizarNome(s).replace(/\s*-\s*/g, "-"), escopoLider = {
    nomes: CONFIG.equipesLider.map(normalizarNome),
    chaves: new Set(CONFIG.equipesLider.map(chaveEquipe)),
    codigos: []
  };
  filtroPainel = {
    nomes: escopoLider.nomes,
    codigos: [],
    fixo: !0
  };
  const filtroEscopo = () => escopoLider, naListaDoLider = r => escopoLider.codigos.length ? escopoLider.codigos.includes(String(r.equipeId)) || escopoLider.codigos.includes(String(r.analistaEquipeId)) : escopoLider.chaves.has(chaveEquipe(r.equipe));
  function rotuloDoCheckbox(cb) {
    const textos = [], envolvente = cb.closest("label");
    return envolvente && textos.push(envolvente.textContent), cb.id && document.querySelectorAll("label[for]").forEach(l => {
      l.htmlFor === cb.id && textos.push(l.textContent);
    }), normalizarNome(textos.join(" ")) || normalizarNome(cb.parentElement?.textContent);
  }
  const codigoDoCheckbox = cb => (/^idx_chk_(\d+)$/.exec(cb.id || "") || [])[1] || null;
  function checkboxesDoFiltro() {
    const mestre = [ ...document.querySelectorAll('input[type="checkbox"]') ].find(cb => "TODOS" === rotuloDoCheckbox(cb));
    if (!mestre) return null;
    let grupo = mestre.parentElement;
    for (;grupo && grupo !== document.body && grupo.querySelectorAll('input[type="checkbox"]').length < 3; ) grupo = grupo.parentElement;
    if (!grupo) return null;
    const itens = [ ...grupo.querySelectorAll('input[type="checkbox"]') ].filter(cb => cb !== mestre).map(cb => ({
      cb: cb,
      nome: rotuloDoCheckbox(cb),
      codigo: codigoDoCheckbox(cb)
    })).filter(x => x.nome);
    return itens.length ? {
      mestre: mestre,
      itens: itens
    } : null;
  }
  const itemDesejado = x => escopoLider.chaves.has(chaveEquipe(x.nome));
  let reaplicacao = {
    ativa: !1,
    ciclos: 0,
    estaveis: 0,
    timer: null
  }, cliqueDoScript = !1;
  function clicarComoScript(cb) {
    cliqueDoScript = !0;
    try {
      cb.click();
    } finally {
      cliqueDoScript = !1;
    }
  }
  function guardarFiltroDoPainel() {}
  function pararReaplicacao() {
    reaplicacao.ativa = !1, clearTimeout(reaplicacao.timer);
  }
  function passoReaplicar() {
    if (!reaplicacao.ativa || !filtroPainel?.nomes?.length) return pararReaplicacao();
    const f = checkboxesDoFiltro();
    if (f && f.itens.forEach(x => {
      x.codigo && escopoLider.chaves.has(chaveEquipe(x.nome)) && !escopoLider.codigos.includes(x.codigo) && escopoLider.codigos.push(x.codigo);
    }), f) {
      const diferentes = f.itens.filter(x => x.cb.checked !== itemDesejado(x));
      if (diferentes.length) {
        if (reaplicacao.estaveis = 0, ++reaplicacao.ciclos > 12) return console.warn("[Supervisão] Não consegui reaplicar o filtro do painel."), 
        pararReaplicacao();
        f.mestre.checked && f.itens.every(x => x.cb.checked) ? clicarComoScript(f.mestre) : diferentes.forEach(x => clicarComoScript(x.cb));
      } else if (++reaplicacao.estaveis >= 4) return pararReaplicacao();
    }
    reaplicacao.timer = setTimeout(passoReaplicar, 500);
  }
  document.addEventListener("change", e => {
    const cb = e.target;
    if (cliqueDoScript || !e.isTrusted || !(cb instanceof HTMLInputElement) || "checkbox" !== cb.type) return;
    const f = checkboxesDoFiltro();
    f && (cb === f.mestre || f.itens.some(x => x.cb === cb)) && (pararReaplicacao(), 
    setTimeout(guardarFiltroDoPainel, 80));
  }, !0);
  let voceMexeuNoFiltro = !1;
  document.addEventListener("change", e => {
    !cliqueDoScript && e.isTrusted && "checkbox" === e.target?.type && (voceMexeuNoFiltro = !0);
  }, !0), new MutationObserver(() => {
    if (reaplicacao.ativa || voceMexeuNoFiltro || !filtroPainel?.nomes?.length) return;
    const f = checkboxesDoFiltro();
    f && f.itens.some(x => x.cb.checked !== itemDesejado(x)) && (reaplicacao = {
      ativa: !0,
      ciclos: 0,
      estaveis: 0,
      timer: setTimeout(passoReaplicar, 150)
    });
  }).observe(document.documentElement, {
    childList: !0,
    subtree: !0
  });
  const pad = n => String(n).padStart(2, "0"), esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c])), limparTexto = s => String(s ?? "").replace(/\s+/g, " ").trim();
  function fmtDur(min) {
    const m = Math.max(0, Math.round(min));
    if (m < 1) return "menos de 1 min";
    const h = Math.floor(m / 60);
    return h ? `${h}h ${pad(m % 60)}min` : `${m} min`;
  }
  const fmtHora = ts => ts ? `${pad(new Date(ts).getHours())}:${pad(new Date(ts).getMinutes())}` : "—";
  let ultimoPacoteEm = 0;
  const inicioScript = Date.now(), ausencias = new Map, mensagensVistas = new WeakSet;
  function examinar(evento, valor) {
    if (!("string" != typeof valor || valor.length < 40) && valor.startsWith("42")) {
      if (evento && "object" == typeof evento) {
        if (mensagensVistas.has(evento)) return;
        mensagensVistas.add(evento);
      }
      try {
        !function receberMensagem(dado) {
          if ("string" != typeof dado || !dado.startsWith("42") || !dado.includes("os_em_atendimento")) return;
          const corpo = dado.replace(/^42(\/[^,[]*,)?\d*/, "");
          let msg;
          try {
            msg = JSON.parse(corpo);
          } catch {
            return;
          }
          Array.isArray(msg) && "data" === msg[0] && msg[1] && Array.isArray(msg[1].os_em_atendimento) && function processarPacote(p) {
            const agora = Date.now();
            ultimoPacoteEm = agora;
            let mudou = !1;
            const vistos = new Set;
            !function registrarColeta(agora) {
              coleta.ultimo && agora - coleta.ultimo > 6e4 ? (coleta.lacunas.push({
                de: coleta.ultimo,
                ate: agora
              }), coleta.lacunas = coleta.lacunas.filter(l => agora - l.ate < 864e5 * (CONFIG.diasHistorico + 1)).slice(-500), 
              coleta.ultimo = agora, gravar(CHAVE_COLETA, coleta)) : agora - coleta.ultimo > 3e4 && (coleta.ultimo = agora, 
              gravar(CHAVE_COLETA, coleta));
            }(agora);
            for (const item of p.os_em_atendimento) {
              if (!item || null == item.vedId) continue;
              item.Analista && registrarEquipeAnalista(item.Analista, item.analista_consultor_id), 
              item.Consultor && null != item.consultor_id && escopoLider.chaves.has(chaveEquipe(item.Consultor)) && !escopoLider.codigos.includes(String(item.consultor_id)) && escopoLider.codigos.push(String(item.consultor_id));
              const os = String(item.vedId);
              vistos.add(os);
              const transf = Date.parse(item.transfDate), inicio = Number.isFinite(transf) ? transf : agora;
              let r = ativos[os];
              if (r) {
                const analista = limparTexto(item.Analista), equipe = limparTexto(item.Consultor), cliente = limparTexto(item.Fantasia);
                if (analista && analista !== r.analista && (r.transferencias.push({
                  em: Number.isFinite(transf) ? transf : agora,
                  de: r.analista,
                  para: analista
                }), r.analista = analista, r.analistaEquipeId = item.analista_consultor_id ?? r.analistaEquipeId, 
                mudou = !0), equipe && equipe !== r.equipe && (r.equipe = equipe, r.equipeId = item.consultor_id ?? r.equipeId, 
                mudou = !0), cliente && cliente !== r.cliente && (r.cliente = cliente, mudou = !0), 
                Number.isFinite(transf) && transf !== r.inicioAtual) {
                  const vistoAte = r.ultimoVistoEm || r.inicioAtual || r.inicio;
                  transf > vistoAte + CONFIG.toleranciaAusenciaMs && transf > (r.inicioAtual || 0) && (r.retomadas = [ ...r.retomadas || [], {
                    saiuEm: vistoAte,
                    voltouEm: transf,
                    analistaAntes: r.analista,
                    semObservar: !0
                  } ], enfileirar(os, !0)), r.inicioAtual = transf, transf < r.inicio && (r.inicio = transf), 
                  mudou = !0;
                }
                r.ultimoVistoEm = agora;
              } else {
                r = novoRegistro(item, inicio, agora);
                const anterior = encerrados.find(e => e.os === os && ("sem-fechamento" === e.saida && agora - (e.fim || 0) < 864e5 || [ "desmarcado", "para-fechar", "encaminhado" ].includes(e.saida) && agora - (e.fim || 0) < 2592e5 || "agendado" === e.saida && agora < Math.max(e.agendamento?.para || 0, e.fim || 0) + 864e5));
                anterior && (r.status = anterior.status || "pendente", r.acompanhadoDesde = anterior.acompanhadoDesde || null, 
                r.anotacoes = anterior.anotacoes || [], anterior.removidoEm && (r.removidoEm = anterior.removidoEm), 
                anterior.excluidoAnalise && (r.excluidoAnalise = anterior.excluidoAnalise), anterior.primeiroVistoEm && (r.primeiroVistoEm = Math.min(anterior.primeiroVistoEm, r.primeiroVistoEm)), 
                anterior.inicioFonte && (r.inicioFonte = anterior.inicioFonte), r.retomadas = [ ...anterior.retomadas || [], {
                  saiuEm: anterior.fim,
                  voltouEm: agora,
                  analistaAntes: anterior.analista
                } ], anterior.inicio < r.inicio && (r.inicio = anterior.inicio, r.id = anterior.id), 
                encerrados = encerrados.filter(e => e !== anterior), salvarEncerrados(), enfileirar(os, !0)), 
                ativos[os] = r, mudou = !0;
              }
              null != item.Prioridade && String(item.Prioridade) !== String(r.prioridadePainel ?? "") && (r.prioridadePainel = item.Prioridade, 
              ehAguardandoRetorno(item.Prioridade) && enfileirar(os, !0)), ausencias.delete(os);
            }
            for (const os of Object.keys(ativos)) {
              if (vistos.has(os)) continue;
              const a = ausencias.get(os) || {
                desde: agora,
                pacotes: 0
              };
              a.pacotes++, ausencias.set(os, a), a.pacotes >= 3 && agora - a.desde >= CONFIG.toleranciaAusenciaMs && (encerrar(ativos[os], a.desde), 
              ausencias.delete(os), mudou = !0);
            }
            equipeAnalistaMudou && (gravar("maxdata-supervisao-equipe-analista", equipeDoAnalista), 
            equipeAnalistaMudou = !1), (mudou || agora - ultimaGravacaoAtivos > 6e4) && salvarAtivos(), 
            mudou && (agendarBuscas(), agendarRender());
          }(msg[1]);
        }(valor);
      } catch (e) {
        console.error("[Supervisão] Erro processando dados do painel:", e);
      }
    }
  }
  function novoRegistro(item, inicio, agora) {
    return {
      id: `${item.vedId}-${inicio}`,
      os: String(item.vedId),
      cliente: limparTexto(item.Fantasia),
      equipe: limparTexto(item.Consultor),
      equipeId: item.consultor_id ?? null,
      analista: limparTexto(item.Analista),
      analistaEquipeId: item.analista_consultor_id ?? null,
      inicio: inicio,
      inicioAtual: inicio,
      primeiroVistoEm: agora,
      ultimoVistoEm: agora,
      transferencias: [],
      status: "pendente",
      acompanhadoDesde: null,
      anotacoes: [],
      relatosOS: [],
      eventosOS: [],
      relatosAtualizadoEm: null,
      relatosTentativaEm: null,
      relatosErro: null
    };
  }
  function encerrar(r, primeiraAusencia) {
    r.fim = r.ultimoVistoEm, r.fimEstimado = primeiraAusencia - r.ultimoVistoEm > 6e4, 
    r.encerradoEm = Date.now(), delete ativos[r.os], encerrados.unshift(r), salvarEncerrados(), 
    enfileirar(r.os, !0);
  }
  !function instalarEscuta() {
    try {
      const proto = pagina.MessageEvent && pagina.MessageEvent.prototype, desc = proto && Object.getOwnPropertyDescriptor(proto, "data");
      desc && "function" == typeof desc.get && desc.configurable && Object.defineProperty(proto, "data", {
        configurable: !0,
        enumerable: desc.enumerable,
        get: function() {
          const valor = desc.get.call(this);
          return examinar(this, valor), valor;
        }
      });
    } catch (e) {
      console.warn("[Supervisão] Escuta por MessageEvent indisponível:", e);
    }
    const Nativo = pagina.WebSocket;
    if ("function" == typeof Nativo) {
      WebSocketObservado.prototype = Nativo.prototype;
      for (const k of [ "CONNECTING", "OPEN", "CLOSING", "CLOSED" ]) WebSocketObservado[k] = Nativo[k];
      pagina.WebSocket = WebSocketObservado;
    }
    function WebSocketObservado(...args) {
      const ws = new Nativo(...args);
      try {
        ws.addEventListener("message", ev => examinar(ev, ev.data));
      } catch (e) {}
      return ws;
    }
  }();
  const fila = [];
  let osEmLeitura = null, pausaAte = 0, estadoOS = {
    tipo: "ok",
    detalhe: "",
    em: 0
  };
  function agendarBuscas() {
    const agora = Date.now(), interessa = r => !r.excluidoAnalise && naListaDoLider(r), semLeituraFinal = r => !r.relatosAtualizadoEm || r.relatosAtualizadoEm < (r.encerradoEm || r.fim || 0), podeTentar = r => !r.relatosTentativaEm || agora - r.relatosTentativaEm >= 18e4 || r.relatosTentativaEm < (r.encerradoEm || r.fim || 0);
    for (const r of Object.values(ativos)) {
      if (!interessa(r)) continue;
      const desatualizada = r.relatosAtualizadoEm && r.relatosVersao !== VERSAO_LEITURA, espera = desatualizada ? 3e4 : 6e4 * CONFIG.atualizarRelatosMinutos;
      r.relatosTentativaEm && agora - r.relatosTentativaEm < espera || enfileirar(r.os, desatualizada);
    }
    for (const r of []) {
      if (!interessa(r)) continue;
      const limiteDias = EM_ESPERA.includes(r.saida) ? 3 : 2;
      if (agora - (r.encerradoEm || r.fim || 0) > 864e5 * limiteDias) continue;
      if (semLeituraFinal(r)) {
        podeTentar(r) && enfileirar(r.os, !0);
        continue;
      }
      if (registroPorOS(r.os) !== r) continue;
      const desde = agora - (r.encerradoEm || r.fim || 0), intervalo = desde < 216e5 ? 6e5 : 18e5;
      ("sem-fechamento" === r.saida || EM_ESPERA.includes(r.saida) || "cancelado" === r.saida && !r.cancelamento) && ("sem-fechamento" !== r.saida && "cancelado" !== r.saida || desde < 216e5) && (!r.relatosTentativaEm || agora - r.relatosTentativaEm >= intervalo) ? enfileirar(r.os) : r.relatosVersao === VERSAO_LEITURA || r.relatosTentativaEm && agora - r.relatosTentativaEm < 6e5 || enfileirar(r.os);
    }
  }
  function enfileirar(os, prioridade = !1) {
    if (fila.includes(os)) {
      if (!prioridade || fila[0] === os) return;
      fila.splice(fila.indexOf(os), 1);
    }
    prioridade ? fila.unshift(os) : fila.push(os), processarFila();
  }
  function registroPorOS(os) {
    return ativos[os] || encerrados.find(e => e.os === os) || null;
  }
  function processarFila() {
    if (null !== osEmLeitura || !fila.length) return;
    if (Date.now() < pausaAte) return void setTimeout(processarFila, pausaAte - Date.now() + 50);
    const os = fila.shift(), r = registroPorOS(os);
    r ? (osEmLeitura = os, r.relatosTentativaEm = Date.now(), buscarHistoricoOS(os).then(msgs => {
      !function aplicarHistorico(os, msgs) {
        const r = registroPorOS(os);
        r && aplicarHistoricoEm(r, msgs);
      }(os, msgs);
      for (const e of encerrados) e.os !== os || e === r || Date.now() - (e.encerradoEm || e.fim || 0) > 2592e5 || (e.relatosTentativaEm = Date.now(), 
      aplicarHistoricoEm(e, msgs));
      estadoOS = {
        tipo: "ok",
        detalhe: "",
        em: Date.now()
      };
    }).catch(erro => {
      const reg = registroPorOS(os);
      reg && (reg.relatosErro = erro.message, reg.relatosErroEm = Date.now()), erro.login ? (estadoOS = {
        tipo: "login",
        detalhe: "",
        em: Date.now()
      }, pausaAte = Date.now() + 12e4, fila.length = 0) : estadoOS = {
        tipo: "erro",
        detalhe: erro.message,
        em: Date.now()
      }, console.warn("[Supervisão] Não foi possível ler a OS", os, erro), agendarRender();
    }).finally(() => {
      osEmLeitura = null, setTimeout(processarFila, CONFIG.esperaEntreBuscasMs);
    })) : processarFila();
  }
  function buscarHistoricoOS(os) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url: urlOS(os),
        timeout: 2e4,
        nocache: !0,
        headers: {
          "Cache-Control": "no-cache",
          Pragma: "no-cache"
        },
        onload: resp => {
          if (resp.status >= 400) return reject(new Error(`HTTP ${resp.status}`));
          try {
            resolve(function lerHistoricoOS(html, urlFinal) {
              const doc = (new DOMParser).parseFromString(html, "text/html"), caixa = doc.querySelector("#divAcompanhamento");
              if (!caixa) {
                if (doc.querySelector('input[type="password"]') || /login|account/i.test(urlFinal || "")) {
                  const e = new Error("sessão do Max-Atendimento não está aberta");
                  throw e.login = !0, e;
                }
                throw new Error("a página da OS mudou de formato");
              }
              const msgs = [], linhasVistas = new Set, daLinha = (tr, seletor) => [ ...tr.querySelectorAll(seletor) ].find(n => n.closest("tr") === tr) || null;
              for (const autorEl of caixa.querySelectorAll(".postauthor")) {
                const tr = autorEl.closest("tr");
                if (!tr || linhasVistas.has(tr)) continue;
                linhasVistas.add(tr);
                const em = lerDataBR(daLinha(tr, ".postdetails")?.textContent);
                if (!em) continue;
                const autor = limparTexto(autorEl.textContent), tabela = tr.closest("table"), cabecalho = tabela ? [ ...tabela.children ].find(c => "THEAD" === c.tagName) : null, tituloCol = limparTexto(cabecalho?.querySelector("th")?.textContent).toLowerCase(), ehAdm = /^administrativ/.test(tituloCol), ehAnalista = !ehAdm && (/^\d+\s*-\s*\S/.test(autor) || "analista" === tituloCol);
                msgs.push({
                  tipo: ehAdm ? "administrativo" : ehAnalista ? "analista" : "cliente",
                  autor: autor,
                  em: em,
                  texto: textoComQuebras(daLinha(tr, "div.postbody"))
                });
              }
              msgs.sort((a, b) => a.em - b.em);
              const textoPagina = limparTexto(doc.body ? doc.body.textContent : ""), sup = /Atendimento\s+na\s+supervis[ãa]o\.?\s*Enviado em\s*(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}(?::\d{2})?)/i.exec(textoPagina);
              msgs.enviadoSupervisaoEm = sup ? lerDataBR(sup[1]) : null;
              const conc = /Atendimento\s+conclu[íi]do\.?\s*Conclu[íi]do em\s*(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}(?::\d{2})?)/i.exec(textoPagina);
              msgs.concluidoEm = conc ? lerDataBR(conc[1]) : null;
              const canc = /Atendimento\s+cancelado\.?\s*Cancelado em\s*(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}(?::\d{2})?)\s*(?:por:?\s*(.+?)\.{1,3})?\s*(?:Motivo:\s*(.{1,80}?))?(?=\s*(?:Atendimento|Home|Num\.?\s*OS)|$)/i.exec(textoPagina);
              msgs.cancelamento = canc ? {
                em: lerDataBR(canc[1]),
                por: limparTexto(canc[2] || "") || null,
                motivo: limparTexto(canc[3] || "") || null
              } : null;
              const abertura = valorCampo(doc, /^abertura$/i);
              return msgs.abertura = abertura ? lerDataBR(abertura) : null, msgs.responsavel = valorCampo(doc, /^resp\.?$/i), 
              msgs;
            }(resp.responseText, resp.finalUrl));
          } catch (e) {
            reject(e);
          }
        },
        onerror: () => reject(new Error("falha de rede")),
        ontimeout: () => reject(new Error("tempo esgotado"))
      });
    });
  }
  function lerDataBR(txt) {
    const m = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?/.exec(txt || "");
    return m ? new Date(+m[3], +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0)).getTime() : null;
  }
  function textoComQuebras(el) {
    if (!el) return "";
    const copia = el.cloneNode(!0);
    return copia.querySelectorAll("br").forEach(br => br.replaceWith("\n")), copia.textContent.split("\n").map(l => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");
  }
  function valorCampo(doc, rotulo) {
    for (const el of doc.querySelectorAll("label, span, div, td, th, p, b")) {
      if (el.children.length > 1 || !rotulo.test(limparTexto(el.textContent))) continue;
      let alvo = el.parentElement;
      for (let i = 0; i < 3 && alvo; i++, alvo = alvo.parentElement) {
        const campo = alvo.querySelector("select, input:not([type=hidden]):not([type=checkbox]), textarea");
        if (campo) {
          if ("SELECT" === campo.tagName) {
            const op = campo.querySelector("option[selected]") || campo.querySelector("option");
            if (!op) return null;
            const t = limparTexto(op.textContent);
            return /^(selecione|--|—)?$/i.test(t) ? "" : t;
          }
          return limparTexto(campo.getAttribute("value") ?? campo.textContent ?? "");
        }
      }
    }
    return null;
  }
  const nomeSemCodigo = a => limparTexto(a).replace(/^\d+\s*-\s*/, "");
  function ehAutomatica(linha) {
    return CONFIG.padroesAutomaticos.some(rx => rx.test(linha));
  }
  const VERSAO_LEITURA = 9;
  function aplicarHistoricoEm(r, msgsPagina) {
    const os = r.os;
    for (const m of msgsPagina) "analista" !== m.tipo && "administrativo" !== m.tipo || registrarCodigo(m.autor);
    const proximo = [ ativos[os], ...encerrados ].filter(x => x && x !== r && x.os === os && x.inicio > r.inicio).map(x => x.inicio).sort((a, b) => a - b)[0];
    let msgs = msgsPagina;
    if (proximo) {
      msgs = msgsPagina.filter(m => m.em < proximo - 6e4);
      const antes = t => t && t < proximo ? t : null;
      msgs.enviadoSupervisaoEm = antes(msgsPagina.enviadoSupervisaoEm), msgs.concluidoEm = antes(msgsPagina.concluidoEm), 
      msgs.cancelamento = msgsPagina.cancelamento && antes(msgsPagina.cancelamento.em) ? msgsPagina.cancelamento : null, 
      msgs.abertura = msgsPagina.abertura, msgs.responsavel = null;
    }
    r.fim && null == r.fimPainel && (r.fimPainel = r.fim, r.fimPainelEstimado = !!r.fimEstimado);
    const referencia = r.inicioAtual || r.inicio, capturas = msgs.filter(m => "analista" === m.tipo && /capturou este atendimento/i.test(m.texto) && m.em <= referencia + 3e5 && referencia - m.em <= 576e5), captura = capturas[capturas.length - 1];
    if (r.inicioFonte || (r.inicioFonte = "painel"), captura ? (captura.em < r.inicio && (r.inicio = captura.em), 
    Math.abs(captura.em - r.inicio) < 12e4 && (r.inicioFonte = "captura"), r.capturadoPor = limparTexto(/^(.*?)\s+capturou este atendimento/i.exec(captura.texto)?.[1]) || nomeSemCodigo(captura.autor)) : msgs.abertura && msgs.abertura < r.inicio && referencia - msgs.abertura <= 576e5 ? (r.inicio = msgs.abertura, 
    r.inicioFonte = "abertura") : !captura && msgs.abertura && Math.abs(msgs.abertura - r.inicio) < 12e4 && (r.inicioFonte = "abertura"), 
    "painel" === r.inicioFonte && r.analista) {
      const posse = [];
      for (const m of msgs) if (!("analista" !== m.tipo || m.em > referencia + 3e5)) for (const l of m.texto.split("\n")) {
        const t = /Mudou o T[ée]cnico de:\s*(.*?)\s*para:\s*(.+)$/i.exec(l), c = /^(.*?)\s+capturou este atendimento/i.exec(l), para = t ? limparTexto(t[2]) : c ? limparTexto(c[1]) || nomeSemCodigo(m.autor) : null;
        para && posse.push({
          em: m.em,
          para: para
        });
      }
      const ultima = posse[posse.length - 1];
      ultima && "sim" === identidade(ultima.para, r.analista) && ultima.em < r.inicio && (r.inicio = ultima.em, 
      r.inicioFonte = "transferencia");
    }
    const depoisDoInicio = m => "analista" === m.tipo && m.em >= r.inicio - 12e4, porTempo = msgs.find(m => depoisDoInicio(m) && /^Tempo de atendimento:/im.test(m.texto)), porPrioridade = msgs.find(m => depoisDoInicio(m) && /^Mudou a prioridade de:.*para:\s*FECHAR\s*$/im.test(m.texto)), naoAtende = msgs.filter(m => depoisDoInicio(m) && /^Mudou a prioridade de:.*para:\s*N[ÃA]O ATENDE\s*$/im.test(m.texto)).pop() || null, agendou = msgs.filter(m => depoisDoInicio(m) && /^Agendou para:/im.test(m.texto)).pop() || null, pedidos = [];
    for (const m of msgs) if (depoisDoInicio(m)) for (const l of m.texto.split("\n")) {
      const t = /^Mudou a prioridade de:\s*(.*?)\s*para:\s*(.+?)\s*$/i.exec(l);
      if (!t) continue;
      const aberto = pedidos.length && !pedidos[pedidos.length - 1].ate ? pedidos[pedidos.length - 1] : null;
      ehAguardandoRetorno(t[2]) ? aberto || pedidos.push({
        em: m.em,
        por: nomeSemCodigo(m.autor),
        ate: null
      }) : aberto && (aberto.ate = m.em, aberto.novaPrioridade = limparTexto(t[2]), aberto.alteradoPor = nomeSemCodigo(m.autor));
    }
    pedidos.length ? r.pedidosDesmarque = pedidos : delete r.pedidosDesmarque;
    const cancelamento = msgs.cancelamento && msgs.cancelamento.em >= r.inicio ? msgs.cancelamento : null, fech = [ porTempo, porPrioridade ].filter(Boolean).sort((a, b) => a.em - b.em)[0] || null, concluidoEm = msgs.concluidoEm && msgs.concluidoEm >= r.inicio ? msgs.concluidoEm : null;
    if (fech && (r.fechamento = Object.assign(r.fechamento || {}, {
      em: fech.em,
      por: nomeSemCodigo(fech.autor),
      modo: fech === porTempo ? "fechou" : "prioridade-fechar",
      tempoNaOS: porTempo && (/Tempo de atendimento:\s*(.+)/i.exec(porTempo.texto) || [])[1] || null
    }), msgs.enviadoSupervisaoEm && msgs.enviadoSupervisaoEm >= fech.em - 12e4 && (r.fechamento.enviadoSupervisaoEm = msgs.enviadoSupervisaoEm)), 
    concluidoEm) {
      const quem = msgs.filter(m => /atendimento conclu[íi]do/i.test(m.texto) && Math.abs(m.em - concluidoEm) < 6e5).pop();
      r.fechamento = Object.assign(r.fechamento || {
        em: concluidoEm,
        modo: "concluido"
      }, {
        concluidoEm: concluidoEm,
        concluidoPor: quem ? nomeSemCodigo(quem.autor) : null
      }), !fech && r.fim && r.fimEstimado && (r.fim = Math.min(r.fim, concluidoEm));
    }
    const acaoFinal = fech ? Math.max(fech.em, porTempo?.em || 0, r.fechamento?.enviadoSupervisaoEm || 0, concluidoEm || 0) : agendou || naoAtende || cancelamento ? Math.max(agendou?.em || 0, naoAtende?.em || 0, cancelamento?.em || 0) : null, de = r.inicio - 12e4, ate = concluidoEm || msgs.enviadoSupervisaoEm || porTempo || msgs.cancelamento ? Math.max(acaoFinal ?? (r.fim && !r.fimEstimado ? r.fim : Date.now()), concluidoEm || 0, r.fimPainelEstimado ? 0 : r.fimPainel || 0) + 3e5 : Date.now() + 3e5;
    r.relatosAte = ate;
    const relatos = [], eventos = [], trocas = [];
    for (const m of msgs) if (!(m.em < de || m.em > ate)) if ("analista" === m.tipo) {
      const linhas = m.texto.split("\n"), uteis = linhas.filter(l => !ehAutomatica(l)), auto = linhas.filter(l => ehAutomatica(l)), autor = nomeSemCodigo(m.autor), autorCodigo = (/^\s*(\d+)\s*-/.exec(m.autor) || [])[1] || null;
      uteis.length && relatos.push({
        em: m.em,
        autor: autor,
        autorCodigo: autorCodigo,
        texto: uteis.join("\n").slice(0, 4e3)
      }), auto.length && eventos.push({
        em: m.em,
        autor: autor,
        tipo: "automatico",
        texto: auto.join("\n").slice(0, 500)
      });
      for (const l of auto) {
        const t = /Mudou o T[ée]cnico de:\s*(.*?)\s*para:\s*(.+)$/i.exec(l);
        t && t[2].trim() && trocas.push({
          em: m.em,
          de: limparTexto(t[1]),
          para: limparTexto(t[2])
        });
      }
    } else "administrativo" === m.tipo ? eventos.push({
      em: m.em,
      autor: nomeSemCodigo(m.autor),
      tipo: "administrativo",
      texto: m.texto.slice(0, 1500)
    }) : eventos.push({
      em: m.em,
      autor: m.autor || "Cliente",
      tipo: "cliente",
      texto: m.texto.slice(0, 1500)
    });
    const fimPelaOS = extra => Math.max(...extra, relatos.length ? relatos[relatos.length - 1].em : 0, r.fechamento?.enviadoSupervisaoEm && r.fechamento.enviadoSupervisaoEm <= ate ? r.fechamento.enviadoSupervisaoEm : 0), viuSair = r.fimPainel && !r.fimPainelEstimado, acoesFechar = [ porTempo?.em, porPrioridade?.em, naoAtende?.em, agendou?.em ].filter(Boolean);
    r.fechouEm = acoesFechar.length ? Math.min(...acoesFechar) : null, fech && r.fim && (r.fim = viuSair ? r.fimPainel : fimPelaOS([ fech.em, porTempo?.em || 0 ]), 
    r.fimEstimado = !1);
    const capturasDepois = msgs.filter(m => "analista" === m.tipo && /capturou este atendimento/i.test(m.texto) && m.em >= r.inicio - 12e4).map(m => ({
      em: m.em,
      de: null,
      para: limparTexto(/^(.*?)\s+capturou este atendimento/i.exec(m.texto)?.[1]) || nomeSemCodigo(m.autor)
    }));
    r.ultimaCapturaEm = capturasDepois.length ? capturasDepois[capturasDepois.length - 1].em : null;
    const recapturas = capturasDepois.filter(c => c.em > r.inicio + 6e4), doHistorico = [ ...trocas, ...recapturas ].sort((a, b) => a.em - b.em), fonte = doHistorico.length ? doHistorico : r.transferencias || [], segs = [ {
      analista: r.capturadoPor || fonte[0]?.de || r.analista,
      de: r.inicio
    } ];
    for (const t of fonte) {
      const ultimo = segs[segs.length - 1];
      t.em <= ultimo.de ? ultimo.analista = t.para : t.para && t.para !== ultimo.analista && segs.push({
        analista: t.para,
        de: t.em
      });
    }
    const ultimoSeg = segs[segs.length - 1];
    if (!r.fim && r.analista && ultimoSeg.analista !== r.analista && (r.inicioAtual || 0) > ultimoSeg.de && segs.push({
      analista: r.analista,
      de: r.inicioAtual
    }), r.segmentos = segs, agendou) {
      const quando = /Agendou para:\s*(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}(?::\d{2})?)/i.exec(agendou.texto);
      r.agendamento = {
        em: agendou.em,
        por: nomeSemCodigo(agendou.autor),
        para: quando ? lerDataBR(quando[1]) : null
      };
    } else delete r.agendamento;
    if (cancelamento ? r.cancelamento = cancelamento : delete r.cancelamento, r.fim && !fech && (agendou || naoAtende) && (r.fim = viuSair ? r.fimPainel : fimPelaOS([ agendou?.em || 0, naoAtende?.em || 0 ]), 
    r.fimEstimado = !1), naoAtende && !concluidoEm ? r.naoAtende = {
      em: naoAtende.em,
      por: nomeSemCodigo(naoAtende.autor)
    } : delete r.naoAtende, r.fim) {
      if (cancelamento || r.naoAtende) r.saida = "cancelado"; else if (concluidoEm) r.saida = "concluido"; else if (r.fechamento?.enviadoSupervisaoEm) r.saida = "supervisao"; else if (porTempo) r.saida = "fechado"; else if (agendou) r.saida = "agendado"; else if (segs.length > 1 && !mesmaPessoa(ultimoSeg.analista, r.analista)) {
        r.saida = "encaminhado";
        let i = segs.length - 1;
        for (;i > 0 && !mesmaPessoa(segs[i - 1].analista, r.analista); ) i--;
        r.encaminhado = {
          para: segs[i].analista,
          em: segs[i].de,
          agoraCom: mesmaPessoa(ultimoSeg.analista, segs[i].analista) ? null : ultimoSeg.analista
        }, viuSair || (r.fim = segs[i].de, r.fimEstimado = !1, r.fimFonte = "transferencia");
      } else if (porPrioridade) r.saida = "para-fechar"; else {
        const resp = msgs.responsavel;
        "" === resp ? r.saida = "sem-fechamento" : (r.saida = "desmarcado", r.desmarcado = {
          com: resp || r.analista
        });
      }
      "encaminhado" !== r.saida && delete r.encaminhado, "desmarcado" !== r.saida && delete r.desmarcado;
    }
    r.fim && (viuSair ? r.fimFonte = "painel" : "transferencia" === r.fimFonte && "encaminhado" === r.saida || (r.fechamento?.enviadoSupervisaoEm && Math.abs(r.fim - r.fechamento.enviadoSupervisaoEm) < 12e4 ? r.fimFonte = "supervisao" : porTempo && Math.abs(r.fim - porTempo.em) < 12e4 ? r.fimFonte = "fechamento" : r.fimFonte = "estimado")), 
    r.relatosOS = relatos, r.eventosOS = eventos.slice(-60), r.relatosAtualizadoEm = Date.now(), 
    r.relatosVersao = VERSAO_LEITURA, r.relatosErro = null, delete r.relatosErroEm, 
    ativos[os] === r ? salvarAtivos() : salvarEncerrados(), agendarRender();
  }
  function intervalosPedido(r, fim) {
    return (r.pedidosDesmarque || []).filter(p => p.em >= r.inicio - 12e4 && p.em < fim).map(p => {
      const saidas = (r.retomadas || []).map(t => t.saiuEm).filter(t => t && t > p.em), voltou = (r.retomadas || []).some(t => t.voltouEm && t.voltouEm > p.em), ate = Math.min(p.ate ?? 1 / 0, saidas.length ? Math.min(...saidas) : 1 / 0, fim);
      return {
        de: p.em,
        ate: ate,
        por: p.por,
        cancelado: p.ate && p.ate <= fim ? p.novaPrioridade || "outra prioridade" : null,
        aberto: !r.fim && !p.ate && !voltou
      };
    }).filter(p => p.ate > p.de || p.aberto);
  }
  function noEscopo(nome) {
    const codigo = codigoEquipeDe(nome);
    if (!codigo) return null;
    if (!equipeFiltro) return !0;
    if ("__painel__" === equipeFiltro) return !filtroEscopo()?.codigos?.length || filtroEscopo().codigos.includes(String(codigo));
    const daquelaEquipe = [ ...Object.values(ativos), ...encerrados ].find(x => x.equipe === equipeFiltro && null != x.equipeId);
    return daquelaEquipe ? String(daquelaEquipe.equipeId) === String(codigo) : null;
  }
  function maiorIntervalo(ativo, de, ate, tempos) {
    let maior = 0, gapDe = de, gapAte = ate, ant = de, antA = ativo(de);
    for (const t of tempos) {
      const a = ativo(t);
      a - antA > maior && (maior = a - antA, gapDe = ant, gapAte = t), a >= antA && (ant = t, 
      antA = a);
    }
    const fimA = ativo(ate);
    return fimA - antA > maior && (maior = fimA - antA, gapDe = ant, gapAte = ate), 
    {
      maior: maior,
      gapDe: gapDe,
      gapAte: gapAte
    };
  }
  function calc(r, agora = Date.now()) {
    const fim = r.fim || agora, pausas = function pausasDe(r, fim) {
      const lista = [ ...(r.retomadas || []).filter(t => t.saiuEm && t.voltouEm).map(t => ({
        de: Math.max(t.saiuEm, r.inicio),
        ate: Math.min(t.voltouEm, fim),
        motivo: "fora do painel (Em Atendimento desligado)"
      })), ...intervalosPedido(r, fim).map(p => ({
        de: Math.max(p.de, r.inicio),
        ate: p.ate,
        motivo: "aguardando desmarque (AGUARDANDO RETORNO)"
      })) ].filter(p => p.ate > p.de).sort((a, b) => a.de - b.de), unidas = [];
      for (const p of lista) {
        const u = unidas[unidas.length - 1];
        u && p.de <= u.ate ? (u.ate = Math.max(u.ate, p.ate), u.motivo.includes(p.motivo) || (u.motivo += " + " + p.motivo)) : unidas.push({
          ...p
        });
      }
      return unidas;
    }(r, fim), ativo = t => {
      const ate = Math.min(t, fim);
      if (ate <= r.inicio) return 0;
      let pausa = 0;
      for (const p of pausas) pausa += Math.max(0, Math.min(p.ate, ate) - Math.max(p.de, r.inicio));
      return ate - r.inicio - pausa;
    }, durMs = ativo(fim), durTotalMs = Math.max(0, fim - r.inicio), pedidos = intervalosPedido(r, fim), pedidoAberto = pedidos.find(p => p.aberto) || null, esperaDesmarqueMs = pedidos.reduce((t, p) => t + Math.max(0, p.ate - p.de), 0), relatosAte = Math.max(fim + 3e5, r.fim && r.relatosAte || 0), doAtendimento = (r.relatosOS || []).filter(x => x.em >= r.inicio - 12e4 && x.em <= relatosAte).sort((a, b) => a.em - b.em), tempos = doAtendimento.map(x => x.em), ultimo = tempos.length ? tempos[tempos.length - 1] : null, lido = !!r.relatosAtualizadoEm && (!r.fim || r.relatosAtualizadoEm >= (r.encerradoEm || r.fim)), final = !!r.fim && lido, base = [];
    for (const sg of function segmentosDe(r) {
      if (r.segmentos?.length) return r.segmentos;
      const segs = [ {
        analista: r.transferencias?.[0]?.de || r.analista,
        de: r.inicio
      } ];
      for (const t of r.transferencias || []) t.para !== segs[segs.length - 1].analista && segs.push({
        analista: t.para,
        de: Math.max(t.em, r.inicio)
      });
      return segs;
    }(r)) {
      const u = base[base.length - 1];
      u && mesmaPessoa(u.analista, sg.analista) || base.push({
        ...sg
      });
    }
    base.length || base.push({
      analista: r.analista,
      de: r.inicio
    });
    const segmentos = base.map((sg, i) => {
      const ultimoTrecho = i === base.length - 1, sFim = ultimoTrecho ? fim : base[i + 1].de, dur = Math.max(0, ativo(sFim) - ativo(sg.de)), naJanela = doAtendimento.filter(x => x.em >= sg.de - (0 === i ? 12e4 : 0) && (ultimoTrecho ? x.em <= relatosAte : x.em < sFim)), autorDe = x => x.autorCodigo ? `${x.autorCodigo} - ${x.autor}` : x.autor, proprios = naJanela.filter(x => "sim" === identidade(autorDe(x), sg.analista)), duvidosos = naJanela.filter(x => "duvida" === identidade(autorDe(x), sg.analista)), autoriaAConferir = duvidosos.length, g = maiorIntervalo(ativo, sg.de, sFim, proprios.map(x => x.em)), conclusao = (lista, gg) => lista.length ? gg.maior > LIMITE_MS ? "fora_do_prazo" : "no_prazo" : "sem_registro";
      let resultado = conclusao(proprios, g);
      if (duvidosos.length) {
        const comDuvida = [ ...proprios, ...duvidosos ].sort((a, b) => a.em - b.em);
        conclusao(comDuvida, maiorIntervalo(ativo, sg.de, sFim, comDuvida.map(x => x.em))) !== resultado && (resultado = "identificacao_pendente");
      }
      return {
        analista: sg.analista,
        de: sg.de,
        ate: ultimoTrecho ? r.fim || null : sFim,
        durMin: dur / 6e4,
        relatosProprios: proprios.length,
        relatosDeOutros: naJanela.length - proprios.length,
        autoriaAConferir: autoriaAConferir,
        maiorIntervaloMin: g.maior / 6e4,
        gapDe: g.gapDe,
        gapAte: g.gapAte,
        resultado: resultado,
        escopo: noEscopo(sg.analista),
        noTempo: "no_prazo" === resultado
      };
    }), avaliadas = segmentos.filter(sg => !0 === sg.escopo), pior = avaliadas.find(sg => "sem_registro" === sg.resultado) || avaliadas.find(sg => "identificacao_pendente" === sg.resultado) || avaliadas.find(sg => "fora_do_prazo" === sg.resultado) || avaliadas.slice().sort((a, b) => b.maiorIntervaloMin - a.maiorIntervaloMin)[0] || null, emEspera = !!r.fim && EM_ESPERA.includes(r.saida);
    let resultado;
    resultado = r.fim ? lido ? "cancelado" === r.saida ? "cancelado" : emEspera ? "parcial" : pior ? pior.resultado : "nao_avaliado" : "leitura_pendente" : "em_andamento";
    const durAnalistaMs = segmentos.filter(sg => mesmaPessoa(sg.analista, r.analista)).reduce((t, sg) => t + 6e4 * sg.durMin, 0), motivosEstimativa = [];
    r.inicioFonte && "painel" !== r.inicioFonte || motivosEstimativa.push("início pelo tempo do painel (sem captura/abertura na OS)"), 
    !r.fim || r.fimFonte && "estimado" !== r.fimFonte || motivosEstimativa.push("saída do painel não observada"), 
    r.primeiroVistoEm && r.primeiroVistoEm - r.inicio > 18e4 && motivosEstimativa.push(`visto no painel só às ${fmtHora(r.primeiroVistoEm)} (início às ${fmtHora(r.inicio)})`);
    const lacunas = (de = r.inicio, ate = fim, coleta.lacunas.filter(l => l.ate > de && l.de < ate));
    var de, ate;
    lacunas.length && motivosEstimativa.push(`painel sem dados ${lacunas.map(l => `${fmtHora(l.de)}–${fmtHora(l.ate)}`).join(", ")}`);
    const duracaoConfirmada = 0 === motivosEstimativa.length;
    let situacao, semRelatoAtualMs = 0, inicioTrecho = null, ultimoNoTrecho = null, tempoAtualMs = null, ultimoDuvida = null, semRelatoDuvidaMs = 0;
    if (r.fim) situacao = durMs < I_MS ? "curto" : "emdia"; else {
      const atual = base[base.length - 1];
      inicioTrecho = Math.max(atual?.de || r.inicio, r.ultimaCapturaEm || 0, r.inicio);
      const doTrecho = doAtendimento.filter(x => x.em >= inicioTrecho - 12e4), idDe = x => identidade(x.autorCodigo ? `${x.autorCodigo} - ${x.autor}` : x.autor, r.analista);
      ultimoNoTrecho = doTrecho.filter(x => "sim" === idDe(x)).map(x => x.em).pop() ?? null, 
      ultimoDuvida = doTrecho.filter(x => "duvida" === idDe(x)).map(x => x.em).pop() ?? null, 
      tempoAtualMs = Math.max(0, ativo(agora) - ativo(inicioTrecho)), semRelatoAtualMs = Math.max(0, ativo(agora) - ativo(Math.max(ultimoNoTrecho || 0, inicioTrecho))), 
      semRelatoDuvidaMs = Math.max(0, ativo(agora) - ativo(Math.max(ultimoDuvida || 0, ultimoNoTrecho || 0, inicioTrecho))), 
      situacao = pedidoAberto ? "pedido" : tempoAtualMs < I_MS ? "curto" : lido ? semRelatoAtualMs >= I_MS ? semRelatoDuvidaMs >= I_MS ? "atrasado" : "identificacao" : "emdia" : r.relatosErro ? "erro" : "verificando";
    }
    return {
      durMin: durMs / 6e4,
      durTotalMin: durTotalMs / 6e4,
      durAnalistaMin: durAnalistaMs / 6e4,
      pausas: pausas,
      pausaMin: (durTotalMs - durMs) / 6e4,
      pedidos: pedidos,
      pedidoAberto: pedidoAberto,
      esperaDesmarqueMin: esperaDesmarqueMs / 6e4,
      pedidoEsperaMin: pedidoAberto ? Math.max(0, agora - pedidoAberto.de) / 6e4 : null,
      relatos: tempos.length,
      ultimo: ultimo,
      primeiro: tempos.length ? tempos[0] : null,
      inicioTrecho: inicioTrecho,
      tempoAtualMin: null != tempoAtualMs ? tempoAtualMs / 6e4 : null,
      ultimoNoTrecho: ultimoNoTrecho,
      semRelatoMin: semRelatoAtualMs / 6e4,
      ultimoDuvida: ultimoDuvida,
      semRelatoDuvidaMin: semRelatoDuvidaMs / 6e4,
      maiorIntervaloMin: pior ? pior.maiorIntervaloMin : 0,
      situacao: situacao,
      lido: lido,
      conferidoEm: r.relatosAtualizadoEm || null,
      conferenciaAtrasada: !r.fim && !!r.relatosAtualizadoEm && agora - r.relatosAtualizadoEm > 9e5,
      ultimaTentativaFalhou: !!r.relatosErro,
      falhaEm: r.relatosErroEm || null,
      resultado: resultado,
      avaliacao: pior,
      emEspera: emEspera,
      semRelatoFinal: final && "sem_registro" === resultado,
      foraDoTempo: final && "fora_do_prazo" === resultado,
      noTempo: final && "no_prazo" === resultado,
      get faltou() {
        return this.semRelatoFinal || this.foraDoTempo;
      },
      duracaoConfirmada: duracaoConfirmada,
      motivosEstimativa: motivosEstimativa,
      segmentos: segmentos,
      transferido: segmentos.length > 1
    };
  }
  let aba = "acompanhando", busca = "", equipeFiltro = "__painel__", desfazer = null, verCurtos = !1, detalhe = null;
  const rolagemLista = {};
  let menuAberto = !1, menuDetalhe = !1, atualizacaoManual = null, anotando = null, ultimoConteudo = null, complemento = "";
  const analistasAbertos = new Set, textosAbertos = new Set, rascunhos = {};
  let raiz, el = {};
  const ICONES = {
    mais: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="12" cy="19" r="1.7"/></svg>',
    fechar: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    voltar: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
    adicionar: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    documento: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h7l5 5v11a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z"/><path d="M14 3v6h5M8 13h8M8 16h6"/></svg>',
    externo: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
    seta: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>'
  };
  function aplicarLayout() {
    el.painel.hidden = prefs.recolhido, el.gatilho.hidden = !prefs.recolhido;
  }
  function voltarLista() {
    detalhe = null, anotando = null, menuDetalhe = !1, render(!0), el.conteudo.scrollTop = rolagemLista[aba] || 0;
  }
  function aoClicar(e) {
    const alvo = e.target.closest("[data-acao]");
    if (!alvo) return void ((menuAberto || menuDetalhe) && (menuAberto = !1, menuDetalhe = !1, 
    el.menu.hidden = !0, render(!0)));
    const {acao: acao, valor: valor, os: os, id: id} = alvo.dataset;
    switch ("menu" !== acao && menuAberto && (menuAberto = !1, el.menu.hidden = !0), 
    "menu-detalhe" !== acao && (menuDetalhe = !1), acao) {
     case "abrir-painel":
      prefs.recolhido = !1, salvarPrefs(), aplicarLayout(), render(!0), raiz.querySelector('[data-acao="fechar-painel"]').focus();
      break;

     case "fechar-painel":
      prefs.recolhido = !0, salvarPrefs(), aplicarLayout(), el.gatilho.focus();
      break;

     case "menu":
      menuAberto = !menuAberto, el.menu.hidden = !menuAberto;
      break;

     case "exportar-relatorio":
     case "exportar-backup":
     case "importar-backup":
     case "filtro-encerrados":
     case "remover":
     case "restaurar":
     case "ver-removidos":
     case "salvar":
     case "menu-detalhe":
     case "excluir-analise":
     case "incluir-analise":
     case "anotar":
     case "sugestao":
      break;

     case "aba":
      detalhe || (rolagemLista[aba] = el.conteudo.scrollTop), aba = valor, detalhe = null, 
      anotando = null, render(!0), el.conteudo.scrollTop = rolagemLista[aba] || 0;
      break;

     case "ver-curtos":
      verCurtos = !verCurtos, render(!0);
      break;

     case "abrir-detalhe":
      !function abrirDetalhe(id) {
        rolagemLista[aba] = el.conteudo.scrollTop, complemento = "historico", detalhe = id, 
        menuDetalhe = !1, render(!0), el.conteudo.scrollTop = 0;
      }(id);
      break;

     case "voltar-lista":
      voltarLista();
      break;

     case "atualizar":
      registroPorOS(os) && (atualizacaoManual = {
        os: os,
        em: Date.now()
      }, osEmLeitura !== os && enfileirar(os, !0)), render(!0);
      break;

     case "alternar-complemento":
      complemento = valor, render(!0);
      break;

     case "analista":
      analistasAbertos.has(valor) ? analistasAbertos.delete(valor) : analistasAbertos.add(valor), 
      render(!0);
      break;

     case "ver-texto":
      textosAbertos.has(valor) ? textosAbertos.delete(valor) : textosAbertos.add(valor), 
      render(!0);
    }
  }
  let renderAgendado = null;
  function agendarRender() {
    renderAgendado || (renderAgendado = setTimeout(() => {
      renderAgendado = null, render(!1);
    }, 400));
  }
  const clienteLimpo = c => String(c || "").replace(/\s*\|\s*\(\s*\d+\s*\)\s*$/, "").replace(/\s*\*+[A-Z]?\s*$/, "").trim(), daEquipe = r => naListaDoLider(r), EM_ESPERA = [ "desmarcado", "para-fechar", "agendado", "encaminhado" ];
  function equipeCurtaDoAnalista(r) {
    const codigo = r.analistaEquipeId ?? codigoEquipeDe(r.analista), nome = null != codigo && [ ...Object.values(ativos), ...encerrados ].find(x => String(x.equipeId) === String(codigo))?.equipe || r.equipe || "";
    return String(nome).split(/\s+-\s+/)[0].replace(/^MAX-/i, "").trim() || "não identificada";
  }
  let audioCtx = null;
  const criarAudio = () => {
    try {
      audioCtx = audioCtx || new (pagina.AudioContext || pagina.webkitAudioContext), "suspended" === audioCtx.state && audioCtx.resume();
    } catch (e) {
      audioCtx = null;
    }
  };
  function bip(vezes) {
    const host = document.getElementById("maxdata-supervisao-v3");
    if (host && (host.dataset.bips = String(Number(host.dataset.bips || 0) + vezes)), 
    criarAudio(), audioCtx) try {
      for (let i = 0; i < vezes; i++) {
        const o = audioCtx.createOscillator(), g = audioCtx.createGain(), t = audioCtx.currentTime + .32 * i;
        o.frequency.value = 880, o.connect(g), g.connect(audioCtx.destination), g.gain.setValueAtTime(1e-4, t), 
        g.gain.exponentialRampToValueAtTime(.2, t + .02), g.gain.exponentialRampToValueAtTime(1e-4, t + .24), 
        o.start(t), o.stop(t + .28);
      }
    } catch (e) {}
  }
  document.addEventListener("pointerdown", criarAudio, {
    capture: !0,
    passive: !0
  });
  const sonsPedido = new Map, fmtEtiqueta = min => min >= 1440 ? `${Math.floor(min / 1440)}d ${Math.floor(min % 1440 / 60)}h` : fmtDur(min), minutosNoPainel = r => Math.max(0, (Date.now() - (r.inicioAtual || r.inicio)) / 6e4), LIMITE_MOV_LIDER = 5;
  function render(forcar = !1) {
    if (!raiz) return;
    const agora = Date.now(), aoVivo = ultimoPacoteEm && agora - ultimoPacoteEm < 3e4, todosAtivos = Object.values(ativos).map(r => ({
      r: r,
      m: calc(r, agora)
    })), lista = todosAtivos.filter(x => !x.r.removidoEm && daEquipe(x.r)), atrasados = lista.filter(x => "atrasado" === x.m.situacao && !x.m.conferenciaAtrasada), pedidosAbertos = lista.filter(x => "pedido" === x.m.situacao).sort((a, b) => a.m.pedidoAberto.de - b.m.pedidoAberto.de);
    aoVivo && function avisarPedidos(pedidos) {
      const vivos = new Set;
      for (const {r: r, m: m} of pedidos) {
        const chave = `${r.os}|${m.pedidoAberto.de}`;
        vivos.add(chave);
        const estado = sonsPedido.get(chave) || {
          novo: !1,
          reforco: !1
        };
        m.pedidoEsperaMin >= CONFIG.reforcoPedidoMin && !estado.reforco ? (bip(3), estado.reforco = estado.novo = !0) : estado.novo || (bip(2), 
        estado.novo = !0), sonsPedido.set(chave, estado);
      }
      for (const k of [ ...sonsPedido.keys() ]) vivos.has(k) || sonsPedido.delete(k);
    }(pedidosAbertos);
    const alertas = aoVivo ? atrasados.length + pedidosAbertos.length : 0, hoje = (new Date).toDateString(), encHoje = encerrados.filter(r => !r.removidoEm && daEquipe(r) && new Date(r.fim || r.encerradoEm).toDateString() === hoje);
    el.contador.textContent = String(alertas), el.contador.classList.toggle("zero", !alertas);
    const base = document.title.replace(/^\(\d+\)\s*/, "");
    if (document.title = alertas ? `(${alertas}) ${base}` : base, el["n-acompanhando"].textContent = String(atrasados.length + pedidosAbertos.length), 
    el["n-acompanhando"].classList.toggle("alerta", aoVivo && atrasados.length + pedidosAbertos.length > 0), 
    el["n-encerrados"].textContent = String(encHoje.length), el.subtitulo.textContent = aoVivo ? "" : ultimoPacoteEm ? `Dados do painel parados há ${fmtDur((agora - ultimoPacoteEm) / 6e4)}` : agora - inicioScript < 15e3 ? "Conectando ao painel…" : "Sem dados ao vivo do painel", 
    prefs.recolhido) return;
    raiz.querySelectorAll(".aba").forEach(b => {
      const ativa = b.dataset.valor === aba;
      b.classList.toggle("ativa", ativa), b.setAttribute("aria-selected", String(ativa));
    }), function atualizarEquipes() {
      const equipes = [ ...new Set([ ...Object.values(ativos), ...encerrados ].map(r => r.equipe).filter(Boolean)) ].sort((a, b) => a.localeCompare(b, "pt-BR")), nPainel = filtroPainel?.nomes?.length || 0, assinatura = `${equipes.join("|")}#${nPainel ? filtroPainel.nomes.join("|") : ""}`;
      el.equipe.dataset.assinatura !== assinatura && (el.equipe.dataset.assinatura = assinatura, 
      el.equipe.innerHTML = '<option value="">Todas equipes</option>' + (nPainel ? `<option value="__painel__">Filtro do painel (${nPainel})</option>` : "") + equipes.map(e => `<option value="${esc(e)}">${esc(e)}</option>`).join(""), 
      el.equipe.value = "__painel__" === equipeFiltro || equipes.includes(equipeFiltro) ? equipeFiltro : "");
    }();
    const avisos = [];
    if (!aoVivo && agora - inicioScript >= 15e3) {
      const salvos = lista.length ? " Os atendimentos abaixo são os últimos salvos e podem estar desatualizados." : "";
      avisos.push(`<div class="aviso alerta">${ultimoPacoteEm ? "O painel parou de enviar dados." : "Ainda não recebi dados do painel."} Recarregue a página (F5).${salvos}</div>`);
    }
    "login" === estadoOS.tipo ? avisos.push(`<div class="aviso alerta">Não consegui ler as OS: entre no <a href="${esc(CONFIG.urlMaxAtendimento)}" target="_blank" rel="noopener">Max-Atendimento</a> neste navegador.</div>`) : "erro" === estadoOS.tipo && agora - estadoOS.em < 6e5 && avisos.push(`<div class="aviso">Falha ao ler uma OS (${esc(estadoOS.detalhe)}). Nova tentativa em alguns minutos.</div>`), 
    desfazer && agora < desfazer.ate ? avisos.push(`<div class="aviso desfazer" role="status"><span>OS ${esc(desfazer.os)} oculta da sua lista (continua na análise).</span><button type="button" data-acao="restaurar" data-id="${esc(desfazer.id)}">Desfazer</button></div>`) : desfazer = null, 
    falhaGravacao && avisos.push('<div class="aviso alerta">Falha ao salvar os registros. Faça um backup pelo menu ⋮.</div>');
    const avisosHtml = avisos.join("");
    if (el.avisos.innerHTML !== avisosHtml && (el.avisos.innerHTML = avisosHtml), !forcar && raiz.activeElement && "TEXTAREA" === raiz.activeElement.tagName) return;
    let html = "";
    const reg = detalhe ? function registroPorId(id) {
      return Object.values(ativos).find(r => r.id === id) || encerrados.find(r => r.id === id) || null;
    }(detalhe) : null;
    if (detalhe && !reg && (detalhe = null), el.painel.classList.toggle("em-detalhe", !!reg), 
    el.abas.hidden = el.subtitulo.hidden = el.maisOpcoes.hidden = el.ferramentas.hidden = !!reg, 
    reg) html = function telaDetalheLider(r) {
      const m = calc(r, Date.now()), cliente = clienteLimpo(r.cliente) || "Cliente não informado", pedido = "pedido" === m.situacao && m.pedidoAberto, nPedidos = (m.pedidos || []).length, num1 = pedido ? {
        v: `há ${fmtDur(m.pedidoEsperaMin)}${nPedidos > 1 ? ` · ${nPedidos}º hoje` : ""}`,
        r: "Pediu desmarque"
      } : {
        v: r.fim ? fmtDur(m.durMin) : fmtDur(minutosNoPainel(r)),
        r: r.fim ? "Em atendimento" : "No painel"
      }, num2 = m.ultimoNoTrecho ? `há ${fmtDur(m.semRelatoMin)}` : m.ultimoDuvida ? `há ${fmtDur(m.semRelatoDuvidaMin)}` : m.lido ? "nenhum" : r.relatosErro ? "não conferido" : "conferindo…", todos = function movimentacoesLider(r, m) {
        const ev = [], nomeAutor = a => limparTexto(String(a || "").replace(/^\d+\s*-\s*/, ""));
        for (const x of r.relatosOS || []) {
          const autor = nomeAutor(x.autor);
          ev.push({
            em: x.em,
            tipo: "relato",
            titulo: autor && autor !== limparTexto(r.analista) ? `Relato de ${autor}` : "Relato",
            texto: x.texto
          });
        }
        for (const p of m.pedidos || []) {
          const det = p.aberto ? `esperando há ${fmtDur((Date.now() - p.de) / 6e4)}` : `esperou ${fmtDur((p.ate - p.de) / 6e4)}${p.cancelado ? ` · voltou para ${p.cancelado}` : ""}`;
          ev.push({
            em: p.de,
            tipo: "pedido",
            titulo: "Pediu desmarque",
            det: det
          });
        }
        for (const v of r.retomadas || []) v.saiuEm && ev.push({
          em: v.saiuEm,
          tipo: "neutro",
          titulo: "Fora do painel",
          det: v.voltouEm ? `${fmtHora(v.saiuEm)} – ${fmtHora(v.voltouEm)} · ${fmtDur((v.voltouEm - v.saiuEm) / 6e4)}` : `desde ${fmtHora(v.saiuEm)}`
        });
        let temInicio = !1, temTransf = !1;
        for (const x of r.eventosOS || []) {
          const autor = nomeAutor(x.autor);
          if ("cliente" === x.tipo) {
            ev.push({
              em: x.em,
              tipo: "neutro",
              titulo: "Mensagem do cliente",
              texto: x.texto
            });
            continue;
          }
          const campos = [];
          for (const l of String(x.texto || "").split("\n")) {
            if (/capturou este atendimento/i.test(l)) {
              temInicio = !0, ev.push({
                em: x.em,
                tipo: "neutro",
                titulo: "Início do atendimento",
                det: `${autor || r.analista} capturou a OS`
              });
              continue;
            }
            const t = /Mudou o T[ée]cnico de:\s*(.*?)\s*para:\s*(.+)$/i.exec(l);
            if (t) {
              temTransf = !0, ev.push({
                em: x.em,
                tipo: "neutro",
                titulo: "Transferência",
                det: `${t[1] || "—"} → ${t[2]}`
              });
              continue;
            }
            if (/^Agendou para:/i.test(l)) {
              ev.push({
                em: x.em,
                tipo: "neutro",
                titulo: "Agendado",
                det: l.replace(/^Agendou para:\s*/i, "")
              });
              continue;
            }
            const pr = /^Mudou a prioridade de:.*para:\s*(N[ÃA]O ATENDE|FECHAR)\s*$/i.exec(l);
            if (pr) {
              ev.push({
                em: x.em,
                tipo: "neutro",
                titulo: `Prioridade ${pr[1].toUpperCase()}`,
                det: autor
              });
              continue;
            }
            if (/^Mudou a prioridade de:/i.test(l)) continue;
            if (/^Tempo de atendimento:/i.test(l)) {
              ev.push({
                em: x.em,
                tipo: "neutro",
                titulo: "Encerramento",
                det: `${autor} fechou o atendimento`
              });
              continue;
            }
            const c = /^Mudou (?:a|o|as|os) (.+?) de:/i.exec(l);
            c && campos.push(c[1].toLowerCase());
          }
          campos.length && ev.push({
            em: x.em,
            tipo: "neutro",
            titulo: "OS atualizada",
            det: [ ...new Set(campos) ].join(", ")
          });
        }
        if (!temInicio && r.inicio && ev.push({
          em: r.inicio,
          tipo: "neutro",
          titulo: "Início do atendimento",
          det: m.segmentos?.[0]?.analista || r.analista
        }), !temTransf) for (const t of r.transferencias || []) ev.push({
          em: t.em,
          tipo: "neutro",
          titulo: "Transferência",
          det: `${t.de} → ${t.para}`
        });
        return ev.filter(e => Number.isFinite(e.em)).sort((a, b) => b.em - a.em);
      }(r, m), mostra = todos.slice(0, LIMITE_MOV_LIDER), resto = todos.slice(LIMITE_MOV_LIDER), relatosResto = resto.filter(e => "relato" === e.tipo).length, lista = mostra.map(e => `<li class="dl-ev"><span class="dl-hora">${fmtHora(e.em)}</span><span class="dl-trilho" aria-hidden="true"><span class="dl-ponto ${e.tipo}"></span></span><div class="dl-card"><b>${esc(e.titulo)}</b>${e.det ? `<span class="dl-det">${esc(e.det)}</span>` : ""}${e.texto ? function textoRecolhivel(r, em, tipo, texto, limite = 80) {
        if (!texto) return "";
        const chave = `${r.id}:${em}:${tipo}`, trecho = limparTexto(texto);
        if (trecho.length <= limite && trecho === texto) return `<span class="evento-texto">${esc(texto)}</span>`;
        const aberto = textosAbertos.has(chave), amostra = trecho.length > limite ? `${trecho.slice(0, limite).trimEnd()}…` : trecho;
        return `<span class="evento-texto${aberto ? "" : " trecho"}">${esc(aberto ? texto : amostra)}</span>\n      <button type="button" class="mais-texto" data-acao="ver-texto" data-valor="${esc(chave)}" aria-expanded="${aberto}">${aberto ? "Ver menos" : "Ver completo"}</button>`;
      }(r, e.em, e.tipo, e.texto, 110) : ""}</div></li>`).join(""), corpo = mostra.length ? `<ol class="dl-lista">${lista}</ol>` : `<p class="dl-vazio">${m.lido ? "Nenhuma movimentação na OS." : r.relatosErro ? "Não foi possível ler a OS." : "Conferindo a OS…"}</p>`, rodape = resto.length ? `<p class="dl-rodape">Mais ${n = resto.length, 
      `${n} ${1 === n ? "registro anterior" : "registros anteriores"}`}${relatosResto ? ", " + (1 === relatosResto ? "1 deles relato" : `${relatosResto} deles relatos`) : ""}. O restante está na OS.</p>` : "";
      var n;
      return `<div class="dl">\n      <div class="dl-barra">\n        <button type="button" class="dl-voltar" data-acao="voltar-lista">${ICONES.voltar}Voltar</button>\n        <a class="dl-os" href="${esc(urlOS(r.os))}" target="_blank" rel="noopener">OS ${esc(r.os)} ${ICONES.externo}</a>\n      </div>\n      <div class="dl-quem"><h2 class="dl-nome">${esc(r.analista || "Analista não informado")}</h2></div>\n      <div class="dl-ficha">\n        <div><span>Cliente</span><b title="${esc(cliente)}">${esc(cliente)}</b></div>\n        <div><span>Equipe</span><b>${esc(equipeCurtaDoAnalista(r))}</b></div>\n        <div><span>${num1.r}</span><b class="forte">${esc(num1.v)}</b></div>\n        <div><span>Último relato</span><b class="forte">${esc(num2)}</b></div>\n      </div>\n      <section class="dl-hist" aria-label="Últimas movimentações">\n        <h2>Últimas movimentações</h2>\n        ${corpo}${rodape}\n      </section>\n    </div>`;
    }(reg); else if ("acompanhando" === aba) {
      const porId = new Map(todosAtivos.map(x => [ x.r, x ])), vis = function filtrar(lista, removidos = !1) {
        const q = busca.trim().toLowerCase();
        return lista.filter(r => !!r.removidoEm === removidos && daEquipe(r) && (!q || r.analista.toLowerCase().includes(q) || r.cliente.toLowerCase().includes(q) || r.os.includes(q)));
      }(todosAtivos.map(x => x.r)).map(r => porId.get(r)), antigo = x => x.m.conferenciaAtrasada && "curto" !== x.m.situacao, atr = vis.filter(x => "atrasado" === x.m.situacao && !antigo(x)).sort((a, b) => b.m.semRelatoMin - a.m.semRelatoMin), verif = vis.filter(x => antigo(x) || [ "verificando", "erro", "identificacao" ].includes(x.m.situacao)).sort((a, b) => (b.m.tempoAtualMin ?? b.m.durMin) - (a.m.tempoAtualMin ?? a.m.durMin)), emDia = vis.filter(x => "emdia" === x.m.situacao && !antigo(x)).sort((a, b) => b.m.semRelatoMin - a.m.semRelatoMin), curtos = vis.filter(x => "curto" === x.m.situacao).sort((a, b) => (b.m.tempoAtualMin ?? b.m.durMin) - (a.m.tempoAtualMin ?? a.m.durMin)), pedidosVis = vis.filter(x => "pedido" === x.m.situacao).sort((a, b) => a.m.pedidoAberto.de - b.m.pedidoAberto.de), legendaDe = itens => `<div class="bloco-legenda">${itens.map(([cor, t]) => `<span><i class="ponto ${cor}"></i>${t}</span>`).join("")}</div>`, tabela = (lista, col2, col3 = "Tempo") => `<div class="tab-cab" aria-hidden="true"><span>Analista</span><span>${col2}</span><span class="cab-tempo">${col3}</span></div>` + lista.map(x => function linhaAcompanhando(r, m) {
        const cor = function corSituacao(r, m) {
          return r.fim || "pedido" !== m.situacao ? r.fim ? m.semRelatoFinal ? "vermelho" : m.foraDoTempo ? "amarelo" : "" : "atrasado" !== m.situacao || m.conferenciaAtrasada ? "" : m.ultimoNoTrecho || m.ultimoDuvida ? "amarelo" : "vermelho" : m.pedidoEsperaMin >= CONFIG.reforcoPedidoMin ? "vermelho" : "pedido";
        }(r, m), cliente = clienteLimpo(r.cliente) || "Cliente não informado", pedido = "pedido" === m.situacao, col2 = pedido ? equipeCurtaDoAnalista(r) : cliente;
        let tempo;
        tempo = pedido ? fmtEtiqueta(m.pedidoEsperaMin) : m.conferenciaAtrasada && "curto" !== m.situacao ? "conferindo" : "atrasado" === m.situacao ? fmtEtiqueta(m.ultimoNoTrecho ? m.semRelatoMin : m.ultimoDuvida ? m.semRelatoDuvidaMin : m.tempoAtualMin ?? m.durMin) : "emdia" === m.situacao ? fmtEtiqueta(m.semRelatoMin) : "curto" === m.situacao ? fmtEtiqueta(m.tempoAtualMin ?? m.durMin) : "identificacao" === m.situacao ? "a conferir" : "erro" === m.situacao ? "erro" : "conferindo";
        const sentido = pedido ? `pediu desmarque há ${fmtDur(m.pedidoEsperaMin)}${m.ultimoNoTrecho ? "" : " · sem relato"}` : m.conferenciaAtrasada && "curto" !== m.situacao ? "conferência atrasada" + (m.ultimaTentativaFalhou ? " · última leitura falhou" : "") : "atrasado" === m.situacao ? m.ultimoNoTrecho ? `último relato há ${fmtDur(m.semRelatoMin)}` : m.ultimoDuvida ? `último relato há ${fmtDur(m.semRelatoDuvidaMin)} · autoria a conferir` : `nenhum relato em ${fmtDur(m.tempoAtualMin ?? m.durMin)}` : "emdia" === m.situacao ? `último relato há ${fmtDur(m.semRelatoMin)}` : "curto" === m.situacao ? `${fmtDur(m.tempoAtualMin ?? m.durMin)} em atendimento` : "identificacao" === m.situacao ? "autoria do relato a conferir" : "erro" === m.situacao ? "não foi possível conferir" : "conferindo relatos", rotulo = `${r.analista} · ${pedido ? `Equipe ${col2} · ` : ""}${cliente} · OS ${r.os} · ${pedido ? "" : `no painel há ${fmtDur(minutosNoPainel(r))} · `}${sentido}`;
        return `<button type="button" class="linha linha-tab" data-acao="abrir-detalhe" data-id="${esc(r.id)}" aria-label="${esc(rotulo)}" title="${esc(rotulo)}">\n      <span class="nome">${esc(r.analista)}</span><span class="cli">${esc(col2)}</span><span class="tempo${cor ? ` cor-${cor}` : ""}">${esc(tempo)}</span>\n    </button>`;
      }(x.r, x.m)).join("");
      pedidosVis.length && (html += `<h2 class="bloco-titulo">Pedidos de desmarque <span class="n">${pedidosVis.length}</span></h2>` + legendaDe([ [ "pedido", "Esperando" ], [ "vermelho", `Mais de ${CONFIG.reforcoPedidoMin} min` ] ]) + tabela(pedidosVis, "Equipe"));
      const semRelato = x => "atrasado" !== x.m.situacao || antigo(x) ? "emdia" !== x.m.situacao || antigo(x) ? x.m.tempoAtualMin ?? x.m.durMin : x.m.semRelatoMin : x.m.ultimoNoTrecho ? x.m.semRelatoMin : x.m.ultimoDuvida ? x.m.semRelatoDuvidaMin : x.m.tempoAtualMin ?? x.m.durMin;
      let andamento = [ ...atr, ...verif, ...emDia ].sort((a, b) => semRelato(b) - semRelato(a));
      pedidosVis.length && (html += '<hr class="divisoria-blocos">'), html += `<h2 class="bloco-titulo">Atendimentos em andamento <span class="n">${andamento.length + curtos.length}</span></h2>` + legendaDe([ [ "vermelho", "Nenhum Relato" ], [ "amarelo", "Relato +30 min" ], [ "neutro", "Relatado" ] ]) + (andamento.length ? tabela(andamento, "Cliente", "Sem relato") : `<div class="vazio">${ultimoPacoteEm ? curtos.length ? "Nenhum atendimento acima de 30 minutos." : "Nenhum atendimento em andamento." : "Aguardando os atendimentos do painel."}</div>`), 
      curtos.length && (html += '<hr class="divisoria-curtos">', html += `<button type="button" class="grupo-curtos" data-acao="ver-curtos" aria-expanded="${verCurtos}"><span class="seta${verCurtos ? " aberta" : ""}">${ICONES.seta}</span> Abaixo de 30 min <span class="n">${curtos.length}</span></button>`, 
      verCurtos && (html += tabela(curtos.sort((a, b) => semRelato(b) - semRelato(a)), "Cliente", "Sem relato")));
    }
    if (ultimoConteudo === html) return;
    ultimoConteudo = html;
    const rolagem = el.conteudo.scrollTop;
    el.conteudo.innerHTML = html, el.conteudo.scrollTop = rolagem;
  }
  function iniciar() {
    !function iniciarReaplicacaoDoFiltro() {
      filtroPainel?.nomes?.length && (reaplicacao = {
        ativa: !0,
        ciclos: 0,
        estaveis: 0,
        timer: null
      }, reaplicacao.timer = setTimeout(passoReaplicar, 1200), setTimeout(pararReaplicacao, 6e4));
    }(), function montarInterface() {
      const estilo = document.createElement("style");
      estilo.textContent = "\n    .maxdata-grade-supervisao {\n      display: grid !important;\n      grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1fr) minmax(330px, 1fr);\n      align-items: start;\n      gap: 10px;\n      padding: 8px !important;\n      max-width: 100%;\n      box-sizing: border-box;\n    }\n    .maxdata-grade-supervisao > .data-board,\n    #maxdata-supervisao-v3 {\n      box-sizing: border-box;\n      width: auto;\n      min-width: 0;\n      max-width: none;\n      margin: 0;\n    }\n    .maxdata-grade-supervisao > .data-board > .subtitles { flex-wrap: wrap; }\n    .maxdata-grade-supervisao > .data-board > .table-container { overflow-x: auto; scrollbar-width: thin; }\n    #maxdata-supervisao-v3.maxdata-supervisao-avulsa { margin: 8px; max-width: 420px; }\n    @media (max-width: 1279px) {\n      .maxdata-grade-supervisao { grid-template-columns: minmax(0, 1fr) minmax(0, 1.65fr); }\n    }\n    @media (max-width: 740px) {\n      .maxdata-grade-supervisao { grid-template-columns: minmax(0, 1fr); }\n    }\n  ", 
      document.head.appendChild(estilo);
      const host = document.createElement("section");
      host.id = "maxdata-supervisao-v3", host.className = "data-board glass-box", host.style.setProperty("--opacity-bg", "0.6");
      const shadow = host.attachShadow({
        mode: "open"
      });
      shadow.innerHTML = `\n      <style>\n    * { box-sizing: border-box; }\n    .raiz { --azul-destaque: #214969; font-family: inherit; font-size: 13px; line-height: 1.4; color: #111e29; }\n    button, input, select, textarea { font-family: inherit; font-size: inherit; color: inherit; }\n    button { cursor: pointer; }\n    button:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, a:focus-visible { outline: 2px solid #234b73; outline-offset: 2px; }\n    [hidden] { display: none !important; }\n\n    .painel { display: flex; flex-direction: column; min-width: 0; container-type: inline-size; }\n    .cabeca { flex: none; }\n    .topo { position: relative; display: grid; grid-template-columns: minmax(36px, 1fr) auto minmax(64px, 1fr); align-items: center; gap: 2px; padding: 12px 8px 7px; }\n    .topo .textos { grid-column: 2; min-width: 0; text-align: center; }\n    .topo-acoes { grid-column: 3; justify-self: end; display: flex; }\n    .painel.em-detalhe .topo { display: flex; justify-content: space-between; gap: 8px; padding: 12px 12px 2px 16px; }\n    .painel.em-detalhe .textos { text-align: left; }\n    .titulo { margin: 0; font-size: 18px; font-weight: 700; line-height: 1.2; color: #000; } /* mesmo tamanho dos títulos dos quadros do painel */\n    .subtitulo { margin-top: 2px; font-size: 12px; color: #455f75; }\n    .subtitulo:empty { display: none; }\n    .subtitulo b { color: #193650; font-weight: 600; }\n    .gatilho { display: block; width: 100%; padding: 11px 8px; border: 0; background: transparent; font-size: 16px; font-weight: 700; }\n    .gatilho:hover { background: rgba(255,255,255,.24); }\n    .contador { display: inline-block; margin-left: 4px; color: var(--azul-destaque); }\n    .contador.zero { display: none; }\n    .icone { width: 32px; height: 32px; flex: none; border: 0; background: transparent; border-radius: 6px; color: #55728b; display: inline-flex; align-items: center; justify-content: center; padding: 0; }\n    .icone:hover { background: rgba(255,255,255,.32); color: #18324d; }\n    .menu { position: absolute; z-index: 10; width: 230px; background: #e4f1fa; border: 1px solid rgba(24,72,112,.18); border-radius: 9px; box-shadow: 0 10px 25px rgba(15,43,76,.18); padding: 6px; display: flex; flex-direction: column; }\n    .topo .menu { right: 10px; top: 46px; }\n    .menu button { min-height: 34px; border: 0; background: transparent; border-radius: 6px; text-align: left; padding: 6px 10px; }\n    .menu button:hover { background: rgba(255,255,255,.50); }\n    .menu hr { border: 0; border-top: 1px solid rgba(24,72,112,.15); margin: 4px 0; }\n    .abas { display: grid; grid-template-columns: auto auto auto; gap: 7px; margin: 0 7px; padding: 0 8px 5px; border-bottom: 1px solid rgba(255,255,255,.7); }\n    .aba { min-width: 0; min-height: 35px; padding: 4px 5px; border: 0; border-radius: 4px; background: rgba(255,255,255,.48); color: #142b40; font-size: 12.5px; font-weight: 600; }\n    .aba .n { margin-left: 2px; font-weight: 700; }\n    .aba .n.alerta { color: var(--azul-destaque); }\n    .aba.ativa, .aba:hover { background: rgba(255,255,255,.94); }\n    .ferramentas { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, .88fr); gap: 8px; padding: 8px 12px 6px; }\n    .perfil-lider .ferramentas { grid-template-columns: minmax(0, 1fr); }\n    .ferramentas input, .ferramentas select { width: 100%; height: 32px; font-size: 14px; min-width: 0; border: 1px solid #3b5972; border-radius: 5px; padding: 0 8px; background: rgba(255,255,255,.68); }\n    .aviso { flex: none; margin: 8px 14px 0; padding: 7px 10px; border-left: 2px solid rgba(39,84,119,.45); background: rgba(255,255,255,.23); font-size: 12px; color: #284b66; }\n    .aviso.alerta { color: var(--azul-destaque); border-left-color: #547795; }\n    .aviso a { color: inherit; font-weight: 600; }\n    .conteudo { max-height: min(65vh, 580px); overflow-y: auto; overscroll-behavior: contain; padding: 4px 12px 8px; scrollbar-width: thin; scrollbar-color: rgba(33,82,121,.35) transparent; }\n\n    /* Faixas de status com duas linhas, como as do painel. */\n    .linha { display: block; width: 100%; margin: 0; padding: 5px 8px; border: 1px solid rgba(79,112,145,.4); border-radius: 4px; background: rgba(255,255,255,.38); text-align: left; }\n    .linha + .linha { margin-top: 3px; }\n    .linha:hover { background: rgba(255,255,255,.66); }\n    .linha.atencao .valor { color: var(--azul-destaque); }\n    .ponto { display: inline-block; flex: none; width: 9px; height: 9px; border-radius: 50%; margin-right: 6px; vertical-align: 1px; box-shadow: 0 0 0 1px rgba(20,40,60,.18); }\n    .ponto.vermelho { background: #ec3b24; }\n    .ponto.pedido { background: #1f3fff; }\n    .ponto.neutro { background: rgba(255,255,255,.85); box-shadow: 0 0 0 1px rgba(79,112,145,.6); }\n    /* Lista ao vivo em blocos, como os quadros do painel: título + quantidade, legenda, tabela */\n    .bloco-titulo { margin: 10px 0 5px; font-size: 16px; font-weight: 700; color: #000; }\n    .bloco-titulo .n { font-weight: 600; color: #214969; }\n    .bloco-legenda { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 0 0 8px; font-size: 14px; color: #111e29; }\n    .bloco-legenda span { display: inline-flex; align-items: center; }\n    .bloco-legenda .ponto { width: 10px; height: 10px; margin-right: 5px; }\n    .tab-cab, .linha-tab { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr) 70px; gap: 6px; align-items: center; } /* coluna do tempo fixa: o cliente começa sempre no mesmo ponto */\n    .tab-cab { padding: 6px 4px 6px 8px; margin-bottom: 4px; border-radius: 4px; background: rgba(255,255,255,.55); font-size: 15px; font-weight: 700; color: #000; } /* cabeçalho mais forte que as linhas, como no painel */\n    .tab-cab, .linha-tab { text-align: left; }\n    .tab-cab span:last-child { text-align: center; }\n    .linha.linha-tab { padding: 4px 4px 4px 8px; }\n    .linha-tab .nome, .linha-tab .cli { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n    .linha-tab .nome { font-size: 13.5px; font-weight: 600; }\n    .linha-tab .cli { font-size: 12px; color: #2f4459; }\n    .tempo { justify-self: stretch; text-align: center; box-sizing: border-box; padding: 2px 3px; border-radius: 4px; font-size: 12px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums;\n      background: rgba(255,255,255,.6); color: #111e29; border: 1px solid rgba(79,112,145,.35); }\n    .tempo.cor-vermelho { background: #ec3b24; color: #fff; border-color: transparent; }\n    .tempo.cor-amarelo { background: #f5d000; color: #111e29; border-color: transparent; }\n    .tempo.cor-pedido { background: #1f3fff; color: #fff; border-color: transparent; }\n    /* Versão dos líderes: só Acompanhando (pedidos de desmarque + alerta de 30 min), sem menus de análise */\n    /* Líderes — layout "Separação 2": sem barra de título na lista, busca centralizada, títulos de bloco 18px e cabeçalho da tabela 16px (os mesmos tamanhos dos\n       quadros do painel), divisória forte entre pedidos e andamento, divisória leve antes de "Abaixo de 30 min" */\n    .perfil-lider .topo .titulo, .perfil-lider .topo-acoes { display: none; }\n    .perfil-lider .topo:not(:has(.subtitulo:not(:empty):not([hidden]))) { display: none; }\n    .perfil-lider .painel:not(.em-detalhe) .topo { padding: 10px 16px 0; }\n    .perfil-lider .painel:not(.em-detalhe) .topo .textos { grid-column: 1 / -1; }\n    .perfil-lider .ferramentas { padding-top: 12px; padding-bottom: 10px; }\n    .perfil-lider .ferramentas input { text-align: center; font-size: 13px; }\n    .perfil-lider .bloco-titulo { margin: 0 0 6px; font-size: 18px; }\n    .perfil-lider .bloco-legenda { font-size: 13px; }\n    .perfil-lider .tab-cab { font-size: 16px; }\n    /* Líderes: coluna do tempo um pouco mais larga para o título "Sem relato" caber sem encostar na borda */\n    .perfil-lider .tab-cab, .perfil-lider .linha-tab { grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr) 92px; }\n    .perfil-lider .linha-tab .tempo { justify-self: stretch; }\n    .perfil-lider .tab-cab .cab-tempo { justify-self: center; white-space: nowrap; }\n    .perfil-lider .divisoria-blocos { border: 0; border-top: 2.5px solid #2f4459; margin: 18px 0 14px; }\n    .perfil-lider .divisoria-curtos { border: 0; border-top: 1px solid rgba(33,73,105,.2); margin: 12px 0 0; }\n    .perfil-lider .grupo-curtos { margin-top: 2px; padding: 6px 8px; font-size: 13px; font-weight: 600; color: #214969; }\n    .perfil-lider .grupo-curtos .n { font-weight: 600; color: #214969; }\n    /* Líderes — detalhe da OS: Voltar + OS no topo, nome, dois quadradinhos (tempo / último relato) e as últimas movimentações em cards na linha do tempo */\n    .dl { padding: 12px 8px 14px; }\n    .dl-barra { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 0 8px 10px; }\n    .dl-voltar { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; border: 0; background: none; padding: 0; font-size: 14px; font-weight: 600; color: #214969; cursor: pointer; }\n    .dl-voltar svg { width: 14px; height: 14px; }\n    .dl-os { display: inline-flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 10px; border: 1px solid rgba(59,89,114,.45); border-radius: 5px; background: rgba(255,255,255,.6); font-size: 13px; font-weight: 600; color: #214969; text-decoration: none; }\n    .dl-os:hover { background: rgba(255,255,255,.85); }\n    .dl-os svg { width: 12px; height: 12px; }\n    .dl-quem { padding: 0 8px 4px; }\n    .dl-nome { margin: 0; font-size: 18px; font-weight: 700; color: #000; overflow-wrap: anywhere; }\n    .dl-sub { margin-top: 1px; font-size: 12.5px; color: #2f4459; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n    /* Topo 6 (ficha): uma informação por linha, rótulo à esquerda e valor à direita */\n    .dl-ficha { margin: 0 8px 14px; }\n    .dl-ficha div { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; padding: 6px 0; border-bottom: 1px solid rgba(33,73,105,.15); }\n    .dl-ficha div:last-child { border-bottom: 0; }\n    .dl-ficha span { flex: none; font-size: 13px; color: #3b5972; }\n    .dl-ficha b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; font-weight: 600; color: #111e29; }\n    .dl-ficha b.forte { font-weight: 700; }\n    .dl-hist { padding: 0 8px; }\n    .dl-hist h2 { margin: 0 0 8px; font-size: 16px; font-weight: 700; color: #000; }\n    .dl-lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }\n    .dl-ev { display: grid; grid-template-columns: 40px 18px minmax(0, 1fr); align-items: start; }\n    .dl-hora { padding-top: 7px; font-size: 12px; color: #3b5972; font-variant-numeric: tabular-nums; }\n    .dl-trilho { position: relative; display: flex; justify-content: center; align-self: stretch; }\n    .dl-trilho::before { content: ""; position: absolute; top: 0; bottom: -8px; width: 1.5px; background: rgba(33,73,105,.3); }\n    .dl-ev:last-child .dl-trilho::before { bottom: auto; height: 14px; }\n    .dl-ponto { position: relative; margin-top: 10px; width: 9px; height: 9px; border-radius: 50%; border: 1.5px solid #4f7091; background: #fff; box-sizing: border-box; }\n    .dl-ponto.relato { background: #193650; border-color: #193650; }\n    .dl-ponto.pedido { background: #1f3fff; border-color: #1f3fff; }\n    .dl-card { min-width: 0; padding: 6px 9px; border: 1px solid rgba(79,112,145,.3); border-radius: 6px; background: rgba(255,255,255,.55); overflow-wrap: anywhere; }\n    .dl-card b { display: block; font-size: 13px; font-weight: 700; color: #111e29; }\n    .dl-card .dl-det { display: block; margin-top: 1px; font-size: 12px; color: #2f4459; }\n    .dl-card .evento-texto { display: block; margin-top: 4px; font-size: 12.5px; line-height: 1.35; color: #111e29; white-space: pre-line; }\n    .dl-card .mais-texto { margin-top: 2px; padding: 0; border: 0; background: none; font-size: 12px; font-weight: 600; color: #214969; cursor: pointer; }\n    .dl-rodape { margin-top: 12px; padding-top: 10px; border-top: 1px solid rgba(33,73,105,.2); font-size: 12.5px; color: #2f4459; }\n    .dl-vazio { font-size: 13px; color: #2f4459; }\n    .perfil-lider .abas, .perfil-lider [data-acao="menu"], .perfil-lider #equipe, .perfil-lider .mais-det, .perfil-lider #opcoes-atendimento { display: none !important; }\n    .grupo-pedidos { display: flex; align-items: center; gap: 6px; padding: 4px 4px 6px; font-size: 11.5px; font-weight: 600; color: #2f6fb0; }\n    .grupo-pedidos .n { font-weight: 600; }\n    .ponto.amarelo { background: #f5d000; }\n    .legenda { display: flex; flex-wrap: wrap; gap: 4px 14px; padding: 2px 4px 8px; font-size: 11.5px; color: #4c6d85; }\n    .legenda span { display: inline-flex; align-items: center; }\n    .filtro-legenda { display: inline-flex; align-items: center; border: 0; background: none; padding: 1px 0; font: inherit; color: inherit; cursor: pointer; border-bottom: 2px solid transparent; }\n    .filtro-legenda:hover { color: #143450; }\n    .filtro-legenda.ativo { color: #143450; font-weight: 600; border-bottom-color: #143450; }\n    .l1, .l2 { display: flex; align-items: baseline; min-width: 0; gap: 7px; }\n    .l1 .nome, .l2 .cli { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n    .l1 .nome { font-size: 13px; font-weight: 700; }\n    .l1 .valor, .l2 .os { flex: none; white-space: nowrap; font-variant-numeric: tabular-nums; }\n    .l1 .valor { font-size: 12px; font-weight: 700; }\n    .l2 { margin-top: 1px; font-size: 12px; }\n    .l2 .os { font-size: 11.5px; }\n    .rotulo { padding: 10px 17px 5px; font-size: 11.5px; font-weight: 600; color: #517089; }\n    .rotulo.dia { padding: 12px 6px 6px; }\n    .dia-topo { display: flex; justify-content: space-between; align-items: baseline; font-size: 12.5px; color: #214969; }\n    .dia-total { font-weight: 700; }\n    .dia-resumo { display: flex; justify-content: space-between; gap: 8px; margin-top: 2px; font-weight: 400; color: #4c6d85; }\n    .dia-pontos { display: inline-flex; gap: 10px; flex: none; }\n    .dia-pontos span { display: inline-flex; align-items: center; }\n    .nota { padding: 6px 17px; font-size: 11.5px; color: #637e93; }\n    .vazio { padding: 6px 8px; text-align: center; border: 1px solid rgba(79,112,145,.45); border-radius: 4px; line-height: 1.45; }\n    .grupo-curtos { display: flex; align-items: center; gap: 6px; width: 100%; border: 0; background: none; padding: 12px 17px 6px; font-size: 11.5px; font-weight: 600; color: #517089; text-align: left; cursor: pointer; }\n    .grupo-curtos:hover { color: #143450; }\n    .grupo-curtos .n { font-weight: 400; color: #637e93; }\n    .grupo-curtos .seta { display: inline-flex; transform: rotate(-90deg); transition: transform .15s; }\n    .grupo-curtos .seta.aberta { transform: none; }\n    .grupo-curtos svg { width: 12px; height: 12px; }\n    .filtros { display: flex; flex-wrap: wrap; gap: 4px 14px; padding: 8px 6px; border-bottom: 1px solid rgba(28,82,124,.12); }\n    .filtro { border: 0; background: none; padding: 3px 0; font-size: 12px; color: #55728b; border-bottom: 2px solid transparent; white-space: nowrap; }\n    .filtro.ativo { color: #143450; font-weight: 700; border-bottom-color: #1c456a; }\n\n    /* Detalhe fluido: identificação, estado, ações e consultas recolhidas. */\n    .det { padding: 0 8px; }\n    .det-barra { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 8px; padding: 0 1px 5px 0; border-bottom: 1px solid rgba(28,82,124,.14); }\n    .voltar { display: inline-flex; align-items: center; gap: 4px; min-height: 29px; padding: 0 8px 0 5px; border: 0; border-radius: 6px; background: transparent; color: #214969; font-weight: 600; }\n    .voltar:hover { background: rgba(255,255,255,.30); }\n    .det-barra .os { margin-left: auto; padding: 3px 8px; border-radius: 999px; background: rgba(255,255,255,.32); color: #284c69; font-size: 11.5px; white-space: nowrap; }\n    .det-resumo { padding: 11px 0 10px; overflow-wrap: anywhere; }\n    .det-identidade { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); margin: 0 0 12px; }\n    .det-identidade > div + div { border-left: 1px solid rgba(28,82,124,.14); padding-left: 12px; margin-left: 10px; }\n    .det-identidade dt { color: #455f75; font-size: 12px; }\n    .det-identidade dd { display: flex; align-items: center; gap: 7px; margin: 4px 0 0; min-height: 28px; font-size: 13px; font-weight: 700; }\n    .det-iniciais { display: grid; place-items: center; flex: 0 0 28px; height: 28px; border-radius: 50%; color: #1e3857; background: rgba(255,255,255,.31); font-size: 11px; }\n    .det-registro { display: flex; align-items: center; gap: 10px; padding: 7px 7px 7px 10px; border-radius: 7px; background: rgba(255,255,255,.24); }\n    .det-registro .estado-contexto { flex: 1; min-width: 0; }\n    .det-registro .btn { flex: none; }\n    .det-registro-icone { display: flex; flex: none; padding-right: 9px; border-right: 1px solid rgba(28,82,124,.20); color: #45647f; }\n    .estado-contexto { margin: 0; color: #214969; font-size: 13px; font-weight: 600; }\n    .estado-meta { margin: 1px 0 0; color: #455f75; font-size: 12px; }\n    @container (max-width: 270px) {\n      .det-identidade { grid-template-columns: minmax(0, 1fr); row-gap: 7px; }\n      .det-identidade > div + div { border-left: 0; padding-left: 0; margin-left: 0; }\n      .det-identidade dd { min-height: 0; }\n    }\n    .retorno-atualizacao { margin-top: 5px; font-size: 12px; color: #455f75; }\n    .evidencia { margin-top: 6px; font-size: 12.5px; color: #1f3a52; }\n    .evidencia p { margin: 0; }\n    .evidencia .ev-meta { margin-top: 2px; font-size: 11.5px; color: #4c6d85; }\n    .retorno-atualizacao.aviso-marcado { color: #1c456a; font-weight: 600; }\n    .acoes { display: flex; align-items: center; flex-wrap: wrap; gap: 7px; margin-top: 9px; }\n    .btn { min-height: 31px; padding: 0 11px; border-radius: 7px; border: 1px solid rgba(28,75,113,.22); background: rgba(255,255,255,.37); font-size: 12px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; text-decoration: none; color: #153651; }\n    .btn:hover { background: rgba(255,255,255,.55); }\n    .btn.principal { background: #1e3857; border-color: #1e3857; color: #fff; }\n    .btn.principal:hover { background: #2a4a6e; }\n    .det-resumo .menu { position: static; width: min(230px, 100%); margin: 5px 0 0 auto; box-shadow: none; }\n    .acoes .icone { margin-left: auto; }\n    .anotar { margin-top: 12px; }\n    .anotar textarea { display: block; width: 100%; min-height: 74px; resize: vertical; border: 1px solid rgba(28,75,113,.27); border-radius: 7px; background: rgba(255,255,255,.48); padding: 8px 10px; line-height: 1.45; }\n    .sugestoes { display: flex; flex-wrap: wrap; gap: 4px 12px; margin: 6px 0 8px; }\n    .sug { border: 0; background: none; padding: 2px 0; font-size: 11.5px; color: #426782; }\n    .sug:hover { color: #163b59; text-decoration: underline; }\n    .anotar .linha-acoes { display: flex; gap: 8px; }\n\n    /* Histórico e indicadores só aparecem por iniciativa de quem supervisiona. */\n    .consultas { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 18px; border-top: 1px solid rgba(28,82,124,.14); }\n    .consultas .mais-det { margin-left: auto; }\n    .consultas .menu { right: 0; top: 100%; margin-top: 2px; }\n    .desfazer { display: flex; align-items: center; justify-content: space-between; gap: 10px; }\n    .desfazer button { border: 0; background: none; padding: 0; color: #143450; font-weight: 700; text-decoration: underline; cursor: pointer; }\n    .consulta { padding: 7px 0 6px; border: 0; background: transparent; border-bottom: 2px solid transparent; color: #4c6d85; font-size: 12.5px; font-weight: 600; }\n    .consulta[aria-expanded="true"] { color: #143750; border-bottom-color: #1c456a; }\n    .consulta-painel { padding: 8px 0 5px; }\n    .det-titulo { margin: 11px 0 6px; font-size: 11.5px; font-weight: 700; color: #4b6c84; }\n    .metricas { display: flex; gap: 18px; flex-wrap: wrap; padding-bottom: 10px; border-bottom: 1px solid rgba(28,82,124,.11); }\n    .metrica { font-size: 12px; color: #284c69; }\n    .metrica strong { font-weight: 700; }\n    .an { padding: 8px 0; }\n    .an + .an { border-top: 1px solid rgba(28,82,124,.12); }\n    .an-topo { display: flex; align-items: baseline; gap: 7px; width: 100%; border: 0; background: none; padding: 0; text-align: left; }\n    .an-nome { flex: 1; min-width: 0; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n    .an-per { flex: none; font-size: 11px; color: #53718a; font-variant-numeric: tabular-nums; }\n    .an-rel { flex: none; font-size: 11px; color: #30536e; text-align: right; }\n    .an-rel.atraso { color: var(--azul-destaque); }\n    .an-topo .seta { color: #65859a; display: inline-flex; transition: transform .15s; }\n    .an-topo .seta.aberta { transform: rotate(180deg); }\n    .periodos { margin: 7px 0 3px; display: grid; grid-template-columns: auto 1fr; gap: 3px 12px; font-size: 11.5px; }\n    .periodos span:nth-child(odd) { color: #54728c; font-variant-numeric: tabular-nums; }\n    .periodos .sem { color: var(--azul-destaque); }\n    .rodape-det { padding: 10px 0 0; font-size: 11px; color: #637f94; }\n\n    /* Linha do tempo, sem cartões por evento. */\n    .tl { position: relative; }\n    .tl::before { content: ''; position: absolute; left: 49px; top: 8px; bottom: 8px; width: 1px; background: rgba(28,82,124,.22); }\n    .ev { position: relative; display: grid; grid-template-columns: 40px 20px minmax(0, 1fr); padding: 5px 0; font-size: 12.5px; }\n    .ev .h { font-size: 11.5px; color: #637e95; font-variant-numeric: tabular-nums; padding-top: 1px; }\n    .ev .marca { position: relative; }\n    .ev .marca::after { content: ''; position: absolute; left: 6px; top: 6px; width: 7px; height: 7px; border-radius: 50%; background: #d4e9f7; border: 1.5px solid #6388a5; }\n    .ev.relato .marca::after { background: #234b73; border-color: #234b73; }\n    .ev.inicio .marca::after { border-color: #234b73; }\n    .ev.transf .marca::after { border-color: #234b73; border-radius: 1px; transform: rotate(45deg); }\n    .ev.supervisao .marca::after { background: #54738b; border-color: #54738b; border-radius: 2px; }\n    .ev.fim .marca::after { background: #6388a5; }\n    .ev.fechado .marca::after { background: #193650; border-color: #193650; border-radius: 2px; }\n    .ev .c { min-width: 0; color: #294a65; overflow-wrap: anywhere; }\n    .ev .tipo { font-size: 11.5px; color: #668299; }\n    .ev.relato .c { color: #213f5a; }\n    .ev.relato .evento-texto { width: fit-content; max-width: 100%; padding: 5px 8px; margin-top: 4px; border-radius: 6px; background: rgba(255,255,255,.25); }\n    .historico-ordem { margin: 0 0 4px; color: #455f75; font-size: 11.5px; }\n    .ev .c b { color: #142d46; font-weight: 600; }\n    .ev.alteracao .c, .ev.cliente .c { color: #5f798e; }\n    .evento-texto { display: block; margin-top: 1px; color: #455f75; white-space: pre-wrap; }\n    .evento-texto.trecho { display: -webkit-box; max-height: 2.8em; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }\n    .ev.relato .evento-texto.trecho { max-height: calc(2.8em + 10px); }\n    .relatos-det { padding: 4px 2px 2px; }\n    .relatos-det ul { list-style: none; margin: 4px 0 0; padding: 0; }\n    .relatos-det li { padding: 7px 0; border-top: 1px solid rgba(28,82,124,.12); font-size: 12.5px; }\n    .relatos-det li:first-child { border-top: 0; padding-top: 3px; }\n    .rel-cab { display: block; color: #517089; font-size: 11.5px; font-weight: 600; }\n    .relatos-det .evento-texto { color: #1f3a52; }\n    .relatos-det .evento-texto.trecho { max-height: 4.2em; -webkit-line-clamp: 3; }\n    .rel-resto { margin: 2px 0 0; color: #637e93; font-size: 11.5px; }\n    .historico-vazio { margin: 0 0 7px; color: #455f75; font-size: 12px; }\n    .mais-texto { border: 0; background: none; padding: 0 2px; color: #204c71; font-size: 12px; font-weight: 600; }\n\n    @container (max-width: 350px) {\n      .topo { display: flex; padding-left: 10px; }\n      .topo .textos { flex: 1; text-align: left; }\n      .titulo { font-size: 15px; }\n      .abas { padding-inline: 0; gap: 4px; }\n      .ferramentas { padding-inline: 7px; }\n      .aba, .l1 .valor { font-size: 11.5px; }\n      .an-topo, .filtros { flex-wrap: wrap; }\n    }\n    @container (max-width: 270px) {\n      .ferramentas { grid-template-columns: minmax(0, 1fr); }\n      .l1 .valor { white-space: normal; max-width: 50%; text-align: right; }\n    }\n  </style>\n      <div class="raiz perfil-lider">\n        <button type="button" class="gatilho" data-acao="abrir-painel" aria-label="Abrir supervisão de atendimentos" aria-controls="painel" hidden>Supervisão de atendimentos <span class="contador zero" id="contador">0</span></button>\n        <aside class="painel" id="painel" aria-label="Supervisão de atendimentos" hidden>\n          <header class="cabeca">\n            <div class="topo">\n              <div class="textos">\n                <h1 class="titulo">Pedidos de desmarque e relatos</h1>\n                <div class="subtitulo" id="subtitulo">Conectando ao painel…</div>\n              </div>\n              <div class="topo-acoes">\n                <button type="button" class="icone" data-acao="menu" aria-label="Mais opções" aria-haspopup="true">${ICONES.mais}</button>\n                <button type="button" class="icone" data-acao="fechar-painel" aria-label="Recolher supervisão">${ICONES.fechar}</button>\n              </div>\n              <div class="menu" id="menu" role="menu" hidden>\n                \n              </div>\n            </div>\n            <nav class="abas" role="tablist" aria-label="Etapas">\n              <button type="button" class="aba" role="tab" data-acao="aba" data-valor="acompanhando">Acompanhando <span class="n" id="n-acompanhando">0</span></button>\n              <span id="n-encerrados" hidden></span>\n            </nav>\n            <div class="ferramentas">\n              <input type="search" id="busca" placeholder="Analista, cliente ou OS" aria-label="Buscar analista, cliente ou OS">\n              <select id="equipe" aria-label="Filtrar por equipe"><option value="">Todas equipes</option></select>\n            </div>\n          </header>\n          <div id="avisos"></div>\n          <main class="conteudo" id="conteudo"></main>\n        </aside>\n        <input type="file" id="arquivo" accept="application/json,.json" hidden>\n      </div>`, 
      raiz = shadow;
      for (const id of [ "painel", "contador", "subtitulo", "menu", "avisos", "busca", "equipe", "conteudo", "arquivo", "n-acompanhando", "n-encerrados" ]) el[id] = shadow.getElementById(id);
      el.gatilho = shadow.querySelector(".gatilho"), el.ferramentas = shadow.querySelector(".ferramentas"), 
      el.abas = shadow.querySelector(".abas"), el.maisOpcoes = shadow.querySelector('[data-acao="menu"]'), 
      shadow.addEventListener("click", aoClicar), shadow.addEventListener("input", e => {
        const t = e.target;
        t.matches("textarea[data-rascunho]") && (rascunhos[t.dataset.rascunho] = t.value), 
        t === el.busca && (busca = t.value, detalhe = null, render(!0));
      }), shadow.addEventListener("change", e => {
        e.target === el.equipe && (equipeFiltro = e.target.value, prefs.equipeFiltro = equipeFiltro, 
        salvarPrefs(), detalhe = null, render(!0));
      }), shadow.addEventListener("keydown", e => {
        "Escape" === e.key && (menuAberto || menuDetalhe ? (menuAberto = !1, menuDetalhe = !1, 
        render(!0)) : detalhe && voltarLista());
      }), function encaixarNaGrade(host) {
        let gradeAtual = null;
        function montarNaGrade() {
          const pendentes = document.getElementById("pending_so")?.closest(".data-board"), andamento = document.getElementById("going_so")?.closest(".data-board"), disponiveis = document.getElementById("analyst")?.closest(".data-board"), grade = pendentes?.parentElement, integrada = grade && andamento?.parentElement === grade && disponiveis?.parentElement === grade, destino = integrada ? grade : document.body;
          if (gradeAtual && gradeAtual !== destino && gradeAtual.classList.remove("maxdata-grade-supervisao"), 
          gradeAtual = integrada ? grade : null, gradeAtual?.classList.add("maxdata-grade-supervisao"), 
          host.classList.toggle("maxdata-supervisao-avulsa", !integrada), gradeAtual) {
            const opacidade = getComputedStyle(disponiveis).getPropertyValue("--opacity-bg").trim();
            host.style.setProperty("--opacity-bg", opacidade || "0.6");
          }
          host.parentElement !== destino && destino.appendChild(host);
        }
        montarNaGrade(), new MutationObserver(registros => {
          (!host.isConnected || registros.some(({target: target}) => !gradeAtual || !gradeAtual.contains(target)) || registros.some(({target: target}) => target === gradeAtual)) && montarNaGrade();
        }).observe(document.body, {
          childList: !0,
          subtree: !0
        });
      }(host), aplicarLayout(), render(!0);
    }(), setInterval(() => render(!1), 5e3), setInterval(agendarBuscas, 3e4), setInterval(podarHistorico, 216e5), 
    agendarBuscas();
  }
  pagina.__supervisaoAtivos = () => {
    const agora = Date.now();
    console.table(Object.values(ativos).map(r => {
      const m = calc(r, agora);
      return {
        os: r.os,
        analista: r.analista,
        cliente: r.cliente,
        "início (1º)": new Date(r.inicio).toLocaleTimeString("pt-BR"),
        "assumiu (OS)": m.inicioTrecho ? new Date(m.inicioTrecho).toLocaleTimeString("pt-BR") : "—",
        "tempo do painel": new Date(r.inicioAtual || r.inicio).toLocaleTimeString("pt-BR"),
        "tempo com o analista": fmtDur(m.tempoAtualMin ?? m.durMin),
        situacao: m.situacao,
        "visto há (s)": Math.round((agora - r.ultimoVistoEm) / 1e3)
      };
    }));
  }, pagina.__supervisaoLerOS = os => buscarHistoricoOS(String(os)).then(msgs => (console.table(msgs.map(m => ({
    hora: new Date(m.em).toLocaleString("pt-BR"),
    tipo: m.tipo,
    autor: m.autor,
    contaComoRelato: "analista" === m.tipo && m.texto.split("\n").some(l => !ehAutomatica(l)),
    texto: m.texto.slice(0, 120)
  }))), msgs.length)), "loading" === document.readyState ? document.addEventListener("DOMContentLoaded", iniciar, {
    once: !0
  }) : iniciar();
})();
