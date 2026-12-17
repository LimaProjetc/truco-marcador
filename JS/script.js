// ============================================================
      // REGRAS E CONFIGURACOES DE MODALIDADE
      // ============================================================
      const VALORES_TRUCO = {
        paulista: [1, 3, 6, 9, 12],
        mineiro: [2, 4, 6, 9, 12],
      };

      const NOMES_TRUCO = {
        1: 'Normal',
        2: 'Normal (2 pts)',
        3: 'Truco',
        4: 'Truco (4 pts)',
        6: 'Seis',
        9: 'Nove',
        12: 'Doze',
      };

      const ORDEM_CARTAS_TRUCO = ['4', '5', '6', '7', 'Q', 'J', 'K', 'A', '2', '3'];

      const NOMES_CARTAS_COMPLETO = {
        4: 'Quatro (4)',
        5: 'Cinco (5)',
        6: 'Seis (6)',
        7: 'Sete (7)',
        Q: 'Dama (Q)',
        J: 'Valete (J)',
        K: 'Rei (K)',
        A: 'Ás (A)',
        2: 'Dois (2)',
        3: 'Três (3)',
      };

      // ============================================================
      // ESTADO DO JOGO
      // ============================================================
      let estado = {
        // Configurações
        nomeNos: 'NÓS',
        nomeEles: 'ELES',
        modalidade: 'paulista',
        comFlor: false,
        somAtivo: true,
        manterTelaLigada: true,
        timerLimite: 0,   // segundos; 0 = desligado
        tema: 'escuro',   // 'escuro' | 'claro'

        // Placar da partida
        pontosNos: 0,
        pontosEles: 0,
        partidasGanhasNos: 0,
        partidasGanhasEles: 0,
        rodada: 1,

        // Rodada atual
        maos: [], // array com vencedores de cada vaza: ['nos', 'eles', 'empate']
        valorAtual: 1, // valor em disputa na rodada atual
        trucoEstado: null, // null | { pedidoPor: 'nos'|'eles', valorProposto: number, valorAnterior: number }
        rodadaEncerrada: false,

        // Historico de rodadas
        historico: [],
        eventosRodada: [],

        // Distribuidor de cartas (mesa)
        dist: {
          numJogadores: 4,
          sentido: 'horario', // 'horario' | 'antihorario'
          jogadorAtual: 1, // 1-indexed, posição 1 fica embaixo
        },

        // Consulta do Vira
        cartaVira: '7',
      };

      // Histórico de partidas (séries)
      let historicoPartidas = [];

      // Temporizador
      let timerSegundos = 0;
      let timerLimite  = 0; // 0 = desligado
      // Opções do temporizador (segundos): 0 = desligado, de 15 em 15 min até 2h
      const TIMER_VALORES = [0, 900, 1800, 2700, 3600, 4500, 5400, 6300, 7200];
      const timerBtnId = v => 'toggle-timer-' + (v === 0 ? 'off' : v);
      let timerRodando = false;
      let timerInterval = null;

      // Pilha de desfazimentos (Undo stack)
      let historicoUndo = [];
      const MAX_UNDO_DEPTH = 30;

      // ============================================================
      // UTILITARIOS DOM E INTERFACE
      // ============================================================
      function $(id) {
        return document.getElementById(id);
      }

      function toast(msg, dur = 2000) {
        const t = $('toast-msg');
        if (!t) return;
        t.textContent = msg;
        t.classList.add('visivel');
        clearTimeout(t._timer);
        t._timer = setTimeout(() => t.classList.remove('visivel'), dur);
      }

      function vibrar(pattern = [30]) {
        try {
          if (navigator.vibrate) navigator.vibrate(pattern);
        } catch (e) {}
      }

      function abrirModal(id) {
        const el = $(id);
        if (el) el.classList.remove('hidden');
      }

      function fecharModal(id) {
        const el = $(id);
        if (el) el.classList.add('hidden');
      }

      function confirmar(titulo, msg, callback) {
        $('confirmar-titulo').textContent = titulo;
        $('confirmar-msg').textContent = msg;
        const btnSim = $('confirmar-sim');
        btnSim.onclick = () => {
          fecharModal('overlay-confirmar');
          callback();
        };
        abrirModal('overlay-confirmar');
      }

      // ============================================================
      // PERSISTENCIA E UNDO (DESFAZER)
      // ============================================================
      function salvarSnapshot() {
        try {
          const clone = JSON.parse(JSON.stringify(estado));
          historicoUndo.push(clone);
          if (historicoUndo.length > MAX_UNDO_DEPTH) historicoUndo.shift();
        } catch (e) {}
      }

      function desfazer() {
        if (historicoUndo.length === 0) {
          toast('Nada para desfazer!');
          return;
        }

        // Se qualquer modal de resultado ou vitória estiver aberto, fecha
        fecharModal('overlay-resultado');
        fecharModal('overlay-vitoria');

        const snapshot = historicoUndo.pop();
        estado = snapshot;
        salvarLocal();
        vibrar([40]);
        tocarSom('desfazer');
        render();
        renderDistribuidor();
        toast('Última ação desfeita!');
      }

      // ============================================================
      // DATA SYNC — Camada de persistência abstraída
      // Fonte atual: localStorage
      // Preparado para: exportar JSON local + Google Sign-In (futuro)
      // ============================================================
      const DataSync = {
        // Chaves
        KEY_ESTADO:  'truco_v2_estado',
        KEY_SERIES:  'truco_v2_series',
        KEY_USUARIO: 'truco_v2_usuario',

        // Provedor ativo: 'local' | 'google' (futuro)
        provedor: 'local',

        // Usuário logado (futuro Google Sign-In)
        usuario: null,

        // ---- SALVAR ESTADO ----
        salvarEstado(dados) {
          try { localStorage.setItem(this.KEY_ESTADO, JSON.stringify(dados)); } catch(e) {}
          if (this.provedor === 'google' && this.usuario) {
            // FUTURO: await FirebaseDB.set(`usuarios/${this.usuario.uid}/estado`, dados);
          }
        },

        // ---- CARREGAR ESTADO ----
        carregarEstado() {
          try {
            const raw = localStorage.getItem(this.KEY_ESTADO);
            return raw ? JSON.parse(raw) : null;
          } catch(e) { return null; }
        },

        // ---- SALVAR SÉRIES ----
        salvarSeries(partidas) {
          try { localStorage.setItem(this.KEY_SERIES, JSON.stringify(partidas)); } catch(e) {}
          if (this.provedor === 'google' && this.usuario) {
            // FUTURO: await FirebaseDB.set(`usuarios/${this.usuario.uid}/series`, partidas);
          }
        },

        // ---- CARREGAR SÉRIES ----
        carregarSeries() {
          try {
            const raw = localStorage.getItem(this.KEY_SERIES);
            return raw ? JSON.parse(raw) : [];
          } catch(e) { return []; }
        },

        // ---- EXPORTAR JSON (salvar arquivo local no dispositivo) ----
        exportarJSON() {
          const payload = {
            versao: '2.0',
            exportadoEm: new Date().toISOString(),
            estado,
            series: historicoPartidas,
          };
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
          const url  = URL.createObjectURL(blob);
          const a    = document.createElement('a');
          const data = new Date().toLocaleDateString('pt-BR').replace(/\//g,'-');
          a.href     = url;
          a.download = `truco-partidas-${data}.json`;
          a.click();
          URL.revokeObjectURL(url);
          toast('📁 Arquivo salvo!', 2500);
        },

        // ---- IMPORTAR JSON ----
        importarJSON(file) {
          const reader = new FileReader();
          reader.onload = (e) => {
            try {
              const dados = JSON.parse(e.target.result);
              if (dados.estado) {
                estado = { ...estado, ...dados.estado };
                if (!Array.isArray(estado.maos)) estado.maos = [];
                if (!Array.isArray(estado.historico)) estado.historico = [];
                if (!Array.isArray(estado.eventosRodada)) estado.eventosRodada = [];
                if (!estado.dist) estado.dist = { numJogadores:4, sentido:'horario', jogadorAtual:1 };
              }
              if (dados.series) historicoPartidas = dados.series;
              this.salvarEstado(estado);
              this.salvarSeries(historicoPartidas);
              renderDistribuidor();
              render();
              toast('✅ Dados importados com sucesso!', 2500);
            } catch(err) {
              toast('❌ Arquivo inválido.', 2500);
            }
          };
          reader.readAsText(file);
        },

        // ---- STUB GOOGLE SIGN-IN (preparado para futura integração) ----
        // Para ativar: incluir SDK do Google Identity Services e Firebase,
        // descomentar as chamadas acima e implementar os métodos abaixo.
        async loginGoogle() {
          /*
          // 1. Autenticar com Google Identity Services
          const idToken = await GoogleSignIn.signIn();
          // 2. Autenticar no Firebase com o token
          const cred = firebase.auth.GoogleAuthProvider.credential(idToken);
          const result = await firebase.auth().signInWithCredential(cred);
          this.usuario = result.user;
          this.provedor = 'google';
          // 3. Carregar dados do Firestore
          const snap = await FirebaseDB.get(`usuarios/${this.usuario.uid}/estado`);
          if (snap.exists()) {
            const remoto = snap.data();
            estado = { ...estado, ...remoto };
          }
          salvarLocal();
          render();
          toast(`Olá, ${this.usuario.displayName}!`);
          */
          toast('Login Google: disponível em breve.', 3000);
        },

        async logoutGoogle() {
          /*
          await firebase.auth().signOut();
          this.usuario = null;
          this.provedor = 'local';
          */
          toast('Logout: disponível em breve.', 2000);
        },

        getUsuarioInfo() {
          return this.usuario ? {
            nome:  this.usuario.displayName,
            email: this.usuario.email,
            foto:  this.usuario.photoURL,
          } : null;
        },
      };

      // Aliases para compatibilidade com o código existente
      function salvarLocal()        { DataSync.salvarEstado(estado); }
      function carregarLocal() {
        const salvo = DataSync.carregarEstado();
        if (salvo) {
          estado = { ...estado, ...salvo };
          if (!Array.isArray(estado.maos))     estado.maos = [];
          if (!Array.isArray(estado.historico)) estado.historico = [];
          if (!Array.isArray(estado.eventosRodada)) estado.eventosRodada = [];
          if (!estado.dist) estado.dist = { numJogadores:4, sentido:'horario', jogadorAtual:1 };
        }
      }

      function registrarEventoRodada(descricao) {
        if (!Array.isArray(estado.eventosRodada)) estado.eventosRodada = [];
        estado.eventosRodada.push(descricao);
      }

      function dadosDetalheRodada(rodadaFinalizada = false) {
        const eventos = estado.eventosRodada.slice();
        if (rodadaFinalizada && !eventos.some(evento => evento.includes(' pediu '))) {
          eventos.push('Nenhum truco foi pedido nesta rodada.');
        }
        return {
          maos: estado.maos.slice(),
          eventos,
          modalidade: estado.modalidade,
          nomeNos: estado.nomeNos,
          nomeEles: estado.nomeEles,
          jogadores: estado.dist.numJogadores,
          distribuidor: estado.dist.jogadorAtual,
          sentido: estado.dist.sentido,
        };
      }

      function escaparHTML(valor) {
        return String(valor == null ? '' : valor).replace(/[&<>"']/g, caractere => ({
          '&': '&amp;',
          '<': '&lt;',
          '>': '&gt;',
          '"': '&quot;',
          "'": '&#39;',
        })[caractere]);
      }

      // ============================================================
      // MARCADOR DE TENTOS / RISCOS VISUAIS
      // Feixe de 5 riscos (4 verticais + 1 diagonal atravessando)
      // ============================================================
      function renderRiscos(pontos, containerId) {
        const el = $(containerId);
        if (!el) return;
        el.innerHTML = '';

        const grupos = Math.floor(pontos / 5);
        const resto = pontos % 5;

        for (let g = 0; g < grupos; g++) {
          const feixe = document.createElement('div');
          feixe.className = 'feixe-5';
          for (let i = 0; i < 4; i++) {
            const r = document.createElement('div');
            r.className = 'risco';
            feixe.appendChild(r);
          }
          const d = document.createElement('div');
          d.className = 'risco-diagonal';
          feixe.appendChild(d);
          el.appendChild(feixe);
        }

        for (let i = 0; i < resto; i++) {
          const r = document.createElement('div');
          r.className = 'risco';
          r.style.margin = '0 2px';
          el.appendChild(r);
        }
      }

      // ============================================================
      // RENDERIZACAO PRINCIPAL
      // ============================================================
      function render() {
        const {
          pontosNos,
          pontosEles,
          nomeNos,
          nomeEles,
          partidasGanhasNos,
          partidasGanhasEles,
          maos,
          valorAtual,
          trucoEstado,
          rodada,
          modalidade,
          comFlor,
        } = estado;

        // Nomes
        $('nome-nos-display').textContent = nomeNos;
        $('nome-eles-display').textContent = nomeEles;
        $('label-btn-nos').textContent = nomeNos;
        $('label-btn-eles').textContent = nomeEles;
        $('btn-ponto-direto-nos').textContent = `+1 pra ${nomeNos}`;
        $('btn-ponto-direto-eles').textContent = `+1 pra ${nomeEles}`;

        // Header
        $('header-modalidade').textContent = modalidade.toUpperCase();
        $('header-partidas-badge').textContent = `${partidasGanhasNos} × ${partidasGanhasEles}`;
        $('partidas-nos-display').textContent = `${partidasGanhasNos} V`;
        $('partidas-eles-display').textContent = `${partidasGanhasEles} V`;

        // Pontuação numérica
        $('pontos-nos').textContent = pontosNos;
        $('pontos-eles').textContent = pontosEles;

        // Riscos / Tentos
        renderRiscos(pontosNos, 'riscos-nos');
        renderRiscos(pontosEles, 'riscos-eles');

        // Liderança e Destaque de Mão de 11
        const cardNos = $('card-nos');
        const cardEles = $('card-eles');
        cardNos.className =
          'time-card time-nos' +
          (pontosNos > pontosEles ? ' liderando' : '') +
          (pontosNos === 11 ? ' mao11' : '');
        cardEles.className =
          'time-card time-eles' +
          (pontosEles > pontosNos ? ' liderando' : '') +
          (pontosEles === 11 ? ' mao11' : '');

        // Indicador de Rodada
        $('badge-rodada').textContent = 'Rod. ' + rodada;

        // Dots das 3 Mãos (Vazas)
        for (let i = 0; i < 3; i++) {
          const dot = $('dot-' + i);
          if (dot) {
            dot.className = 'mao-dot' + (maos[i] ? ' ' + maos[i] : '');
          }
        }

        const ganhasNos = maos.filter((m) => m === 'nos').length;
        const ganhasEles = maos.filter((m) => m === 'eles').length;
        if (maos.length === 0) {
          $('label-mao').textContent = 'Mão em andamento (1ª vaza)';
        } else if (maos.length === 1) {
          $('label-mao').textContent =
            `1ª vaza: ${maos[0] === 'empate' ? 'Empate' : maos[0] === 'nos' ? nomeNos : nomeEles}`;
        } else {
          $('label-mao').textContent = `${nomeNos}: ${ganhasNos} | ${nomeEles}: ${ganhasEles}`;
        }

        // Valor da Rodada Atual
        $('valor-num').textContent = valorAtual;
        $('valor-nome').textContent = NOMES_TRUCO[valorAtual] || valorAtual + ' pontos';

        // Flor (somente em Truco Mineiro)
        $('area-flor-mineiro').style.display =
          modalidade === 'mineiro' && comFlor ? 'block' : 'none';

        // Verificação de Mão de 11 e Mão de Ferro
        const isMaoDeFerro = pontosNos === 11 && pontosEles === 11;
        const isMao11Nos = pontosNos === 11 && pontosEles < 11;
        const isMao11Eles = pontosEles === 11 && pontosNos < 11;
        const isMao11Ativa = isMaoDeFerro || isMao11Nos || isMao11Eles;

        renderAreaMao11(isMaoDeFerro, isMao11Nos, isMao11Eles);

        // Truco e Botões de Truco
        renderControlesTruco(isMao11Ativa);

        // Histórico resumido inline
        renderHistoricoInline();

        // Salva no LocalStorage
        salvarLocal();
      }

      function renderAreaMao11(isMaoDeFerro, isMao11Nos, isMao11Eles) {
        const al11 = $('alerta-mao11');
        const btsArea = $('mao11-botoes-area');
        const { nomeNos, nomeEles, maos } = estado;

        if (isMaoDeFerro) {
          // 11×11: Mão de Ferro — jogo no escuro, vale 1 pt, sem truco, sem correr
          al11.style.display = 'block';
          al11.className = 'mao11-alerta mao-ferro';
          $('mao11-titulo-txt').textContent = '⚡ MÃO DE FERRO (11 × 11)';
          $('mao11-desc').textContent =
            'Jogo no escuro! Ninguém olha as próprias cartas antes de jogar. ' +
            'Truco e correr são proibidos. Quem vencer esta mão ganha a partida!';
          btsArea.innerHTML = '';

        } else if (isMao11Nos) {
          // Time Nós com 11: pode ver as cartas do parceiro e decidir
          al11.style.display = 'block';
          al11.className = 'mao11-alerta';
          $('mao11-titulo-txt').textContent = `⚠️ MÃO DE 11 — ${nomeNos}`;
          $('mao11-desc').textContent =
            `Os parceiros de ${nomeNos} podem trocar as cartas entre si e decidir: ` +
            `jogar (vale 1 ponto) ou correr (dá 1 ponto para ${nomeEles}). ` +
            `Truco é proibido para os dois lados.`;
          if (maos.length === 0) {
            btsArea.innerHTML = `
              <button class="btn-truco btn-recusar" data-action="correrMao11" data-args='["nos"]'
                style="font-size:0.75rem;padding:0.5rem 0.8rem;margin-top:0.4rem">
                ${nomeNos} CORRE → +1 p/ ${nomeEles}
              </button>`;
          } else {
            btsArea.innerHTML = '';
          }

        } else if (isMao11Eles) {
          // Time Eles com 11: pode ver as cartas do parceiro e decidir
          al11.style.display = 'block';
          al11.className = 'mao11-alerta';
          $('mao11-titulo-txt').textContent = `⚠️ MÃO DE 11 — ${nomeEles}`;
          $('mao11-desc').textContent =
            `Os parceiros de ${nomeEles} podem trocar as cartas entre si e decidir: ` +
            `jogar (vale 1 ponto) ou correr (dá 1 ponto para ${nomeNos}). ` +
            `Truco é proibido para os dois lados.`;
          if (maos.length === 0) {
            btsArea.innerHTML = `
              <button class="btn-truco btn-recusar" data-action="correrMao11" data-args='["eles"]'
                style="font-size:0.75rem;padding:0.5rem 0.8rem;margin-top:0.4rem">
                ${nomeEles} CORRE → +1 p/ ${nomeNos}
              </button>`;
          } else {
            btsArea.innerHTML = '';
          }

        } else {
          al11.style.display = 'none';
          btsArea.innerHTML = '';
        }
      }

      function renderControlesTruco(isMao11Ativa) {
        const { trucoEstado, valorAtual, modalidade, nomeNos, nomeEles, rodadaEncerrada } = estado;
        const valores = VALORES_TRUCO[modalidade];

        const etBox = $('estado-truco');
        const btnPedir = $('btn-pedir');
        const btnPedirEles = $('btn-pedir-eles');
        const btnsResp = $('btns-resposta');
        const btnAumentar = $('btn-aumentar');
        const btnsTrucoArea = $('btns-truco-area');

        if (isMao11Ativa) {
          // REGRA OFICIAL:
          // Mão de 11 simples (um time com 11) → truco PROIBIDO para os DOIS lados.
          //   O time com 11 decide: jogar (vale 1 ponto) ou correr (dá 1 ponto ao adversário).
          //   Se decidir jogar, a rodada acontece normalmente SEM possibilidade de truco.
          // Mão de Ferro (11×11) → jogo no escuro, truco proibido, vale 1 ponto.
          btnsTrucoArea.style.display = 'grid';
          btnsResp.style.display = 'none';
          etBox.style.display = 'none';
          btnPedir.disabled = true;
          btnPedirEles.disabled = true;
          btnPedir.textContent = 'TRUCO PROIBIDO';
          btnPedirEles.textContent = 'TRUCO PROIBIDO';
          return;
        }

        if (trucoEstado) {
          // Truco chamado aguardando resposta
          btnsTrucoArea.style.display = 'none';
          btnsResp.style.display = 'block';
          etBox.style.display = 'block';

          const proposto = trucoEstado.valorProposto;
          const quemPediu = trucoEstado.pedidoPor === 'nos' ? nomeNos : nomeEles;
          const quemResponde = trucoEstado.pedidoPor === 'nos' ? nomeEles : nomeNos;

          $('truco-titulo-txt').textContent =
            `${NOMES_TRUCO[proposto] || proposto}! (${proposto} PTS)`;
          $('truco-sub-txt').textContent =
            `Pedido por ${quemPediu}. Vez de ${quemResponde} responder:`;

          $('btn-aceitar-truco').textContent = `ACEITAR (${proposto} pts) ✓`;
          $('btn-correr-truco').textContent =
            `CORRER (+${trucoEstado.valorAnterior} p/ ${quemPediu}) ✗`;

          // Próximo aumento
          const idxProp = valores.indexOf(proposto);
          const proxValor = idxProp < valores.length - 1 ? valores[idxProp + 1] : null;

          if (proxValor && proxValor <= 12) {
            btnAumentar.style.display = 'block';
            btnAumentar.textContent = `AUMENTAR P/ ${NOMES_TRUCO[proxValor].toUpperCase()}! (${proxValor} pts)`;
          } else {
            btnAumentar.style.display = 'none';
          }
        } else {
          // Normal: botões de pedir truco disponíveis
          btnsTrucoArea.style.display = 'grid';
          btnsResp.style.display = 'none';
          etBox.style.display = 'none';

          const idxAtual = valores.indexOf(valorAtual);
          const proxValor = idxAtual < valores.length - 1 ? valores[idxAtual + 1] : null;

          if (proxValor) {
            const nomeProx = idxAtual === 0 ? 'TRUCO!' : NOMES_TRUCO[proxValor] + '!';
            btnPedir.textContent = `${nomeProx} (${nomeNos})`;
            btnPedirEles.textContent = `${nomeProx} (${nomeEles})`;
            btnPedir.disabled = rodadaEncerrada;
            btnPedirEles.disabled = rodadaEncerrada;
          } else {
            btnPedir.textContent = 'VALOR MÁXIMO (12)';
            btnPedirEles.textContent = 'VALOR MÁXIMO (12)';
            btnPedir.disabled = true;
            btnPedirEles.disabled = true;
          }
        }
      }

      // ============================================================
      // ACOES DE MAO (VAZAS)
      // ============================================================
      function ganharMao(quem) {
        if (estado.trucoEstado) {
          toast('Responda ao Truco antes de marcar a vaza!');
          vibrar([60]);
          return;
        }
        if (estado.maos.length >= 3) {
          toast('Esta rodada já atingiu as 3 vazas!');
          return;
        }

        salvarSnapshot();
        vibrar([25]);
        tocarSom('mao');
        estado.maos.push(quem);
        const nomeResultadoMao = quem === 'empate' ? 'Empate' : quem === 'nos' ? estado.nomeNos : estado.nomeEles;
        registrarEventoRodada(`${estado.maos.length}ª vaza: ${nomeResultadoMao}`);

        const { maos } = estado;
        const ganhasNos = maos.filter((m) => m === 'nos').length;
        const ganhasEles = maos.filter((m) => m === 'eles').length;

        let vencedor = null;

        // Regras Oficiais de Desempate do Truco Paulista:
        // 1. Ganha quem fizer 2 vazas
        if (ganhasNos >= 2) {
          vencedor = 'nos';
        } else if (ganhasEles >= 2) {
          vencedor = 'eles';
        } else if (maos.length === 2) {
          // 2. Se a 1ª vaza foi ganha por alguém e a 2ª empatou, quem ganhou a 1ª vence imediatamente!
          if (maos[1] === 'empate' && maos[0] !== 'empate') {
            vencedor = maos[0];
          }
          // 3. Se a 1ª vaza empatou e a 2ª tem vencedor, esse vencedor leva imediatamente!
          else if (maos[0] === 'empate' && maos[1] !== 'empate') {
            vencedor = maos[1];
          }
          // Se ambas empataram, joga a 3ª vaza
        } else if (maos.length === 3) {
          // 4. Decisão na 3ª vaza:
          if (maos[0] === 'empate' && maos[1] === 'empate') {
            // 1ª e 2ª empataram: quem fez a 3ª leva! Se a 3ª também empatou, empate absoluto (0 pts)
            vencedor = maos[2];
          } else if (maos[2] === 'empate') {
            // 1ª foi de um, 2ª do outro, e 3ª empatou: QUEM GANHOU A 1ª VENCE A QUEDA!
            vencedor = maos[0];
          } else {
            // Se a 3ª teve vencedor:
            vencedor = maos[2];
          }
        }

        if (vencedor) {
          encerrarRodada(vencedor);
        } else {
          render();
        }
      }

      function encerrarRodada(vencedor) {
        const { valorAtual, rodada, nomeNos, nomeEles } = estado;
        let pontosGanhos = valorAtual;
        let descricao = '';

        if (vencedor === 'empate') {
          pontosGanhos = 0;
          descricao = 'Empate total (três cangas) — Sem pontos';
        } else {
          const nomeVencedor = vencedor === 'nos' ? nomeNos : nomeEles;
          const nomeDisputa = NOMES_TRUCO[valorAtual] || valorAtual + ' pts';
          descricao = `${nomeVencedor} venceu (${nomeDisputa})`;
        }

        if (vencedor === 'nos') estado.pontosNos += pontosGanhos;
        else if (vencedor === 'eles') estado.pontosEles += pontosGanhos;

        // Animacao Pop nos pontos
        const elPop =
          vencedor === 'nos' ? $('pontos-nos') : vencedor === 'eles' ? $('pontos-eles') : null;
        if (elPop) {
          elPop.classList.remove('pop');
          void elPop.offsetWidth;
          elPop.classList.add('pop');
        }

        // Registra no Historico
        estado.historico.push({
          rodada,
          tipo: 'rodada',
          descricao,
          pontosNos: estado.pontosNos,
          pontosEles: estado.pontosEles,
          ganhou: vencedor,
          pontos: pontosGanhos,
          ...dadosDetalheRodada(true),
        });

        estado.rodadaEncerrada = true;
        vibrar([30, 40, 70]);
        tocarSom('ponto');

        render();

        // Verifica vitoria da partida (12 pontos)
        if (estado.pontosNos >= 12 || estado.pontosEles >= 12) {
          const timeCampeao = estado.pontosNos >= 12 ? 'nos' : 'eles';
          if (timeCampeao === 'nos') estado.partidasGanhasNos++;
          else estado.partidasGanhasEles++;
          salvarLocal();
          setTimeout(() => {
            tocarSom('vitoria');
            mostrarVitoria(timeCampeao);
          }, 400);
          return;
        }

        // Exibe modal explicativo do resultado antes da próxima rodada
        mostrarResultadoRodada(vencedor, pontosGanhos, descricao);
      }

      function mostrarResultadoRodada(vencedor, pontos, descricao) {
        const { nomeNos, nomeEles, pontosNos, pontosEles, valorAtual } = estado;

        if (vencedor === 'nos') {
          $('res-icone').textContent = '🏆';
          $('res-titulo').textContent = `${nomeNos} venceu a rodada!`;
          $('res-titulo').style.color = 'var(--dourado-claro)';
        } else if (vencedor === 'eles') {
          $('res-icone').textContent = '🔥';
          $('res-titulo').textContent = `${nomeEles} venceu a rodada!`;
          $('res-titulo').style.color = '#ff8a80';
        } else {
          $('res-icone').textContent = '⚖';
          $('res-titulo').textContent = 'Empate absoluto!';
          $('res-titulo').style.color = 'var(--creme)';
        }

        if (pontos > 0) {
          $('res-pontos-grande').textContent = '+' + pontos;
          $('res-label-pts').textContent = 'PONTOS ADICIONADOS';
          const cor =
            pontos >= 9
              ? '#ff8a80'
              : pontos >= 6
                ? '#ffb347'
                : pontos >= 3
                  ? 'var(--dourado-claro)'
                  : 'var(--creme)';
          $('res-pontos-grande').style.color = cor;
          $('res-pontos-grande').style.textShadow = '0 2px 18px ' + cor + '77';
        } else {
          $('res-pontos-grande').textContent = '0';
          $('res-label-pts').textContent = 'NENHUM PONTO';
          $('res-pontos-grande').style.color = 'rgba(255,255,255,0.4)';
          $('res-pontos-grande').style.textShadow = 'none';
        }

        const nomeValor = NOMES_TRUCO[valorAtual] || '';
        $('res-contexto').textContent =
          valorAtual > 1 ? `Disputa de ${nomeValor} (${valorAtual} pts)` : 'Rodada simples (1 pt)';
        $('res-motivo').textContent = descricao;

        $('res-nome-nos-label').textContent = nomeNos;
        $('res-nome-eles-label').textContent = nomeEles;
        $('res-placar-nos').textContent = pontosNos;
        $('res-placar-eles').textContent = pontosEles;

        $('res-placar-nos').style.color =
          vencedor === 'nos' ? 'var(--dourado-claro)' : 'var(--creme)';
        $('res-placar-eles').style.color = vencedor === 'eles' ? '#ff8a80' : 'var(--creme)';

        abrirModal('overlay-resultado');
      }

      function confirmarResultado() {
        fecharModal('overlay-resultado');
        avancarDistribuidor();
        estado.rodada++;
        estado.maos = [];
        estado.eventosRodada = [];
        estado.valorAtual = estado.modalidade === 'mineiro' ? 2 : 1;
        estado.trucoEstado = null;
        estado.rodadaEncerrada = false;
        timerNovaRodada();
        renderDistribuidor();
        render();
      }

      // ============================================================
      // LOGICA DE TRUCO (PEDIR, ACEITAR, CORRER, AUMENTAR)
      // ============================================================
      function pedirTruco(quem) {
        const valores = VALORES_TRUCO[estado.modalidade];
        const idxAtual = valores.indexOf(estado.valorAtual);
        const proxValor = idxAtual < valores.length - 1 ? valores[idxAtual + 1] : null;

        if (!proxValor) {
          toast('Valor máximo já atingido (12)!');
          return;
        }

        salvarSnapshot();
        const nomeQuem = quem === 'nos' ? estado.nomeNos : estado.nomeEles;
        registrarEventoRodada(`${nomeQuem} pediu ${NOMES_TRUCO[proxValor] || proxValor} (${proxValor} pontos)`);
        estado.trucoEstado = {
          pedidoPor: quem,
          valorProposto: proxValor,
          valorAnterior: estado.valorAtual,
        };

        vibrar([50, 30, 50]);
        tocarSom('truco');
        toast(`${nomeQuem} pediu ${NOMES_TRUCO[proxValor].toUpperCase()}!`, 2200);
        render();
      }

      function responderTruco(resposta) {
        const { trucoEstado, nomeNos, nomeEles } = estado;
        if (!trucoEstado) return;

        salvarSnapshot();

        if (resposta === 'aceitar') {
          const nomeQuemAceitou = trucoEstado.pedidoPor === 'nos' ? nomeEles : nomeNos;
          registrarEventoRodada(`${nomeQuemAceitou} aceitou; a rodada passou a valer ${trucoEstado.valorProposto} pontos`);
          estado.valorAtual = trucoEstado.valorProposto;
          estado.trucoEstado = null;
          vibrar([30]);
          tocarSom('aceitar');
          toast(`Aceito! Agora vale ${estado.valorAtual} pontos!`, 2000);
          render();
        } else if (resposta === 'correr') {
          const vencedor = trucoEstado.pedidoPor;
          const ptsCorrida = trucoEstado.valorAnterior;
          const nomeVencedor = vencedor === 'nos' ? nomeNos : nomeEles;
          const nomeCorredor = vencedor === 'nos' ? nomeEles : nomeNos;
          registrarEventoRodada(`${nomeCorredor} correu; ${nomeVencedor} ganhou ${ptsCorrida} ponto(s)`);
          estado.trucoEstado = null;
          vibrar([60]);
          tocarSom('correr');
          toast(`${nomeCorredor} correu! ${nomeVencedor} ganha ${ptsCorrida} ponto(s)!`, 2500);

          encerrarRodadaDireta(
            vencedor,
            ptsCorrida,
            `${nomeCorredor} correu do ${NOMES_TRUCO[ptsCorrida] || 'Truco'}`
          );
        }
      }

      function aumentarTruco() {
        const { trucoEstado } = estado;
        if (!trucoEstado) return;

        const valores = VALORES_TRUCO[estado.modalidade];
        const idxProposto = valores.indexOf(trucoEstado.valorProposto);
        const proxValor = idxProposto < valores.length - 1 ? valores[idxProposto + 1] : null;

        if (!proxValor) {
          toast('Valor máximo já atingido (12)!');
          return;
        }

        salvarSnapshot();

        // Ao aumentar, o valor proposto anterior passa a ser a base aceita caso o adversário corra
        const baseAceita = trucoEstado.valorProposto;
        const quemContra = trucoEstado.pedidoPor === 'nos' ? 'eles' : 'nos';
        const nomeQuemAumentou = quemContra === 'nos' ? estado.nomeNos : estado.nomeEles;
        registrarEventoRodada(`${nomeQuemAumentou} aumentou para ${NOMES_TRUCO[proxValor] || proxValor} (${proxValor} pontos)`);

        estado.trucoEstado = {
          pedidoPor: quemContra,
          valorProposto: proxValor,
          valorAnterior: baseAceita,
        };

        vibrar([40, 20, 60]);
        tocarSom('truco');
        toast(`${NOMES_TRUCO[proxValor].toUpperCase()}! (${proxValor} pts)`, 2200);
        render();
      }

      function encerrarRodadaDireta(vencedor, pontos, motivo) {
        if (vencedor === 'nos') estado.pontosNos += pontos;
        else estado.pontosEles += pontos;

        const nomeVencedor = vencedor === 'nos' ? estado.nomeNos : estado.nomeEles;

        estado.historico.push({
          rodada: estado.rodada,
          tipo: 'rodada',
          descricao: `${motivo} — ${nomeVencedor} +${pontos}`,
          pontosNos: estado.pontosNos,
          pontosEles: estado.pontosEles,
          ganhou: vencedor,
          pontos,
          ...dadosDetalheRodada(true),
        });

        const elPop = vencedor === 'nos' ? $('pontos-nos') : $('pontos-eles');
        if (elPop) {
          elPop.classList.remove('pop');
          void elPop.offsetWidth;
          elPop.classList.add('pop');
        }

        estado.rodadaEncerrada = true;
        render();

        if (estado.pontosNos >= 12 || estado.pontosEles >= 12) {
          const timeCampeao = estado.pontosNos >= 12 ? 'nos' : 'eles';
          if (timeCampeao === 'nos') estado.partidasGanhasNos++;
          else estado.partidasGanhasEles++;
          salvarLocal();
          setTimeout(() => {
            tocarSom('vitoria');
            mostrarVitoria(timeCampeao);
          }, 400);
          return;
        }

        mostrarResultadoRodada(vencedor, pontos, motivo);
      }

      // ============================================================
      // CORRER DA MÃO DE 11
      // ============================================================
      function correrMao11(quemCorreu) {
        const vencedor = quemCorreu === 'nos' ? 'eles' : 'nos';
        const nomeCorredor = quemCorreu === 'nos' ? estado.nomeNos : estado.nomeEles;
        const nomeVencedor = vencedor === 'nos' ? estado.nomeNos : estado.nomeEles;

        salvarSnapshot();
        registrarEventoRodada(`${nomeCorredor} correu da Mão de 11; ${nomeVencedor} ganhou 1 ponto`);
        vibrar([60]);
        tocarSom('correr');
        toast(`${nomeCorredor} correu da Mão de 11. +1 ponto para ${nomeVencedor}!`, 2500);

        encerrarRodadaDireta(vencedor, 1, `${nomeCorredor} correu da Mão de 11`);
      }

      // ============================================================
      // PONTOS DIRETOS E AJUSTES RAPIDOS (+1 / -1)
      // ============================================================
      function ajustarPonto(quem, delta) {
        salvarSnapshot();
        vibrar([20]);

        if (quem === 'nos') {
          estado.pontosNos = Math.max(0, estado.pontosNos + delta);
        } else {
          estado.pontosEles = Math.max(0, estado.pontosEles + delta);
        }
        const nome = quem === 'nos' ? estado.nomeNos : estado.nomeEles;
        const acao = delta > 0 ? `ganhou ${delta} ponto(s) por ajuste manual` : `teve ${Math.abs(delta)} ponto(s) removido(s) por ajuste manual`;
        registrarEventoRodada(`${nome} ${acao}`);

        const elPop = quem === 'nos' ? $('pontos-nos') : $('pontos-eles');
        if (elPop) {
          elPop.classList.remove('pop');
          void elPop.offsetWidth;
          elPop.classList.add('pop');
        }

        tocarSom(delta > 0 ? 'ponto' : 'desfazer');

        if (estado.pontosNos >= 12 || estado.pontosEles >= 12) {
          const campeao = estado.pontosNos >= 12 ? 'nos' : 'eles';
          if (campeao === 'nos') estado.partidasGanhasNos++;
          else estado.partidasGanhasEles++;
          salvarLocal();
          render();
          setTimeout(() => { tocarSom('vitoria'); mostrarVitoria(campeao); }, 300);
          return;
        }

        render();
        // Nota: ajustarPonto NÃO insere no historico de rodadas
        // pois é um ajuste rápido manual (+1/-1), não uma ação de jogo
      }

      function pontoDireto(quem) {
        // Registra snapshot e incrementa ponto manualmente
        // (não usa ajustarPonto para evitar conflito de histórico com vitória)
        salvarSnapshot();
        vibrar([20]);

        if (quem === 'nos') estado.pontosNos = Math.max(0, estado.pontosNos + 1);
        else estado.pontosEles = Math.max(0, estado.pontosEles + 1);

        const nome = quem === 'nos' ? estado.nomeNos : estado.nomeEles;
        registrarEventoRodada(`${nome} recebeu 1 ponto avulso`);

        // Registra no histórico com pontos já atualizados
        estado.historico.push({
          rodada: estado.rodada,
          tipo: 'ponto-direto',
          descricao: `+1 ponto avulso para ${nome}`,
          pontosNos: estado.pontosNos,
          pontosEles: estado.pontosEles,
          ganhou: quem,
          pontos: 1,
        });

        const elPop = quem === 'nos' ? $('pontos-nos') : $('pontos-eles');
        if (elPop) {
          elPop.classList.remove('pop');
          void elPop.offsetWidth;
          elPop.classList.add('pop');
        }

        tocarSom('ponto');

        // Verifica vitória
        if (estado.pontosNos >= 12 || estado.pontosEles >= 12) {
          const campeao = estado.pontosNos >= 12 ? 'nos' : 'eles';
          if (campeao === 'nos') estado.partidasGanhasNos++;
          else estado.partidasGanhasEles++;
          salvarLocal();
          render();
          setTimeout(() => { tocarSom('vitoria'); mostrarVitoria(campeao); }, 300);
          return;
        }

        render();
      }

      // Flor (Truco Mineiro)
      function cantarFlor(quem) {
        salvarSnapshot();
        const nome = quem === 'nos' ? estado.nomeNos : estado.nomeEles;
        toast(`🌸 Flor cantada por ${nome}! (+3 pontos)`, 2500);
        tocarSom('truco');
        ajustarPonto(quem, 3);
        registrarEventoRodada(`Flor cantada por ${nome} (+3 pontos)`);
        estado.historico.push({
          rodada: estado.rodada,
          tipo: 'flor',
          descricao: `Flor cantada por ${nome} (+3)`,
          pontosNos: estado.pontosNos,
          pontosEles: estado.pontosEles,
          ganhou: quem,
          pontos: 3,
        });
        renderHistoricoInline();
      }

      // ============================================================
      // ENCERRAR / ANULAR RODADA
      // ============================================================
      function confirmarFimRodada() {
        confirmar(
          'Anular rodada',
          'Nenhum ponto será creditado e o maço passará para o próximo distribuidor.',
          () => {
            salvarSnapshot();
            estado.historico.push({
              rodada: estado.rodada,
              tipo: 'rodada',
              descricao: 'Rodada anulada sem vencedor',
              pontosNos: estado.pontosNos,
              pontosEles: estado.pontosEles,
              ganhou: null,
              pontos: 0,
              ...dadosDetalheRodada(true),
            });
            avancarDistribuidor();
            estado.rodada++;
            estado.maos = [];
            estado.eventosRodada = [];
            estado.valorAtual = estado.modalidade === 'mineiro' ? 2 : 1;
            estado.trucoEstado = null;
            estado.rodadaEncerrada = false;
            timerNovaRodada();
            renderDistribuidor();
            render();
            toast('Rodada anulada!');
          }
        );
      }

      // ============================================================
      // VITORIA DA PARTIDA
      // ============================================================
      function mostrarVitoria(timeCampeao) {
        const { pontosNos, pontosEles, nomeNos, nomeEles } = estado;
        const vencedorNome = timeCampeao === 'nos' ? nomeNos : nomeEles;
        const ptsVencedor = Math.min(12, timeCampeao === 'nos' ? pontosNos : pontosEles);
        const ptsPerdedor = timeCampeao === 'nos' ? pontosEles : pontosNos;

        $('vitoria-nome').textContent = `${vencedorNome} VENCEU!`;
        $('vitoria-placar').textContent = `Placar final: ${ptsVencedor} a ${ptsPerdedor}`;
        registrarPartida(timeCampeao);
        timerFimDePartida();
        abrirModal('overlay-vitoria');
        vibrar([100, 60, 100, 60, 250]);
      }

      function novoJogo(manterPartidas = true) {
        fecharModal('overlay-vitoria');
        salvarSnapshot();

        estado.pontosNos = 0;
        estado.pontosEles = 0;
        estado.rodada = 1;
        estado.maos = [];
        estado.eventosRodada = [];
        estado.valorAtual = estado.modalidade === 'mineiro' ? 2 : 1;
        estado.trucoEstado = null;
        estado.rodadaEncerrada = false;
        estado.historico = [];

        if (!manterPartidas) {
          estado.partidasGanhasNos = 0;
          estado.partidasGanhasEles = 0;
        }

        avancarDistribuidor();
        timerNovaPartida();
        renderDistribuidor();
        render();
        toast(manterPartidas ? 'Nova partida iniciada!' : 'Jogo totalmente zerado!');
      }

      // ============================================================
      // HISTORICO
      // ============================================================
      function renderHistoricoInline() {
        const lista = $('lista-historico-inline');
        const hist = estado.historico.slice(-5).reverse();

        if (hist.length === 0) {
          lista.innerHTML =
            '<li style="font-size:0.7rem;font-family:sans-serif;color:rgba(255,255,255,0.35);text-align:center;padding:0.5rem">Nenhuma rodada disputada ainda</li>';
          return;
        }

        lista.innerHTML = hist
          .map(
            (h) => `
    <li class="hist-item">
      <span class="hist-rodada">R${h.rodada}</span>
      <span class="hist-desc">${h.descricao}</span>
      <span class="hist-pts ${h.ganhou}">${h.pontos > 0 ? '+' + h.pontos : '—'}</span>
    </li>
  `
          )
          .join('');
      }

      function abrirHistorico() {
        const hist = estado.historico.slice().reverse();
        const lista = $('lista-historico-completo');
        $('hist-sub').textContent = `${estado.historico.length} rodada(s) registrada(s)`;

        if (hist.length === 0) {
          lista.innerHTML =
            '<li style="font-size:0.75rem;font-family:sans-serif;color:rgba(255,255,255,0.4);text-align:center;padding:1rem">Nenhuma rodada registrada ainda</li>';
        } else {
          lista.innerHTML = hist
            .map(
              (h) => `
      <li class="hist-item">
        <span class="hist-rodada">R${h.rodada}</span>
        <span class="hist-desc">${h.descricao}</span>
        <span class="hist-pts ${h.ganhou}">${h.pontos > 0 ? '+' + h.pontos : '—'}</span>
      </li>
    `
            )
            .join('');
        }

        abrirModal('overlay-historico');
      }

      // ============================================================
      // CONFIGURACOES
      // ============================================================
      let _cfgTemp = {};

      function abrirConfig() {
        _cfgTemp = {
          nomeNos: estado.nomeNos,
          nomeEles: estado.nomeEles,
          modalidade: estado.modalidade,
          comFlor: estado.comFlor,
          somAtivo: estado.somAtivo,
          manterTelaLigada: estado.manterTelaLigada,
          timerLimite: estado.timerLimite || 0,
        };

        $('cfg-nome-nos').value = _cfgTemp.nomeNos;
        $('cfg-nome-eles').value = _cfgTemp.nomeEles;
        renderConfigUI();
        abrirModal('overlay-config');
      }

      function renderConfigUI() {
        const mod = _cfgTemp.modalidade;
        $('toggle-paulista').className = 'toggle-btn' + (mod === 'paulista' ? ' ativo' : '');
        $('toggle-mineiro').className = 'toggle-btn' + (mod === 'mineiro' ? ' ativo' : '');
        $('cfg-flor-grupo').style.display = mod === 'mineiro' ? 'block' : 'none';

        const flor = _cfgTemp.comFlor;
        $('toggle-flor-sim').className = 'toggle-btn' + (flor ? ' ativo' : '');
        $('toggle-flor-nao').className = 'toggle-btn' + (!flor ? ' ativo' : '');

        const som = _cfgTemp.somAtivo;
        $('toggle-som-sim').className = 'toggle-btn' + (som ? ' ativo' : '');
        $('toggle-som-nao').className = 'toggle-btn' + (!som ? ' ativo' : '');

        const wake = _cfgTemp.manterTelaLigada;
        $('toggle-wake-sim').className = 'toggle-btn' + (wake ? ' ativo' : '');
        $('toggle-wake-nao').className = 'toggle-btn' + (!wake ? ' ativo' : '');

        const tl = _cfgTemp.timerLimite || 0;
        TIMER_VALORES.forEach(v => {
          const el = $(timerBtnId(v));
          if (el) el.className = 'toggle-btn' + (v === tl ? ' ativo' : '');
        });
      }

      function setModalidadeConfig(mod) {
        _cfgTemp.modalidade = mod;
        renderConfigUI();
      }

      function setFlorConfig(val) {
        _cfgTemp.comFlor = val;
        renderConfigUI();
      }

      function setSomConfig(val) {
        _cfgTemp.somAtivo = val;
        renderConfigUI();
      }

      function setWakeLockConfig(val) {
        _cfgTemp.manterTelaLigada = val;
        renderConfigUI();
      }

      function salvarConfig() {
        salvarSnapshot();
        const n1 = $('cfg-nome-nos').value.trim() || 'NÓS';
        const n2 = $('cfg-nome-eles').value.trim() || 'ELES';

        const mudouModalidade = estado.modalidade !== _cfgTemp.modalidade;

        estado.nomeNos = n1.substring(0, 15).toUpperCase();
        estado.nomeEles = n2.substring(0, 15).toUpperCase();
        estado.modalidade = _cfgTemp.modalidade;
        estado.comFlor = _cfgTemp.comFlor;
        estado.somAtivo = _cfgTemp.somAtivo;
        estado.manterTelaLigada = _cfgTemp.manterTelaLigada;
        estado.timerLimite = _cfgTemp.timerLimite || 0;

        // Aplicar timer
        timerLimite = estado.timerLimite;
        timerPausar();
        timerSegundos = timerLimite;
        renderTimer();

        if (mudouModalidade && estado.maos.length === 0 && !estado.trucoEstado) {
          estado.valorAtual = estado.modalidade === 'mineiro' ? 2 : 1;
        }

        if (estado.manterTelaLigada) ativarWakeLock();
        else liberarWakeLock();

        fecharModal('overlay-config');
        renderDistribuidor();
        render();
        toast('Configurações salvas!');
      }

      function editarNome(time) {
        const atual = time === 'nos' ? estado.nomeNos : estado.nomeEles;
        const novo = prompt('Nome da equipe:', atual);
        if (novo && novo.trim()) {
          salvarSnapshot();
          if (time === 'nos') estado.nomeNos = novo.trim().substring(0, 15).toUpperCase();
          else estado.nomeEles = novo.trim().substring(0, 15).toUpperCase();
          renderDistribuidor();
          render();
        }
      }

      // ============================================================
      // TEMA CLARO / ESCURO
      // ============================================================
      function aplicarTema(tema) {
        if (tema === 'claro') {
          document.documentElement.classList.add('tema-claro');
          const btn = $('btn-tema');
          if (btn) btn.textContent = '☀️';
        } else {
          document.documentElement.classList.remove('tema-claro');
          const btn = $('btn-tema');
          if (btn) btn.textContent = '🌙';
        }
      }

      function toggleTema() {
        estado.tema = estado.tema === 'claro' ? 'escuro' : 'claro';
        aplicarTema(estado.tema);
        salvarLocal();
      }

      // ============================================================
      // TEMPORIZADOR
      // ============================================================
      // >= 1h -> H:MM:SS (ex.: 1:15:00) | < 1h -> MM:SS (ex.: 59:59)
      function formatarTempo(s) {
        s = Math.max(0, Math.floor(s));
        const h  = Math.floor(s / 3600);
        const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
        const ss = String(s % 60).padStart(2, '0');
        return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
      }

      function renderTimer() {
        const bar = $('timer-bar');
        const display = $('timer-display');
        const btnPlay = $('timer-btn-play');
        if (!bar || !display) return;

        if (timerLimite === 0) { bar.style.display = 'none'; return; }

        bar.style.display = 'flex';
        display.textContent = formatarTempo(timerSegundos);

        const alerta = timerSegundos <= 300 && timerSegundos > 0 && timerRodando;
        bar.classList.toggle('alerta', alerta);
        display.classList.toggle('alerta', alerta);

        if (btnPlay) btnPlay.textContent = timerRodando ? '⏸' : '▶';
      }

      function timerToggle() {
        if (timerLimite === 0) return;
        if (timerRodando) {
          timerPausar();
        } else {
          timerIniciar();
        }
      }

      function timerIniciar() {
        if (timerInterval) clearInterval(timerInterval);
        timerRodando = true;
        timerInterval = setInterval(() => {
          if (timerSegundos <= 0) {
            timerEsgotar();
            return;
          }
          timerSegundos--;
          if (timerSegundos === 120) tocarSom('truco'); // aviso 2 min restantes
          if (timerSegundos === 60)  tocarSom('truco'); // aviso 1 min restante
          renderTimer();
        }, 1000);
        renderTimer();
      }

      function timerPausar() {
        timerRodando = false;
        if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
        renderTimer();
      }

      function timerReset() {
        timerPausar();
        timerSegundos = timerLimite;
        renderTimer();
      }

      function timerEsgotar() {
        timerPausar();
        timerSegundos = 0;
        renderTimer();
        vibrar([200, 100, 200, 100, 400]);
        tocarSom('vitoria');
        toast('⏰ Tempo esgotado!', 3000);
      }

      function timerNovaRodada() {
        // NÃO reseta entre rodadas — o timer é da partida inteira, não da rodada
        // Apenas garante que o display está atualizado
        renderTimer();
      }

      function timerFimDePartida() {
        // Chamado apenas quando há um vencedor — para o timer
        if (timerLimite > 0) {
          timerPausar();
          renderTimer();
        }
      }

      function timerNovaPartida() {
        // Chamado ao iniciar nova partida — reinicia o timer do zero
        if (timerLimite > 0) {
          timerPausar();
          timerSegundos = timerLimite;
          renderTimer();
        }
      }

      function setTimerConfig(seg) {
        // Grava apenas no temp — aplicado de verdade ao clicar Salvar
        _cfgTemp.timerLimite = seg;
        TIMER_VALORES.forEach(v => {
          const el = $(timerBtnId(v));
          if (el) el.className = 'toggle-btn' + (v === seg ? ' ativo' : '');
        });
      }

      // ============================================================
      // PLACAR DE SÉRIES
      // ============================================================
      function registrarPartida(campeao) {
        const ultimoRegistro = estado.historico[estado.historico.length - 1];
        const rodadaEmAndamento = ultimoRegistro && ultimoRegistro.rodada === estado.rodada && ultimoRegistro.tipo === 'rodada'
          ? null
          : {
              rodada: estado.rodada,
              ...dadosDetalheRodada(true),
            };
        historicoPartidas.push({
          n: historicoPartidas.length + 1,
          nos: estado.pontosNos,
          eles: estado.pontosEles,
          vencedor: campeao,
          nomeNos: estado.nomeNos,
          nomeEles: estado.nomeEles,
          data: new Date().toLocaleTimeString('pt-BR', { hour:'2-digit', minute:'2-digit' }),
          modalidade: estado.modalidade,
          jogadores: estado.dist.numJogadores,
          sentido: estado.dist.sentido,
          rodadas: JSON.parse(JSON.stringify(estado.historico)),
          rodadaEmAndamento,
        });
        salvarSeriesLocal();
      }

      function salvarSeriesLocal()   { DataSync.salvarSeries(historicoPartidas); }
      function carregarSeriesLocal() { historicoPartidas = DataSync.carregarSeries(); }

      function abrirSeries() {
        const { nomeNos, nomeEles, partidasGanhasNos, partidasGanhasEles } = estado;
        $('series-total-nos').textContent = partidasGanhasNos;
        $('series-total-eles').textContent = partidasGanhasEles;
        $('series-label-nos').textContent = nomeNos;
        $('series-label-eles').textContent = nomeEles;
        $('series-sub').textContent = `${historicoPartidas.length} partida(s) disputada(s)`;
        voltarListaSeries();

        const lista = $('series-lista');
        if (historicoPartidas.length === 0) {
          lista.innerHTML = '<div style="text-align:center;padding:1rem;font-size:0.75rem;font-family:sans-serif;color:rgba(255,255,255,0.35)">Nenhuma partida encerrada ainda</div>';
        } else {
          lista.innerHTML = [...historicoPartidas].map((p, index) => ({ partida: p, index })).reverse().map(({ partida: p, index }) => {
            const nosVenceu = p.vencedor === 'nos';
            return `
              <button type="button" class="serie-item" aria-label="Abrir detalhes da partida ${index + 1}, placar ${escaparHTML(p.nos)} a ${escaparHTML(p.eles)}" data-action="abrirDetalhePartida" data-args='[${index}]'>
                <div class="serie-num">#${escaparHTML(p.n)}</div>
                <div class="serie-pts ${nosVenceu ? 'venceu' : 'perdeu'}">${escaparHTML(p.nos)}</div>
                <div class="serie-sep">×</div>
                <div class="serie-pts ${!nosVenceu ? 'venceu' : 'perdeu'}">${escaparHTML(p.eles)}</div>
                <div class="serie-vencedor-badge">${nosVenceu ? '🏆' : '🔥'}<br>${escaparHTML(p.data)}</div>
              </button>`;
          }).join('');
        }

        abrirModal('overlay-series');
      }

      function voltarListaSeries() {
        $('series-totais').style.display = '';
        $('series-lista').style.display = '';
        $('series-detalhe').style.display = 'none';
        $('series-google-area').style.display = 'flex';
        $('series-actions').style.display = 'flex';
      }

      function abrirDetalhePartida(index) {
        const partida = historicoPartidas[index];
        if (!partida) return;

        $('series-totais').style.display = 'none';
        $('series-lista').style.display = 'none';
        $('series-google-area').style.display = 'none';
        $('series-actions').style.display = 'none';
        $('series-detalhe').style.display = 'block';
        $('series-detalhe-titulo').textContent = `Partida #${partida.n}`;

        const nomeNos = partida.nomeNos || 'NÓS';
        const nomeEles = partida.nomeEles || 'ELES';
        const formato = { 2: 'mano a mano', 4: 'duplas', 6: 'trios' }[partida.jogadores] || 'formato não informado';
        $('series-detalhe-meta').innerHTML =
          `<strong>${escaparHTML(nomeNos)} ${escaparHTML(partida.nos)} × ${escaparHTML(partida.eles)} ${escaparHTML(nomeEles)}</strong><br>` +
          `Vencedor: ${escaparHTML(partida.vencedor === 'nos' ? nomeNos : nomeEles)} · ` +
          `${escaparHTML(formato)} · Truco ${escaparHTML(partida.modalidade || 'não informado')} · ${escaparHTML(partida.data || '')}`;

        const rodadas = Array.isArray(partida.rodadas) ? partida.rodadas : [];
        const rodadasComDetalhes = rodadas.filter(r =>
          (Array.isArray(r.maos) && r.maos.length) ||
          (Array.isArray(r.eventos) && r.eventos.length)
        );
        const blocos = rodadas.map(r => {
          const registroExtra = r.tipo === 'ponto-direto' || r.tipo === 'flor';
          const vaza = Array.isArray(r.maos) ? r.maos : [];
          const eventos = Array.isArray(r.eventos) ? r.eventos : [];
          const nomeNosRodada = r.nomeNos || partida.nomeNos || 'NÓS';
          const nomeElesRodada = r.nomeEles || partida.nomeEles || 'ELES';
          const jogadores = { 2: 'mano a mano', 4: 'duplas', 6: 'trios' }[r.jogadores] || '';
          const nomeVencedorRodada = r.ganhou === 'nos' ? nomeNos : r.ganhou === 'eles' ? nomeEles : 'Empate/sem vencedor';
          const detalhesVazas = vaza.length
            ? `<div>Vazas: ${vaza.map((v, i) => `${i + 1}ª ${escaparHTML(v === 'nos' ? nomeNosRodada : v === 'eles' ? nomeElesRodada : 'empate')}`).join(' · ')}</div>`
            : '';
          const listaEventos = registroExtra
            ? ''
            : eventos.length
            ? `<ul>${eventos.map(e => `<li>${escaparHTML(e)}</li>`).join('')}</ul>`
            : '<div>Sem truco ou outras ocorrências registradas.</div>';
          const placar = Number.isFinite(Number(r.pontosNos)) && Number.isFinite(Number(r.pontosEles))
            ? `${escaparHTML(r.pontosNos)} × ${escaparHTML(r.pontosEles)}`
            : '';
          const dadosMesa = r.distribuidor
            ? `<div>Mesa: ${escaparHTML(jogadores || 'formato não informado')} · distribuidor J${escaparHTML(r.distribuidor)} · sentido ${escaparHTML(r.sentido === 'antihorario' ? 'anti-horário' : 'horário')}</div>`
            : '';
          return `
            <section class="serie-rodada-detalhe">
              <div class="serie-rodada-titulo"><span>${registroExtra ? 'Registro extra · ' : 'Rodada '}${escaparHTML(r.rodada)}</span><span>${escaparHTML(placar)}</span></div>
              <div>${escaparHTML(r.descricao || `Resultado: ${nomeVencedorRodada}`)}</div>
              ${dadosMesa}
              ${detalhesVazas}
              ${listaEventos}
            </section>`;
        }).join('');

        const emAndamento = partida.rodadaEmAndamento;
        const andamentoHTML = emAndamento
          ? `<section class="serie-rodada-detalhe">
              <div class="serie-rodada-titulo"><span>Rodada ${escaparHTML(emAndamento.rodada)} (em andamento)</span></div>
              ${emAndamento.distribuidor
                ? `<div>Mesa: ${escaparHTML(({ 2: 'mano a mano', 4: 'duplas', 6: 'trios' })[emAndamento.jogadores] || 'formato não informado')} · distribuidor J${escaparHTML(emAndamento.distribuidor)} · sentido ${escaparHTML(emAndamento.sentido === 'antihorario' ? 'anti-horário' : 'horário')}</div>`
                : ''}
              ${Array.isArray(emAndamento.maos) && emAndamento.maos.length
                ? `<div>Vazas: ${emAndamento.maos.map((v, i) => `${i + 1}ª ${escaparHTML(v === 'nos' ? nomeNos : v === 'eles' ? nomeEles : 'empate')}`).join(' · ')}</div>`
                : ''}
              ${Array.isArray(emAndamento.eventos) && emAndamento.eventos.length
                ? `<ul>${emAndamento.eventos.map(e => `<li>${escaparHTML(e)}</li>`).join('')}</ul>`
                : ''}
            </section>`
          : '';
        const semDetalhes = rodadasComDetalhes.length === 0 && !emAndamento;
        $('series-detalhe-rodadas').innerHTML = semDetalhes
          ? '<div class="serie-detalhe-meta">Esta partida foi salva antes do registro detalhado por rodada. As informações antigas não podem ser recuperadas.</div>'
          : `${blocos}${andamentoHTML}`;
      }

      function confirmarZerarSeries() {
        confirmar(
          'Zerar séries',
          'Apaga o histórico de todas as partidas e zera o placar de séries.',
          () => {
            historicoPartidas = [];
            estado.partidasGanhasNos = 0;
            estado.partidasGanhasEles = 0;
            salvarSeriesLocal();
            salvarLocal();
            abrirSeries();
            toast('Séries zeradas!');
          }
        );
      }

      // ============================================================
      // COMPARTILHAR RESULTADO
      // ============================================================
      function gerarTextoResultado() {
        const { nomeNos, nomeEles, pontosNos, pontosEles, partidasGanhasNos, partidasGanhasEles } = estado;
        const vencedor = pontosNos >= 12 ? nomeNos : nomeEles;
        const ptsV = pontosNos >= 12 ? pontosNos : pontosEles;
        const ptsP = pontosNos >= 12 ? pontosEles : pontosNos;
        return `🃏 TRUCO — Resultado da Partida\n\n🏆 ${vencedor} venceu!\n📊 Placar: ${ptsV} × ${ptsP}\n\n${nomeNos}: ${partidasGanhasNos} série(s)\n${nomeEles}: ${partidasGanhasEles} série(s)\n\n🎯 Jogado com o Marcador de Truco`;
      }

      function gerarTextoSeries() {
        const { nomeNos, nomeEles, partidasGanhasNos, partidasGanhasEles } = estado;
        let txt = `🃏 TRUCO — Placar de Séries\n\n${nomeNos}: ${partidasGanhasNos} × ${partidasGanhasEles} :${nomeEles}\n\n`;
        if (historicoPartidas.length > 0) {
          txt += 'Partidas:\n';
          historicoPartidas.forEach(p => {
            const v = p.vencedor === 'nos' ? p.nomeNos : p.nomeEles;
            txt += `  #${p.n}: ${p.nos}×${p.eles} → ${v} 🏆\n`;
          });
        }
        return txt;
      }

      async function compartilhar(texto) {
        try {
          if (navigator.share) {
            await navigator.share({ title: '🃏 Truco', text: texto });
          } else {
            await navigator.clipboard.writeText(texto);
            toast('📋 Copiado para a área de transferência!', 2500);
          }
        } catch(e) {
          // fallback manual
          try {
            await navigator.clipboard.writeText(texto);
            toast('📋 Copiado para a área de transferência!', 2500);
          } catch(e2) {
            toast('Não foi possível compartilhar.', 2000);
          }
        }
      }

      function compartilharResultado() { compartilhar(gerarTextoResultado()); }
      function compartilharSeries()    { compartilhar(gerarTextoSeries()); }

      // SINAIS DO TRUCO
      function abrirSinaisModal() {
        abrirModal('overlay-sinais');
      }

      // CONSULTOR DE VIRA & MANILHAS
      // ============================================================
      function abrirViraModal() {
        renderCartasGrid();
        atualizarInfoManilha(estado.cartaVira);
        abrirModal('overlay-vira');
      }

      function renderCartasGrid() {
        const grid = $('vira-cartas-grid');
        grid.innerHTML = '';

        ORDEM_CARTAS_TRUCO.forEach((carta) => {
          const btn = document.createElement('button');
          btn.className = 'carta-btn' + (carta === estado.cartaVira ? ' selecionada' : '');
          btn.textContent = carta;
          btn.onclick = () => {
            estado.cartaVira = carta;
            salvarLocal();
            renderCartasGrid();
            atualizarInfoManilha(carta);
          };
          grid.appendChild(btn);
        });
      }

      function atualizarInfoManilha(vira) {
        const idx = ORDEM_CARTAS_TRUCO.indexOf(vira);
        const proximaCarta =
          idx < ORDEM_CARTAS_TRUCO.length - 1 ? ORDEM_CARTAS_TRUCO[idx + 1] : ORDEM_CARTAS_TRUCO[0];

        $('manilha-resultado-txt').textContent =
          NOMES_CARTAS_COMPLETO[proximaCarta] || proximaCarta;

        const container = $('manilha-naipes-container');
        container.innerHTML = `
    <div class="naipe-item paus">♣ ZAP (${proximaCarta})</div>
    <div class="naipe-item copas">♥ COPETA (${proximaCarta})</div>
    <div class="naipe-item espadas">♠ ESPADILHA (${proximaCarta})</div>
    <div class="naipe-item ouros">♦ PICA-FUMO (${proximaCarta})</div>
  `;
      }

      // ============================================================
      // DISTRIBUIDOR (DANDO AS CARTAS NA MESA)
      // Cálculo geométrico no SVG:
      // Posição 1 fica EMBAIXO (90° em coordenadas SVG com Y para baixo).
      // ============================================================
      function calcPosicoesSVG(n) {
        const cx = 60,
          cy = 60,
          r = 40;
        const posicoes = [];
        for (let i = 0; i < n; i++) {
          // 90° = parte inferior (embaixo, próximo ao usuário)
          // Sentido horário: + (360/n)*i
          const angDeg = (90 + (360 / n) * i) % 360;
          const angRad = (angDeg * Math.PI) / 180;
          posicoes.push({
            num: i + 1,
            x: cx + r * Math.cos(angRad),
            y: cy + r * Math.sin(angRad),
          });
        }
        return posicoes;
      }

      function getEquipeJogador(numJogador, total) {
        // Em duplas (4 jogadores): J1 & J3 = NÓS, J2 & J4 = ELES
        // Em 6 jogadores: J1, J3, J5 = NÓS; J2, J4, J6 = ELES
        // Em 2 jogadores: J1 = NÓS, J2 = ELES
        return numJogador % 2 !== 0 ? 'nos' : 'eles';
      }

      function getNomeJogador(numJogador, total) {
        const eq = getEquipeJogador(numJogador, total);
        const nomeEq = eq === 'nos' ? estado.nomeNos : estado.nomeEles;
        return `J${numJogador} (${nomeEq})`;
      }

      function getJogadorMao(distAtual, total, sentido) {
        // O "Mão" é quem joga primeiro na rodada (o próximo após o distribuidor)
        if (sentido === 'horario') {
          return (distAtual % total) + 1;
        } else {
          return distAtual === 1 ? total : distAtual - 1;
        }
      }

      function renderDistribuidor() {
        const { dist, rodada } = estado;
        const { numJogadores, sentido, jogadorAtual } = dist;

        const g = $('dist-posicoes');
        if (!g) return;
        g.innerHTML = '';

        const posicoes = calcPosicoesSVG(numJogadores);

        posicoes.forEach((pos) => {
          const isAtivo = pos.num === jogadorAtual;
          const equipe = getEquipeJogador(pos.num, numJogadores);
          const raio = 13;

          // Círculo da posição do jogador
          const circ = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
          circ.setAttribute('cx', pos.x);
          circ.setAttribute('cy', pos.y);
          circ.setAttribute('r', raio);
          circ.setAttribute('class', `dist-pos time-${equipe}-pos` + (isAtivo ? ' ativo' : ''));
          circ.style.cursor = 'pointer';
          circ.onclick = () => {
            salvarSnapshot();
            estado.dist.jogadorAtual = pos.num;
            salvarLocal();
            tocarSom('carta');
            renderDistribuidor();
            toast(`Dando as cartas: ${getNomeJogador(pos.num, numJogadores)}`);
          };
          g.appendChild(circ);

          if (isAtivo) {
            // Mini ícone de carta estilizado no jogador ativo
            const cw = 11,
              ch = 15;
            const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
            rect.setAttribute('x', pos.x - cw / 2);
            rect.setAttribute('y', pos.y - ch / 2);
            rect.setAttribute('width', cw);
            rect.setAttribute('height', ch);
            rect.setAttribute('rx', 2);
            rect.setAttribute('fill', 'var(--creme)');
            rect.setAttribute('stroke', 'rgba(0,0,0,0.5)');
            rect.setAttribute('stroke-width', '1');
            rect.style.pointerEvents = 'none';
            g.appendChild(rect);

            const naipe = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            naipe.setAttribute('x', pos.x);
            naipe.setAttribute('y', pos.y + 1);
            naipe.setAttribute('text-anchor', 'middle');
            naipe.setAttribute('dominant-baseline', 'central');
            naipe.setAttribute('font-size', '9');
            naipe.setAttribute('fill', '#c0392b');
            naipe.textContent = '♠';
            naipe.style.pointerEvents = 'none';
            g.appendChild(naipe);
          } else {
            // Número do jogador
            const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            txt.setAttribute('x', pos.x);
            txt.setAttribute('y', pos.y);
            txt.setAttribute('class', 'dist-pos-num');
            txt.textContent = pos.num;
            txt.style.pointerEvents = 'none';
            g.appendChild(txt);
          }
        });

        // Informações de texto ao lado da mesa
        const nomeDealer = getNomeJogador(jogadorAtual, numJogadores);
        $('dist-nome-jogador').textContent = nomeDealer;

        const jogadorMao = getJogadorMao(jogadorAtual, numJogadores, sentido);
        const nomeMao = getNomeJogador(jogadorMao, numJogadores);
        $('dist-mao-comeca').textContent = `Começa jogando (Mão): ${nomeMao}`;

        const horario = sentido === 'horario';
        $('dist-seta-icon').textContent = horario ? '↻' : '↺';
        $('dist-sentido-txt').textContent = horario ? 'Sentido Horário' : 'Sentido Anti-horário';
      }

      function avancarDistribuidor() {
        const { dist } = estado;
        const { numJogadores, sentido, jogadorAtual } = dist;
        if (sentido === 'horario') {
          dist.jogadorAtual = (jogadorAtual % numJogadores) + 1;
        } else {
          dist.jogadorAtual = jogadorAtual === 1 ? numJogadores : jogadorAtual - 1;
        }
        tocarSom('carta');
      }

      function alternarSentidoDistribuidor() {
        salvarSnapshot();
        estado.dist.sentido = estado.dist.sentido === 'horario' ? 'antihorario' : 'horario';
        renderDistribuidor();
        salvarLocal();
        toast(
          `Sentido alterado para: ${estado.dist.sentido === 'horario' ? 'Horário' : 'Anti-horário'}`
        );
      }

      // Configuração do distribuidor
      let _distCfgTemp = {};

      function abrirConfigDistribuidor() {
        _distCfgTemp = { ...estado.dist };
        setDistJogadores(_distCfgTemp.numJogadores);
        setDistSentido(_distCfgTemp.sentido);
        renderBtnsInicial(_distCfgTemp.numJogadores, _distCfgTemp.jogadorAtual);
        abrirModal('overlay-dist-config');
      }

      function setDistJogadores(n) {
        _distCfgTemp.numJogadores = n;
        [2, 4, 6].forEach((v) => {
          $('dist-btn-' + v).className = 'toggle-btn' + (v === n ? ' ativo' : '');
        });
        if (_distCfgTemp.jogadorAtual > n) _distCfgTemp.jogadorAtual = 1;
        renderBtnsInicial(n, _distCfgTemp.jogadorAtual);
      }

      function setDistSentido(s) {
        _distCfgTemp.sentido = s;
        $('dist-btn-horario').className = 'toggle-btn' + (s === 'horario' ? ' ativo' : '');
        $('dist-btn-antihorario').className = 'toggle-btn' + (s === 'antihorario' ? ' ativo' : '');
      }

      function renderBtnsInicial(n, atual) {
        const cont = $('dist-btns-inicial');
        cont.innerHTML = '';
        for (let i = 1; i <= n; i++) {
          const btn = document.createElement('button');
          btn.className = 'toggle-btn' + (i === atual ? ' ativo' : '');
          const eq = getEquipeJogador(i, n);
          const eqNome = eq === 'nos' ? estado.nomeNos : estado.nomeEles;
          btn.textContent = `J${i} (${eqNome})`;
          btn.style.flex = '0 0 auto';
          btn.style.minWidth = '54px';
          btn.onclick = () => {
            _distCfgTemp.jogadorAtual = i;
            renderBtnsInicial(n, i);
          };
          cont.appendChild(btn);
        }
      }

      function salvarConfigDist() {
        salvarSnapshot();
        estado.dist = { ..._distCfgTemp };
        fecharModal('overlay-dist-config');
        renderDistribuidor();
        salvarLocal();
        toast('Configurações do distribuidor salvas!');
      }

      // ============================================================
      // FECHAR MODAIS AO CLICAR NO FUNDO
      // ============================================================
      const OVERLAY_BLOQUEADOS = ['overlay-vitoria'];
      document.querySelectorAll('.overlay').forEach((el) => {
        el.addEventListener('click', (e) => {
          if (e.target === el && !OVERLAY_BLOQUEADOS.includes(el.id)) {
            fecharModal(el.id);
          }
        });
      });

      // ============================================================
      // SINTETIZADOR DE AUDIO WEB (100% OFFLINE)
      // ============================================================
      let _audioCtx = null;

      function getAudioCtx() {
        if (!_audioCtx) {
          try {
            const AudioCtxClass = window.AudioContext || window.webkitAudioContext;
            if (AudioCtxClass) _audioCtx = new AudioCtxClass();
          } catch (e) {}
        }
        return _audioCtx;
      }

      function tocarSom(tipo) {
        if (!estado.somAtivo) return;
        const ctx = getAudioCtx();
        if (!ctx) return;

        try {
          if (ctx.state === 'suspended') ctx.resume();

          const now = ctx.currentTime;
          const receitas = {
            mao: () => {
              const osc = ctx.createOscillator();
              const gain = ctx.createGain();
              osc.connect(gain);
              gain.connect(ctx.destination);
              osc.frequency.setValueAtTime(460, now);
              osc.frequency.exponentialRampToValueAtTime(320, now + 0.09);
              gain.gain.setValueAtTime(0.2, now);
              gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
              osc.start(now);
              osc.stop(now + 0.1);
            },
            truco: () => {
              [0, 0.11].forEach((delay, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(i === 0 ? 330 : 494, now + delay);
                gain.gain.setValueAtTime(0.22, now + delay);
                gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.16);
                osc.start(now + delay);
                osc.stop(now + delay + 0.16);
              });
            },
            aceitar: () => {
              [0, 0.09, 0.2].forEach((delay, i) => {
                const freq = [392, 523, 659][i];
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.setValueAtTime(freq, now + delay);
                gain.gain.setValueAtTime(0.18, now + delay);
                gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.13);
                osc.start(now + delay);
                osc.stop(now + delay + 0.13);
              });
            },
            correr: () => {
              const osc = ctx.createOscillator();
              const gain = ctx.createGain();
              osc.connect(gain);
              gain.connect(ctx.destination);
              osc.type = 'triangle';
              osc.frequency.setValueAtTime(440, now);
              osc.frequency.exponentialRampToValueAtTime(180, now + 0.28);
              gain.gain.setValueAtTime(0.22, now);
              gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
              osc.start(now);
              osc.stop(now + 0.3);
            },
            vitoria: () => {
              const notas = [523, 659, 784, 1047];
              notas.forEach((freq, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.setValueAtTime(freq, now + i * 0.13);
                gain.gain.setValueAtTime(0.24, now + i * 0.13);
                gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.13 + 0.22);
                osc.start(now + i * 0.13);
                osc.stop(now + i * 0.13 + 0.22);
              });
            },
            ponto: () => {
              [0, 0.08].forEach((delay, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.frequency.setValueAtTime(i === 0 ? 523 : 659, now + delay);
                gain.gain.setValueAtTime(0.16, now + delay);
                gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.12);
                osc.start(now + delay);
                osc.stop(now + delay + 0.12);
              });
            },
            desfazer: () => {
              const osc = ctx.createOscillator();
              const gain = ctx.createGain();
              osc.connect(gain);
              gain.connect(ctx.destination);
              osc.frequency.setValueAtTime(320, now);
              osc.frequency.exponentialRampToValueAtTime(440, now + 0.1);
              gain.gain.setValueAtTime(0.15, now);
              gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
              osc.start(now);
              osc.stop(now + 0.12);
            },
            carta: () => {
              const osc = ctx.createOscillator();
              const gain = ctx.createGain();
              osc.connect(gain);
              gain.connect(ctx.destination);
              osc.type = 'sine';
              osc.frequency.setValueAtTime(700, now);
              osc.frequency.exponentialRampToValueAtTime(350, now + 0.05);
              gain.gain.setValueAtTime(0.12, now);
              gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
              osc.start(now);
              osc.stop(now + 0.06);
            },
          };

          if (receitas[tipo]) receitas[tipo]();
        } catch (e) {}
      }

      // Destravar AudioContext no primeiro toque
      function initAudio() {
        const ctx = getAudioCtx();
        if (ctx && ctx.state === 'suspended') {
          ctx.resume();
        }
      }
      document.addEventListener('touchstart', initAudio, { once: true, passive: true });
      document.addEventListener('click', initAudio, { once: true, passive: true });

      // ============================================================
      // SCREEN WAKE LOCK API (MANTER TELA LIGADA DURANTE O JOGO)
      // ============================================================
      let _wakeLock = null;

      async function ativarWakeLock() {
        if ('wakeLock' in navigator && estado.manterTelaLigada) {
          try {
            _wakeLock = await navigator.wakeLock.request('screen');
            _wakeLock.addEventListener('release', () => {
              _wakeLock = null;
            });
          } catch (e) {}
        }
      }

      function liberarWakeLock() {
        if (_wakeLock) {
          try {
            _wakeLock.release();
            _wakeLock = null;
          } catch (e) {}
        }
      }

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && estado.manterTelaLigada) {
          ativarWakeLock();
        }
      });

      // ============================================================
      // PWA — Manifest e Service Worker inline
      // ============================================================
      // Service Worker inline — cache offline
      if ('serviceWorker' in navigator) {
        const swCode = `
const CACHE = 'truco-v2-r2';
const ASSETS = [
  '/truco-marcador/',
  '/truco-marcador/index.html',
  '/truco-marcador/CSS/style.css',
  '/truco-marcador/JS/script.js',
  '/truco-marcador/manifest.json',
  '/truco-marcador/icon-192.png',
  '/truco-marcador/icon-512.png'
];
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS).catch(()=>{})));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks =>
    Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  e.respondWith(
    fetch(e.request)
      .then(r => {
        const clone = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, clone));
        return r;
      })
      .catch(() => caches.match(e.request))
  );
});`;
        try {
          const swBlob = new Blob([swCode], { type: 'application/javascript' });
          const swUrl  = URL.createObjectURL(swBlob);
          navigator.serviceWorker.register(swUrl).catch(() => {});
        } catch(e) {}
      }

      // Prompt de instalação PWA (banner "Adicionar à tela inicial")
      let _deferredInstallPrompt = null;
      window.addEventListener('beforeinstallprompt', e => {
        e.preventDefault();
        _deferredInstallPrompt = e;
        const btn = $('btn-instalar-pwa');
        if (btn) btn.style.display = 'flex';
      });
      window.addEventListener('appinstalled', () => {
        _deferredInstallPrompt = null;
        const btn = $('btn-instalar-pwa');
        if (btn) btn.style.display = 'none';
        toast('✅ App instalado!', 3000);
      });
      function instalarPWA() {
        if (_deferredInstallPrompt) {
          _deferredInstallPrompt.prompt();
          _deferredInstallPrompt.userChoice.then(() => { _deferredInstallPrompt = null; });
        } else {
          toast('Use o menu do navegador → "Adicionar à tela inicial"', 4000);
        }
      }

      function executarAcaoInterface(elemento) {
        const nomeAcao = elemento.dataset.action;
        if (nomeAcao === 'abrirSeletorImportacao') {
          $('import-input').click();
          return;
        }

        const argumentos = elemento.dataset.args ? JSON.parse(elemento.dataset.args) : [];
        const acaoDataSync = nomeAcao.indexOf('DataSync.') === 0;
        const nomeMetodo = acaoDataSync ? nomeAcao.slice('DataSync.'.length) : nomeAcao;
        const contexto = acaoDataSync ? DataSync : window;
        const funcao = contexto[nomeMetodo];
        if (typeof funcao !== 'function') {
          throw new Error(`Ação da interface não encontrada: ${nomeAcao}`);
        }
        funcao.apply(contexto, argumentos);
      }

      document.addEventListener('click', event => {
        const origem = event.target instanceof Element ? event.target : event.target.parentElement;
        const controle = origem && origem.closest('[data-action]');
        if (controle) executarAcaoInterface(controle);
      });

      document.addEventListener('change', event => {
        const input = event.target;
        if (!(input instanceof HTMLInputElement) || input.dataset.action !== 'importarSeries') return;
        const arquivo = input.files[0];
        if (!arquivo) return;
        DataSync.importarJSON(arquivo);
        input.value = '';
      });

      // ============================================================
      // INICIALIZACAO
      // ============================================================
      carregarLocal();
      carregarSeriesLocal();

      // Aplicar tema salvo
      aplicarTema(estado.tema || 'escuro');

      // Inicializar temporizador com valor salvo
      timerLimite   = estado.timerLimite || 0;
      timerSegundos = timerLimite;

      renderDistribuidor();
      renderTimer();
      render();
      ativarWakeLock();
