// ==UserScript==
// @name         MaxData | Solicitação de Desmarque e Notificações
// @namespace    maxdata-analistas-local
// @version      1.5.8
// @updateURL    https://savyo-rangel.github.io/maxdata-scripts/scripts/analistas.user.js
// @downloadURL  https://savyo-rangel.github.io/maxdata-scripts/scripts/analistas.user.js
// @author       Caio Cesar, Savyo Rangel - T&D
// @description  Pedido de desmarque na tela da OS, aviso de relato a cada 30 minutos nas OS em atendimento e aviso de atendimento na fila do painel (disponível/plantão). Não grava nada na OS sozinho.
// @match        http://externo.maxdatasistema.com.br/*
// @match        https://externo.maxdatasistema.com.br/*
// @match        https://painel.maxdata.com.br/*
// @run-at       document-idle
// @noframes
// @grant        unsafeWindow
// @grant        window.focus
// @grant        GM_notification
// @grant        GM_openInTab
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_removeValueChangeListener
// @grant        GM_registerMenuCommand
// ==/UserScript==

(() => {
  "use strict";
  // Com @grant, o script roda isolado: variáveis do site (jQuery) vêm do unsafeWindow.
  const W = typeof unsafeWindow !== "undefined" ? unsafeWindow : window;

  // ===== Registro de uso na planilha (quem instalou / versão / uso diário) =====
  (function registrarUso() {
    const URL_PLANILHA = "https://script.google.com/macros/s/AKfycbwouOx8-yMbYMQN6sPmOhs2SzyXapr_HUXDgklmkde98YvqbdQu5n3RteWFVViJoKe7/exec";
    try {
      const info = typeof GM_info !== "undefined" ? GM_info.script : null;
      const nomeScript = info ? info.name : "MaxData | Pedido de desmarque (analistas)";
      const versao = info ? info.version : "1.4.0";
      const hoje = new Date().toISOString().slice(0, 10);
      const ler = k => { try { return localStorage.getItem("mx-registro-" + k) || ""; } catch (e) { return ""; } };
      const gravar = (k, v) => { try { localStorage.setItem("mx-registro-" + k, v); } catch (e) {} };
      const evento = !ler("versao") ? "instalacao" : ler("versao") !== versao ? "atualizacao" : ler("dia") !== hoje ? "uso" : "";
      if (!evento) return;
      // Nome de quem está logado: menu lateral do Max-Atendimento
      const nomeLogado = () => {
        const a = document.querySelector("#nav-mobile .user-details a.profile-btn") || document.querySelector("a.profile-btn");
        if (!a) return "";
        const c = a.cloneNode(true);
        c.querySelectorAll("i, .material-icons, svg").forEach(x => x.remove());
        return c.textContent.replace(/\s+/g, " ").trim();
      };
      let tentativas = 0;
      const timer = setInterval(() => {
        const usuario = nomeLogado();
        if (!usuario && ++tentativas < 15) return;
        clearInterval(timer);
        if (!usuario) return; // não achou o nome: tenta na próxima vez
        fetch(URL_PLANILHA, {
          method: "POST",
          mode: "no-cors",
          body: JSON.stringify({ usuario, script: nomeScript, versao, evento, pagina: location.href, navegador: navigator.userAgent })
        }).then(() => { gravar("versao", versao); gravar("dia", hoje); }).catch(() => {});
      }, 1000);
    } catch (e) {}
  })();

  // ===== Pedido de desmarque (somente na tela da OS) =====
  function iniciarDesmarque() {
    if (W.__maxdataPedidoDesmarque) return;
    W.__maxdataPedidoDesmarque = true;
    const VALOR_AR = "4";
    const MIN_CARACTERES = 30;
    const MIN_PALAVRAS = 3;
    const prioridade = () => document.querySelector('select[name="vedAtendPrioridade"]');
    const emAtendimento = () => document.querySelector('input[type="checkbox"][name="EmAtendimento"]');
    const ehAR = s => !!s && (s.value === VALOR_AR || /^AGUARDANDO\s+RETORNO$/i.test((s.options[s.selectedIndex]?.text || "").trim()));
    const opcaoSalva = s => s && ([ ...s.options ].find(o => o.defaultSelected) || null);
    const hora = d => new Date(d).toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit"
    });
    const quando = d => {
      const dt = new Date(d), hoje = new Date();
      return dt.toDateString() === hoje.toDateString() ? `às ${hora(d)}` : `em ${dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${hora(d)}`;
    };
    let prioridadeAntes = null;
    let salvoAR = ehARValor(opcaoSalva(prioridade())?.value, opcaoSalva(prioridade())?.text);
    let pedidoEm = salvoAR ? horaDoPedidoNoHistorico() : null;
    let marcadoSalvo = emAtendimento() ? emAtendimento().defaultChecked : true;
    let situacaoPedido = salvoAR ? marcadoSalvo ? "aguardando" : "atendido" : null;
    let novaPrioridade = null;
    function ehARValor(v, t) {
      return v === VALOR_AR || /^AGUARDANDO\s+RETORNO$/i.test(String(t || "").trim());
    }
    function horaDoPedidoNoHistorico() {
      let em = null;
      for (const autor of document.querySelectorAll("#divAcompanhamento .postauthor")) {
        const tr = autor.closest("tr");
        const corpo = (tr?.querySelector(".postbody")?.innerText || "").trim();
        const t = /Mudou a prioridade de:\s*(.*?)\s*para:\s*(.+?)\s*$/im.exec(corpo);
        if (!t) continue;
        const data = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?/.exec(tr.querySelector(".postdetails")?.textContent || "");
        const quando = data ? new Date(+data[3], +data[2] - 1, +data[1], +data[4], +data[5], +(data[6] || 0)).getTime() : null;
        em = ehARValor("", t[2]) ? quando : null;
        if (em) prioridadeAntes = t[1].trim() || null;
      }
      return em;
    }
    const normalizar = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^\s*\d+\s*-\s*/, "").replace(/\s+/g, " ").trim().toUpperCase();
    const AUTOMATICAS = [ /^Mudou /i, /capturou este atendimento/i, /^Tempo de atendimento:/i, /^Agendou para:/i, /transferiu (este|o) atendimento/i, /^Atendimento (transferido|finalizado|encerrado|reaberto)/i ];
    const perfilAnalista = () => parseInt(document.getElementById("role")?.value ?? "", 10) === 0;
    const tecnicoAtual = () => {
      const t = document.querySelector('select[name="vedTecnico"]');
      return t ? normalizar(t.options[t.selectedIndex]?.textContent) : null;
    };
    function lerData(txt) {
      const d = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?/.exec(txt || "");
      return d ? new Date(+d[3], +d[2] - 1, +d[1], +d[4], +d[5], +(d[6] || 0)).getTime() : null;
    }
    function mensagensDaOS() {
      return [ ...document.querySelectorAll("#divAcompanhamento .postauthor") ].map(a => {
        const tr = a.closest("tr");
        return {
          autor: normalizar(a.textContent),
          em: lerData(tr?.querySelector(".postdetails")?.textContent),
          texto: (tr?.querySelector(".postbody")?.innerText || "").trim()
        };
      }).filter(m => m.em != null).sort((x, y) => x.em - y.em);
    }
    function relatoNoTrecho() {
      const tec = tecnicoAtual();
      if (!tec) return {
        ok: true
      };
      const msgs = mensagensDaOS();
      let desde = 0;
      for (const m of msgs) {
        for (const l of m.texto.split("\n")) {
          const t = /Mudou o T[ée]cnico de:\s*(.*?)\s*para:\s*(.+)$/i.exec(l);
          const c = /^(.*?)\s+capturou este atendimento/i.exec(l);
          if (t && normalizar(t[2]) === tec || c && (normalizar(c[1]) === tec || m.autor === tec)) desde = m.em;
        }
      }
      // Vale o relato do próprio analista feito hoje, mesmo que a OS tenha ido para o líder e voltado.
      // De outro dia, só vale se for depois da última vez que ele pegou a OS.
      const aPartirDe = Math.min(desde, new Date().setHours(0, 0, 0, 0));
      let melhor = 0, anterior = null;
      for (const m of msgs) {
        if (m.autor !== tec) continue;
        const texto = m.texto.split("\n").filter(l => !AUTOMATICAS.some(rx => rx.test(l.trim()))).join(" ").replace(/\s+/g, " ").trim();
        const palavras = new Set(texto.split(" ").map(w => normalizar(w).replace(/[^A-Z0-9]/g, "")).filter(w => w.length >= 2 && !/^(.)\1+$/.test(w))).size;
        const valido = texto.length >= MIN_CARACTERES && palavras >= MIN_PALAVRAS;
        if (m.em < aPartirDe) {
          if (valido) anterior = m.em;
          continue;
        }
        if (valido) return {
          ok: true
        };
        melhor = Math.max(melhor, texto.length);
      }
      return {
        ok: false,
        melhor: melhor,
        anterior: anterior
      };
    }
    const TEXTO_TRAVA = "Antes de pedir o desmarque, publique na OS um relato com a situação atual do atendimento.";
    const textoTrava = () => {
      const em = relatoNoTrecho().anterior;
      return em ? `Seu último relato nesta OS é de ${new Date(em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}. Publique um novo com a situação atual antes de pedir o desmarque.` : TEXTO_TRAVA;
    };
    let bloqueado = false;
    const precisaTravar = s => perfilAnalista() && ehAR(s) && !salvoAR && !relatoNoTrecho().ok;
    let valorAnterior = prioridade()?.value ?? "";
    document.addEventListener("focusin", e => {
      if (e.target?.matches?.('select[name="vedAtendPrioridade"]')) valorAnterior = e.target.value;
    }, true);
    document.addEventListener("change", e => {
      const s = e.target;
      if (!s?.matches?.('select[name="vedAtendPrioridade"]')) return;
      if (precisaTravar(s)) {
        s.value = ehARValor(valorAnterior, "") ? opcaoSalva(s)?.value ?? "" : valorAnterior;
        bloqueado = true;
      } else {
        bloqueado = false;
        valorAnterior = s.value;
      }
    }, true);
    window.addEventListener("click", e => {
      const b = e.target?.closest?.("#btnGravarOs");
      const s = prioridade();
      if (!b || !precisaTravar(s)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      s.value = opcaoSalva(s)?.value ?? "";
      bloqueado = true;
      atualizarAviso();
    }, true);
    function aviso(texto, destaque = false, link = null) {
      const s = prioridade();
      if (!s) return;
      let el = document.getElementById("mx-pedido-desmarque");
      if (!texto) {
        el?.remove();
        return;
      }
      if (!el) {
        el = document.createElement("div");
        el.id = "mx-pedido-desmarque";
        el.setAttribute("role", "status");
        el.style.cssText = "margin:4px 0 6px;font-size:12px;line-height:1.35;color:#3d5a73;";
        (s.closest(".input-group") || s.parentElement).insertAdjacentElement("afterend", el);
      }
      el.style.fontWeight = destaque ? "600" : "400";
      el.textContent = texto;
      if (link) {
        const a = document.createElement("a");
        a.href = "#";
        a.id = "mx-cancelar-pedido";
        a.textContent = link.texto;
        a.style.cssText = "margin-left:8px;font-weight:600;color:#2f6fb0;text-decoration:underline;cursor:pointer;";
        a.addEventListener("click", e => {
          e.preventDefault();
          link.acao();
        });
        el.appendChild(a);
      }
    }
    function cancelarPedido() {
      const s = prioridade();
      if (!s) return;
      const alvo = (prioridadeAntes || "NORMAL").toUpperCase();
      const op = [ ...s.options ].find(o => o.textContent.trim().toUpperCase() === alvo && !ehARValor(o.value, o.textContent)) || [ ...s.options ].find(o => o.textContent.trim().toUpperCase() === "NORMAL");
      if (!op) return;
      s.disabled = false;
      s.removeAttribute("disabled");
      s.value = op.value;
      s.dispatchEvent(new Event("change", {
        bubbles: true
      }));
      s.focus();
    }
    function atualizarAviso() {
      const s = prioridade();
      if (!s) return;
      const escolhidoAR = ehAR(s);
      if (bloqueado && !escolhidoAR) return aviso(textoTrava(), true);
      if (situacaoPedido === "atendido") return aviso("Pedido atendido: você foi desmarcado deste atendimento.");
      if (situacaoPedido === "encerrado") return aviso(`Pedido encerrado: a prioridade voltou para ${novaPrioridade || "outra"} e o atendimento continua com você. Recarregue a página (F5) antes de gravar.`, true);
      if (salvoAR && escolhidoAR) aviso(`Pedido de desmarque enviado${pedidoEm ? ` ${quando(pedidoEm)}` : ""}. Aguarde o líder desmarcar.`, false, {
        texto: "Cancelar pedido",
        acao: cancelarPedido
      }); else if (!salvoAR && escolhidoAR) aviso("Clique em GRAVAR para enviar o pedido de desmarque. Relate o atendimento antes.", true); else if (salvoAR && !escolhidoAR) aviso("Clique em GRAVAR para confirmar o cancelamento do pedido de desmarque.", true); else aviso("");
    }
    let estadoEmAtendimento = null;
    function lembrarEmAtendimento() {
      const c = emAtendimento();
      if (c) estadoEmAtendimento = {
        disabled: c.disabled,
        checked: c.checked
      };
    }
    function destravar() {
      const s = prioridade();
      if (s && s.disabled && ehAR(s)) {
        s.disabled = false;
        s.removeAttribute("disabled");
        const c = emAtendimento();
        if (c && estadoEmAtendimento) {
          c.checked = estadoEmAtendimento.checked;
          if (estadoEmAtendimento.disabled) c.setAttribute("disabled", "disabled"); else c.removeAttribute("disabled");
        }
        document.documentElement.dataset.mxDestravado = String(Number(document.documentElement.dataset.mxDestravado || 0) + 1);
      }
    }
    new MutationObserver(muts => {
      if (muts.some(m => m.type === "attributes" && m.target.matches?.('select[name="vedAtendPrioridade"]'))) destravar();
    }).observe(document.documentElement, {
      attributes: true,
      attributeFilter: [ "disabled" ],
      subtree: true
    });
    const $ = W.jQuery;
    const ehGravacao = o => /\/Atendimentos\/Atendimento/i.test(o?.url || "") && /post/i.test(o?.type || o?.method || "");
    if ($) {
      $(document).ajaxSend((e, xhr, o) => {
        if (ehGravacao(o)) lembrarEmAtendimento();
      });
      $(document).ajaxSuccess((e, xhr, o) => {
        if (!ehGravacao(o)) return;
        let resp = null;
        try {
          resp = xhr.responseJSON || JSON.parse(xhr.responseText);
        } catch (err) {}
        if (!resp || resp.erro) return;
        const s = prioridade();
        const agoraAR = ehAR(s);
        if (agoraAR && !salvoAR) pedidoEm = horaDoPedidoNoHistorico() || Date.now();
        salvoAR = agoraAR;
        situacaoPedido = agoraAR ? "aguardando" : null;
        if (!agoraAR) pedidoEm = null;
        vigiar();
        setTimeout(() => {
          destravar();
          atualizarAviso();
        }, 0);
      });
    }
    let vigia = null;
    function vigiar() {
      clearInterval(vigia);
      vigia = null;
      if (situacaoPedido !== "aguardando") return;
      vigia = setInterval(conferirNoSistema, 60000);
    }
    async function conferirNoSistema() {
      if (situacaoPedido !== "aguardando") return vigiar();
      try {
        const resp = await fetch(location.href, {
          credentials: "include",
          cache: "no-store"
        });
        if (!resp.ok) return;
        const d = (new DOMParser).parseFromString(await resp.text(), "text/html");
        const sel = d.querySelector('select[name="vedAtendPrioridade"]');
        const cb = d.querySelector('input[type="checkbox"][name="EmAtendimento"]');
        if (!sel || !cb) return;
        const op = [ ...sel.options ].find(o => o.hasAttribute("selected")) || sel.options[0];
        const aindaAR = ehARValor(op?.value, op?.textContent);
        const marcado = cb.hasAttribute("checked");
        if (!marcado) situacaoPedido = "atendido"; else if (!aindaAR) {
          situacaoPedido = "encerrado";
          novaPrioridade = (op?.textContent || "").trim();
        }
        if (situacaoPedido !== "aguardando") {
          vigiar();
          atualizarAviso();
        }
      } catch (e) {}
    }
    vigiar();
    lembrarEmAtendimento();
    document.addEventListener("change", e => {
      if (e.target?.matches?.('select[name="vedAtendPrioridade"]')) atualizarAviso();
    });
    atualizarAviso();
  }

  // ===== Aviso de relato a cada 30 minutos =====
  // Uma aba do MaxAtendimento (qualquer tela) fica como "vigia" e confere todas as OS do analista
  // em segundo plano. A notificação é a do Tampermonkey (não pede permissão do site).
  // Ao clicar, traz a aba da OS (ou abre uma nova) com o cursor no campo de relato.
  function iniciarAvisoRelato() {
    const MIN = 60000;
    const LIMITE = 30 * MIN;
    const LEASE = 45000;
    const K = {
      usuario: "mxr_usuario", lista: "mxr_os", avisos: "mxr_avisos", estado: "mxr_estado",
      focar: "mxr_focar", ack: "mxr_ack", rechecar: "mxr_rechecar", vigia: "mxr_vigia", diag: "mxr_diag", enviados: "mxr_enviados"
    };
    const URL_MEUS = "/Atendimentos/meus-atendimentos";
    const urlOS = os => `${location.origin}/Atendimentos/Atendimento/${os}`;
    const osNaPagina = () => location.pathname.match(/^\/Atendimentos\/Atendimento\/(\d+)\/?$/i)?.[1] || null;
    const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const esperar = ms => new Promise(r => setTimeout(r, ms));
    const ler = (k, padrao) => { const v = GM_getValue(k, padrao); return v && typeof v === "object" ? v : padrao; };

    // --- Mesma regra do pedido de desmarque ---
    const normalizar = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/^\s*\d+\s*-\s*/, "").replace(/\s+/g, " ").trim().toUpperCase();
    const AUTOMATICAS = [ /^Mudou /i, /capturou este atendimento/i, /^Tempo de atendimento:/i, /^Agendou para:/i, /transferiu (este|o) atendimento/i, /^Atendimento (transferido|finalizado|encerrado|reaberto)/i ];
    const MIN_CARACTERES = 30, MIN_PALAVRAS = 3;
    function relatoValido(texto) {
      const t = texto.split("\n").filter(l => !AUTOMATICAS.some(rx => rx.test(l.trim()))).join(" ").replace(/\s+/g, " ").trim();
      const palavras = new Set(t.split(" ").map(w => normalizar(w).replace(/[^A-Z0-9]/g, "")).filter(w => w.length >= 2 && !/^(.)\1+$/.test(w))).size;
      return t.length >= MIN_CARACTERES && palavras >= MIN_PALAVRAS;
    }
    function lerData(txt) {
      const d = /(\d{2})\/(\d{2})\/(\d{4})\s+(\d{2}):(\d{2})(?::(\d{2}))?/.exec(txt || "");
      return d ? new Date(+d[3], +d[2] - 1, +d[1], +d[4], +d[5], +(d[6] || 0)).getTime() : null;
    }
    function textoDe(el) {
      if (!el) return "";
      const c = el.cloneNode(true);
      c.querySelectorAll("br").forEach(br => br.replaceWith("\n"));
      c.querySelectorAll("p, div, li").forEach(b => b.append("\n"));
      return c.textContent.trim();
    }
    const opcaoMarcada = s => s ? ([ ...s.options ].find(o => o.hasAttribute("selected")) || s.options[s.selectedIndex] || s.options[0] || null) : null;

    // Lê uma OS (da página aberta ou baixada em segundo plano).
    function analisar(doc) {
      const selTec = doc.querySelector('select[name="vedTecnico"]');
      const cb = doc.querySelector('input[type="checkbox"][name="EmAtendimento"]');
      if (!selTec || !cb || !doc.querySelector("#divAcompanhamento")) return null;
      const tec = normalizar(opcaoMarcada(selTec)?.textContent);
      const pri = opcaoMarcada(doc.querySelector('select[name="vedAtendPrioridade"]'));
      const pedidoDesmarque = !!pri && (pri.value === "4" || /^AGUARDANDO\s+RETORNO$/i.test((pri.textContent || "").trim()));
      const msgs = [ ...doc.querySelectorAll("#divAcompanhamento .postauthor") ].map(a => {
        const tr = a.closest("tr");
        return { autor: normalizar(a.textContent), em: lerData(tr?.querySelector(".postdetails")?.textContent), texto: textoDe(tr?.querySelector(".postbody")) };
      }).filter(m => m.em != null).sort((x, y) => x.em - y.em);
      // Início do trecho: quando a OS passou para o técnico atual.
      let desde = 0;
      for (const m of msgs) for (const l of m.texto.split("\n")) {
        const t = /Mudou o T[ée]cnico de:\s*(.*?)\s*para:\s*(.+)$/i.exec(l);
        const c = /^(.*?)\s+capturou este atendimento/i.exec(l);
        if (t && normalizar(t[2]) === tec || c && (normalizar(c[1]) === tec || m.autor === tec)) desde = m.em;
      }
      let ultimoRelato = 0;
      for (const m of msgs) if (m.em >= desde && m.autor === tec && relatoValido(m.texto)) ultimoRelato = Math.max(ultimoRelato, m.em);
      const base = Math.max(desde, ultimoRelato) || null;
      return { tec, emAtendimento: cb.hasAttribute("checked"), pedidoDesmarque, base, ultimoRelato, tipo: tipoAtendimento(doc) };
    }

    // Tipo do atendimento: só SUPORTE TEL / SUPORTE REMOTO aparecem no painel.
    // Migração, instalação, CS, treinamento etc. ficam verdes em "Meus Atendimentos", mas não estão no painel.
    function valorCampo(doc, rotulo, rxNome) {
      const alvo = normalizar(rotulo);
      for (const el of doc.querySelectorAll("span, label, div, td, th")) {
        if (el.children.length || normalizar(el.textContent) !== alvo) continue;
        for (let c = el.parentElement, i = 0; c && i < 3; c = c.parentElement, i++) {
          const campos = c.querySelectorAll("select, input:not([type=hidden]):not([type=checkbox])");
          if (campos.length > 1) break; // subiu demais: pegou outros campos junto
          const campo = campos[0];
          if (campo) return campo.tagName === "SELECT" ? (opcaoMarcada(campo)?.textContent || "").trim() : (campo.value || campo.getAttribute("value") || "").trim();
        }
      }
      const porNome = [ ...doc.querySelectorAll("select, input") ].find(c => rxNome.test(c.name || c.id || ""));
      if (porNome) return porNome.tagName === "SELECT" ? (opcaoMarcada(porNome)?.textContent || "").trim() : (porNome.value || porNome.getAttribute("value") || "").trim();
      return "";
    }
    function tipoAtendimento(doc) {
      const texto = valorCampo(doc, "Tipo Atend.", /tipo.?atend/i) || valorCampo(doc, "Tipo Suporte", /tipo.?suporte/i);
      if (!texto) return { lido: false, texto: "", painel: true };
      const t = normalizar(texto);
      return { lido: true, texto, painel: /SUPORTE/.test(t) && /(TEL|REMOT)/.test(t) };
    }

    // --- Usuário logado ---
    function nomeLogado() {
      const a = document.querySelector("#nav-mobile .user-details a.profile-btn") || document.querySelector("a.profile-btn");
      if (!a) return "";
      const c = a.cloneNode(true);
      c.querySelectorAll("i, .material-icons, svg").forEach(x => x.remove());
      return c.textContent.replace(/\s+/g, " ").trim();
    }
    function guardarUsuario() {
      const atual = nomeLogado();
      if (!atual) return false;
      const salvo = GM_getValue(K.usuario, "");
      if (normalizar(salvo) !== normalizar(atual)) {
        // Trocou de login: começa do zero.
        GM_setValue(K.lista, {}); GM_setValue(K.avisos, {}); GM_setValue(K.estado, {});
      }
      GM_setValue(K.usuario, atual);
      return true;
    }

    // --- Status do analista: 0 = DISPONÍVEL, 1 = INDISPONÍVEL, 2 = PLANTÃO (campo "Estou") ---
    function guardarStatus(doc) {
      const sel = doc.querySelector("select#Disponibilidade");
      if (!sel) return;
      const op = [ ...sel.options ].find(o => o.hasAttribute("selected")) || sel.options[sel.selectedIndex];
      if (op) GM_setValue("mxr_status", { valor: op.value, texto: (op.textContent || "").trim(), em: Date.now() });
    }
    // Mudou o "Estou" na tela: atualiza na hora.
    document.addEventListener("change", e => {
      const s = e.target;
      if (!s?.matches?.("select#Disponibilidade")) return;
      GM_setValue("mxr_status", { valor: s.value, texto: (s.options[s.selectedIndex]?.textContent || "").trim(), em: Date.now() });
    }, true);

    // --- Lista de OS acompanhadas ---
    // Fonte: "Meus Atendimentos" do usuário logado. Só as linhas verdes da seção "Em Atendimento"
    // (depois, na leitura da OS, só ficam as de SUPORTE TEL/REMOTO, que são as do painel). Linha branca (ex.: OS de teste/treinamento) e outras seções = sem aviso.
    // Só entram OS cuja coluna "Resp" é o próprio usuário logado (admin/líder enxerga OS de outros analistas).
    function osMarcadas(doc, usuario) {
      const li = doc.querySelector("#result-main #li-emAtendimento");
      if (!li) return null; // tela não reconhecida
      const nums = new Set();
      const eu = normalizar(usuario);
      if (!eu) return nums;
      for (const tabela of li.querySelectorAll("table")) {
        const cab = [ ...tabela.querySelectorAll("thead th") ].map(th => normalizar(th.getAttribute("data-title") || th.textContent));
        const colResp = cab.indexOf("RESP");
        if (colResp < 0) continue;
        for (const tr of tabela.querySelectorAll("tbody tr.green")) {
          const os = (tr.cells[0]?.textContent || "").trim();
          const resp = normalizar(tr.cells[colResp]?.textContent);
          if (/^\d+$/.test(os) && resp === eu) nums.add(os);
        }
      }
      return nums;
    }

    // --- Na tela da OS: registrar, receber foco e mostrar o aviso ---
    function focarCampo(tentativa = 0) {
      const ed = document.querySelector('.note-editable[contenteditable="true"]') || document.querySelector(".note-editable");
      if (!ed) { if (tentativa < 25) setTimeout(() => focarCampo(tentativa + 1), 300); return; }
      try { ed.scrollIntoView({ block: "center", behavior: "smooth" }); } catch (e) {}
      ed.focus();
      try {
        const r = document.createRange(); r.selectNodeContents(ed); r.collapse(false);
        const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
      } catch (e) {}
    }
    function telaDaOS() {
      const os = osNaPagina();
      if (!os) return;
      GM_addValueChangeListener(K.focar, (_, __, v) => {
        if (!v || String(v.os) !== os || Date.now() - v.em > 5000) return;
        GM_setValue(K.ack, v.id);
        try { window.focus(); } catch (e) {}
        focarCampo();
      });
      if (location.hash === "#mx-relatar") {
        try { history.replaceState(history.state, "", location.pathname + location.search); } catch (e) {}
        focarCampo();
      }
      // Gravou algo na OS: pede para a vigia conferir de novo na hora.
      const $ = W.jQuery;
      if ($) $(document).ajaxComplete((e, xhr, o) => {
        if (/post/i.test(o?.type || o?.method || "") && xhr.status >= 200 && xhr.status < 300) setTimeout(() => GM_setValue(K.rechecar, { os, em: Date.now() }), 1500);
      });
    }

    // --- Notificação ---
    function abrirOS(os) {
      const id = uid();
      let feito = false;
      const l = GM_addValueChangeListener(K.ack, (_, __, v) => { if (v === id) feito = true; });
      GM_setValue(K.focar, { id, os: String(os), em: Date.now() });
      setTimeout(() => {
        GM_removeValueChangeListener(l);
        if (!feito) GM_openInTab(`${urlOS(os)}#mx-relatar`, { active: true, insert: true });
      }, 1500);
    }
    function notificar(os, minutos, teste = false) {
      GM_notification({
        title: `📝 Bora relatar a OS ${os}?${teste ? " (teste)" : ""}`,
        text: teste ? "Simulação do aviso. Clique e registre o andamento." : `Já faz ${minutos} min desde a última atualização. Clique e registre o andamento.`,
        tag: `mxr-${os}`,
        silent: false,
        onclick: () => abrirOS(os)
      });
    }

    // Trava contra aviso em dobro: grava na hora (não só no fim do ciclo) e confere o que já foi enviado por qualquer aba.
    // Mesma OS: no máximo 1 aviso a cada 25 min.
    function podeAvisar(os, marca) {
      const env = ler(K.enviados, {}), agora = Date.now();
      for (const k of Object.keys(env)) if (agora - (env[k].em || 0) > 6 * 60 * MIN) delete env[k];
      const ult = env[os];
      if (ult && (ult.marca === marca || agora - ult.em < 25 * MIN)) { GM_setValue(K.enviados, env); return false; }
      env[os] = { marca, em: agora };
      GM_setValue(K.enviados, env);
      const av = ler(K.avisos, {}); av[os] = marca; GM_setValue(K.avisos, av);
      return true;
    }

    // --- Vigia: uma aba por vez confere todas as OS ---
    const meuId = uid();
    let souVigia = false, ocupado = false, ultimaLista = 0, erro = "";
    const proxima = new Map(), falhas = new Map();
    function renovarVigia() {
      const v = GM_getValue(K.vigia, null);
      const agora = Date.now();
      if (!v || v.ate < agora || v.id === meuId) {
        GM_setValue(K.vigia, { id: meuId, ate: agora + LEASE });
        souVigia = true;
      } else souVigia = false;
    }
    async function baixar(url) {
      const r = await fetch(url, { credentials: "include", cache: "no-store" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const html = await r.text();
      return { html, doc: new DOMParser().parseFromString(html, "text/html"), url: r.url };
    }
    // Atualiza a lista pelas linhas verdes. Se a tela não puder ser lida, mantém a lista anterior.
    async function atualizarLista(forcar = false) {
      if (!forcar && Date.now() - ultimaLista < MIN) return;
      ultimaLista = Date.now();
      try {
        const { doc } = await baixar(URL_MEUS);
        guardarStatus(doc);
        // O sistema lembra o último filtro "Respo." usado. Se estiver em outra pessoa, a tela não mostra
        // as OS do próprio usuário: ignora essa leitura e mantém a lista anterior.
        const resp = doc.querySelector("select#Pesquisa_Responsavel");
        const respSel = resp && ([ ...resp.options ].find(o => o.hasAttribute("selected"))?.value || "");
        const respMeu = doc.querySelector("#RespOriginal")?.value || "";
        if (respSel && respMeu && respSel !== respMeu) {
          erro = "Meus Atendimentos está filtrado por outro responsável. Volte o filtro \"Respo.\" para você.";
          return;
        }
        const marcadas = osMarcadas(doc, GM_getValue(K.usuario, ""));
        if (!marcadas) {
          erro = doc.querySelector('input[type="password"]') ? "Meus atendimentos: sessão expirada" : "Meus atendimentos: tela não reconhecida";
          return;
        }
        const lista = ler(K.lista, {}), nova = {};
        for (const os of marcadas) nova[os] = lista[os] || { visto: Date.now() };
        GM_setValue(K.lista, nova);
        const avisos = ler(K.avisos, {}), estado = ler(K.estado, {});
        for (const os of Object.keys(avisos)) if (!nova[os]) delete avisos[os];
        for (const os of Object.keys(estado)) if (!nova[os]) delete estado[os];
        GM_setValue(K.avisos, avisos); GM_setValue(K.estado, estado);
      } catch (e) { erro = "Meus atendimentos: " + e.message; }
    }
    async function ciclo() {
      if (ocupado || document.visibilityState === "prerender") return;
      ocupado = true;
      try {
        const eraVigia = souVigia;
        renovarVigia();
        if (!souVigia) return;
        if (!eraVigia) {
          await esperar(700);
          if (GM_getValue(K.vigia, null)?.id !== meuId) { souVigia = false; return; }
        }
        const usuario = GM_getValue(K.usuario, "");
        if (!usuario) return;
        erro = "";
        await atualizarLista();
        const lista = ler(K.lista, {}), avisos = ler(K.avisos, {}), estado = ler(K.estado, {});
        const diag = {}, removidas = [];
        let perdeuVigia = false;
        for (const os of Object.keys(lista)) {
          // Renova a vez de vigia a cada OS: se outra aba assumiu (ciclo demorado ou aba em segundo plano), para aqui.
          renovarVigia();
          if (!souVigia) { perdeuVigia = true; break; }
          if ((proxima.get(os) || 0) > Date.now()) { diag[os] = estado[os]?.devido ? `${estado[os].minutos} min sem relato` : "em dia"; continue; }
          let a;
          try {
            const r = await baixar(urlOS(os));
            a = analisar(r.doc);
            if (!a) {
              if (r.doc.querySelector('input[type="password"]') || /login|account/i.test(r.url || "")) throw new Error("sessão expirada");
              const n = (falhas.get(os) || 0) + 1;
              falhas.set(os, n);
              erro = `OS ${os}: tela da OS não reconhecida (${n}/5)`;
              diag[os] = `não consegui ler a OS (${n}/5)`;
              proxima.set(os, Date.now() + 2 * MIN);
              if (n >= 5) { removidas.push(os); delete avisos[os]; delete estado[os]; falhas.delete(os); }
              continue;
            }
          } catch (e) {
            erro = `OS ${os}: ${e.message}`;
            diag[os] = `não conferida: ${e.message}`;
            proxima.set(os, Date.now() + 2 * MIN);
            break; // sessão ou rede: não acusa falta de relato sem conseguir conferir
          }
          const agora = Date.now();
          falhas.delete(os);
          if (!a.tipo.painel) {
            delete avisos[os]; delete estado[os];
            proxima.set(os, agora + 10 * MIN);
            diag[os] = `fora do painel (${a.tipo.texto}): sem aviso`;
            continue;
          }
          if (a.pedidoDesmarque) {
            estado[os] = { devido: false };
            proxima.set(os, agora + 2 * MIN);
            diag[os] = "pedido de desmarque pendente (sem aviso)";
            continue;
          }
          // Conta a partir do mais recente: captura/transferência, último relato válido ou quando a OS ficou marcada (verde).
          const base = Math.max(a.base || 0, lista[os].visto || 0);
          const minutos = Math.floor((agora - base) / MIN);
          const janela = Math.floor((agora - base) / LIMITE);
          const obsTipo = a.tipo.lido ? "" : " [tipo do atendimento não lido]";
          if (janela > 0) {
            const marca = `${base}|${janela}`;
            if (avisos[os] !== marca && podeAvisar(os, marca)) notificar(os, minutos);
            avisos[os] = marca;
            estado[os] = { devido: true, minutos, marca };
            proxima.set(os, agora + MIN);
            diag[os] = `${minutos} min sem relato (avisado)${obsTipo}`;
          } else {
            estado[os] = { devido: false };
            proxima.set(os, Math.min(base + LIMITE, agora + 5 * MIN));
            diag[os] = `em dia (${minutos} min desde o último relato)${obsTipo}`;
          }
          await esperar(1000);
        }
        if (perdeuVigia) return; // a outra aba grava; não sobrescreve com dados velhos
        const listaAtual = ler(K.lista, {});
        for (const os of removidas) delete listaAtual[os];
        GM_setValue(K.lista, listaAtual); GM_setValue(K.avisos, avisos); GM_setValue(K.estado, estado);
        GM_setValue(K.diag, { em: Date.now(), erro, itens: diag });
      } finally { ocupado = false; }
    }
    GM_addValueChangeListener(K.rechecar, (_, __, v) => { if (v?.os) proxima.delete(String(v.os)); ultimaLista = 0; if (souVigia) ciclo(); });
    window.addEventListener("pagehide", () => {
      const v = GM_getValue(K.vigia, null);
      if (v?.id === meuId) GM_setValue(K.vigia, null);
    });

    // --- Menu do Tampermonkey ---
    GM_registerMenuCommand("Aviso de relato: diagnóstico", () => {
      const d = ler(K.diag, {});
      const itens = Object.entries(d.itens || {}).map(([os, t]) => `OS ${os}: ${t}`).join("\n");
      alert(`Usuário: ${GM_getValue(K.usuario, "") || "não identificado"}\nEsta aba é a vigia: ${souVigia ? "sim" : "não"}\nÚltima conferência: ${d.em ? new Date(d.em).toLocaleTimeString("pt-BR") : "ainda não"}\nÚltimo erro: ${d.erro || "nenhum"}\n\n${itens || "Nenhuma OS acompanhada."}`);
    });
    GM_registerMenuCommand("Aviso de relato: testar notificação", () => {
      const os = osNaPagina() || Object.keys(ler(K.lista, {}))[0];
      if (!os) return alert("Abra uma OS sua para testar.");
      notificar(os, 30, true);
    });

    // --- Início ---
    let tentativas = 0;
    const esperarUsuario = setInterval(() => {
      if (guardarUsuario() || ++tentativas >= 15) {
        clearInterval(esperarUsuario);
        telaDaOS();
        ciclo();
        setInterval(ciclo, 20000);
      }
    }, 1000);
  }


  // ===== Aviso de atendimento na fila do painel (roda só na aba do painel) =====
  // Regras:
  //  - Atendimento novo (aparece com menos de 5 min = da equipe deste painel): 1 notificação.
  //  - Ao completar 5 min (ou ao chegar de outra equipe já com 5 min): 1 notificação.
  //  - Só para analista DISPONÍVEL ou em PLANTÃO. Nada se repete. Sem nome de cliente/empresa.
  function iniciarAvisoFila() {
    const MIN = 60000, CINCO = 300, LEASE = 45000;
    const K = { vigia: "mxf_vigia", status: "mxr_status", diag: "mxf_diag" };
    const uid = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const meuId = uid();
    let souVigia = false;

    // Uma aba do painel por vez avisa (evita notificação em dobro com dois painéis abertos).
    function renovarVigia() {
      const v = GM_getValue(K.vigia, null), agora = Date.now();
      if (!v || v.ate < agora || v.id === meuId) { GM_setValue(K.vigia, { id: meuId, ate: agora + LEASE }); souVigia = true; }
      else souVigia = false;
      return souVigia;
    }
    window.addEventListener("pagehide", () => { if (GM_getValue(K.vigia, null)?.id === meuId) GM_setValue(K.vigia, null); });

    // Status vindo do Max-Atendimento. Sem informação recente: avisa (é melhor sobrar que faltar).
    function statusEstou() {
      const s = GM_getValue(K.status, null);
      if (!s || Date.now() - s.em > 15 * MIN) return { pode: true, texto: "desconhecido (abra o Max-Atendimento)" };
      return { pode: s.valor === "0" || s.valor === "2", texto: s.texto || s.valor };
    }

    // Coluna "Atendentes Disponíveis" do painel: verde = livre (disponível ou plantão), amarelo = indisponível.
    // Quem puxa uma OS sai dessa coluna (vai para "Atendimentos Em Andamento").
    const norm = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
    function corDe(el) {
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(getComputedStyle(n).backgroundColor || "");
        if (!m || m[4] === "0") continue; // transparente: olha o elemento de fora
        const [r, g, b] = [ +m[1], +m[2], +m[3] ];
        if (r > 180 && g > 150 && b < 120) return "amarelo";
        if (g > r + 30 && g > b) return "verde";
        return "outra";
      }
      return "outra";
    }
    function lerDisponiveis() {
      const tabelas = [ ...document.querySelectorAll("table") ].filter(t => {
        const cab = [ ...t.querySelectorAll("th, .table-header td") ].map(c => norm(c.textContent));
        return cab[0] === "ATENDENTE" && cab.includes("TEMPO") && !cab.includes("CLIENTE");
      });
      if (!tabelas.length) return null;
      const lista = [];
      for (const tab of tabelas) for (const tr of tab.querySelectorAll("tr")) {
        if (tr.classList.contains("table-header") || tr.querySelector("th")) continue;
        const nome = norm(tr.cells?.[0]?.textContent);
        if (!nome || /NENHUM ATENDENTE/.test(nome)) continue;
        lista.push({ nome, cor: corDe(tr.cells[0]) });
      }
      return lista;
    }
    const mesmo = (a, b) => a === b || a.startsWith(b + " ") || b.startsWith(a + " ");
    // Decide se este analista recebe aviso de fila agora.
    function statusAtual() {
      const estou = statusEstou();
      if (!estou.pode) return { pode: false, texto: `${estou.texto} no Max-Atendimento` };
      const eu = norm(GM_getValue("mxr_usuario", ""));
      const disp = lerDisponiveis();
      if (!eu || disp === null) return { pode: true, texto: `${estou.texto} (coluna do painel não lida)` };
      const iguais = disp.filter(d => d.nome === eu), parecidos = disp.filter(d => mesmo(d.nome, eu));
      const meu = iguais[0] || (parecidos.length === 1 ? parecidos[0] : null);
      if (!meu) return { pode: false, texto: "fora da coluna de disponíveis (em atendimento ou fora do painel)" };
      if (meu.cor === "amarelo") return { pode: false, texto: "amarelo no painel (indisponível)" };
      return { pode: true, texto: `${estou.texto}, verde no painel` };
    }

    // Leitura da fila "Atendimentos Pendentes". O tempo vem em HH:mm (00:05 = 5 min).
    const limpar = s => String(s ?? "").replace(/\s+/g, " ").trim();
    function segundos(t) {
      const p = t.split(":").map(Number);
      return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 3600 + p[1] * 60;
    }
    function lerFila() {
      const painel = document.querySelector("#pending_so");
      if (!painel) return null;
      const itens = [ ...painel.querySelectorAll("tr") ].map(tr => {
        // Lê célula por célula (o texto da linha inteira pode juntar "ATENDIMENTO 1" com "00:05").
        const celulas = tr.cells && tr.cells.length ? [ ...tr.cells ].map(c => limpar(c.innerText || c.textContent)) : [ limpar(tr.innerText || tr.textContent) ];
        const label = celulas.map(c => c.match(/ATENDIMENTO\s+\d+/i)?.[0]).find(Boolean);
        const tempo = celulas.map(c => c.match(/^\d{1,3}:\d{2}(?::\d{2})?$/)?.[0]).find(Boolean)
          || celulas.join(" ").match(/(?:^|\s)(\d{1,2}:\d{2})(?:\s|$)/)?.[1];
        return label && tempo ? { seg: segundos(tempo) } : null;
      }).filter(Boolean);
      if (itens.length) return itens;
      // Fila vazia: mensagem "Nenhum Atendimento Pendente" ou tabela só com o cabeçalho.
      if (/Nenhum Atendimento Pendente/i.test(painel.innerText || painel.textContent || "") || painel.querySelector("table")) return [];
      return null; // tela ainda carregando
    }

    // O painel mostra só "ATENDIMENTO 1, 2, 3" (posição), então cada atendimento é reconhecido pelo tempo.
    const TOLERANCIA = 65;
    let pendentes = null, ultimaLeitura = 0;
    function reconciliar(atuais, anteriores, delta) {
      const resto = [ ...anteriores ];
      return atuais.map(a => {
        let i = -1, melhor = Infinity;
        resto.forEach((b, j) => {
          if (a.seg < b.seg) return;
          const erro = Math.abs(a.seg - b.seg - delta);
          if (erro <= TOLERANCIA && erro < melhor) { melhor = erro; i = j; }
        });
        const b = i >= 0 ? resto.splice(i, 1)[0] : null;
        return { ...a, novo: !b, avisoNovo: b?.avisoNovo || false, aviso5: b?.aviso5 || false };
      });
    }
    function notificar(titulo, texto, tag) {
      GM_notification({ title: titulo, text: texto, tag, silent: false, onclick: () => { try { window.focus(); } catch (e) {} } });
    }
    let ultimosAvisos = [];
    function verificar() {
      const itens = lerFila();
      if (itens === null) return;
      const agora = Date.now();
      if (pendentes === null) {
        // Primeira leitura (painel acabou de abrir): só registra, não avisa o que já estava lá.
        pendentes = itens.map(a => ({ ...a, avisoNovo: true, aviso5: a.seg >= CINCO }));
        ultimaLeitura = agora;
        return;
      }
      pendentes = reconciliar(itens, pendentes, (agora - ultimaLeitura) / 1000);
      ultimaLeitura = agora;
      const vigia = renovarVigia();
      const st = statusAtual();
      for (const a of pendentes) {
        // Atendimento novo da equipe (apareceu com menos de 5 min).
        if (a.novo && a.seg < CINCO && !a.avisoNovo) {
          a.avisoNovo = true;
          if (vigia && st.pode) { notificar("🔔 Chegou atendimento!", "Tem um cliente esperando no painel.", `mxf-novo-${agora}`); ultimosAvisos.unshift(`${new Date().toLocaleTimeString("pt-BR")} novo`); }
        }
        // Completou 5 min (ou chegou de outra equipe já com 5 min).
        if (a.seg >= CINCO && !a.aviso5) {
          a.aviso5 = true; a.avisoNovo = true;
          if (vigia && st.pode) { notificar("⏳ Cliente esperando há 5 min", "O atendimento ainda está em aberto no painel. Pode puxar?", `mxf-5-${agora}`); ultimosAvisos.unshift(`${new Date().toLocaleTimeString("pt-BR")} 5 min`); }
        }
      }
      ultimosAvisos = ultimosAvisos.slice(0, 5);
    }

    GM_registerMenuCommand("Aviso de fila: diagnóstico", () => {
      const st = statusAtual();
      const disp = lerDisponiveis();
      const coluna = disp === null ? "não encontrada" : (disp.map(d => `${d.nome} (${d.cor})`).join(", ") || "vazia");
      alert(`Esta aba do painel avisa: ${souVigia ? "sim" : "não"}\nUsuário: ${GM_getValue("mxr_usuario", "") || "não identificado (abra o Max-Atendimento)"}\nSituação: ${st.texto}\nRecebe aviso de fila: ${st.pode ? "sim" : "não"}\nColuna de disponíveis: ${coluna}\nAtendimentos pendentes: ${pendentes === null ? "fila ainda não lida" : pendentes.length}\n\nÚltimos avisos:\n${ultimosAvisos.join("\n") || "nenhum"}`);
    });
    GM_registerMenuCommand("Aviso de fila: testar notificação", () => notificar("🔔 Chegou atendimento! (teste)", "Tem um cliente esperando no painel.", "mxf-teste"));

    renovarVigia();
    setInterval(verificar, 2000);
    verificar();
  }

  if (location.hostname === "painel.maxdata.com.br") {
    iniciarAvisoFila();
  } else {
    if (/^\/Atendimentos\/Atendimento\//i.test(location.pathname)) iniciarDesmarque();
    iniciarAvisoRelato();
  }
})();
